/**
 * Replay-safe, model-free tool-result pruning service.
 *
 * @module @deepseek-ai/dsh-compaction-tool-result-pruner
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { freezeMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent, ToolResultMessage } from '@deepseek-ai/dsh-session'
// Type-only: the `compaction/*` SessionEventMap merges (the shadow-price event).
import type {} from '@deepseek-ai/dsh-compaction'
// Type-only: the `ctx.tokenMeter` Context merge for the declared injection.
import type {} from '@deepseek-ai/dsh-token-meter'
import { codePointLength, DEFAULTS, PRUNE_MARKER, resolveConfig } from './config.ts'
import type {
  PrunedEntry,
  PruneResult,
  PruneSessionOptions,
  ResolvedConfig,
  ToolResultPruneConfig,
} from './types.ts'

export { codePointLength, DEFAULTS, PRUNE_MARKER, resolveConfig } from './config.ts'
export type {
  PrunedEntry,
  PruneResult,
  PruneSessionOptions,
  ResolvedConfig,
  ToolResultPruneConfig,
} from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    toolResultPruner: ToolResultPruner
  }
}

interface SnapshotCandidate {
  readonly seq: number
  readonly event: SessionEvent<'tool/result'>
}

/** Deterministic head/middle/tail pruning for current tool-result surface nodes. */
export class ToolResultPruner extends Service {
  // The token meter prices each shadowed node for its logged shadow-price
  // event, so pruning genuinely requires the pricing capability.
  static inject = ['tokenMeter']

  static Config: z<ToolResultPruneConfig> = z.object({
    thresholdChars: z.number().step(1).min(1).default(DEFAULTS.thresholdChars),
    headChars: z.number().step(1).min(0).default(DEFAULTS.headChars),
    tailChars: z.number().step(1).min(0).default(DEFAULTS.tailChars),
  })

  /** Resolved and immutable character budgets. */
  readonly config: ResolvedConfig

  constructor(ctx: Context, config: ToolResultPruneConfig = {}) {
    super(ctx, 'toolResultPruner')
    this.config = resolveConfig(config)
  }

  /**
   * Measure text content in Unicode code points; non-text blocks cost zero.
   * @param blocks - tool-result content to measure.
   * @returns total Unicode code points across text blocks.
   */
  measureContent(blocks: readonly ContentBlock[]): number {
    let chars = 0
    for (const block of blocks) {
      if (block.type === 'text') chars += codePointLength(block.text)
      if (block.type === 'tool-result') chars += this.measureContent(block.content)
    }
    return chars
  }

  /**
   * Replace an over-budget text middle while retaining rich-block order.
   * Text slicing is by Unicode code point, not UTF-16 code unit, so a retained
   * boundary cannot split a surrogate pair. Grapheme clusters may still split.
   * @param blocks - original tool-result content.
   * @returns pruned content, or `null` when the text is within budget.
   */
  pruneContent(blocks: readonly ContentBlock[]): ContentBlock[] | null {
    return this.pruneContentWithLimits(
      blocks,
      this.config.thresholdChars,
      this.config.headChars,
      this.config.tailChars,
    )
  }

  /** Apply one explicit threshold without changing the service configuration. */
  private pruneContentWithLimits(
    blocks: readonly ContentBlock[],
    thresholdChars: number,
    headChars: number,
    tailChars: number,
  ): ContentBlock[] | null {
    const totalChars = this.measureContent(blocks)
    if (totalChars <= thresholdChars) return null

    const removedStart = headChars
    const removedEnd = totalChars - tailChars
    let consumed = 0
    let markerCount = 0

    const transform = (source: readonly ContentBlock[]): { blocks: ContentBlock[]; changed: boolean } => {
      const pruned: ContentBlock[] = []
      let changed = false
      for (const block of source) {
        if (block.type === 'tool-result') {
          const nested = transform(block.content)
          if (nested.changed) {
            pruned.push({ ...block, content: nested.blocks })
            changed = true
          } else {
            pruned.push(block)
          }
          continue
        }
        if (block.type !== 'text') {
          pruned.push(block)
          continue
        }

        const points = Array.from(block.text)
        const blockStart = consumed
        const blockEnd = blockStart + points.length
        const headEnd = Math.min(points.length, Math.max(0, removedStart - blockStart))
        const tailStart = Math.min(points.length, Math.max(0, removedEnd - blockStart))
        const intersectsRemoved = blockStart < removedEnd && blockEnd > removedStart
        const marker = intersectsRemoved && markerCount === 0 ? PRUNE_MARKER : ''
        if (marker.length > 0) markerCount += 1
        const text = points.slice(0, headEnd).join('')
          + marker
          + points.slice(tailStart).join('')
        if (text.length > 0) pruned.push({ ...block, text })
        if (text !== block.text) changed = true
        consumed = blockEnd
      }
      return { blocks: pruned, changed }
    }
    const pruned = transform(blocks).blocks

    /* v8 ignore next -- totalChars > threshold and valid budgets guarantee a removed text span. */
    if (markerCount !== 1) throw new Error('tool-result prune: failed to locate the removed text span')
    const charsAfter = this.measureContent(pruned)
    /* v8 ignore next -- config validation fixes the emitted head + marker + tail budget. */
    if (charsAfter > thresholdChars || charsAfter >= totalChars) {
      throw new Error('tool-result prune: replacement must be smaller and within threshold')
    }
    return pruned
  }

  /**
   * Prune every over-budget tool result from one stable current-surface snapshot.
   * Each replacement preserves the complete event data except for `content`,
   * cites the shadowed node so replay can recover the replacement input, and is
   * immediately preceded by a `compaction/prune` shadow-price event pricing the
   * shadowed node through the injected token meter, so pure consumers can
   * subtract it without per-node state.
   * @param session - session whose current surface is rewritten.
   * @param options - optional emergency token target for each result.
   * @returns landed replacements and aggregate Unicode-code-point savings.
   * @throws when the session rejects a replacement; replacements committed
   * earlier in the pass remain durable.
   */
  pruneSession(session: Session, options: PruneSessionOptions = {}): PruneResult {
    options.signal?.throwIfAborted()
    if (options.maxTokens !== undefined
      && (!Number.isSafeInteger(options.maxTokens) || options.maxTokens <= 0)) {
      throw new Error(`tool-result prune: maxTokens (${String(options.maxTokens)}) must be a positive integer`)
    }
    const limits = options.maxTokens === undefined
      ? this.config
      : this.resolveEmergencyLimits(options.maxTokens)
    const candidates: SnapshotCandidate[] = []
    for (const seq of [...session.surface.nodes]) {
      const event = session.events[seq]
      /* v8 ignore next -- surface seqs are validated contiguous log references. */
      if (event?.type === 'tool/result') candidates.push({ seq, event })
    }

    const pruned: PrunedEntry[] = []
    let charsRemoved = 0
    for (const { seq, event } of candidates) {
      options.signal?.throwIfAborted()
      const result = event.data.message.content[0]
      const content = this.pruneContentWithLimits(
        result.content,
        limits.thresholdChars,
        limits.headChars,
        limits.tailChars,
      )
      if (content === null) continue
      const charsBefore = this.measureContent(result.content)
      const charsAfter = this.measureContent(content)
      const message = freezeMessage<ToolResultMessage>({
        ...event.data.message,
        content: [{
          ...result,
          content,
        }] as [typeof result],
      })
      // Shadow-price protocol: the metering event and its replacement are
      // appended synchronously adjacent, so pure consumers subtract the
      // shadowed node's heuristic price without retaining per-node state.
      options.signal?.throwIfAborted()
      session.append('compaction/prune', {
        shadowedRange: { start: seq, end: seq },
        shadowedSeqs: [seq],
        shadowedTokenCount: this.ctx.tokenMeter.estimateMessage(event.data.message),
      })
      const replacement = session.append('tool/result', {
        ...event.data,
        message,
      }, {
        surfaceOp: { op: 'replace', start: seq, end: seq },
        sourceEventSeqs: [seq],
      })
      pruned.push({
        originalSeq: seq,
        replacementSeq: replacement.seq,
        callId: event.data.message.source.callId,
        charsBefore,
        charsAfter,
      })
      charsRemoved += charsBefore - charsAfter
    }
    return { pruned, charsRemoved }
  }

  /** Convert a model-token target into safe character limits for tool output. */
  private resolveEmergencyLimits(maxTokens: number): ResolvedConfig {
    const markerChars = Array.from(PRUNE_MARKER).length
    const thresholdChars = Math.max(markerChars + 1, Math.min(
      this.config.thresholdChars,
      maxTokens * 4,
    ))
    const keepChars = Math.max(0, thresholdChars - markerChars)
    const headChars = Math.min(this.config.headChars, Math.floor(keepChars / 2))
    const tailChars = Math.min(this.config.tailChars, keepChars - headChars)
    return { thresholdChars, headChars, tailChars }
  }
}

export default ToolResultPruner
