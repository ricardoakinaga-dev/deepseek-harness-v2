/**
 * Keyless long-run lifecycle check for the durable session provider.
 *
 * The workload repeatedly creates, appends, loads, and deletes isolated
 * sessions. It exercises the real JSONL provider without a model key and
 * reports resource deltas instead of treating one successful load as a soak.
 */

// Benchmark and soak checks intentionally import the same real persistence fixture.
/* jscpd:ignore-start */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import SessionStore, { SessionId } from '../../packages/core/session/src/index.ts'
import type { SessionEvent, SessionHeader } from '../../packages/core/session/src/index.ts'
import JsonlSessionPersistence from '../../packages/session/session-persistence-jsonl/src/index.ts'
import { boundedTeardown } from './bounded-teardown.ts'
/* jscpd:ignore-end */

const ROOT = resolve(import.meta.dirname, '../..')
const DEFAULT_SESSIONS = 100
const DEFAULT_TURNS = 500
const DEFAULT_MAX_RSS_GROWTH_MB = 256
const DEFAULT_MAX_EVENT_LOOP_P95_MS = 1_000
const DEFAULT_TEARDOWN_TIMEOUT_MS = 15_000
const MEMORY_SAMPLE_INTERVAL_MS = 100
/** Current machine-readable report version after adding time-series metrics. */
export const AGENT_SOAK_SCHEMA_VERSION = 2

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

/** Options for one long-run persistence lifecycle check. */
export interface AgentSoakOptions {
  /** Number of independent sessions to cycle. */
  readonly sessions: number
  /** Number of balanced turns appended to each session. */
  readonly turns: number
  /** Maximum permitted process RSS growth in MiB. */
  readonly maxRssGrowthMb: number
  /** Maximum permitted event-loop p95 delay in milliseconds. */
  readonly maxEventLoopP95Ms: number
  /** Maximum wait for persistence-provider teardown in milliseconds. */
  readonly teardownTimeoutMs: number
  /** Optional path for a machine-readable report. */
  readonly write?: string
  /** Print JSON instead of a compact human report. */
  readonly json: boolean
}

/** Machine-readable report for one keyless long-run check. */
export interface AgentSoakReport {
  /** Incompatible report changes increment this number. */
  readonly schemaVersion: typeof AGENT_SOAK_SCHEMA_VERSION
  /** Host facts needed to interpret resource observations. */
  readonly host: {
    readonly platform: NodeJS.Platform
    readonly arch: string
    readonly node: string
    readonly cpuCount: number
  }
  /** Workload cardinalities. */
  readonly workload: {
    readonly sessions: number
    readonly turnsPerSession: number
    readonly eventsPerSession: number
    readonly totalEvents: number
  }
  /** Lifecycle operation counts. */
  readonly operations: {
    readonly created: number
    readonly appended: number
    readonly loaded: number
    readonly deleted: number
    readonly remaining: number
  }
  /** Wall-clock duration for the complete cycle. */
  readonly durationMs: number
  /** Resource observations around the cycle. */
  readonly runtime: {
    readonly memoryBefore: NodeJS.MemoryUsage
    readonly memoryAfter: NodeJS.MemoryUsage
    readonly rssDeltaMb: number
    readonly heapUsedDeltaMb: number
    readonly eventLoopDelayP95Ms: number
    readonly activeResourcesBefore: readonly string[]
    readonly activeResourcesAfter: readonly string[]
    /** Sampling interval used by the executor's periodic memory sampler. */
    readonly memorySampleIntervalMs: number
    /** Memory observations captured during the workload. */
    readonly memorySamples: readonly MemorySample[]
    /** Endpoint memory slopes in bytes per second. */
    readonly memorySlope: MemorySlope
  }
  /** Explicit quality-bar failures; empty means this run met its local bar. */
  readonly failures: readonly string[]
}

/** Run the repeated session lifecycle and return its resource report. */
export async function runSoak(options: AgentSoakOptions): Promise<AgentSoakReport> {
  validateOptions(options)
  const root = await mkdtemp(join(tmpdir(), 'dsh-agent-soak-'))
  const memoryBefore = process.memoryUsage()
  const activeResourcesBefore = process.getActiveResourcesInfo()
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  const started = performance.now()
  const memorySampler = new MemorySampler(started)
  memorySampler.start()
  const ctx = new Context()
  let fiber: { dispose(): Promise<void> } | undefined
  let created = 0
  let appended = 0
  let loaded = 0
  let deleted = 0
  let remaining = 0
  let teardownError: unknown
  try {
    await ctx.plugin(SessionStore)
    fiber = await ctx.plugin(JsonlSessionPersistence, {
      root,
      compression: 'zstd',
      writeBatchMaxDelayMs: 1,
    })
    const events = soakEvents(options.turns)
    for (let index = 0; index < options.sessions; index += 1) {
      const id = SessionId(`soak-${String(index)}`)
      const header: SessionHeader = {
        version: 0,
        id,
        createdAt: index + 1,
        cwd: ROOT,
        delegationDepth: 0,
      }
      await ctx.sessionPersistence.create(header)
      created += 1
      await ctx.sessionPersistence.append(id, events)
      appended += events.length
      const inspection = await ctx.sessionPersistence.load(id)
      if (inspection.events.length !== events.length) {
        throw new Error(`soak session ${id} loaded ${inspection.events.length} events; expected ${events.length}`)
      }
      loaded += 1
      const location = ctx.sessionPersistence.locate(header)
      if (location === undefined) throw new Error(`soak session ${id} has no durable location after append`)
      const artifact = await stat(location.path)
      if (!artifact.isFile() || artifact.size === 0) throw new Error(`soak session ${id} produced an empty artifact`)
      if (!await ctx.sessionPersistence.delete(id)) throw new Error(`soak session ${id} was not deleted`)
      deleted += 1
      memorySampler.sample()
    }
    remaining = (await ctx.sessionPersistence.list()).length
  } finally {
    try {
      try {
        await boundedTeardown('Session persistence', () => fiber?.dispose(), options.teardownTimeoutMs)
      } catch (error: unknown) {
        teardownError = error
      }
      delay.disable()
      if (teardownError === undefined) await rm(root, { recursive: true, force: true })
    } finally {
      memorySampler.stop()
    }
  }
  if (teardownError !== undefined) {
    if (teardownError instanceof Error) throw teardownError
    const detail = typeof teardownError === 'string' ? teardownError : JSON.stringify(teardownError)
    throw new Error(detail)
  }
  // Let filesystem callbacks scheduled by the final recursive removal leave
  // the event loop before taking the post-workload resource sample.
  await new Promise<void>(resolve => setImmediate(resolve))
  memorySampler.sample()
  const memoryAfter = process.memoryUsage()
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
    activeResourcesAfter: process.getActiveResourcesInfo(),
    memorySampleIntervalMs: MEMORY_SAMPLE_INTERVAL_MS,
    memorySamples,
    memorySlope,
  }
  /* jscpd:ignore-end */
  const failures = qualityFailures(options, runtime, remaining)
  const report: AgentSoakReport = {
    schemaVersion: AGENT_SOAK_SCHEMA_VERSION,
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      cpuCount: availableParallelism(),
    },
    workload: {
      sessions: options.sessions,
      turnsPerSession: options.turns,
      eventsPerSession: options.turns * 2,
      totalEvents: options.sessions * options.turns * 2,
    },
    operations: { created, appended, loaded, deleted, remaining },
    durationMs: round(performance.now() - started),
    runtime,
    failures,
  }
  if (options.write !== undefined) {
    await mkdir(resolve(options.write, '..'), { recursive: true })
    await writeFile(options.write, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8' })
  }
  return report
}

function soakEvents(turns: number): SessionEvent[] {
  const events: SessionEvent[] = []
  for (let turn = 0; turn < turns; turn += 1) {
    const start = turn * 2
    events.push({ type: 'turn/start', seq: start, time: start + 1, data: { turn: turn + 1 } })
    events.push({
      type: 'turn/end',
      seq: start + 1,
      time: start + 2,
      data: { turn: turn + 1, reason: { kind: 'completed' } },
    })
  }
  return events
}

function qualityFailures(
  options: AgentSoakOptions,
  runtime: AgentSoakReport['runtime'],
  remaining: number,
): string[] {
  const failures: string[] = []
  if (runtime.rssDeltaMb > options.maxRssGrowthMb) {
    failures.push(`RSS grew by ${String(runtime.rssDeltaMb)} MiB; limit is ${String(options.maxRssGrowthMb)} MiB`)
  }
  if (runtime.eventLoopDelayP95Ms > options.maxEventLoopP95Ms) {
    failures.push(`event-loop p95 is ${String(runtime.eventLoopDelayP95Ms)} ms; limit is ${String(options.maxEventLoopP95Ms)} ms`)
  }
  if (remaining !== 0) failures.push(`session store retained ${String(remaining)} session(s) after deletion`)
  failures.push(...memorySamplingFailures(runtime.memorySamples, runtime.memorySlope))
  const beforeCounts = countResources(runtime.activeResourcesBefore)
  const afterCounts = countResources(runtime.activeResourcesAfter)
  for (const [resource, count] of afterCounts) {
    const baseline = beforeCounts.get(resource) ?? 0
    if (count > baseline) {
      failures.push(`active resource ${resource} increased from ${String(baseline)} to ${String(count)}`)
    }
  }
  return failures
}

/* jscpd:ignore-start */
function countResources(resources: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const resource of resources) counts.set(resource, (counts.get(resource) ?? 0) + 1)
  return counts
}
/* jscpd:ignore-end */

function validateOptions(options: AgentSoakOptions): void {
  /* jscpd:ignore-start */
  for (const [label, value] of [
    ['sessions', options.sessions],
    ['turns', options.turns],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`--${label} must be a positive integer`)
  }
  for (const [label, value] of [
    ['max-rss-growth-mb', options.maxRssGrowthMb],
    ['max-event-loop-p95-ms', options.maxEventLoopP95Ms],
    ['teardown-timeout-ms', options.teardownTimeoutMs],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`--${label} must be a non-negative number`)
  }
  /* jscpd:ignore-end */
}

function parseOptions(argv: readonly string[]): AgentSoakOptions {
  let sessions = DEFAULT_SESSIONS
  let turns = DEFAULT_TURNS
  let maxRssGrowthMb = DEFAULT_MAX_RSS_GROWTH_MB
  let maxEventLoopP95Ms = DEFAULT_MAX_EVENT_LOOP_P95_MS
  let teardownTimeoutMs = DEFAULT_TEARDOWN_TIMEOUT_MS
  let write: string | undefined
  let json = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === undefined) throw new Error('soak option disappeared while parsing argv')
    if (arg === '--') continue
    if (arg === '--help') {
      printUsage()
      process.exit(0)
    } else if (arg === '--json') json = true
    else if (arg.startsWith('--sessions=')) sessions = positiveInt(arg.slice('--sessions='.length), 'sessions')
    else if (arg.startsWith('--turns=')) turns = positiveInt(arg.slice('--turns='.length), 'turns')
    else if (arg.startsWith('--max-rss-growth-mb=')) maxRssGrowthMb = nonnegativeNumber(arg.slice('--max-rss-growth-mb='.length), 'max-rss-growth-mb')
    else if (arg.startsWith('--max-event-loop-p95-ms=')) maxEventLoopP95Ms = nonnegativeNumber(arg.slice('--max-event-loop-p95-ms='.length), 'max-event-loop-p95-ms')
    else if (arg.startsWith('--teardown-timeout-ms=')) teardownTimeoutMs = positiveInt(arg.slice('--teardown-timeout-ms='.length), 'teardown-timeout-ms')
    else if (arg.startsWith('--write=')) write = arg.slice('--write='.length)
    else throw new Error(`unknown soak option ${JSON.stringify(arg)}`)
  }
  return { sessions, turns, maxRssGrowthMb, maxEventLoopP95Ms, teardownTimeoutMs, ...(write === undefined ? {} : { write }), json }
}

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

function round(value: number): number {
  return Number(value.toFixed(3))
}

function printUsage(): void {
  console.log([
    'Usage: pnpm run quality:agent-soak [options]',
    '',
    '  --json                              print only the JSON report',
    '  --sessions=N                        sessions to cycle (default 100)',
    '  --turns=N                           balanced turns per session (default 500)',
    '  --max-rss-growth-mb=N               fail when RSS growth exceeds N MiB (default 256)',
    '  --max-event-loop-p95-ms=N           fail when event-loop p95 exceeds N ms (default 1000)',
    '  --teardown-timeout-ms=N             fail and quarantine when teardown exceeds N ms (default 15000)',
    '  --write=PATH                        write the report to PATH',
  ].join('\n'))
}

if (import.meta.main) {
  try {
    const options = parseOptions(process.argv.slice(2))
    const report = await runSoak(options)
    if (options.json) console.log(JSON.stringify(report, null, 2))
    else {
      console.log(`agent-soak: ${String(report.workload.sessions)} sessions × ${String(report.workload.turnsPerSession)} turns`)
      console.log(`  lifecycle: created ${String(report.operations.created)}, loaded ${String(report.operations.loaded)}, deleted ${String(report.operations.deleted)}`)
      console.log(`  runtime: ${String(report.durationMs)} ms; RSS Δ ${String(report.runtime.rssDeltaMb)} MiB; event-loop p95 ${String(report.runtime.eventLoopDelayP95Ms)} ms`)
      if (report.failures.length > 0) {
        console.error(`agent-soak: ${String(report.failures.length)} quality-bar failure(s)`)
        for (const failure of report.failures) console.error(`  ${failure}`)
        process.exitCode = 1
      }
    }
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
