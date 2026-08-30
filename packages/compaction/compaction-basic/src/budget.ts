/**
 * Model-aware request budgets used by automatic compaction and summarization.
 * The estimator is intentionally shared with `dsh-token-meter`, while the
 * conversation and summarizer envelopes remain separate calculations.
 *
 * @module @deepseek-ai/dsh-compaction-basic/budget
 */

import type { LlmCallConfig, Message, ToolSchema } from '@deepseek-ai/dsh-llm'
import {
  estimateMessage,
  estimateSystemTokens,
  estimateToolsTokens,
} from '@deepseek-ai/dsh-token-meter'

/** The two request envelopes that have different output and input policies. */
export type ContextBudgetKind = 'conversation' | 'summarization'

/** Exact model-visible envelope priced by a context budget. */
export interface BudgetEnvelope {
  /** System prompt text, when the request carries one. */
  readonly system?: string
  /** Tool schemas, when the request carries them. */
  readonly tools?: readonly ToolSchema[]
  /** Ordered model-visible messages. */
  readonly messages: readonly Message[]
  /** Auxiliary instruction priced separately from the selected messages. */
  readonly instruction?: Message
}

/**
 * Immutable accounting for one request envelope.
 *
 * `safeInputLimit` deliberately excludes output, provider, and safety reserves;
 * callers must never compare raw input against `contextWindow` alone.
 */
export interface ContextBudget {
  /** Which request policy produced this accounting. */
  readonly kind: ContextBudgetKind
  /** Exact provider route being planned. */
  readonly target: Pick<LlmCallConfig, 'provider' | 'model'>
  /** Adapter-advertised combined request/response capacity. */
  readonly contextWindow: number
  /** Estimated system prompt tokens. */
  readonly systemTokens: number
  /** Estimated tool-schema tokens. */
  readonly toolSchemaTokens: number
  /** Estimated selected/request messages, excluding the auxiliary instruction. */
  readonly messageTokens: number
  /** Estimated auxiliary instruction tokens. */
  readonly instructionTokens: number
  /** Tokens reserved for the response. */
  readonly reservedOutputTokens: number
  /** Deployment/provider overhead not represented by the shared estimator. */
  readonly providerOverheadTokens: number
  /** Estimator drift reserve. */
  readonly safetyMarginTokens: number
  /** Sum of the input components, including the instruction when present. */
  readonly totalEstimatedInputTokens: number
  /** `contextWindow - output - provider - safety`. */
  readonly safeInputLimit: number
  /** `safeInputLimit - totalEstimatedInputTokens`; negative means over budget. */
  readonly remainingInputTokens: number
  /** Whether the complete request can be sent under this budget. */
  readonly fits: boolean
}

/** Common arguments for a budget calculation. */
export interface ContextBudgetOptions extends BudgetEnvelope {
  /** Request policy kind. */
  readonly kind: ContextBudgetKind
  /** Exact provider/model route. */
  readonly target: Pick<LlmCallConfig, 'provider' | 'model'>
  /** Adapter-advertised combined capacity. */
  readonly contextWindow: number
  /** Output reservation. */
  readonly reservedOutputTokens: number
  /** Provider-specific overhead reservation. */
  readonly providerOverheadTokens: number
  /** Safety margin for heuristic/tokenizer drift. */
  readonly safetyMarginTokens: number
}

/**
 * Price one complete request envelope with the same estimator used by the
 * replay-aware token meter.
 * @param options - envelope and explicit model-budget reserves.
 * @returns detached immutable budget facts.
 */
export function createContextBudget(options: ContextBudgetOptions): ContextBudget {
  const systemTokens = estimateSystemTokens({
    config: options.target,
    ...options.system === undefined ? {} : { system: options.system },
    ...options.tools === undefined ? {} : { tools: [...options.tools] },
  })
  const toolSchemaTokens = estimateToolsTokens({
    config: options.target,
    ...options.system === undefined ? {} : { system: options.system },
    ...options.tools === undefined ? {} : { tools: [...options.tools] },
  })
  const messageTokens = sumMessageTokens(options.messages)
  const instructionTokens = options.instruction === undefined ? 0 : estimateMessage(options.instruction)
  const totalEstimatedInputTokens = systemTokens + toolSchemaTokens + messageTokens + instructionTokens
  const safeInputLimit = options.contextWindow
    - options.reservedOutputTokens
    - options.providerOverheadTokens
    - options.safetyMarginTokens
  const remainingInputTokens = safeInputLimit - totalEstimatedInputTokens
  return Object.freeze({
    kind: options.kind,
    target: Object.freeze({ ...options.target }),
    contextWindow: options.contextWindow,
    systemTokens,
    toolSchemaTokens,
    messageTokens,
    instructionTokens,
    reservedOutputTokens: options.reservedOutputTokens,
    providerOverheadTokens: options.providerOverheadTokens,
    safetyMarginTokens: options.safetyMarginTokens,
    totalEstimatedInputTokens,
    safeInputLimit,
    remainingInputTokens,
    fits: totalEstimatedInputTokens <= safeInputLimit,
  })
}

/**
 * Build a conversation-request budget.
 * @param options - conversation envelope and model reserves.
 * @returns immutable conversation budget.
 */
export function conversationRequestBudget(
  options: Omit<ContextBudgetOptions, 'kind'>,
): ContextBudget {
  return createContextBudget({ ...options, kind: 'conversation' })
}

/**
 * Build a summarization-request budget.
 * @param options - summarizer envelope, instruction, and model reserves.
 * @returns immutable summarization budget.
 */
export function summarizationRequestBudget(
  options: Omit<ContextBudgetOptions, 'kind'>,
): ContextBudget {
  return createContextBudget({ ...options, kind: 'summarization' })
}

/**
 * Sum the fixed estimator's price for an ordered message list.
 * @param messages - messages to price without mutation.
 * @returns total heuristic message tokens.
 */
export function sumMessageTokens(messages: readonly Message[]): number {
  return messages.reduce((total, message) => total + estimateMessage(message), 0)
}

/**
 * Return the available input budget after fixed request-envelope components.
 * @param budget - complete budget to inspect.
 * @returns non-negative message capacity for callers that need a partition size.
 */
export function availableMessageTokens(budget: ContextBudget): number {
  return Math.max(0, budget.safeInputLimit - budget.systemTokens - budget.toolSchemaTokens - budget.instructionTokens)
}
