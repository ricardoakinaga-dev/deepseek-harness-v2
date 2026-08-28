/**
 * Reproducible keyless benchmark for the agent runtime's operational paths.
 * The command measures fresh child-process startup and the real JSONL
 * persistence provider; it never contacts a model provider. A baseline is
 * compared only when the operator supplies one and an explicit regression
 * allowance, because host speed is not a universal product constant.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import SessionStore, { SessionId } from '../../packages/core/session/src/index.ts'
import type { SessionEvent, SessionHeader } from '../../packages/core/session/src/index.ts'
import JsonlSessionPersistence from '../../packages/session/session-persistence-jsonl/src/index.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const CLI_ENTRY = resolve(ROOT, 'apps/cli/lib/bin.js')
const DEFAULT_SIZES = [10, 100, 1_000, 10_000, 100_000]
const DEFAULT_ITERATIONS = 5
const DEFAULT_WARMUPS = 1
const CHILD_TIMEOUT_MS = 15_000

/** A percentile summary over one measured operation. */
export interface BenchmarkDistribution {
  /** Number of recorded samples. */
  readonly count: number
  /** Minimum observed duration in milliseconds. */
  readonly minMs: number
  /** Arithmetic mean in milliseconds. */
  readonly meanMs: number
  /** Median duration in milliseconds. */
  readonly p50Ms: number
  /** 95th percentile duration in milliseconds. */
  readonly p95Ms: number
  /** 99th percentile duration in milliseconds. */
  readonly p99Ms: number
  /** Maximum observed duration in milliseconds. */
  readonly maxMs: number
}

/** One persistence cardinality case. */
export interface PersistenceBenchmarkCase {
  /** Number of logical events in the session. */
  readonly events: number
  /** Append timing distribution. */
  readonly append: BenchmarkDistribution
  /** Full-load timing distribution. */
  readonly load: BenchmarkDistribution
}

/** One fresh CLI child-process command case. */
export interface CliBenchmarkCase {
  /** Stable command label. */
  readonly command: string
  /** Exact argv after the launcher path. */
  readonly args: readonly string[]
  /** Startup timing distribution. */
  readonly startup: BenchmarkDistribution
}

/** Complete machine-readable benchmark report. */
export interface AgentBenchmarkReport {
  /** Incompatible report changes increment this number. */
  readonly schemaVersion: 2
  /** Published CLI artifact used for every fresh-process startup sample. */
  readonly cliLauncher: 'apps/cli/lib/bin.js'
  /** Benchmark host facts needed to interpret timings. */
  readonly host: {
    readonly platform: NodeJS.Platform
    readonly arch: string
    readonly node: string
    readonly cpuCount: number
  }
  /** Benchmark parameters used for this report. */
  readonly parameters: {
    readonly iterations: number
    readonly warmups: number
    readonly sizes: readonly number[]
  }
  /** Fresh child-process launcher measurements. */
  readonly cli: readonly CliBenchmarkCase[]
  /** Real JSONL persistence measurements. */
  readonly persistence: readonly PersistenceBenchmarkCase[]
  /** Process-level resource observations around the workload. */
  readonly runtime: {
    readonly memoryBefore: NodeJS.MemoryUsage
    readonly memoryAfter: NodeJS.MemoryUsage
    readonly rssDeltaMb: number
    readonly heapUsedDeltaMb: number
    readonly eventLoopDelayP95Ms: number
    readonly activeResourcesBefore: readonly string[]
    readonly activeResourcesAfter: readonly string[]
  }
  /** Baseline comparison failures, empty when no comparison was requested. */
  readonly regressions: readonly string[]
}

interface BenchmarkOptions {
  readonly iterations: number
  readonly warmups: number
  readonly sizes: readonly number[]
  readonly baseline?: string
  readonly writeBaseline?: string
  readonly maxRegressionPercent?: number
  readonly skipCli: boolean
  readonly skipPersistence: boolean
  readonly json: boolean
}

interface CliRun {
  readonly status: number | null
  readonly error?: Error
}

/** Return one nearest-rank percentile from a non-empty sample list. */
export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) throw new Error('benchmark percentile requires at least one sample')
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new Error(`benchmark percentile fraction must be in (0, 1], got ${String(fraction)}`)
  }
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] as number
}

/** Summarize measured durations using nearest-rank p50/p95/p99 values. */
export function summarize(values: readonly number[]): BenchmarkDistribution {
  if (values.length === 0) throw new Error('benchmark distribution requires at least one sample')
  const minMs = Math.min(...values)
  const maxMs = Math.max(...values)
  const meanMs = values.reduce((sum, value) => sum + value, 0) / values.length
  return {
    count: values.length,
    minMs: round(minMs),
    meanMs: round(meanMs),
    p50Ms: round(percentile(values, 0.50)),
    p95Ms: round(percentile(values, 0.95)),
    p99Ms: round(percentile(values, 0.99)),
    maxMs: round(maxMs),
  }
}

/** Run the keyless benchmark and return its report without printing it. */
export async function runBenchmark(options: BenchmarkOptions): Promise<AgentBenchmarkReport> {
  const memoryBefore = process.memoryUsage()
  const activeResourcesBefore = process.getActiveResourcesInfo()
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  const home = await mkdtemp(join(tmpdir(), 'dsh-agent-benchmark-home-'))
  let cli: CliBenchmarkCase[] = []
  let persistence: PersistenceBenchmarkCase[] = []
  try {
    cli = options.skipCli ? [] : benchmarkCli(home, options)
    persistence = options.skipPersistence ? [] : await benchmarkPersistence(options)
  } finally {
    delay.disable()
    await rm(home, { recursive: true, force: true })
  }
  // Let filesystem callbacks scheduled by the final recursive removal leave
  // the event loop before taking the post-workload resource sample.
  await new Promise<void>(resolve => setImmediate(resolve))
  const memoryAfter = process.memoryUsage()
  const reportWithoutRegressions: Omit<AgentBenchmarkReport, 'regressions'> = {
    schemaVersion: 2,
    cliLauncher: 'apps/cli/lib/bin.js',
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      cpuCount: availableParallelism(),
    },
    parameters: {
      iterations: options.iterations,
      warmups: options.warmups,
      sizes: options.sizes,
    },
    cli,
    persistence,
    runtime: {
      memoryBefore,
      memoryAfter,
      rssDeltaMb: round((memoryAfter.rss - memoryBefore.rss) / 1024 / 1024),
      heapUsedDeltaMb: round((memoryAfter.heapUsed - memoryBefore.heapUsed) / 1024 / 1024),
      eventLoopDelayP95Ms: round(delay.percentile(95) / 1_000_000),
      activeResourcesBefore,
      activeResourcesAfter: process.getActiveResourcesInfo(),
    },
  }
  const regressions = options.baseline === undefined
    ? []
    : await compareBaseline(reportWithoutRegressions, options.baseline, options.maxRegressionPercent)
  const report = { ...reportWithoutRegressions, regressions }
  if (options.writeBaseline !== undefined) {
    await mkdir(resolve(options.writeBaseline, '..'), { recursive: true })
    await writeFile(options.writeBaseline, `${JSON.stringify(report, null, 2)}\n`)
  }
  return report
}

function benchmarkCli(home: string, options: BenchmarkOptions): CliBenchmarkCase[] {
  const commands: ReadonlyArray<readonly [string, readonly string[]]> = [
    ['help', ['--help']],
    ['doctor', ['doctor', '--json']],
    ['status', ['status', '--json']],
    // Agent inventory needs a named, initialized profile. Profile discovery is
    // the corresponding boot-free operational path and remains reproducible
    // with the benchmark's intentionally empty temporary home.
    ['profile-list', ['profile', 'list', '--json']],
  ]
  const cases: CliBenchmarkCase[] = []
  for (const [command, args] of commands) {
    for (let warmup = 0; warmup < options.warmups; warmup += 1) {
      const result = runCli(home, args)
      if (result.error !== undefined) throw result.error
      if (result.status !== 0) {
        throw new Error(`benchmark CLI warmup ${command} exited ${String(result.status)}`)
      }
    }
    const samples: number[] = []
    for (let iteration = 0; iteration < options.iterations; iteration += 1) {
      const started = performance.now()
      const result = runCli(home, args)
      const elapsed = performance.now() - started
      if (result.error !== undefined) throw result.error
      if (result.status !== 0) {
        throw new Error(`benchmark CLI command ${command} exited ${String(result.status)}`)
      }
      samples.push(elapsed)
    }
    cases.push({ command, args, startup: summarize(samples) })
  }
  return cases
}

function runCli(home: string, args: readonly string[]): CliRun {
  if (!existsSync(CLI_ENTRY) || !statSync(CLI_ENTRY).isFile()) {
    throw new Error(`benchmark CLI artifact is missing: ${CLI_ENTRY}; run pnpm run build first`)
  }
  const result = spawnSync(process.execPath, [
    CLI_ENTRY,
    ...args,
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
    env: { ...process.env, DSH_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error !== undefined) return { status: result.status, error: result.error }
  return { status: result.status }
}

async function benchmarkPersistence(options: BenchmarkOptions): Promise<PersistenceBenchmarkCase[]> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-agent-benchmark-session-'))
  const ctx = new Context()
  let fiber: { dispose(): Promise<void> } | undefined
  try {
    await ctx.plugin(SessionStore)
    fiber = await ctx.plugin(JsonlSessionPersistence, {
      root,
      compression: 'zstd',
      writeBatchMaxDelayMs: 1,
    })
    const cases: PersistenceBenchmarkCase[] = []
    for (const size of options.sizes) {
      const appendSamples: number[] = []
      const loadSamples: number[] = []
      const events = benchmarkEvents(size)
      for (let warmup = 0; warmup < options.warmups; warmup += 1) {
        await runPersistenceCase(ctx, events, `warmup-${String(size)}-${String(warmup)}`)
      }
      for (let iteration = 0; iteration < options.iterations; iteration += 1) {
        const id = `sample-${String(size)}-${String(iteration)}`
        const appendStarted = performance.now()
        await runPersistenceAppend(ctx, events, id)
        appendSamples.push(performance.now() - appendStarted)
        const loadStarted = performance.now()
        const loaded = await ctx.sessionPersistence.load(SessionId(id))
        loadSamples.push(performance.now() - loadStarted)
        if (loaded.events.length !== events.length) {
          throw new Error(`benchmark persistence load returned ${loaded.events.length} events; expected ${events.length}`)
        }
        await ctx.sessionPersistence.delete(SessionId(id))
      }
      cases.push({ events: size, append: summarize(appendSamples), load: summarize(loadSamples) })
    }
    return cases
  } finally {
    await fiber?.dispose()
    await rm(root, { recursive: true, force: true })
  }
}

async function runPersistenceCase(ctx: Context, events: readonly SessionEvent[], id: string): Promise<void> {
  await runPersistenceAppend(ctx, events, id)
  await ctx.sessionPersistence.load(SessionId(id))
  await ctx.sessionPersistence.delete(SessionId(id))
}

async function runPersistenceAppend(ctx: Context, events: readonly SessionEvent[], id: string): Promise<void> {
  const header: SessionHeader = {
    version: 0,
    id: SessionId(id),
    createdAt: 1,
    cwd: ROOT,
    delegationDepth: 0,
  }
  await ctx.sessionPersistence.create(header)
  await ctx.sessionPersistence.append(header.id, events)
}

function benchmarkEvents(size: number): SessionEvent[] {
  const events: SessionEvent[] = []
  for (let index = 0; index < size; index += 2) {
    const turn = index / 2 + 1
    events.push({ type: 'turn/start', seq: index, time: index + 1, data: { turn } })
    if (index + 1 < size) {
      events.push({
        type: 'turn/end',
        seq: index + 1,
        time: index + 2,
        data: { turn, reason: { kind: 'completed' } },
      })
    }
  }
  if (events.length !== size) throw new Error(`benchmark size must be even, got ${String(size)}`)
  return events
}

async function compareBaseline(
  report: Omit<AgentBenchmarkReport, 'regressions'>,
  baselinePath: string,
  maxRegressionPercent: number | undefined,
): Promise<string[]> {
  if (maxRegressionPercent === undefined) {
    throw new Error('--baseline requires --max-regression-percent')
  }
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8')) as unknown
  if (!isRecord(baseline)) throw new Error(`benchmark baseline ${baselinePath} is not an object`)
  const current = flattenNumbers(report)
  const previous = flattenNumbers(baseline)
  const failures: string[] = []
  for (const [key, value] of current) {
    const old = previous.get(key)
    if (old === undefined || old <= 0 || value <= old * (1 + maxRegressionPercent / 100)) continue
    failures.push(`${key} regressed from ${String(old)} to ${String(value)} (${String(maxRegressionPercent)}% allowance)`)
  }
  return failures
}

function flattenNumbers(value: unknown, prefix = '', output = new Map<string, number>()): Map<string, number> {
  if (typeof value === 'number' && Number.isFinite(value)) output.set(prefix, value)
  else if (Array.isArray(value)) value.forEach((entry, index) => flattenNumbers(entry, `${prefix}[${String(index)}]`, output))
  else if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'memoryBefore' || key === 'memoryAfter') continue
      flattenNumbers(entry, prefix === '' ? key : `${prefix}.${key}`, output)
    }
  }
  return output
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function round(value: number): number {
  return Number(value.toFixed(3))
}

function parseOptions(argv: readonly string[]): BenchmarkOptions {
  let iterations = DEFAULT_ITERATIONS
  let warmups = DEFAULT_WARMUPS
  let sizes = DEFAULT_SIZES
  let baseline: string | undefined
  let writeBaseline: string | undefined
  let maxRegressionPercent: number | undefined
  let skipCli = false
  let skipPersistence = false
  let json = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--') continue
    if (arg === '--help') {
      printUsage()
      process.exit(0)
    } else if (arg === '--json') json = true
    else if (arg === '--skip-cli') skipCli = true
    else if (arg === '--skip-persistence') skipPersistence = true
    else if (arg?.startsWith('--iterations=')) iterations = positiveInt(arg.slice('--iterations='.length), 'iterations')
    else if (arg?.startsWith('--warmups=')) warmups = nonnegativeInt(arg.slice('--warmups='.length), 'warmups')
    else if (arg?.startsWith('--sizes=')) {
      sizes = arg.slice('--sizes='.length).split(',').map(value => evenPositiveInt(value, 'sizes'))
    }
    else if (arg?.startsWith('--baseline=')) baseline = arg.slice('--baseline='.length)
    else if (arg?.startsWith('--write-baseline=')) writeBaseline = arg.slice('--write-baseline='.length)
    else if (arg?.startsWith('--max-regression-percent=')) {
      maxRegressionPercent = nonnegativeNumber(arg.slice('--max-regression-percent='.length), 'max-regression-percent')
    } else throw new Error(`unknown benchmark option ${JSON.stringify(arg)}`)
  }
  if (sizes.length === 0) throw new Error('--sizes requires at least one value')
  if (skipCli && skipPersistence) throw new Error('benchmark must retain CLI or persistence measurements')
  return {
    iterations,
    warmups,
    sizes,
    ...baseline === undefined ? {} : { baseline },
    ...writeBaseline === undefined ? {} : { writeBaseline },
    ...maxRegressionPercent === undefined ? {} : { maxRegressionPercent },
    skipCli,
    skipPersistence,
    json,
  }
}

function positiveInt(raw: string, label: string): number {
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`--${label} must be a positive integer`)
  return value
}

function evenPositiveInt(raw: string, label: string): number {
  const value = positiveInt(raw, label)
  if (value % 2 !== 0) throw new Error(`--${label} values must be even so the fixture remains balanced`)
  return value
}

function nonnegativeInt(raw: string, label: string): number {
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`--${label} must be a non-negative integer`)
  return value
}

function nonnegativeNumber(raw: string, label: string): number {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${label} must be a non-negative number`)
  return value
}

function printUsage(): void {
  console.log([
    'Usage: pnpm run quality:agent-benchmark [options]',
    '',
    '  --json                              print only the JSON report',
    '  --iterations=N                      measured samples per case (default 5)',
    '  --warmups=N                         discarded samples per case (default 1)',
    '  --sizes=10,100,1000,10000,100000     session event cardinalities',
    '  --write-baseline=PATH               write this report as an explicit baseline',
    '  --baseline=PATH --max-regression-percent=N',
    '                                      fail when a numeric metric exceeds the allowance',
    '  --skip-cli | --skip-persistence     omit one measurement family',
  ].join('\n'))
}

if (import.meta.main) {
  try {
    const options = parseOptions(process.argv.slice(2))
    const report = await runBenchmark(options)
    if (options.json) console.log(JSON.stringify(report, null, 2))
    else {
      console.log(`agent-benchmark: ${String(report.parameters.iterations)} samples, Node ${report.host.node}`)
      for (const item of report.cli) console.log(`  cli/${item.command}: p95 ${String(item.startup.p95Ms)} ms`)
      for (const item of report.persistence) {
        console.log(`  session/${String(item.events)}: append p95 ${String(item.append.p95Ms)} ms; load p95 ${String(item.load.p95Ms)} ms`)
      }
      console.log(`  runtime: rss Δ ${String(report.runtime.rssDeltaMb)} MiB; event-loop p95 ${String(report.runtime.eventLoopDelayP95Ms)} ms`)
      if (report.regressions.length > 0) {
        console.error(`agent-benchmark: ${String(report.regressions.length)} regression(s)`)
        for (const failure of report.regressions) console.error(`  ${failure}`)
        process.exitCode = 1
      }
    }
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
