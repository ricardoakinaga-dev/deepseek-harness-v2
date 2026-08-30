/**
 * Compaction vocabulary: the result type and the `compaction/*` session events.
 * Those declaration-merged events record the lock and summary inputs without entering the surface, so they are not
 * surface events; a separate replacement `user/message` carries the summary.
 * Backend packages own configuration and retention policy; see
 * `.agents/notes/implemented/feature/2026-06-18-compaction-capability-seam.md`.
 * @module @deepseek-ai/dsh-compaction/types
 */

import type { ContentBlock, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { CommandId } from '@deepseek-ai/dsh-commands/brand'
import type { CompactionId } from './brand.ts'

export type { CompactionId }

/** Automatic reason that caused a compaction policy to run. */
export type CompactionTrigger = 'pressure' | 'context-overflow'

/** Internal lifecycle mode recorded as metadata around one compaction. */
export type CompactionMode = 'proactive' | 'overflow-recovery' | 'manual' | 'transition-preflight'

/** Strategy used to reduce the selected surface region. */
export type SummarizationStrategy = 'one-shot' | 'hierarchical' | 'prune-only' | 'none'

/**
 * Metadata-only facts attached to compaction lifecycle events.
 * Conversation and summary content deliberately do not belong here.
 */
export interface CompactionTelemetry {
  /** Policy trigger, absent for a manually requested transaction. */
  trigger?: CompactionTrigger
  /** Lifecycle mode that owns the transaction. */
  mode: CompactionMode
  /** Reduction strategy selected by the planner. */
  strategy: SummarizationStrategy
  /** Active conversation provider route, when known. */
  activeProvider?: string
  /** Active conversation model id, when known. */
  activeModel?: string
  /** Summarizer provider route, when known. */
  summarizerProvider?: string
  /** Summarizer model id, when known. */
  summarizerModel?: string
  /** Active conversation context capacity, when advertised. */
  activeContextWindow?: number
  /** Summarizer context capacity, when advertised. */
  summarizerContextWindow?: number
  /** Estimated conversation request input before the transaction. */
  estimatedRequestTokens?: number
  /** Safe conversation input limit before the transaction. */
  safeInputLimit?: number
  /** Estimated system prompt tokens. */
  systemTokens?: number
  /** Estimated tool-schema tokens. */
  toolSchemaTokens?: number
  /** Estimated selected history tokens. */
  selectedHistoryTokens?: number
  /** Estimated tokens removed by model-free pruning. */
  prunedTokens?: number
  /** Number of completed hierarchy levels. */
  hierarchyDepth?: number
  /** Number of source chunks summarized at the first hierarchy level. */
  hierarchyChunkCount?: number
  /** Estimated input tokens used by the final summarizer call. */
  summaryInputTokens?: number
  /** Estimated output tokens returned by the final summarizer call. */
  summaryOutputTokens?: number
  /** Final shadowed surface price. */
  finalShadowedTokenCount?: number
  /** Final framed checkpoint price. */
  finalCheckpointTokenCount?: number
  /** Overflow retry ordinal, starting at zero. */
  retryNumber?: number
  /** Whether an overflow-recovery transaction produced a retryable result. */
  overflowRecovery?: 'success' | 'failure'
  /** Wall-clock duration in milliseconds. */
  durationMs?: number
  /** Stable expected-failure code, when the transaction failed. */
  failureCode?: string
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Marks the start of a compaction — log-only, holds the lock until
     * `compaction/end`. A numbered owner is strictly enclosed by that open turn;
     * `null` identifies a standalone manual transaction between turns.
     */
    'compaction/start': {
      compactionId: CompactionId
      sourceCommandId?: CommandId
      turn: number | null
      /** Metadata-only planning facts; absent for older producers. */
      telemetry?: CompactionTelemetry
    }
    /**
     * Completed summary, its inputs, and its model call facts — log-only, no surfaceOp.
     * The summary content is in `data.summary`; the actual surface replacement
     * is performed by the immediately following `user/message` event that
     * shadows the compacted range. That adjacency is contractual — the
     * shadowed pricing fields are the replacement's shadow price, so a
     * consumer may pair a replacement with the metering event directly
     * before it (`compaction/prune` documents the shared protocol).
     */
    'compaction/summary': {
      compactionId: CompactionId
      sourceCommandId?: CommandId
      summary: ContentBlock[]
      shadowedRange: { start: number; end: number }
      shadowedSeqs: number[]
      shadowedTokenCount: number
      /** The provider route that wrote the summary. */
      provider: string
      /**
       * The model that wrote the summary — the summarize call's envelope,
       * reported by the backend that made the call, logged so the one-shot
       * request is reconstructable from log + code and "which model wrote
       * this summary" has a durable answer (the reconstructability Agent Note).
       */
      model: string
      /** The generation cap the summarize call sent, when one applied. */
      maxTokens?: number
      /** Provider-reported token usage for the summarization request, when emitted. */
      usage?: TokenUsage
    } & (
      | {
        /** Complete provider output before the backend's safe summary projection. */
        rawOutput: ContentBlock[]
        /** Identifies exactly one call through this context's `ctx.llm.stream()`. */
        llmStreamCall: true
        /** Multiple-call provenance uses `llmStreamCalls` instead. */
        llmStreamCalls?: never
      }
      | {
        /** Complete final output when the backend used more than one local stream call. */
        rawOutput?: ContentBlock[]
        /** Complete outputs for every local `ctx.llm.stream()` call, in dispatch order. */
        llmStreamCalls: Array<{
          rawOutput: ContentBlock[]
          usage?: TokenUsage
        }>
        /** Multiple local calls are identified by `llmStreamCalls`, not this marker. */
        llmStreamCall?: never
      }
      | {
        /** Optional complete output from an unmarked template, remote, or other summarizer. */
        rawOutput?: ContentBlock[]
        /** An unmarked summary does not identify a call through this context's LLM seam. */
        llmStreamCall?: never
        /** An unmarked summary does not identify local stream calls. */
        llmStreamCalls?: never
      }
    )
    /**
     * Marks the end of a compaction — log-only, releases the lock. Its owner
     * matches `compaction/start`; `error` records an unsuccessful attempt.
     */
    'compaction/end': {
      compactionId: CompactionId
      sourceCommandId?: CommandId
      turn: number | null
      error?: string
      /** Metadata-only outcome facts; absent for older producers. */
      telemetry?: CompactionTelemetry
    }
    /**
     * Shadow price of one model-free prune replacement — log-only, no
     * surfaceOp. The shared shadow-price protocol: a surface `replace` event
     * is priced by the metering event immediately before it (`compaction/summary`
     * for a summarizing compaction, this event for a prune), which states the
     * heuristic token price of the exact replaced range so a pure consumer
     * can subtract it without retaining per-node prices. The replacement MUST
     * be appended synchronously right after this event.
     */
    'compaction/prune': {
      /** The replaced range's first and last surface-node seqs (a surface-position span, like {@link CompactionResult.shadowedRange}). */
      shadowedRange: { start: number; end: number }
      /** The seqs of all shadowed surface nodes, in surface order. */
      shadowedSeqs: number[]
      /** Heuristic price of the shadowed content under the token-meter's fixed estimator. */
      shadowedTokenCount: number
    }
  }
}

/** Result of a successful compaction operation. */
export interface CompactionResult {
  /** Stable identity shared by this compaction's complete durable lifecycle. */
  compactionId: CompactionId
  /** Human command that initiated this compaction, when it was manual. */
  sourceCommandId?: CommandId
  /** The seq of the appended `compaction/start` event. */
  startSeq: number
  /** The seq of the appended `compaction/summary` event. */
  summarySeq: number
  /** The seq of the appended `compaction/end` event. */
  endSeq: number
  /** The summary content blocks produced by the backend. */
  summary: ContentBlock[]
  /**
   * The surface-boundary pair that was shadowed: the seqs of the first
   * (`start`) and last (`end`) surface nodes of the replaced range. A
   * surface-POSITION span, not a numeric seq interval — after a prior replace
   * lands a fresh high-seq summary node at an older range's position, `start`
   * can be GREATER than `end`. {@link CompactionResult.shadowedSeqs} is the
   * authoritative set of shadowed nodes, in surface order.
   */
  shadowedRange: { start: number; end: number }
  /** The seqs of all shadowed surface nodes, in surface order. */
  shadowedSeqs: number[]
  /** Estimated token count of the shadowed content. */
  shadowedTokenCount: number
}
