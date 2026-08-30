/**
 * Default one-shot summarization and durable checkpoint framing.
 *
 * @module @deepseek-ai/dsh-compaction-basic/summarizer
 */

import type { Context } from '@deepseek-ai/cordis'
import { contentHasImage, createUserMessage, BlockAssembler, LlmError } from '@deepseek-ai/dsh-llm'
import type {
  ContentBlock, FinishReason, GenerateOptions, Message, TokenUsage, ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { CompactionFailure } from '@deepseek-ai/dsh-compaction'
import type { LlmCallConfig, LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'
import { estimateMessage } from '@deepseek-ai/dsh-token-meter'
import {
  availableMessageTokens,
  summarizationRequestBudget,
  sumMessageTokens,
} from './budget.ts'
import type { ContextBudget } from './budget.ts'
import type { ResolvedTargetPolicy } from './types.ts'

type SummaryConfig = Pick<ResolvedTargetPolicy,
  | 'summarizationProvider'
  | 'summarizationModel'
  | 'maxTokens'
  | 'safetyMarginTokens'
  | 'reservedOutputTokens'
  | 'providerOverheadTokens'
  | 'hierarchicalCompaction'
  | 'hierarchicalChunkRatio'
  | 'maxHierarchyDepth'
  | 'maxHierarchyFanIn'
  | 'minChunkTokens'>

/** Optional route/envelope facts needed when a request target changed preflight. */
export interface SummaryCallOptions {
  /** Target to use when the policy does not name a separate summarizer route. */
  readonly target?: Pick<LlmCallConfig, 'provider' | 'model'>
}

/** Tags wrapping the structured summary inside the landed checkpoint node. */
const SUMMARY_OPEN_TAG = '<compacted-summary>'
const SUMMARY_CLOSE_TAG = '</compacted-summary>'

/**
 * The summarization directive, delivered as the FINAL user message after the
 * replayed conversation rather than as a distinct summarizer system prompt.
 * Keeping the conversation's own system prompt, tools, and message prefix in
 * front of it makes the auxiliary call a genuine prefix of the last routed
 * request, so the provider's KV cache is reused instead of invalidated.
 */
const COMPACTION_INSTRUCTION = [
  'You are now acting as a compaction engine for this AI coding assistant. Condense the conversation ABOVE into a structured checkpoint that lets another model resume the work with no loss of essential context.',
  '',
  'Output EXACTLY the Markdown structure below: keep every section, in order. Use terse bullets, not prose paragraphs. Write "(none)" for an empty section — never drop a section.',
  '',
  '## Primary Request and Intent',
  "- [the user's original and evolving goals; quote verbatim where the exact wording matters]",
  '',
  '## Key Technical Concepts',
  '- [technologies, frameworks, patterns, and conventions in play]',
  '',
  '## Files and Code',
  '- [exact path: why it matters, key changes or snippets]',
  '',
  '## Errors and Fixes',
  '- [error: how it was resolved, plus any related user feedback]',
  '',
  '## Pending Jobs',
  '- [explicitly requested work not yet completed]',
  '',
  '## Current Work',
  '- [precisely what was in progress at this checkpoint]',
  '',
  '## Next Step',
  '- [the single next action, directly in line with the most recent request, or "(none)"]',
  '',
  '## Critical Context',
  '- [decisions and their rationale, constraints, user preferences, open questions, data needed to continue]',
  '',
  'Rules:',
  '- Write concise English engineering prose. Preserve exact file paths, commands, error strings, identifiers, numeric values, function signatures, and syntax fragments.',
  '- Capture user feedback and explicit instructions faithfully, especially corrections.',
  '- Do NOT mention this summarization request or that the context was compacted.',
  '- Output only the checkpoint text: do not call any tool or take any other action.',
  `- If the conversation already contains a ${SUMMARY_OPEN_TAG} block, it is a PRIOR checkpoint. Do not copy it forward verbatim: preserve still-true facts, drop stale ones, and merge newer information into a single consolidated summary under the same structure.`,
].join('\n')

/** Framing that makes the replacement user message established context. */
const CHECKPOINT_PREAMBLE =
  'This is an automatically generated checkpoint condensing an earlier span of the conversation to free up context. Treat the captured context as established background and build on it without restating it. Continue the task directly from the messages that follow, without acknowledging this checkpoint.'

/**
 * The replayed conversation surface the summarizer condenses. Reproducing the
 * last routed request's system prompt, tools, and leading messages verbatim
 * lets the auxiliary call reuse the provider's warm prefix cache; the trailing
 * compaction instruction is then the only novel input.
 */
export interface SummarizationInput {
  /** The conversation's own system prompt, reused for prefix-cache alignment; absent for a system-less request. */
  readonly system?: string
  /** The conversation's tool schemas, reused for prefix-cache alignment; absent when the request carried none. */
  readonly tools?: readonly ToolSchema[]
  /** The shadowed region, in surface order, that precedes the compaction instruction. */
  readonly messages: readonly Message[]
}

/** Complete output and usage facts for one local summarizer call. */
interface LlmStreamCallRecord {
  /** Complete provider output for one local stream call. */
  rawOutput: ContentBlock[]
  /** Provider-reported usage for this call, when available. */
  usage?: TokenUsage
}

/** Safe summary content plus the exact auxiliary call envelope recorded with it. */
export type SummaryResult = {
  summary: ContentBlock[]
  provider: string
  model: string
  maxTokens?: number
  /** Provider-reported usage for this summarization request. */
  usage?: TokenUsage
  /** Selected strategy; custom summarizers may omit it. */
  strategy?: 'one-shot' | 'hierarchical'
  /** Number of hierarchy levels completed by the operation. */
  hierarchyDepth?: number
  /** Number of source chunks at hierarchy level one. */
  hierarchyChunkCount?: number
  /** Number of LLM calls used by the operation. */
  summaryCallCount?: number
  /** Estimated input tokens of the final summarizer call. */
  summaryInputTokens?: number
  /** Estimated output tokens of the final summarizer call. */
  summaryOutputTokens?: number
  /** Context capacity of the summarizer route. */
  summarizerContextWindow?: number
  /** Safe input limit of the final summarizer request. */
  summarizerSafeInputLimit?: number
} & (
  | {
    /** Complete provider output before the text-only summary projection. */
    rawOutput: ContentBlock[]
    /** Identifies exactly one call through this context's `ctx.llm.stream()`. */
    llmStreamCall: true
  }
  | {
    /** Complete final output when the backend used more than one local stream call. */
    rawOutput?: ContentBlock[]
    /** Complete outputs for every local stream call, in dispatch order. */
    llmStreamCalls: LlmStreamCallRecord[]
    /** Multiple local calls are identified by `llmStreamCalls`, not this marker. */
    llmStreamCall?: never
  }
  | {
    /** Optional complete output from an unmarked template, remote, or other summarizer. */
    rawOutput?: ContentBlock[]
    /** An unmarked result does not identify a call through this context's LLM seam. */
    llmStreamCall?: never
    /** An unmarked result does not identify local stream calls. */
    llmStreamCalls?: never
  }
)

/**
 * Run the default cache-reusing `ctx.llm.stream()` summarization call: replay
 * the conversation prefix, then append the compaction instruction as the final
 * user message so the provider's warm prefix cache is reused.
 * @param ctx - context providing the LLM service.
 * @param config - resolved backend configuration.
 * @param input - replayed conversation prefix (system, tools, and leading messages) to condense.
 * @param agent - supplies routed-model history, fallback model, and session id.
 * @param signal - optional cancellation forwarded to the adapter.
 * @param options - optional target and budget metadata for this call.
 * @returns safe text-only summary blocks and the exact call envelope and output.
 */
export async function summarizeWithLlm(
  ctx: Context,
  config: SummaryConfig,
  input: SummarizationInput,
  agent: Agent,
  signal?: AbortSignal,
  options?: SummaryCallOptions,
): Promise<SummaryResult> {
  const latest = agent.session.requestHeader()?.config
  const configured = config.summarizationProvider.length === 0
    ? undefined
    : { provider: config.summarizationProvider, model: config.summarizationModel }
  const agentTarget = agent.options.provider !== undefined
    && agent.options.provider.length > 0
    && agent.options.model !== undefined
    && agent.options.model.length > 0
    ? { provider: agent.options.provider, model: agent.options.model }
    : undefined
  const target = configured ?? options?.target ?? latest ?? agentTarget
  if (target === undefined) {
    throw new CompactionFailure(
      'SUMMARIZER_CONTEXT_UNAVAILABLE',
      'no provider/model available for summarization: set both BasicCompactionConfig summarization fields, route one request, or set both AgentOptions fields',
    )
  }

  const modelInfo = await resolveSummarizerModel(ctx, target, signal)
  const instruction = compactionInstructionMessage()
  const budget = buildSummaryBudget(config, target, modelInfo, input, instruction)
  if (budget.fits) {
    return summarizeOneShot(ctx, config, input, agent, signal, target)
  }
  if (!config.hierarchicalCompaction) throw inputTooLarge(budget)
  return summarizeHierarchically(ctx, config, input, agent, signal, target, budget)
}

/** Build the fixed instruction as a message so the planner and request share one price. */
function compactionInstructionMessage(): Message {
  return createUserMessage({
    content: [{ type: 'text', text: COMPACTION_INSTRUCTION }],
    source: { kind: 'plugin', plugin: 'dsh-compaction-basic' },
  })
}

/** Resolve the exact summarizer route and fail closed when its capacity is unknown. */
async function resolveSummarizerModel(
  ctx: Context,
  target: Pick<LlmCallConfig, 'provider' | 'model'>,
  signal?: AbortSignal,
): Promise<LlmResolvedModelInfo> {
  let info: LlmResolvedModelInfo
  try {
    info = await ctx.llm.resolveModelInfo(target.provider, target.model, signal)
  } catch (error: unknown) {
    if (error instanceof CompactionFailure) throw error
    throw new CompactionFailure(
      'SUMMARIZER_CONTEXT_UNAVAILABLE',
      `cannot resolve summarizer capacity for ${target.provider}/${target.model}`,
      { provider: target.provider, model: target.model },
      { cause: error },
    )
  }
  if (info.context === undefined) {
    throw new CompactionFailure(
      'SUMMARIZER_CONTEXT_UNAVAILABLE',
      `summarizer ${target.provider}/${target.model} does not advertise context capacity`,
      { provider: target.provider, model: target.model },
    )
  }
  return info
}

/** Price the exact envelope that `summarizeOneShot` will send. */
function buildSummaryBudget(
  config: SummaryConfig,
  target: Pick<LlmCallConfig, 'provider' | 'model'>,
  info: LlmResolvedModelInfo,
  input: SummarizationInput,
  instruction: Message,
) {
  const contextWindow = info.context?.contextWindow
  /* v8 ignore next -- resolveSummarizerModel rejects absent context. */
  if (contextWindow === undefined) throw new Error('summarizer context was not resolved')
  return summarizationRequestBudget({
    target,
    contextWindow,
    ...input.system === undefined ? {} : { system: input.system },
    ...input.tools === undefined ? {} : { tools: input.tools },
    messages: input.messages,
    instruction,
    reservedOutputTokens: Math.max(config.maxTokens, config.reservedOutputTokens),
    providerOverheadTokens: config.providerOverheadTokens,
    safetyMarginTokens: config.safetyMarginTokens,
  })
}

/** Run one checked summarizer call. Every hierarchy call enters through this function. */
async function summarizeOneShot(
  ctx: Context,
  config: SummaryConfig,
  input: SummarizationInput,
  agent: Agent,
  signal: AbortSignal | undefined,
  target: Pick<LlmCallConfig, 'provider' | 'model'>,
): Promise<SummaryResult> {
  signal?.throwIfAborted()
  const modelInfo = await resolveSummarizerModel(ctx, target, signal)
  const instruction = compactionInstructionMessage()
  const budget = buildSummaryBudget(config, target, modelInfo, input, instruction)
  if (!budget.fits) throw inputTooLarge(budget)

  const assembler = new BlockAssembler()
  const options: GenerateOptions = {
    provider: target.provider,
    model: target.model,
    messages: [...input.messages, instruction],
    ...input.system === undefined ? {} : { system: input.system },
    ...input.tools === undefined ? {} : { tools: [...input.tools] },
    maxTokens: config.maxTokens,
    sessionId: agent.session.id,
    purpose: 'compaction',
    ...signal === undefined ? {} : { signal },
  }
  for await (const chunk of ctx.llm.stream(options)) {
    signal?.throwIfAborted()
    assembler.push(chunk)
  }
  const error = finishError(assembler.finish)
  if (error !== undefined) throw error

  const rawOutput = assembler.blocks()
  const summary = summaryText(rawOutput)
  if (!summary.some(block => block.text.trim().length > 0)) {
    throw new Error('summarization produced no text summary content')
  }
  return {
    summary,
    rawOutput,
    llmStreamCall: true,
    provider: options.provider,
    model: options.model,
    maxTokens: config.maxTokens,
    strategy: 'one-shot',
    summaryCallCount: 1,
    summaryInputTokens: budget.totalEstimatedInputTokens,
    summaryOutputTokens: estimateSummaryOutput(summary),
    summarizerContextWindow: budget.contextWindow,
    summarizerSafeInputLimit: budget.safeInputLimit,
    ...(assembler.usage === undefined ? {} : { usage: assembler.usage }),
  }
}

/** Reduce an oversized region through bounded, balanced chunks and merge levels. */
async function summarizeHierarchically(
  ctx: Context,
  config: SummaryConfig,
  input: SummarizationInput,
  agent: Agent,
  signal: AbortSignal | undefined,
  target: Pick<LlmCallConfig, 'provider' | 'model'>,
  fullBudget: ContextBudget,
): Promise<SummaryResult> {
  if (input.messages.some(messageHasImage)) {
    // The fixed estimator prices image references conservatively, but provider
    // image tokenization remains route-owned. Hierarchy never guesses by slicing
    // an image-bearing message; a one-shot route that fits may still proceed.
    throw new CompactionFailure(
      'MULTIMODAL_COMPACTION_UNSUPPORTED',
      'hierarchical compaction cannot partition an image-bearing message safely',
      { provider: target.provider, model: target.model },
    )
  }
  const available = availableMessageTokens(fullBudget)
  if (available <= 0) throw inputTooLarge(fullBudget)
  const chunkCapacity = Math.max(
    1,
    Math.min(
      available,
      Math.max(config.minChunkTokens, Math.floor(available * config.hierarchicalChunkRatio)),
    ),
  )
  let level = partitionMessages(input.messages, chunkCapacity, Number.MAX_SAFE_INTEGER, true)
  if (level.length < 2) throw inputTooLarge(fullBudget)

  let calls = 0
  const sourceChunkCount = level.length
  const summaries: Message[][] = []
  const streamCalls: LlmStreamCallRecord[] = []
  for (const chunk of level) {
    signal?.throwIfAborted()
    const result = await summarizeOneShot(
      ctx,
      config,
      { ...input, messages: chunk },
      agent,
      signal,
      target,
    )
    calls += result.summaryCallCount ?? 1
    if (result.llmStreamCall !== true) {
      throw new CompactionFailure(
        'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
        'hierarchical compaction requires each source chunk to use one local stream call',
      )
    }
    streamCalls.push({
      rawOutput: result.rawOutput,
      ...result.usage === undefined ? {} : { usage: result.usage },
    })
    const sourceTokens = sumMessageTokens(chunk)
    const summaryMessage = intermediateSummaryMessage(result.summary)
    const summaryTokens = sumMessageTokens([summaryMessage])
    if (summaryTokens >= sourceTokens) throw hierarchyDidNotConverge(sourceTokens, summaryTokens, 1)
    summaries.push([summaryMessage])
  }

  level = summaries
  let depth = 1
  let final: SummaryResult | undefined
  while (level.length > 1) {
    if (depth >= config.maxHierarchyDepth) {
      throw new CompactionFailure(
        'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
        `hierarchical compaction exceeded maxHierarchyDepth ${config.maxHierarchyDepth}`,
        { depth, chunks: level.length },
      )
    }
    const groups = partitionMessages(level.flat(), chunkCapacity, config.maxHierarchyFanIn, false)
    const next: Message[][] = []
    for (const group of groups) {
      signal?.throwIfAborted()
      const result = await summarizeOneShot(
        ctx,
        config,
        { ...input, messages: group },
        agent,
        signal,
        target,
      )
      calls += result.summaryCallCount ?? 1
      if (result.llmStreamCall !== true) {
        throw new CompactionFailure(
          'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
          'hierarchical compaction requires each merge to use one local stream call',
        )
      }
      streamCalls.push({
        rawOutput: result.rawOutput,
        ...result.usage === undefined ? {} : { usage: result.usage },
      })
      const sourceTokens = sumMessageTokens(group)
      const summaryMessage = intermediateSummaryMessage(result.summary)
      const summaryTokens = sumMessageTokens([summaryMessage])
      if (summaryTokens >= sourceTokens) {
        throw hierarchyDidNotConverge(sourceTokens, summaryTokens, depth + 1)
      }
      next.push([summaryMessage])
      final = result
    }
    level = next
    depth += 1
  }

  /* v8 ignore next -- partitioning produces at least two source chunks and converges to one. */
  if (final === undefined) throw new CompactionFailure(
    'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
    'hierarchical compaction produced no final merge result',
  )
  // A hierarchy is multiple calls, so the one-shot provenance marker must not
  // claim that the durable result came from exactly one stream call.
  if (final.llmStreamCall !== true) {
    throw new CompactionFailure(
      'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
      'hierarchical compaction lost the final local stream-call marker',
    )
  }
  const { llmStreamCall: _oneShotCall, ...withoutOneShotMarker } = final
  return {
    ...withoutOneShotMarker,
    strategy: 'hierarchical',
    hierarchyDepth: depth,
    hierarchyChunkCount: sourceChunkCount,
    summaryCallCount: calls,
    llmStreamCalls: streamCalls,
  }
}

/** Partition messages at maximal budget-fitting balanced boundaries. */
function partitionMessages(
  messages: readonly Message[],
  capacity: number,
  maxCount: number,
  requireToolBalance: boolean,
): Message[][] {
  if (capacity <= 0) throw new CompactionFailure(
    'SUMMARIZER_INPUT_TOO_LARGE',
    'summarizer envelope leaves no capacity for a message',
    { capacity },
  )
  const chunks: Message[][] = []
  let start = 0
  while (start < messages.length) {
    let tokens = 0
    let balance = 0
    let lastBalanced = -1
    for (let index = start; index < messages.length; index += 1) {
      const message = messages[index]
      /* v8 ignore next -- arrays are created from the known message list. */
      if (message === undefined) throw new Error('hierarchical partition lost a message')
      const nextTokens = tokens + messageTokenCount(message)
      const nextBalance = balance + toolBalanceDelta(message)
      if (nextBalance < 0) throw new CompactionFailure(
        'NO_SAFE_COMPACTION_BOUNDARY',
        'hierarchical input contains an unmatched tool result',
        { index },
      )
      if (nextTokens > capacity && lastBalanced < start) {
        throw new CompactionFailure(
          'SUMMARIZER_INPUT_TOO_LARGE',
          'one indivisible message exceeds the safe summarizer input budget',
          { messageTokens: nextTokens, capacity },
        )
      }
      if (nextTokens > capacity) break
      tokens = nextTokens
      balance = nextBalance
      if (!requireToolBalance || balance === 0) lastBalanced = index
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
    if (sumMessageTokens(chunk) > capacity) {
      throw new CompactionFailure(
        'SUMMARIZER_INPUT_TOO_LARGE',
        'a balanced chunk exceeds the safe summarizer input budget',
        { chunkTokens: sumMessageTokens(chunk), capacity },
      )
    }
    chunks.push(chunk)
    start = lastBalanced + 1
  }
  return chunks
}

/** Estimate one message without rescanning a chunk more than the planner needs. */
function messageTokenCount(message: Message): number {
  return sumMessageTokens([message])
}

/** Track open tool calls so a source chunk cannot end between call and result. */
function toolBalanceDelta(message: Message): number {
  let delta = 0
  for (const block of message.content) {
    if (block.type === 'tool-call') delta += 1
    if (block.type === 'tool-result') delta -= 1
  }
  return delta
}

/** Keep intermediate summaries as ordinary untrusted conversation text. */
function intermediateSummaryMessage(summary: readonly ContentBlock[]): Message {
  return createUserMessage({
    content: [...summary],
    source: { kind: 'plugin', plugin: 'dsh-compaction-basic', form: 'recall' },
  })
}

/** Detect image-bearing messages before a hierarchy attempts to partition them. */
function messageHasImage(message: Message): boolean {
  const hasImage = (blocks: readonly ContentBlock[]): boolean => blocks.some(block => (
    block.type === 'image'
      || (block.type === 'tool-result' && hasImage(block.content))
  ))
  return hasImage(message.content)
}

/** Estimate text output under the same fixed-density meter. */
function estimateSummaryOutput(summary: readonly ContentBlock[]): number {
  return estimateMessage(createUserMessage({
    content: [...summary],
    source: { kind: 'plugin', plugin: 'dsh-compaction-basic' },
  }))
}

/** Convert an over-budget estimate into a stable expected failure. */
function inputTooLarge(budget: {
  totalEstimatedInputTokens: number
  safeInputLimit: number
  contextWindow: number
}): CompactionFailure {
  return new CompactionFailure(
    'SUMMARIZER_INPUT_TOO_LARGE',
    `summarizer input is ${budget.totalEstimatedInputTokens} estimated tokens but its safe limit is ${budget.safeInputLimit}`,
    {
      estimatedInputTokens: budget.totalEstimatedInputTokens,
      safeInputLimit: budget.safeInputLimit,
      contextWindow: budget.contextWindow,
    },
  )
}

/** Classify a non-reducing hierarchy level without retaining model text in the error. */
function hierarchyDidNotConverge(sourceTokens: number, resultTokens: number, depth: number): CompactionFailure {
  return new CompactionFailure(
    'HIERARCHICAL_COMPACTION_DID_NOT_CONVERGE',
    `hierarchical level ${depth} did not reduce representation size`,
    { sourceTokens, resultTokens, depth },
  )
}

/**
 * Wrap raw summary blocks in the durable checkpoint framing.
 * @param summary - safe text-only model output.
 * @returns content for the synthesized replacement user message.
 */
export function frameSummary(summary: readonly ContentBlock[]): ContentBlock[] {
  return [
    { type: 'text', text: `${CHECKPOINT_PREAMBLE}\n\n${SUMMARY_OPEN_TAG}` },
    ...summary,
    { type: 'text', text: SUMMARY_CLOSE_TAG },
  ]
}

/** Map a terminal summarization finish to its fail-closed error. */
function finishError(finish: FinishReason): Error | undefined {
  switch (finish.kind) {
    case 'error':
    case 'aborted': {
      const error = new Error(finish.failure.message) as Error & { code?: string }
      error.code = finish.failure.code
      return error
    }
    case 'max-tokens': {
      const error = new Error('summarization truncated at the token cap (incomplete checkpoint)') as Error & { code?: string }
      error.code = 'MAX_TOKENS'
      return error
    }
    default:
      return undefined
  }
}

/** Reject visual output and keep only text before synthesizing a user message. */
function summaryText(
  blocks: readonly ContentBlock[],
): Array<Extract<ContentBlock, { type: 'text' }>> {
  if (contentHasImage(blocks)) {
    throw new LlmError('compaction summary cannot contain image output', 'UNSUPPORTED_CONTENT')
  }
  return blocks.filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
}
