/**
 * Basic replay-aware compaction backend.
 *
 * @module @deepseek-ai/dsh-compaction-basic
 */

import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CompactionEngine, CompactionFailure, ManualCompactionError } from '@deepseek-ai/dsh-compaction'
import type { CompactionMode, CompactionResult, CompactionTelemetry, CompactionTrigger } from '@deepseek-ai/dsh-compaction'
import type { TokenMeter } from '@deepseek-ai/dsh-token-meter'
import type { EpochHeader, Session } from '@deepseek-ai/dsh-session'
import { CONTEXT_WINDOW_EXCEEDED_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import { canonicalHeader } from '@deepseek-ai/dsh-session'
import type { LlmCallConfig, LlmResolvedModelInfo, Message, ToolSchema } from '@deepseek-ai/dsh-llm'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { CommandId } from '@deepseek-ai/dsh-commands/brand'
// Type-only: makes the optional sibling service available to `ctx.get()`.
import type {} from '@deepseek-ai/dsh-compaction-tool-result-pruner'
import {
  resolveCompactSpec,
  resolveConfig,
  resolveTargetPolicy,
  TargetPressureConfigError,
} from './config.ts'
import {
  conversationRequestBudget,
  type ContextBudget,
} from './budget.ts'
import {
  assertNoActiveCompaction,
  compactSurfaceRegion,
  selectCompactableRange,
} from './region.ts'
import { summarizeWithLlm } from './summarizer.ts'
import type { SummarizationInput, SummaryCallOptions, SummaryResult } from './summarizer.ts'
import type {
  BasicCompactionConfig,
  ModelCompactPolicyConfig,
  ResolvedConfig,
} from './types.ts'

export type {
  BasicCompactionConfig,
  CompactionPolicyConfig,
  ModelCompactPolicyConfig,
  ResolvedCompactSpec,
  ResolvedConfig,
  ResolvedRetention,
  ResolvedTargetPolicy,
} from './types.ts'
export {
  availableMessageTokens,
  conversationRequestBudget,
  createContextBudget,
  summarizationRequestBudget,
  sumMessageTokens,
} from './budget.ts'
export { planHierarchicalCompaction, planMessagePartitions } from './planner.ts'
export type {
  CompactionChunkPlan,
  HierarchicalPlanOptions,
} from './planner.ts'
export type {
  BudgetEnvelope,
  ContextBudget,
  ContextBudgetKind,
  ContextBudgetOptions,
} from './budget.ts'

/** The region transaction's view of this service's dynamically dispatched summarizer. */
type RegionSummarize = (
  input: SummarizationInput,
  agent: Agent,
  signal?: AbortSignal,
  options?: SummaryCallOptions & { readonly requestHeader?: EpochHeader },
) => Promise<SummaryResult>

/** Candidate request data supplied by the agent-loop preflight extension point. */
interface RequestPreflightPayload {
  readonly agent: Agent
  readonly turn: number
  readonly step: number
  readonly config: LlmCallConfig
  readonly system: string
  readonly tools: readonly ToolSchema[]
  readonly messages: readonly Message[]
  readonly adapterPrepared: boolean
  readonly context?: LlmResolvedModelInfo['context']
  readonly signal: AbortSignal
}

/** Internal context passed through the public dynamic region hook. */
interface BasicCompactionRegionOptions {
  readonly mode?: CompactionMode
  readonly trigger?: CompactionTrigger
  readonly requestHeader?: EpochHeader
  readonly summarizerTarget?: Pick<LlmCallConfig, 'provider' | 'model'>
  readonly activeTarget?: Pick<LlmCallConfig, 'provider' | 'model'>
  readonly telemetry?: CompactionTelemetry
}

/** Resolve the exact provider/model durably routed for the latest request. */
function routedTarget(
  session: Session,
): Pick<LlmCallConfig, 'provider' | 'model'> | undefined {
  const config = session.requestHeader()?.config
  if (config === undefined || config.provider.length === 0 || config.model.length === 0) {
    return undefined
  }
  return { provider: config.provider, model: config.model }
}

/** Resolve the conversation target used to select an optional policy override. */
function conversationTarget(
  agent: Agent,
): Pick<LlmCallConfig, 'provider' | 'model'> | undefined {
  const routed = routedTarget(agent.session)
  if (routed !== undefined) return routed
  if (agent.options.provider === undefined || agent.options.provider.length === 0
    || agent.options.model === undefined || agent.options.model.length === 0) return undefined
  return { provider: agent.options.provider, model: agent.options.model }
}

/** Read a provider-neutral failure code from an auxiliary compaction error. */
function errorCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  const code = (error as Error & { readonly code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

/** Build the canonical envelope that a candidate request would log. */
function candidateHeader(
  config: LlmCallConfig,
  system: string,
  tools: readonly ToolSchema[],
): EpochHeader {
  return canonicalHeader({
    config,
    ...system.length === 0 ? {} : { system },
    ...tools.length === 0 ? {} : { tools: [...tools] },
  })
}

/** Resolve a configured summarizer route, or use the active conversation route. */
function summarizerTarget(
  policy: Pick<ResolvedConfig, 'summarizationProvider' | 'summarizationModel'>,
  active: Pick<LlmCallConfig, 'provider' | 'model'>,
): Pick<LlmCallConfig, 'provider' | 'model'> {
  return policy.summarizationProvider.length === 0
    ? active
    : { provider: policy.summarizationProvider, model: policy.summarizationModel }
}

/** Price the exact candidate envelope with explicit output and drift reserves. */
function requestBudget(
  target: Pick<LlmCallConfig, 'provider' | 'model'>,
  config: LlmCallConfig,
  capacity: Pick<LlmResolvedModelInfo, 'context' | 'defaultMaxTokens'>,
  policy: Pick<ResolvedConfig, 'reservedOutputTokens' | 'providerOverheadTokens' | 'safetyMarginTokens'>,
  system: string | undefined,
  tools: readonly ToolSchema[] | undefined,
  messages: readonly Message[],
): ContextBudget {
  const contextWindow = capacity.context?.contextWindow
  /* v8 ignore next -- callers reject missing model capacity before pricing. */
  if (contextWindow === undefined) throw new Error('conversation context was not resolved')
  return conversationRequestBudget({
    target,
    contextWindow,
    ...system === undefined || system.length === 0 ? {} : { system },
    ...tools === undefined || tools.length === 0 ? {} : { tools: [...tools] },
    messages,
    reservedOutputTokens: Math.max(
      config.maxTokens ?? capacity.defaultMaxTokens ?? 0,
      policy.reservedOutputTokens,
    ),
    providerOverheadTokens: policy.providerOverheadTokens,
    safetyMarginTokens: policy.safetyMarginTokens,
  })
}

/** Build metadata that is safe to append before a compaction summary is known. */
function planningTelemetry(
  mode: CompactionMode,
  trigger: CompactionTrigger | undefined,
  active: Pick<LlmCallConfig, 'provider' | 'model'> | undefined,
  budget: ContextBudget | undefined,
  contextWindow: number | undefined,
  summaryTarget: Pick<LlmCallConfig, 'provider' | 'model'> | undefined,
  prunedTokens?: number,
): CompactionTelemetry {
  return {
    mode,
    strategy: 'one-shot',
    ...trigger === undefined ? {} : { trigger },
    ...active === undefined ? {} : {
      activeProvider: active.provider,
      activeModel: active.model,
    },
    ...summaryTarget === undefined ? {} : {
      summarizerProvider: summaryTarget.provider,
      summarizerModel: summaryTarget.model,
    },
    ...contextWindow === undefined ? {} : { activeContextWindow: contextWindow },
    ...budget === undefined ? {} : {
      estimatedRequestTokens: budget.totalEstimatedInputTokens,
      safeInputLimit: budget.safeInputLimit,
      systemTokens: budget.systemTokens,
      toolSchemaTokens: budget.toolSchemaTokens,
      selectedHistoryTokens: budget.messageTokens,
    },
    ...prunedTokens === undefined ? {} : { prunedTokens },
    retryNumber: 0,
  }
}

const thresholdRatioSchema = z.number()
const retainRatioSchema = z.number()
const retainTokensSchema = z.number().step(1).min(0)
const summarizationProviderSchema = z.string()
const summarizationModelSchema = z.string()
const maxTokensSchema = z.number().step(1).min(1)
const compactionRetriesSchema = z.number().step(1).min(0)
const maxOverflowRetriesSchema = z.number().step(1).min(0)
const safetyMarginTokensSchema = z.number().step(1).min(0)
const reservedOutputTokensSchema = z.number().step(1).min(0)
const providerOverheadTokensSchema = z.number().step(1).min(0)
const hierarchicalCompactionSchema = z.boolean()
const hierarchicalChunkRatioSchema = z.number()
const maxHierarchyDepthSchema = z.number().step(1).min(1)
const maxHierarchyFanInSchema = z.number().step(1).min(1)
const maxHierarchyChunksSchema = z.number().step(1).min(1)
const maxHierarchyCallsSchema = z.number().step(1).min(1)
const minChunkTokensSchema = z.number().step(1).min(1)
const emergencyPruneSchema = z.boolean()
const transitionPreflightSchema = z.boolean()

const modelPolicy: z<ModelCompactPolicyConfig> = z.object({
  provider: z.string().required(),
  model: z.string().required(),
  thresholdRatio: thresholdRatioSchema,
  retainRatio: retainRatioSchema,
  retainTokens: retainTokensSchema,
  summarizationProvider: summarizationProviderSchema,
  summarizationModel: summarizationModelSchema,
  maxTokens: maxTokensSchema,
  compactionRetries: compactionRetriesSchema,
  maxOverflowRetries: maxOverflowRetriesSchema,
  safetyMarginTokens: safetyMarginTokensSchema,
  reservedOutputTokens: reservedOutputTokensSchema,
  providerOverheadTokens: providerOverheadTokensSchema,
  hierarchicalCompaction: hierarchicalCompactionSchema,
  hierarchicalChunkRatio: hierarchicalChunkRatioSchema,
  maxHierarchyDepth: maxHierarchyDepthSchema,
  maxHierarchyFanIn: maxHierarchyFanInSchema,
  maxHierarchyChunks: maxHierarchyChunksSchema,
  maxHierarchyCalls: maxHierarchyCallsSchema,
  minChunkTokens: minChunkTokensSchema,
  emergencyPrune: emergencyPruneSchema,
  transitionPreflight: transitionPreflightSchema,
})

/**
 * Dependency-light compaction backend using `ctx.tokenMeter` for pressure,
 * retention, cited source events, and summary-convergence pricing.
 *
 * `summarize()` is the sole subclass customization hook; the replay and durable
 * mutation strategy stays fixed so every pricing decision uses the singleton
 * token meter.
 */
export class BasicCompactionEngine extends CompactionEngine {
  static inject = ['llm', 'tokenMeter', 'sessions']

  static Config: z<BasicCompactionConfig> = z.object({
    thresholdRatio: thresholdRatioSchema,
    retainRatio: retainRatioSchema,
    retainTokens: retainTokensSchema,
    summarizationProvider: summarizationProviderSchema,
    summarizationModel: summarizationModelSchema,
    maxTokens: maxTokensSchema,
    compactionRetries: compactionRetriesSchema,
    maxOverflowRetries: maxOverflowRetriesSchema,
    safetyMarginTokens: safetyMarginTokensSchema,
    reservedOutputTokens: reservedOutputTokensSchema,
    providerOverheadTokens: providerOverheadTokensSchema,
    hierarchicalCompaction: hierarchicalCompactionSchema,
    hierarchicalChunkRatio: hierarchicalChunkRatioSchema,
    maxHierarchyDepth: maxHierarchyDepthSchema,
    maxHierarchyFanIn: maxHierarchyFanInSchema,
    maxHierarchyChunks: maxHierarchyChunksSchema,
    maxHierarchyCalls: maxHierarchyCallsSchema,
    minChunkTokens: minChunkTokensSchema,
    emergencyPrune: emergencyPruneSchema,
    transitionPreflight: transitionPreflightSchema,
    modelPolicies: z.array(modelPolicy),
    auto: z.boolean(),
  })

  /** Resolved and validated compaction configuration. */
  readonly config: ResolvedConfig

  private readonly warnedPressureConfigTargets = new Set<string>()
  private readonly overflowRetries = new WeakMap<Agent, number>()
  private readonly overflowAgents = new WeakMap<Session, Agent>()

  constructor(ctx: Context, config: BasicCompactionConfig = {}) {
    super(ctx)
    this.config = resolveConfig(config)
    if (this.config.auto) this._registerAutomaticCompaction()
  }

  /**
   * Register automatic between-step pressure and model-request overflow
   * recovery. `compactIfNeeded` stays dynamically dispatched so subclass
   * overrides are honored at event time.
   */
  private _registerAutomaticCompaction(): void {
    const { ctx } = this
    const logResult = (result: CompactionResult, trigger: string): void => {
      ctx.logger.info(
        `compaction (${trigger}): shadowed ${result.shadowedSeqs.length} surface nodes `
        + `(seqs ${result.shadowedRange.start}-${result.shadowedRange.end}, `
        + `~${result.shadowedTokenCount} tokens)`,
      )
    }

    ctx.on('agent/pre-step', async (
      { agent, signal },
      next,
    ): Promise<PreStepDecision> => {
      if (!signal.aborted) {
        try {
          const result = await this.compactIfNeeded(agent, 'pressure', signal)
          if (result !== null) logResult(result, 'step pressure')
        } catch (error: unknown) {
          if (error instanceof TargetPressureConfigError) {
            if (this.warnedPressureConfigTargets.has(error.targetKey)) return next()
            this.warnedPressureConfigTargets.add(error.targetKey)
          }
          const message = error instanceof Error ? error.message : String(error)
          if (error instanceof CompactionFailure) {
            ctx.logger.warn(`step compaction failed: ${message}; stopping before an unsafe request`)
            throw new LlmError(message, CONTEXT_WINDOW_EXCEEDED_CODE, { cause: error })
          }
          if (errorCode(error) === CONTEXT_WINDOW_EXCEEDED_CODE) {
            ctx.logger.warn(
              `step compaction failed: ${message}; stopping before an over-context request`,
            )
            if (error instanceof LlmError) throw error
            throw new LlmError(message, CONTEXT_WINDOW_EXCEEDED_CODE, { cause: error })
          }
          ctx.logger.warn(`step compaction failed: ${message}; continuing the turn`)
        }
      }
      return next()
    })

    ctx.on('agent/request-preflight', async (payload) => {
      await this._preflightRequest(payload)
    })

    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'idle') this.overflowRetries.delete(agent)
    })

    // A successful response starts a fresh overflow-recovery sequence even
    // when tool calls continue the same turn into another request.
    ctx.on('session/event', (session, event) => {
      if (event.type !== 'assistant/message') return
      const agent = this.overflowAgents.get(session)
      if (agent !== undefined) this.overflowRetries.delete(agent)
    })

    ctx.on('agent/request-error', async (
      { agent, failure, signal },
      next,
    ) => {
      if (failure.code !== CONTEXT_WINDOW_EXCEEDED_CODE || signalAborted(signal)) return next()
      this.overflowAgents.set(agent.session, agent)
      const target = routedTarget(agent.session)
      if (target === undefined) return next()
      const policy = resolveTargetPolicy(this.config, target)
      const retries = this.overflowRetries.get(agent) ?? 0
      if (retries >= policy.maxOverflowRetries) return next()

      const generation = agent.session.surface.replaceGeneration
      let result: CompactionResult | null
      try {
        result = await this.compactIfNeeded(agent, 'context-overflow', signal)
      } catch (recoveryError: unknown) {
        const message = recoveryError instanceof Error ? recoveryError.message : String(recoveryError)
        // A model-free prune can land before later summary work fails. That
        // durable reduction is sufficient retry proof; do not discard it just
        // because the optional second phase threw. Cancellation still wins.
        if (!signalAborted(signal) && agent.session.surface.replaceGeneration > generation) {
          ctx.logger.warn(
            `context-overflow compaction failed after durable surface progress: ${message}; `
            + 'retrying from the replacement surface',
          )
          this.overflowRetries.set(agent, retries + 1)
          return { kind: 'retry' }
        }
        ctx.logger.warn(
          `context-overflow compaction failed: ${message}; ${signalAborted(signal)
            ? 'cancellation prevents retry'
            : 'preserving the original request error'}`,
        )
        return next()
      }
      if (signalAborted(signal)
        || agent.session.surface.replaceGeneration <= generation) return next()
      if (result !== null) logResult(result, 'context overflow recovery')
      this.overflowRetries.set(agent, retries + 1)
      return { kind: 'retry' }
    })
  }

  /**
   * Admit one candidate request only after its exact target and complete
   * model-visible envelope fit the capacity bound to the prepared adapter call.
   * Middleware-owned routes without an adapter remain responsible for their own
   * admission.
   */
  private async _preflightRequest(payload: RequestPreflightPayload): Promise<void> {
    const target = { provider: payload.config.provider, model: payload.config.model }
    assertNoActiveCompaction(payload.agent.session, 'request preflight')
    const policy = resolveTargetPolicy(this.config, target)
    if (!policy.transitionPreflight) return
    // Middleware may own an unregistered route; it remains responsible for
    // admission because no adapter-bound capacity exists here.
    if (!payload.adapterPrepared) return
    const capacity: Pick<LlmResolvedModelInfo, 'context' | 'defaultMaxTokens'> = {
      ...payload.context === undefined ? {} : { context: payload.context },
      ...payload.config.maxTokens === undefined ? {} : { defaultMaxTokens: payload.config.maxTokens },
    }
    const contextWindow = capacity.context?.contextWindow
    if (contextWindow === undefined) {
      throw new CompactionFailure(
        'MODEL_TRANSITION_PREFLIGHT_FAILED',
        `conversation model ${target.provider}/${target.model} does not advertise context capacity`,
        { provider: target.provider, model: target.model },
      )
    }

    const header = candidateHeader(payload.config, payload.system, payload.tools)
    assertNoActiveCompaction(payload.agent.session, 'request preflight')
    const activeMessages = payload.messages
    let budget = requestBudget(
      target,
      payload.config,
      capacity,
      policy,
      header.system,
      header.tools,
      activeMessages,
    )
    if (budget.fits) return

    let prunedTokens = 0
    const prune = this.ctx.get('toolResultPruner')
    if (policy.emergencyPrune && prune !== undefined) {
      const pruneGeneration = payload.agent.session.surface.replaceGeneration
      const pruneResult = prune.pruneSession(payload.agent.session, {
        maxTokens: Math.max(1, Math.min(policy.minChunkTokens, budget.safeInputLimit)),
        signal: payload.signal,
      })
      prunedTokens = Math.ceil(pruneResult.charsRemoved / 4)
      const messages = payload.agent.session.surface.replaceGeneration === pruneGeneration
        ? activeMessages
        : payload.agent.session.deriveMessages()
      budget = requestBudget(
        target,
        payload.config,
        capacity,
        policy,
        header.system,
        header.tools,
        messages,
      )
      if (budget.fits) return
    }

    assertNoActiveCompaction(payload.agent.session, 'request preflight')
    const summaryRoute = summarizerTarget(policy, target)
    for (let attempt = 0; attempt <= policy.compactionRetries; attempt += 1) {
      const measurement = this.ctx.tokenMeter.measure(payload.agent.session, header)
      const range = selectCompactableRange(payload.agent.session, measurement, 0)
      if (range === null) {
        throw new CompactionFailure(
          'NO_SAFE_COMPACTION_BOUNDARY',
          'request preflight found no balanced history range that can be compacted',
          { provider: target.provider, model: target.model },
        )
      }
      const generation = payload.agent.session.surface.replaceGeneration
      const telemetry = planningTelemetry(
        'transition-preflight',
        'pressure',
        target,
        budget,
        contextWindow,
        summaryRoute,
        prunedTokens,
      )
      await compactSurfaceRegion(
        this.regionDependencies(),
        payload.agent.session,
        range.start,
        range.end,
        payload.agent,
        {
          owner: 'current-turn',
          stability: 'whole-surface',
          requestHeader: header,
          summarizerTarget: summaryRoute,
          telemetry: { ...telemetry, retryNumber: attempt },
        },
        payload.signal,
      )
      if (payload.agent.session.surface.replaceGeneration <= generation) {
        throw new CompactionFailure(
          'CONVERSATION_STILL_OVER_BUDGET',
          'request preflight compaction completed without durable surface progress',
          { provider: target.provider, model: target.model, attempt },
        )
      }
      budget = requestBudget(
        target,
        payload.config,
        capacity,
        policy,
        header.system,
        header.tools,
        payload.agent.session.deriveMessages(),
      )
      if (budget.fits) return
    }

    throw new CompactionFailure(
      'CONVERSATION_STILL_OVER_BUDGET',
      `conversation request remains over its safe input limit (${budget.totalEstimatedInputTokens} estimated tokens >= ${budget.safeInputLimit})`,
      {
        provider: target.provider,
        model: target.model,
        estimatedRequestTokens: budget.totalEstimatedInputTokens,
        safeInputLimit: budget.safeInputLimit,
      },
    )
  }

  /**
   * Summarize the replayed conversation region through a direct one-shot
   * `ctx.llm.stream()` call whose prefix reuses the conversation's own system
   * prompt, tools, and messages so the provider's KV cache is not invalidated.
   * Override this sole hook for a template or remote summarizer.
   * @param input - replayed conversation prefix (system, tools, and leading messages) to condense.
   * @param agent - supplies routed-model history, fallback model, and session id.
   * @param signal - optional cancellation forwarded to the adapter.
   * @returns safe text summary blocks and the exact auxiliary call envelope and output.
   */
  protected async summarize(
    input: SummarizationInput,
    agent: Agent,
    signal?: AbortSignal,
    options?: SummaryCallOptions & { readonly requestHeader?: EpochHeader },
  ): Promise<SummaryResult> {
    const target = options?.target ?? conversationTarget(agent)
    const config = target === undefined
      ? this.config
      : resolveTargetPolicy(this.config, target)
    return summarizeWithLlm(this.ctx, config, input, agent, signal, options)
  }

  /**
   * Compact for replayed step-boundary pressure or one provider-confirmed context
   * overflow. Both triggers price the latest durable routed request envelope;
   * overflow bypasses the normal threshold and retained-tail policy so it can
   * force one useful balanced reduction.
   * @param agent - agent whose latest durable routed request is measured.
   * @param trigger - normal step-boundary pressure or context-overflow recovery.
   * @param signal - live turn cancellation signal forwarded to summarization.
   * @returns the latest summary compaction result, or `null` when no summary ran.
   */
  override async compactIfNeeded(
    agent: Agent,
    trigger: CompactionTrigger,
    signal: AbortSignal,
  ): Promise<CompactionResult | null> {
    const target = routedTarget(agent.session)
    if (target === undefined) return null
    assertNoActiveCompaction(agent.session, 'automatic pressure compaction')
    const policy = resolveTargetPolicy(this.config, target)
    const meter = this.ctx.tokenMeter
    const prune = this.ctx.get('toolResultPruner')

    if (trigger === 'context-overflow') {
      assertNoActiveCompaction(agent.session, 'context-overflow compaction')
      let prunedTokens = 0
      if (policy.emergencyPrune && prune !== undefined) {
        const pruneResult = prune.pruneSession(agent.session, {
          maxTokens: Math.max(1, policy.minChunkTokens),
          signal,
        })
        prunedTokens = Math.ceil(pruneResult.charsRemoved / 4)
      }
      signal.throwIfAborted()
      if (prunedTokens > 0
        && await this.requestFitsAfterOverflowPrune(agent.session, target, policy, signal)) return null
      const measurement = meter.measure(agent.session)
      const range = selectCompactableRange(agent.session, measurement, 0)
      if (range === null) return null
      const summaryRoute = summarizerTarget(policy, target)
      const requestHeader = agent.session.requestHeader()
      return this.compactRegion(range.start, range.end, agent, signal, {
        mode: 'overflow-recovery',
        trigger,
        ...requestHeader === undefined ? {} : { requestHeader },
        summarizerTarget: summaryRoute,
        activeTarget: target,
        telemetry: planningTelemetry(
          'overflow-recovery',
          trigger,
          target,
          undefined,
          undefined,
          summaryRoute,
          prunedTokens,
        ),
      })
    }

    const info = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal)
    assertNoActiveCompaction(agent.session, 'automatic pressure compaction')
    const context = info.context
    const targetKey = `${target.provider}/${target.model}`
    if (context === undefined) {
      throw new TargetPressureConfigError(
        targetKey,
        `compaction-basic: no context capacity for ${targetKey}; `
        + 'configure contextWindow on that adapter model',
      )
    }
    const spec = resolveCompactSpec(policy, context.contextWindow)
    const header = agent.session.requestHeader()
    if (header === undefined) {
      throw new Error(`compaction-basic: routed target ${target.provider}/${target.model} has no request header`)
    }
    let messages = agent.session.deriveMessages()
    let budget = requestBudget(
      target,
      header.config,
      info,
      policy,
      header.system,
      header.tools,
      messages,
    )
    const aboveThreshold = budget.totalEstimatedInputTokens >= spec.thresholdTokens
    if (budget.fits && !aboveThreshold) return null

    let prunedTokens = 0
    if (policy.emergencyPrune && prune !== undefined) {
      const pruneResult = prune.pruneSession(agent.session, {
        maxTokens: Math.max(1, Math.min(policy.minChunkTokens, budget.safeInputLimit)),
        signal,
      })
      prunedTokens = Math.ceil(pruneResult.charsRemoved / 4)
      messages = agent.session.deriveMessages()
      budget = requestBudget(
        target,
        header.config,
        info,
        policy,
        header.system,
        header.tools,
        messages,
      )
    }
    if (budget.fits && budget.totalEstimatedInputTokens < spec.thresholdTokens) return null

    const summaryRoute = summarizerTarget(policy, target)
    let result: CompactionResult | null = null
    for (let attempt = 0; attempt <= spec.compactionRetries; attempt += 1) {
      const measurement = meter.measure(agent.session, header)
      const range = selectCompactableRange(
        agent.session,
        measurement,
        result === null ? spec.retainTokens : 0,
      )
      if (range === null) {
        // A completed pass is still useful even when the remaining surface is
        // an indivisible tail. Request preflight performs the final admission
        // check and reports a structured failure if that tail still cannot fit.
        return result
      }
      const generation = agent.session.surface.replaceGeneration
      result = await this.compactRegion(range.start, range.end, agent, signal, {
        mode: 'proactive',
        trigger,
        requestHeader: header,
        summarizerTarget: summaryRoute,
        activeTarget: target,
        telemetry: {
          ...planningTelemetry(
            'proactive',
            trigger,
            target,
            budget,
            context.contextWindow,
            summaryRoute,
            prunedTokens,
          ),
          retryNumber: attempt,
        },
      })
      if (agent.session.surface.replaceGeneration <= generation) {
        throw new CompactionFailure(
          'CONVERSATION_STILL_OVER_BUDGET',
          'pressure compaction completed without durable surface progress',
          { provider: target.provider, model: target.model, attempt },
        )
      }
      messages = agent.session.deriveMessages()
      budget = requestBudget(
        target,
        header.config,
        info,
        policy,
        header.system,
        header.tools,
        messages,
      )
      if (budget.fits && budget.totalEstimatedInputTokens < spec.thresholdTokens) return result
    }

    throw new CompactionFailure(
      'CONVERSATION_STILL_OVER_BUDGET',
      `compaction still above threshold after ${spec.compactionRetries + 1} compaction attempts `
      + `(${budget.totalEstimatedInputTokens} estimated tokens >= threshold ${spec.thresholdTokens})`,
      {
        provider: target.provider,
        model: target.model,
        estimatedRequestTokens: budget.totalEstimatedInputTokens,
        safeInputLimit: budget.safeInputLimit,
      },
    )
  }

  /** Check whether emergency pruning already makes the next request admissible. */
  private async requestFitsAfterOverflowPrune(
    session: Session,
    target: Pick<LlmCallConfig, 'provider' | 'model'>,
    policy: ReturnType<typeof resolveTargetPolicy>,
    signal: AbortSignal,
  ): Promise<boolean> {
    const header = session.requestHeader()
    if (header === undefined) return false
    try {
      const resolved = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal)
      signal.throwIfAborted()
      if (resolved.context === undefined) return false
      return requestBudget(
        target,
        header.config,
        resolved,
        policy,
        header.system,
        header.tools,
        session.deriveMessages(),
      ).fits
    } catch {
      if (signalAborted(signal)) signal.throwIfAborted()
      return false
    }
  }

  /**
   * Compact one inclusive positional range from the agent-owned surface using
   * the effective token meter for all retention and shrink pricing.
   * @param start - inclusive first surface-node seq.
   * @param end - inclusive last surface-node seq.
   * @param agent - owner of the target session, used by the summarizer.
   * @param signal - optional summarization cancellation signal.
   * @param options - optional target, mode, and request metadata for the transaction.
   * @returns the successful durable compaction result.
   */
  override async compactRegion(
    start: number,
    end: number,
    agent: Agent,
    signal?: AbortSignal,
    options: BasicCompactionRegionOptions = {},
  ): Promise<CompactionResult> {
    const active = options.activeTarget ?? conversationTarget(agent)
    const policy = active === undefined ? this.config : resolveTargetPolicy(this.config, active)
    const summaryRoute = options.summarizerTarget
      ?? (active === undefined ? undefined : summarizerTarget(policy, active))
    const requestHeader = options.requestHeader ?? agent.session.requestHeader()
    return compactSurfaceRegion(
      this.regionDependencies(),
      agent.session,
      start,
      end,
      agent,
      {
        owner: 'current-turn',
        stability: 'whole-surface',
        ...requestHeader === undefined
          ? {}
          : { requestHeader },
        ...summaryRoute === undefined ? {} : { summarizerTarget: summaryRoute },
        telemetry: options.telemetry ?? planningTelemetry(
          options.mode ?? 'proactive',
          options.trigger ?? 'pressure',
          active,
          undefined,
          undefined,
          summaryRoute,
        ),
      },
      signal,
    )
  }

  /**
   * Force one useful idle-session compaction below the pressure threshold, and
   * resolve only after its standalone marker pair is durably checkpointed.
   * @param agent - idle agent whose next-turn admission this call reserves.
   * @param signal - cancellation scoped to this compaction request.
   * @param sourceCommandId - initiating command identity for presentation correlation.
   * @returns the committed result, or `null` when no safe useful range exists.
   */
  override compactNow(
    agent: Agent,
    signal: AbortSignal,
    sourceCommandId?: CommandId,
  ): Promise<CompactionResult | null> {
    signal.throwIfAborted()
    try {
      return agent.runMaintenance(async (agentSignal) => {
        const operationSignal = AbortSignal.any([agentSignal, signal])
        try {
          operationSignal.throwIfAborted()
          assertNoActiveCompaction(agent.session, 'manual compaction')
          const range = selectCompactableRange(
            agent.session,
            this.ctx.tokenMeter.measure(agent.session),
            0,
          )
          if (range === null) return null
          const active = conversationTarget(agent)
          const policy = active === undefined ? this.config : resolveTargetPolicy(this.config, active)
          const summaryRoute = active === undefined ? undefined : summarizerTarget(policy, active)
          const requestHeader = agent.session.requestHeader()
          return await compactSurfaceRegion(
            this.regionDependencies(),
            agent.session,
            range.start,
            range.end,
            agent,
            {
              owner: null,
              stability: 'selected-span',
              ...requestHeader === undefined
                ? {}
                : { requestHeader },
              ...summaryRoute === undefined ? {} : { summarizerTarget: summaryRoute },
              ...sourceCommandId === undefined ? {} : { sourceCommandId },
              ...active === undefined ? {} : {
                telemetry: planningTelemetry('manual', undefined, active, undefined, undefined, summaryRoute),
              },
              flush: async () => {
                await this.ctx.sessions.flush(agent.session)
              },
            },
            operationSignal,
          )
        } catch (error: unknown) {
          if (agentSignal.aborted && operationSignal.reason === agentSignal.reason) {
            throw new ManualCompactionError(
              'cancelled',
              'manual compaction was cancelled',
              { cause: error },
            )
          }
          operationSignal.throwIfAborted()
          throw error
        }
      })
    } catch (error: unknown) {
      throw new ManualCompactionError(
        'busy',
        'manual compaction requires an idle agent with no waking queued work',
        { cause: error },
      )
    }
  }

  /** Bind the effective token meter and dynamically dispatched summarizer hook. */
  private regionDependencies(): { meter: TokenMeter; summarize: RegionSummarize } {
    return {
      meter: this.ctx.tokenMeter,
      summarize: (input, owner, abort, options) => this.summarize(input, owner, abort, options),
    }
  }
}

/** Read cancellation after an awaited recovery operation without static narrowing. */
function signalAborted(signal: AbortSignal): boolean {
  return signal.aborted
}

export default BasicCompactionEngine
