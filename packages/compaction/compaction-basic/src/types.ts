/**
 * Configuration vocabulary for the replay-aware basic compaction backend.
 *
 * @module @deepseek-ai/dsh-compaction-basic/types
 */

import type { LlmCallConfig } from '@deepseek-ai/dsh-llm'

/** Policy fields shared by the default policy and exact model overrides. */
export interface CompactionPolicyConfig {
  /** Compact at this fraction of the model's context window. Defaults to `0.8`. */
  thresholdRatio?: number
  /** Recent context retained as a fraction of the model's window. Defaults to `0.16`. */
  retainRatio?: number
  /** Absolute recent-context budget; mutually exclusive with `retainRatio`. */
  retainTokens?: number
  /** Summary provider; set together with `summarizationModel`, or inherit the conversation target. */
  summarizationProvider?: string
  /** Summary model; set together with `summarizationProvider`, or inherit the conversation target. */
  summarizationModel?: string
  /** Provider generation cap for summarization. Defaults to `8192`. */
  maxTokens?: number
  /** Extra attempts after the first compaction when pressure remains above threshold. Defaults to `1`. */
  compactionRetries?: number
  /** Maximum retries after canonical context overflow; `0` disables recovery. Defaults to `1`. */
  maxOverflowRetries?: number
  /** Tokens kept free for estimator/provider drift. Defaults to `256`. */
  safetyMarginTokens?: number
  /** Conversation output reservation used by budget planning; summarization always reserves `maxTokens` separately. */
  reservedOutputTokens?: number
  /** Deployment-specific request overhead not represented by the shared estimator. Defaults to `0`. */
  providerOverheadTokens?: number
  /** Allow budget overflow to use hierarchical summarization. Defaults to `true`. */
  hierarchicalCompaction?: boolean
  /** Fraction of the safe summarizer input budget targeted by each source chunk. Defaults to `0.75`. */
  hierarchicalChunkRatio?: number
  /** Maximum hierarchy levels before convergence is reported as a failure. Defaults to `8`. */
  maxHierarchyDepth?: number
  /** Maximum intermediate summaries merged by one hierarchy request. Defaults to `8`. */
  maxHierarchyFanIn?: number
  /** Maximum source chunks admitted to one hierarchy. Defaults to `1024`. */
  maxHierarchyChunks?: number
  /** Maximum local summarizer calls retained by one hierarchy. Defaults to `4096`. */
  maxHierarchyCalls?: number
  /** Minimum source chunk target used to avoid pathological tiny hierarchy calls. Defaults to `256`. */
  minChunkTokens?: number
  /** Run the optional model-free tool-result pass before emergency summarization. Defaults to `true`. */
  emergencyPrune?: boolean
  /** Preflight candidate requests when their effective target or budget changes. Defaults to `true`. */
  transitionPreflight?: boolean
}

/** Exact provider/model override merged over the default compaction policy. */
export interface ModelCompactPolicyConfig extends CompactionPolicyConfig {
  /** Registered provider route to match. */
  provider: string
  /** Exact routed model id to match within `provider`. */
  model: string
}

/** Basic compaction configuration with an optional exact-target policy table. */
export interface BasicCompactionConfig extends CompactionPolicyConfig {
  /** Exact provider/model overrides; duplicate targets fail plugin load. */
  modelPolicies?: ModelCompactPolicyConfig[]
  /** Enable automatic step-boundary pressure and overflow-recovery listeners. Defaults to `true`. */
  auto?: boolean
}

/** Exactly one validated retention form. */
export type ResolvedRetention =
  | { readonly retainRatio: number; readonly retainTokens?: never }
  | { readonly retainRatio?: never; readonly retainTokens: number }

/** Validated policy fields shared before and after exact-target matching. */
interface ResolvedPolicyFields {
  readonly thresholdRatio: number
  readonly summarizationProvider: string
  readonly summarizationModel: string
  readonly maxTokens: number
  readonly compactionRetries: number
  readonly maxOverflowRetries: number
  readonly safetyMarginTokens: number
  readonly reservedOutputTokens: number
  readonly providerOverheadTokens: number
  readonly hierarchicalCompaction: boolean
  readonly hierarchicalChunkRatio: number
  readonly maxHierarchyDepth: number
  readonly maxHierarchyFanIn: number
  readonly maxHierarchyChunks: number
  readonly maxHierarchyCalls: number
  readonly minChunkTokens: number
  readonly emergencyPrune: boolean
  readonly transitionPreflight: boolean
}

/** Validated immutable config whose target-specific defaults remain unresolved. */
export type ResolvedConfig = ResolvedPolicyFields & ResolvedRetention & {
  readonly modelPolicies: readonly Readonly<ModelCompactPolicyConfig>[]
  readonly auto: boolean
}

/** Fully merged policy for one routed conversation target, before capacity scaling. */
export type ResolvedTargetPolicy = ResolvedPolicyFields & ResolvedRetention & {
  readonly target: Pick<LlmCallConfig, 'provider' | 'model'>
}

/** One routed model's concrete pressure and retention budget. */
export type ResolvedCompactSpec = Omit<ResolvedTargetPolicy, 'retainRatio' | 'retainTokens'> & {
  readonly contextWindow: number
  readonly thresholdTokens: number
  readonly retainTokens: number
}
