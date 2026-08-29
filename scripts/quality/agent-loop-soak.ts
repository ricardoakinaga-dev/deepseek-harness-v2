/**
 * Keyless real-agent lifecycle soak.
 *
 * This is intentionally separate from `agent-soak.ts`: that command measures
 * synthetic JSONL persistence operations, while this command drives the real
 * AgentLoop through a deterministic in-process adapter and inspects its log.
 */

import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '../../packages/core/agent/src/index.ts'
import type { Agent, AgentHandle } from '../../packages/core/agent/src/index.ts'
import AgentLoop from '../../packages/core/agent-loop/src/index.ts'
import LlmRuntime, { createUserMessage, LlmAdapter } from '../../packages/llm/llm/src/index.ts'
import type { GenerateOptions, StreamChunk } from '../../packages/llm/llm/src/index.ts'
import SessionStore, { SessionId } from '../../packages/core/session/src/index.ts'
import type { SessionEvent } from '../../packages/core/session/src/index.ts'
import SystemPrompt from '../../packages/core/system-prompt/src/index.ts'
import ToolRuntime from '../../packages/core/tools/src/index.ts'
import type { SessionInspection } from '../../packages/session/session-persistence/src/index.ts'
import JsonlSessionPersistence from '../../packages/session/session-persistence-jsonl/src/index.ts'
import { boundedTeardown, isTeardownTimeout } from './bounded-teardown.ts'

const DEFAULT_CYCLES = 10
const DEFAULT_TURNS_PER_CYCLE = 10
const DEFAULT_MAX_RSS_GROWTH_MB = 256
const DEFAULT_MAX_EVENT_LOOP_P95_MS = 1_000
const DEFAULT_TEARDOWN_TIMEOUT_MS = 10_000
const MEMORY_SAMPLE_INTERVAL_MS = 100
/** Current machine-readable report version after adding time-series metrics. */
export const AGENT_LOOP_SOAK_SCHEMA_VERSION = 2

/* jscpd:ignore-start */
/** One process-memory observation relative to the workload start. */
export interface MemorySample {
  /** Milliseconds elapsed since the executor started sampling. */
  readonly timestampMs: number
  /** Resident set size observed at the sample time. */
  readonly rssBytes: number
  /** V8 heap used observed at the sample time. */
  readonly heapUsedBytes: number
}

/** Endpoint memory slopes derived from an ordered sample series. */
export interface MemorySlope {
  /** RSS change divided by elapsed seconds, or `null` when undefined. */
  readonly rssBytesPerSecond: number | null
  /** Heap-used change divided by elapsed seconds, or `null` when undefined. */
  readonly heapUsedBytesPerSecond: number | null
}

/**
 * Derive endpoint memory slopes from samples captured by an executor.
 * A series with fewer than two samples, invalid values, or zero elapsed time
 * has no defined slope and returns `null` for each metric.
 * @param samples - ordered process-memory observations.
 * @returns RSS and heap-used changes per elapsed second.
 */
export function deriveMemorySlopes(samples: readonly MemorySample[]): MemorySlope {
  const first = samples[0]
  const last = samples.at(-1)
  if (first === undefined || last === undefined || samples.length < 2) return unavailableMemorySlope()
  if (!samples.every(isValidMemorySample) || !isOrderedMemorySeries(samples)) return unavailableMemorySlope()
  const elapsedSeconds = (last.timestampMs - first.timestampMs) / 1_000
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return unavailableMemorySlope()
  const rssBytesPerSecond = (last.rssBytes - first.rssBytes) / elapsedSeconds
  const heapUsedBytesPerSecond = (last.heapUsedBytes - first.heapUsedBytes) / elapsedSeconds
  return {
    rssBytesPerSecond: Number.isFinite(rssBytesPerSecond) ? rssBytesPerSecond : null,
    heapUsedBytesPerSecond: Number.isFinite(heapUsedBytesPerSecond) ? heapUsedBytesPerSecond : null,
  }
}

/**
 * Return quality failures for a captured memory series and its derived slope.
 * An empty series is invalid; one sample is accepted because a slope needs an
 * interval, while `null` is the defined result for that case.
 * @param samples - process-memory observations from the workload executor.
 * @param slope - slope derived from the same observations.
 * @returns invalid-sample or invalid-slope diagnostics.
 */
export function memorySamplingFailures(samples: readonly MemorySample[], slope: MemorySlope): string[] {
  const failures: string[] = []
  if (samples.length === 0) failures.push('memory sampling produced no samples')
  let previousTimestamp: number | undefined
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]
    if (sample === undefined || !isValidMemorySample(sample)) {
      failures.push(`memory sample ${String(index)} contains an invalid value`)
      continue
    }
    if (previousTimestamp !== undefined && sample.timestampMs < previousTimestamp) {
      failures.push(`memory samples are not ordered at index ${String(index)}`)
    }
    previousTimestamp = sample.timestampMs
  }
  if (!isValidMemorySlope(slope)) failures.push('memory slope contains an invalid value')
  const first = samples[0]
  const last = samples.at(-1)
  if (
    samples.length >= 2 && first !== undefined && last !== undefined
    && isValidMemorySample(first) && isValidMemorySample(last)
    && last.timestampMs <= first.timestampMs
  ) {
    failures.push('memory sample series has no positive duration')
  } else if (
    samples.length >= 2 && first !== undefined && last !== undefined
    && isValidMemorySample(first) && isValidMemorySample(last)
    && last.timestampMs > first.timestampMs
    && (slope.rssBytesPerSecond === null || slope.heapUsedBytesPerSecond === null)
  ) {
    failures.push('memory slope is unavailable for a positive-duration sample series')
  }
  return failures
}

function isValidMemorySample(sample: MemorySample): boolean {
  return Number.isFinite(sample.timestampMs) && sample.timestampMs >= 0
    && Number.isSafeInteger(sample.rssBytes) && sample.rssBytes >= 0
    && Number.isSafeInteger(sample.heapUsedBytes) && sample.heapUsedBytes >= 0
}

function isOrderedMemorySeries(samples: readonly MemorySample[]): boolean {
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1]
    const current = samples[index]
    if (previous === undefined || current === undefined || current.timestampMs < previous.timestampMs) return false
  }
  return true
}

function isValidMemorySlope(slope: MemorySlope): boolean {
  return (slope.rssBytesPerSecond === null || Number.isFinite(slope.rssBytesPerSecond))
    && (slope.heapUsedBytesPerSecond === null || Number.isFinite(slope.heapUsedBytesPerSecond))
}

function unavailableMemorySlope(): MemorySlope {
  return { rssBytesPerSecond: null, heapUsedBytesPerSecond: null }
}

/** Captures process memory on a short timer and at workload checkpoints. */
class MemorySampler {
  private readonly samples: MemorySample[] = []
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(private readonly startedAt: number) {}

  start(): void {
    this.sample()
    this.timer = setInterval(() => { this.sample() }, MEMORY_SAMPLE_INTERVAL_MS)
  }

  stop(): void {
    if (this.timer === undefined) return
    clearInterval(this.timer)
    this.timer = undefined
  }

  sample(): void {
    const memory = process.memoryUsage()
    this.samples.push({
      timestampMs: round(performance.now() - this.startedAt),
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
    })
  }

  snapshot(): readonly MemorySample[] {
    return this.samples.slice()
  }
}
/* jscpd:ignore-end */

/** Options for the real AgentLoop lifecycle soak. */
export interface AgentLoopSoakOptions {
  /** Number of create/resume/dispose/delete lifecycles to run. */
  readonly cycles: number
  /** Follow-up turns driven in each fresh and resumed agent. */
  readonly turnsPerCycle: number
  /** Maximum permitted process RSS growth in MiB. */
  readonly maxRssGrowthMb: number
  /** Maximum permitted event-loop p95 delay in milliseconds. */
  readonly maxEventLoopP95Ms: number
  /** Maximum wait for each owned teardown operation in milliseconds. */
  readonly teardownTimeoutMs: number
  /** Optional path for a machine-readable report. */
  readonly write?: string
  /** Print JSON instead of a compact human report. */
  readonly json: boolean
}

/** Deterministic lifecycle hook used to exercise teardown settlement paths. */
export interface AgentLoopSoakHooks {
  /** Delay an owned teardown before its action begins. */
  readonly beforeTeardown?: (label: string, storageRoot: string) => Promise<void>
}

/** Machine-readable report for the real AgentLoop lifecycle soak. */
export interface AgentLoopSoakReport {
  /** Incompatible report changes increment this number. */
  readonly schemaVersion: typeof AGENT_LOOP_SOAK_SCHEMA_VERSION
  /** Exact report label distinguishing this from the synthetic persistence soak. */
  readonly measurement: 'real-agent-loop-lifecycle'
  /** Host facts needed to interpret resource observations. */
  readonly host: {
    readonly platform: NodeJS.Platform
    readonly arch: string
    readonly node: string
    readonly cpuCount: number
  }
  /** Requested and observed lifecycle workload. */
  readonly workload: {
    readonly cycles: number
    readonly turnsPerCycle: number
    readonly requestedTurns: number
    readonly observedTurns: number
    readonly completedTurns: number
    readonly modelCalls: number
    /** Total event records read across every durable inspection snapshot. */
    readonly inspectedEventRecords: number
    /** Event records in the last durable snapshot observed for each cycle. */
    readonly durableEvents: number
    readonly inspectedArtifacts: number
    readonly eventCounts: Readonly<Record<string, number>>
    readonly turnEndReasons: Readonly<Record<string, number>>
  }
  /** Counts observed at the actual lifecycle boundaries. */
  readonly operations: {
    readonly created: number
    readonly resumed: number
    readonly disposed: number
    readonly deleted: number
    readonly remaining: number
    readonly completedCycles: number
  }
  /** Wall-clock duration for mounting, driving, inspecting, and cleanup. */
  readonly durationMs: number
  /** Process-level resource observations around the complete workload. */
  readonly runtime: {
    readonly memoryBefore: NodeJS.MemoryUsage
    readonly memoryAfter: NodeJS.MemoryUsage
    readonly rssDeltaMb: number
    readonly heapUsedDeltaMb: number
    readonly eventLoopDelayP95Ms: number
    readonly activeResourcesBefore: readonly string[]
    readonly activeResourcesAfter: readonly string[]
    readonly activeResourceDelta: Readonly<Record<string, number>>
    /** Sampling interval used by the executor's periodic memory sampler. */
    readonly memorySampleIntervalMs: number
    /** Memory observations captured during the workload. */
    readonly memorySamples: readonly MemorySample[]
    /** Endpoint memory slopes in bytes per second. */
    readonly memorySlope: MemorySlope
  }
  /** Explicit operation and local quality-bar failures. */
  readonly failures: readonly string[]
}

/** Deterministic adapter used by this keyless measurement. */
export class DeterministicSoakAdapter extends LlmAdapter {
  /** Requests received from the actual AgentLoop. */
  readonly requests: GenerateOptions[] = []

  /** Stream one short successful response without contacting a provider. */
  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    await Promise.resolve()
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'ok' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** Validate the public soak options before mounting a Context. */
export function validateAgentLoopSoakOptions(options: AgentLoopSoakOptions): void {
  /* jscpd:ignore-start */
  for (const [label, value] of [
    ['cycles', options.cycles],
    ['turns-per-cycle', options.turnsPerCycle],
    ['teardown-timeout-ms', options.teardownTimeoutMs],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`--${label} must be a positive integer`)
  }
  for (const [label, value] of [
    ['max-rss-growth-mb', options.maxRssGrowthMb],
    ['max-event-loop-p95-ms', options.maxEventLoopP95Ms],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`--${label} must be a non-negative number`)
  }
  /* jscpd:ignore-end */
}

/**
 * Run the real keyless AgentLoop workload and return its report.
 * @param options - workload and quality-bar settings.
 * @param hooks - optional deterministic lifecycle instrumentation.
 * @returns the observed lifecycle report.
 */
export async function runAgentLoopSoak(
  options: AgentLoopSoakOptions,
  hooks: AgentLoopSoakHooks = {},
): Promise<AgentLoopSoakReport> {
  validateAgentLoopSoakOptions(options)
  const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-agent-loop-soak-'))
  const memoryBefore = process.memoryUsage()
  const activeResourcesBefore = process.getActiveResourcesInfo()
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  const started = performance.now()
  const memorySampler = new MemorySampler(started)
  memorySampler.start()
  const failures: string[] = []
  const eventCounts: Record<string, number> = {}
  const turnEndReasons: Record<string, number> = {}
  const adapter = new DeterministicSoakAdapter()
  const ctx = new Context()
  let created = 0
  let resumed = 0
  let disposed = 0
  let deleted = 0
  let remaining = 0
  let completedCycles = 0
  let inspectedArtifacts = 0
  let inspectedEventRecords = 0
  let durableEvents = 0
  let halted = false
  let quarantined = false
  const teardown = (label: string, action: () => Promise<void> | undefined): Promise<void> => boundedTeardown(label, async () => {
    await hooks.beforeTeardown?.(label, storageRoot)
    await action()
  }, options.teardownTimeoutMs)

  try {
    await ctx.plugin(SessionStore)
    await ctx.plugin(JsonlSessionPersistence, {
      root: storageRoot,
      compression: 'zstd',
      writeBatchMaxDelayMs: 1,
    })
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(AgentLoop, { agents: [] })
    ctx.llm.registerAdapter(['deterministic-soak'], adapter)

    for (let index = 0; index < options.cycles && !halted; index += 1) {
      const id = SessionId(`agent-loop-soak-${String(index)}`)
      let handle: AgentHandle | undefined
      let inspection: SessionInspection | undefined
      let sessionCreated = false
      let artifactDeleted = false
      let artifactCleanupBlocked = false
      try {
        const createdHandle = await ctx.agents.create({
          sessionId: id,
          agentOptions: { provider: 'deterministic-soak', model: 'keyless-test-model' },
        })
        handle = createdHandle
        sessionCreated = true
        created += 1
        memorySampler.sample()
        await driveTurns(createdHandle.agent, options.turnsPerCycle, `create cycle ${String(index)}`)
        await ctx.sessions.flush(createdHandle.agent.session)
        inspection = await inspectDurable(ctx, id, storageRoot)
        inspectedArtifacts += 1
        inspectedEventRecords += inspection.events.length
        memorySampler.sample()

        await teardown(`created agent ${id}`, () => createdHandle.dispose())
        handle = undefined
        disposed += 1

        const resumedHandle = await ctx.agents.resume({
          resumeSessionId: id,
          agentOptions: { provider: 'deterministic-soak', model: 'keyless-test-model' },
        })
        handle = resumedHandle
        resumed += 1
        memorySampler.sample()
        await driveTurns(resumedHandle.agent, options.turnsPerCycle, `resume cycle ${String(index)}`)
        await ctx.sessions.flush(resumedHandle.agent.session)
        inspection = await inspectDurable(ctx, id, storageRoot)
        inspectedArtifacts += 1
        inspectedEventRecords += inspection.events.length
        memorySampler.sample()

        await teardown(`resumed agent ${id}`, () => resumedHandle.dispose())
        handle = undefined
        disposed += 1
        if (!await ctx.sessionPersistence.delete(id)) {
          throw new Error(`durable session ${id} was not deleted`)
        }
        deleted += 1
        artifactDeleted = true
        completedCycles += 1
        memorySampler.sample()
      } catch (error: unknown) {
        if (isTeardownTimeout(error)) {
          halted = true
          quarantined = true
          artifactCleanupBlocked = true
          handle = undefined
        }
        failures.push(`cycle ${String(index)}: ${errorMessage(error)}`)
      } finally {
        if (inspection !== undefined) {
          durableEvents += inspection.events.length
          addEventCounts(eventCounts, turnEndReasons, inspection.events)
        }
        if (handle !== undefined) {
          try {
            await teardown(`failed cycle agent ${id}`, () => {
              if (handle === undefined) return
              return handle.dispose()
            })
            disposed += 1
          } catch (error: unknown) {
            if (isTeardownTimeout(error)) {
              halted = true
              quarantined = true
              artifactCleanupBlocked = true
              handle = undefined
            } else {
              artifactCleanupBlocked = true
            }
            failures.push(`cycle ${String(index)} cleanup: ${errorMessage(error)}`)
          }
        }
        if (sessionCreated && !artifactDeleted && !artifactCleanupBlocked) {
          try {
            if (await ctx.sessionPersistence.delete(id)) {
              deleted += 1
              artifactDeleted = true
            }
          } catch (error: unknown) {
            failures.push(`cycle ${String(index)} artifact cleanup: ${errorMessage(error)}`)
          }
        }
      }
    }
    if (!quarantined) {
      try {
        remaining = (await ctx.sessionPersistence.list()).length
      } catch (error: unknown) {
        failures.push(`session listing: ${errorMessage(error)}`)
      }
    } else {
      failures.push('session listing skipped because an owned teardown is still pending')
    }
  } catch (error: unknown) {
    failures.push(`mount or workload: ${errorMessage(error)}`)
  } finally {
    try {
      if (!quarantined) {
        try {
          await teardown('Context', () => ctx.fiber.dispose())
        } catch (error: unknown) {
          if (isTeardownTimeout(error)) quarantined = true
          failures.push(`Context cleanup: ${errorMessage(error)}`)
        }
      } else {
        failures.push('Context cleanup skipped because an owned teardown exceeded its deadline')
      }
      delay.disable()
      if (!quarantined) {
        try {
          await rm(storageRoot, { recursive: true, force: true })
        } catch (error: unknown) {
          failures.push(`temporary root cleanup: ${errorMessage(error)}`)
        }
      } else {
        failures.push('temporary root retained because an owned teardown is still pending')
      }
    } finally {
      memorySampler.stop()
    }
  }

  await new Promise<void>(resolve => setImmediate(resolve))
  memorySampler.sample()
  const memoryAfter = process.memoryUsage()
  const activeResourcesAfter = process.getActiveResourcesInfo()
  const memorySamples = memorySampler.snapshot()
  const memorySlope = deriveMemorySlopes(memorySamples)
  /* jscpd:ignore-start */
  const runtime = {
    memoryBefore,
    memoryAfter,
    rssDeltaMb: round((memoryAfter.rss - memoryBefore.rss) / 1024 / 1024),
    heapUsedDeltaMb: round((memoryAfter.heapUsed - memoryBefore.heapUsed) / 1024 / 1024),
    eventLoopDelayP95Ms: round(delay.percentile(95) / 1_000_000),
    activeResourcesBefore,
    activeResourcesAfter,
    activeResourceDelta: resourceDelta(activeResourcesBefore, activeResourcesAfter),
    memorySampleIntervalMs: MEMORY_SAMPLE_INTERVAL_MS,
    memorySamples,
    memorySlope,
  }
  /* jscpd:ignore-end */
  const workload = {
    cycles: options.cycles,
    turnsPerCycle: options.turnsPerCycle,
    requestedTurns: options.cycles * options.turnsPerCycle * 2,
    observedTurns: eventCounts['turn/end'] ?? 0,
    completedTurns: turnEndReasons.completed ?? 0,
    modelCalls: adapter.requests.length,
    inspectedEventRecords,
    durableEvents,
    inspectedArtifacts,
    eventCounts,
    turnEndReasons,
  }
  failures.push(...qualityFailures(options, workload, {
    created,
    resumed,
    disposed,
    deleted,
    remaining,
    completedCycles,
  }, runtime))
  /* jscpd:ignore-start */
  const report: AgentLoopSoakReport = {
    schemaVersion: AGENT_LOOP_SOAK_SCHEMA_VERSION,
    measurement: 'real-agent-loop-lifecycle',
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      cpuCount: availableParallelism(),
    },
    workload,
    operations: { created, resumed, disposed, deleted, remaining, completedCycles },
    durationMs: round(performance.now() - started),
    runtime,
    failures,
  }
  /* jscpd:ignore-end */
  if (options.write !== undefined) {
    await mkdir(resolve(options.write, '..'), { recursive: true })
    await writeFile(options.write, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8' })
  }
  return report
}

async function driveTurns(agent: Agent, turns: number, label: string): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    agent.followup(createUserMessage({
      content: [{ type: 'text', text: `${label} turn ${String(turn + 1)}` }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()
  }
}

async function inspectDurable(ctx: Context, id: SessionId, storageRoot: string): Promise<SessionInspection> {
  const inspection = await ctx.sessionPersistence.inspect(id)
  const location = ctx.sessionPersistence.locate(inspection.meta)
  if (location === undefined) throw new Error(`session ${id} has no durable location`)
  const artifact = await stat(location.path)
  if (!artifact.isFile() || artifact.size === 0) throw new Error(`session ${id} has no non-empty durable artifact`)
  if (!location.path.startsWith(storageRoot)) throw new Error(`session ${id} escaped the temporary storage root`)
  return inspection
}

function addEventCounts(
  counts: Record<string, number>,
  turnEndReasons: Record<string, number>,
  events: readonly SessionEvent[],
): void {
  for (const event of events) {
    counts[event.type] = (counts[event.type] ?? 0) + 1
    if (event.type === 'turn/end') {
      const reason = event.data.reason.kind
      turnEndReasons[reason] = (turnEndReasons[reason] ?? 0) + 1
    }
  }
}

function qualityFailures(
  options: AgentLoopSoakOptions,
  workload: AgentLoopSoakReport['workload'],
  operations: AgentLoopSoakReport['operations'],
  runtime: AgentLoopSoakReport['runtime'],
): string[] {
  const failures: string[] = []
  if (workload.completedTurns !== workload.requestedTurns) {
    failures.push(`completed ${String(workload.completedTurns)} of ${String(workload.requestedTurns)} requested turns`)
  }
  if (workload.modelCalls !== workload.requestedTurns) {
    failures.push(`adapter received ${String(workload.modelCalls)} of ${String(workload.requestedTurns)} expected model calls`)
  }
  if (workload.inspectedArtifacts !== options.cycles * 2) {
    failures.push(`inspected ${String(workload.inspectedArtifacts)} of ${String(options.cycles * 2)} expected durable snapshots`)
  }
  for (const [reason, count] of Object.entries(workload.turnEndReasons)) {
    if (reason !== 'completed' && count > 0) {
      failures.push(`${String(count)} turn(s) ended with reason ${JSON.stringify(reason)}`)
    }
  }
  if (operations.created !== options.cycles) failures.push(`created ${String(operations.created)} of ${String(options.cycles)} agents`)
  if (operations.resumed !== options.cycles) failures.push(`resumed ${String(operations.resumed)} of ${String(options.cycles)} agents`)
  if (operations.disposed !== options.cycles * 2) failures.push(`disposed ${String(operations.disposed)} of ${String(options.cycles * 2)} owned handles`)
  if (operations.deleted !== options.cycles) failures.push(`deleted ${String(operations.deleted)} of ${String(options.cycles)} durable artifacts`)
  if (operations.completedCycles !== options.cycles) failures.push(`completed ${String(operations.completedCycles)} of ${String(options.cycles)} lifecycle cycles`)
  if (operations.remaining !== 0) failures.push(`session persistence retained ${String(operations.remaining)} session(s)`)
  failures.push(...memorySamplingFailures(runtime.memorySamples, runtime.memorySlope))
  /* jscpd:ignore-start */
  if (runtime.rssDeltaMb > options.maxRssGrowthMb) {
    failures.push(`RSS grew by ${String(runtime.rssDeltaMb)} MiB; limit is ${String(options.maxRssGrowthMb)} MiB`)
  }
  if (runtime.eventLoopDelayP95Ms > options.maxEventLoopP95Ms) {
    failures.push(`event-loop p95 is ${String(runtime.eventLoopDelayP95Ms)} ms; limit is ${String(options.maxEventLoopP95Ms)} ms`)
  }
  /* jscpd:ignore-end */
  for (const [resource, delta] of Object.entries(runtime.activeResourceDelta)) {
    if (delta > 0) failures.push(`active resource ${resource} increased by ${String(delta)}`)
  }
  return failures
}

function resourceDelta(before: readonly string[], after: readonly string[]): Record<string, number> {
  const names = new Set([...before, ...after])
  const beforeCounts = countResources(before)
  const afterCounts = countResources(after)
  const delta: Record<string, number> = {}
  for (const name of [...names].sort()) {
    delta[name] = (afterCounts.get(name) ?? 0) - (beforeCounts.get(name) ?? 0)
  }
  return delta
}

/* jscpd:ignore-start */
function countResources(resources: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const resource of resources) counts.set(resource, (counts.get(resource) ?? 0) + 1)
  return counts
}
/* jscpd:ignore-end */

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function round(value: number): number {
  return Number(value.toFixed(3))
}

function parseOptions(argv: readonly string[]): AgentLoopSoakOptions {
  let cycles = DEFAULT_CYCLES
  let turnsPerCycle = DEFAULT_TURNS_PER_CYCLE
  let maxRssGrowthMb = DEFAULT_MAX_RSS_GROWTH_MB
  let maxEventLoopP95Ms = DEFAULT_MAX_EVENT_LOOP_P95_MS
  let teardownTimeoutMs = DEFAULT_TEARDOWN_TIMEOUT_MS
  let write: string | undefined
  let json = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === undefined) throw new Error('agent-loop-soak option disappeared while parsing argv')
    if (arg === '--') continue
    if (arg === '--help') {
      printUsage()
      process.exit(0)
    } else if (arg === '--json') json = true
    else if (arg.startsWith('--cycles=')) cycles = positiveInt(arg.slice('--cycles='.length), 'cycles')
    else if (arg.startsWith('--turns-per-cycle=')) turnsPerCycle = positiveInt(arg.slice('--turns-per-cycle='.length), 'turns-per-cycle')
    else if (arg.startsWith('--max-rss-growth-mb=')) maxRssGrowthMb = nonnegativeNumber(arg.slice('--max-rss-growth-mb='.length), 'max-rss-growth-mb')
    else if (arg.startsWith('--max-event-loop-p95-ms=')) maxEventLoopP95Ms = nonnegativeNumber(arg.slice('--max-event-loop-p95-ms='.length), 'max-event-loop-p95-ms')
    else if (arg.startsWith('--teardown-timeout-ms=')) teardownTimeoutMs = positiveInt(arg.slice('--teardown-timeout-ms='.length), 'teardown-timeout-ms')
    else if (arg.startsWith('--write=')) write = arg.slice('--write='.length)
    else throw new Error(`unknown agent-loop-soak option ${JSON.stringify(arg)}`)
  }
  return { cycles, turnsPerCycle, maxRssGrowthMb, maxEventLoopP95Ms, teardownTimeoutMs, ...(write === undefined ? {} : { write }), json }
}

/* jscpd:ignore-start */
function positiveInt(raw: string, label: string): number {
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`--${label} must be a positive integer`)
  return value
}

function nonnegativeNumber(raw: string, label: string): number {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${label} must be a non-negative number`)
  return value
}
/* jscpd:ignore-end */

function printUsage(): void {
  console.log([
    'Usage: pnpm run quality:agent-loop-soak [options]',
    '',
    '  --json                              print only the JSON report',
    '  --cycles=N                          create/resume/dispose/delete cycles (default 10)',
    '  --turns-per-cycle=N                 turns per create and resume phase (default 10)',
    '  --max-rss-growth-mb=N               fail when RSS growth exceeds N MiB (default 256)',
    '  --max-event-loop-p95-ms=N           fail when event-loop p95 exceeds N ms (default 1000)',
    '  --teardown-timeout-ms=N             fail an owned teardown after N ms (default 10000)',
    '  --write=PATH                        write the report to PATH',
  ].join('\n'))
}

if (import.meta.main) {
  try {
    const options = parseOptions(process.argv.slice(2))
    const report = await runAgentLoopSoak(options)
    if (options.json) console.log(JSON.stringify(report, null, 2))
    else {
      console.log('agent-loop-soak: real-agent-loop-lifecycle')
      console.log(`  workload: ${String(report.workload.cycles)} cycles × ${String(report.workload.turnsPerCycle)} turns × create/resume`)
      console.log(`  observed: ${String(report.workload.completedTurns)} completed turns; ${String(report.workload.modelCalls)} model calls; ${String(report.workload.durableEvents)} durable events`)
      console.log(`  lifecycle: created ${String(report.operations.created)}, resumed ${String(report.operations.resumed)}, disposed ${String(report.operations.disposed)}, deleted ${String(report.operations.deleted)}`)
      console.log(`  runtime: ${String(report.durationMs)} ms; RSS Δ ${String(report.runtime.rssDeltaMb)} MiB; event-loop p95 ${String(report.runtime.eventLoopDelayP95Ms)} ms`)
      if (report.failures.length > 0) {
        console.error(`agent-loop-soak: ${String(report.failures.length)} failure(s)`)
        for (const failure of report.failures) console.error(`  ${failure}`)
        process.exitCode = 1
      }
    }
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
