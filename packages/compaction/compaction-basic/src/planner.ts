/**
 * Pure planning for bounded hierarchical summarization.
 *
 * @module @deepseek-ai/dsh-compaction-basic/planner
 */

import type { Message } from '@deepseek-ai/dsh-llm'
import { CompactionFailure } from '@deepseek-ai/dsh-compaction'
import { sumMessageTokens } from './budget.ts'

/** A contiguous, tool-balanced source range planned for one summarizer call. */
export interface CompactionChunkPlan {
  /** Inclusive source-message index in the input list. */
  readonly start: number
  /** Inclusive source-message index in the input list. */
  readonly end: number
  /** Messages sent to the local summarizer, in source order. */
  readonly messages: readonly Message[]
  /** Fixed-estimator price of {@link messages}. */
  readonly estimatedTokens: number
}

/** Inputs used to plan the first hierarchy level without contacting a provider. */
export interface HierarchicalPlanOptions {
  /** Message-token capacity after system, tools, instruction, and reserves. */
  readonly availableMessageTokens: number
  /** Fraction of the available capacity targeted by each source chunk. */
  readonly hierarchicalChunkRatio: number
  /** Minimum source-chunk target. */
  readonly minChunkTokens: number
  /** Maximum number of source chunks retained by the hierarchy. */
  readonly maxHierarchyChunks: number
  /** Maximum levels allowed after the source level. */
  readonly maxHierarchyDepth: number
  /** Maximum summaries merged by one later request. */
  readonly maxHierarchyFanIn: number
  /** Maximum local calls retained by the hierarchy. */
  readonly maxHierarchyCalls: number
}

/**
 * Pure plan for the first hierarchy level and its bounded execution limits.
 * @param messages - complete ordered source surface selected for summarization.
 * @param options - resolved model capacity and hierarchy limits.
 * @returns immutable planning facts used by the executor.
 */
export function planHierarchicalCompaction(
  messages: readonly Message[],
  options: HierarchicalPlanOptions,
): {
  readonly strategy: 'hierarchical'
  readonly chunkCapacity: number
  readonly sourceChunks: readonly CompactionChunkPlan[]
  readonly sourceTokenCount: number
  readonly maxHierarchyDepth: number
  readonly maxHierarchyFanIn: number
  readonly maxHierarchyCalls: number
} {
  if (options.availableMessageTokens <= 0) {
    throw new CompactionFailure(
      'SUMMARIZER_INPUT_TOO_LARGE',
      'summarizer envelope leaves no capacity for a message',
      { capacity: options.availableMessageTokens },
    )
  }
  const chunkCapacity = Math.max(
    1,
    Math.min(
      options.availableMessageTokens,
      Math.max(
        options.minChunkTokens,
        Math.floor(options.availableMessageTokens * options.hierarchicalChunkRatio),
      ),
    ),
  )
  const sourceChunks = planMessagePartitions(
    messages,
    chunkCapacity,
    Number.MAX_SAFE_INTEGER,
    options.maxHierarchyChunks,
  )
  if (sourceChunks.length < 2) {
    throw new CompactionFailure(
      'SUMMARIZER_INPUT_TOO_LARGE',
      'hierarchical compaction could not produce at least two source chunks',
      { chunks: sourceChunks.length, capacity: chunkCapacity },
    )
  }
  if (sourceChunks.length > options.maxHierarchyChunks) {
    throw hierarchyLimit('source chunk count', sourceChunks.length, options.maxHierarchyChunks)
  }
  return Object.freeze({
    strategy: 'hierarchical',
    chunkCapacity,
    sourceChunks: Object.freeze(sourceChunks),
    sourceTokenCount: sumMessageTokens(messages),
    maxHierarchyDepth: options.maxHierarchyDepth,
    maxHierarchyFanIn: options.maxHierarchyFanIn,
    maxHierarchyCalls: options.maxHierarchyCalls,
  })
}

/**
 * Partition an ordered message list at maximal capacity-fitting balanced cuts.
 * @param messages - messages to partition without mutation.
 * @param capacity - maximum estimated message tokens per partition.
 * @param maxCount - maximum messages per partition.
 * @param maxChunks - maximum partitions to materialize.
 * @returns contiguous, source-indexed chunk plans.
 */
export function planMessagePartitions(
  messages: readonly Message[],
  capacity: number,
  maxCount: number,
  maxChunks = Number.MAX_SAFE_INTEGER,
): CompactionChunkPlan[] {
  if (capacity <= 0) throw new CompactionFailure(
    'SUMMARIZER_INPUT_TOO_LARGE',
    'summarizer envelope leaves no capacity for a message',
    { capacity },
  )
  const chunks: CompactionChunkPlan[] = []
  let start = 0
  while (start < messages.length) {
    let tokens = 0
    let openToolCalls = new Set<string>()
    let lastBalanced = -1
    for (let index = start; index < messages.length; index += 1) {
      const message = messages[index]
      /* v8 ignore next -- arrays are created from the known message list. */
      if (message === undefined) throw new Error('hierarchical partition lost a message')
      const nextTokens = tokens + messageTokenCount(message)
      const nextOpenToolCalls = new Set(openToolCalls)
      updateToolPairing(message, nextOpenToolCalls, index)
      if (nextTokens > capacity && lastBalanced < start) {
        throw new CompactionFailure(
          'SUMMARIZER_INPUT_TOO_LARGE',
          'one indivisible message exceeds the safe summarizer input budget',
          { messageTokens: nextTokens, capacity },
        )
      }
      if (nextTokens > capacity) break
      tokens = nextTokens
      openToolCalls = nextOpenToolCalls
      if (openToolCalls.size === 0) lastBalanced = index
      if (index - start + 1 >= maxCount) break
    }
    if (lastBalanced < start) {
      throw new CompactionFailure(
        'NO_SAFE_COMPACTION_BOUNDARY',
        'hierarchical compaction could not find a balanced chunk boundary',
        { start },
      )
    }
    const chunk = messages.slice(start, lastBalanced + 1)
    const estimatedTokens = sumMessageTokens(chunk)
    if (estimatedTokens > capacity) {
      throw new CompactionFailure(
        'SUMMARIZER_INPUT_TOO_LARGE',
        'a balanced chunk exceeds the safe summarizer input budget',
        { chunkTokens: estimatedTokens, capacity },
      )
    }
    chunks.push(Object.freeze({
      start,
      end: lastBalanced,
      messages: Object.freeze(chunk),
      estimatedTokens,
    }))
    if (chunks.length > maxChunks) {
      throw hierarchyLimit('source chunk count', chunks.length, maxChunks)
    }
    start = lastBalanced + 1
  }
  return chunks
}

/** Estimate one message without rescanning a chunk more than the planner needs. */
function messageTokenCount(message: Message): number {
  return sumMessageTokens([message])
}

/** Track exact tool-call ids so a source chunk cannot end between call and result. */
function updateToolPairing(message: Message, openToolCalls: Set<string>, index: number): void {
  for (const block of message.content) {
    if (block.type === 'tool-call') {
      const callId = String(block.id)
      if (openToolCalls.has(callId)) throw new CompactionFailure(
        'NO_SAFE_COMPACTION_BOUNDARY',
        'hierarchical input reuses a tool-call id before its result',
        { index, callId },
      )
      openToolCalls.add(callId)
    }
    if (block.type === 'tool-result') {
      const callId = String(block.toolCallId)
      if (!openToolCalls.delete(callId)) throw new CompactionFailure(
        'NO_SAFE_COMPACTION_BOUNDARY',
        'hierarchical input contains an unmatched tool result',
        { index, callId },
      )
    }
  }
}

/** Refuse unbounded hierarchy work before another provider request is opened. */
function hierarchyLimit(kind: string, requested: number, limit: number): CompactionFailure {
  return new CompactionFailure(
    'HIERARCHICAL_COMPACTION_LIMIT',
    `hierarchical compaction ${kind} ${requested} exceeds configured limit ${limit}`,
    { requested, limit },
  )
}
