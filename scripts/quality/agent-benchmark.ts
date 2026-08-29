/**
 * Reproducible keyless benchmark for the agent runtime's operational paths.
 * The command measures fresh child-process startup and the real JSONL
 * persistence provider; it never contacts a model provider. Reports are
 * host-bound historical evidence and do not establish production performance.
 * A baseline is compared only with an explicit regression allowance and
 * matching execution inputs.
 */

import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
// Benchmark and soak checks intentionally import the same real persistence fixture.
/* jscpd:ignore-start */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import SessionStore, { SessionId } from '../../packages/core/session/src/index.ts'
import type { SessionEvent, SessionHeader } from '../../packages/core/session/src/index.ts'
import JsonlSessionPersistence from '../../packages/session/session-persistence-jsonl/src/index.ts'
/* jscpd:ignore-end */
import {
  CONFIGURATION_FINGERPRINT_ALGORITHM,
  currentConfigurationFingerprint,
  currentPhase4Host,
} from '../engineering/phase4-production-candidate-check.ts'
import {
  assertKeys,
  assertRegularFile,
  commit as validateCommit,
  digestFile,
  nonEmptyString as validateNonEmptyString,
  nonNegativeSafeInteger,
  objectRecord,
  readRegularFile,
  sha256 as validateSha256,
  stringArray,
  timestamp as validateTimestamp,
} from '../engineering/validation-utils.ts'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
} from '../engineering/state-of-the-art-check.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const CLI_ENTRY = resolve(ROOT, 'apps/cli/lib/bin.js')
const DEFAULT_SIZES = [10, 100, 1_000, 10_000, 100_000]
const DEFAULT_ITERATIONS = 5
const DEFAULT_WARMUPS = 1
const CHILD_TIMEOUT_MS = 15_000
/** The current machine-readable benchmark report schema. */
export const AGENT_BENCHMARK_SCHEMA_VERSION = 4

/** The published CLI launcher measured by this benchmark. */
export const AGENT_BENCHMARK_CLI_LAUNCHER = 'apps/cli/lib/bin.js'

const CHILD_RECEIPT_MODULE = pathToFileURL(resolve(ROOT, 'scripts/quality/benchmark-child-receipt.mjs')).href

const DISTRIBUTION_METRIC_NAMES = [
  'minMs',
  'meanMs',
  'p50Ms',
  'p95Ms',
  'p99Ms',
  'maxMs',
] as const

const REPORT_KEYS = [
  'schemaVersion',
  'capturedAt',
  'durationMs',
  'commit',
  'worktreeFingerprint',
  'fingerprintAlgorithm',
  'configurationFingerprint',
  'configurationFingerprintAlgorithm',
  'cliLauncher',
  'cliArtifact',
  'host',
  'parameters',
  'cli',
  'persistence',
  'runtime',
  'regressions',
] as const
const SECRET_ENVIRONMENT_PATTERN = new RegExp([
  '(?:^|_)',
  '(?:API[_-]?KEY|ACCESS[_-]?KEY|AUTH(?:ORIZATION)?|CREDENTIALS?|',
  'PASSWORD|PRIVATE[_-]?KEY|SECRET(?:S)?|TOKEN(?:S)?)',
  '(?:$|_)',
].join(''), 'i')
const NODE_PLATFORMS: readonly NodeJS.Platform[] = [
  'aix',
  'android',
  'darwin',
  'freebsd',
  'haiku',
  'linux',
  'openbsd',
  'sunos',
  'win32',
  'cygwin',
  'netbsd',
]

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

/** Resource counters captured inside one fresh CLI child process. */
export interface CliChildRuntime {
  /** Sum of child user CPU time across measured iterations, in milliseconds. */
  readonly cpuUserMs: number
  /** Sum of child system CPU time across measured iterations, in milliseconds. */
  readonly cpuSystemMs: number
  /** Sum of child user and system CPU time across measured iterations. */
  readonly cpuTotalMs: number
  /** Maximum child RSS observed across measured iterations, in bytes. */
  readonly maxRssBytes: number
  /** Sum of child filesystem reads across measured iterations. */
  readonly fsRead: number
  /** Sum of child filesystem writes across measured iterations. */
  readonly fsWrite: number
}

/** One fresh CLI child-process command case. */
export interface CliBenchmarkCase {
  /** Stable command label. */
  readonly command: string
  /** Exact argv after the launcher path. */
  readonly args: readonly string[]
  /** Startup timing distribution. */
  readonly startup: BenchmarkDistribution
  /** Resource counters collected by the child process, not its orchestrator. */
  readonly childRuntime: CliChildRuntime
}

/** Complete machine-readable benchmark report. */
export interface AgentBenchmarkReport {
  /** Incompatible report changes increment this number. */
  readonly schemaVersion: typeof AGENT_BENCHMARK_SCHEMA_VERSION
  /** UTC time at which this benchmark execution was captured. */
  readonly capturedAt: string
  /** Wall-clock duration of the measured workload, in milliseconds. */
  readonly durationMs: number
  /** Git commit present when this benchmark execution started. */
  readonly commit: string
  /** Complete worktree fingerprint present when this benchmark execution started. */
  readonly worktreeFingerprint: string
  /** Algorithm used to compute worktreeFingerprint. */
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  /** Fingerprint of the repository configuration files used by the benchmark. */
  readonly configurationFingerprint: string
  /** Algorithm used to compute configurationFingerprint. */
  readonly configurationFingerprintAlgorithm: typeof CONFIGURATION_FINGERPRINT_ALGORITHM
  /** Published CLI artifact used for every fresh-process startup sample. */
  readonly cliLauncher: typeof AGENT_BENCHMARK_CLI_LAUNCHER
  /** Digest and byte count of the published CLI artifact. */
  readonly cliArtifact: {
    readonly sha256: string
    readonly bytes: number
  }
  /** Benchmark host facts needed to interpret timings. */
  readonly host: {
    readonly platform: NodeJS.Platform
    readonly arch: string
    readonly node: string
    readonly pnpm: string
    readonly cpuCount: number
    readonly memoryBytes: number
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
    /** Maximum resident set size observed by the process, in bytes. */
    readonly maxRssBytes: number
    readonly heapUsedDeltaMb: number
    /** User CPU time consumed by the benchmark, in milliseconds. */
    readonly cpuUserMs: number
    /** System CPU time consumed by the benchmark, in milliseconds. */
    readonly cpuSystemMs: number
    /** User plus system CPU time consumed by the benchmark, in milliseconds. */
    readonly cpuTotalMs: number
    /** Filesystem read operations attributed to the benchmark process. */
    readonly fsRead: number
    /** Filesystem write operations attributed to the benchmark process. */
    readonly fsWrite: number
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
  readonly childRuntime?: CliChildRuntime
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

/** Run the keyless benchmark and return its report without printing it.
 * @param options - Measurement and comparison options.
 * @returns The strictly validated benchmark report.
 */
export async function runBenchmark(options: BenchmarkOptions): Promise<AgentBenchmarkReport> {
  const capturedAt = new Date().toISOString()
  const identity = currentWorktreeIdentity(ROOT)
  const configurationFingerprint = currentConfigurationFingerprint(ROOT)
  const phase4Host = currentPhase4Host()
  const cliArtifact = await readCliArtifact()
  const memoryBefore = process.memoryUsage()
  const resourceUsageBefore = process.resourceUsage()
  const activeResourcesBefore = process.getActiveResourcesInfo()
  const started = performance.now()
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
  const resourceUsageAfter = process.resourceUsage()
  const reportWithoutRegressions = validateAgentBenchmarkReport({
    schemaVersion: AGENT_BENCHMARK_SCHEMA_VERSION,
    capturedAt,
    durationMs: round(performance.now() - started),
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint,
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    cliLauncher: AGENT_BENCHMARK_CLI_LAUNCHER,
    cliArtifact,
    host: {
      platform: phase4Host.os,
      arch: phase4Host.arch,
      node: phase4Host.node,
      pnpm: phase4Host.pnpm,
      cpuCount: phase4Host.cpuCount,
      memoryBytes: phase4Host.memoryBytes,
    },
    parameters: {
      iterations: options.iterations,
      warmups: options.warmups,
      sizes: options.sizes,
    },
    cli,
    persistence,
    /* jscpd:ignore-start */
    runtime: {
      memoryBefore,
      memoryAfter,
      rssDeltaMb: round((memoryAfter.rss - memoryBefore.rss) / 1024 / 1024),
      ...resourceUsageMetrics(resourceUsageBefore, resourceUsageAfter),
      heapUsedDeltaMb: round((memoryAfter.heapUsed - memoryBefore.heapUsed) / 1024 / 1024),
      eventLoopDelayP95Ms: round(delay.percentile(95) / 1_000_000),
      activeResourcesBefore,
      activeResourcesAfter: process.getActiveResourcesInfo(),
    },
    /* jscpd:ignore-end */
    regressions: [],
  })
  const regressions = options.baseline === undefined
    ? []
    : await compareBenchmarkBaseline(reportWithoutRegressions, options.baseline, options.maxRegressionPercent)
  const report = validateAgentBenchmarkReport({ ...reportWithoutRegressions, regressions })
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
    const childSamples: CliChildRuntime[] = []
    for (let iteration = 0; iteration < options.iterations; iteration += 1) {
      const started = performance.now()
      const result = runCli(home, args)
      const elapsed = performance.now() - started
      if (result.error !== undefined) throw result.error
      if (result.status !== 0) {
        throw new Error(`benchmark CLI command ${command} exited ${String(result.status)}`)
      }
      if (result.childRuntime === undefined) throw new Error(`benchmark CLI command ${command} produced no child resource receipt`)
      samples.push(elapsed)
      childSamples.push(result.childRuntime)
    }
    cases.push({ command, args, startup: summarize(samples), childRuntime: summarizeChildRuntime(childSamples) })
  }
  return cases
}

function runCli(home: string, args: readonly string[]): CliRun {
  assertRegularFile(CLI_ENTRY, 'benchmark CLI artifact')
  const receiptPath = join(home, `child-resource-${randomUUID()}.json`)
  const environment = deriveBenchmarkEnvironment(home)
  environment.DSH_BENCHMARK_CHILD_RECEIPT = receiptPath
  environment.NODE_OPTIONS = `--import=${CHILD_RECEIPT_MODULE}`
  const result = spawnSync(process.execPath, [
    CLI_ENTRY,
    ...args,
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error !== undefined) return { status: result.status, error: result.error }
  const childRuntime = readChildRuntimeReceipt(receiptPath)
  return { status: result.status, childRuntime }
}

/** Derive the child environment without passing credentials or DSH controls.
 * @param home - Temporary DSH home to expose to the child process.
 * @param source - Environment to filter; defaults to the current process environment.
 * @returns The filtered inherited environment with only the requested DSH_HOME override among DSH variables.
 */
export function deriveBenchmarkEnvironment(
  home: string,
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || key === 'NODE_OPTIONS' || key.startsWith('DSH_') || isSecretEnvironmentName(key)) continue
    environment[key] = value
  }
  environment.DSH_HOME = home
  return environment
}

function readChildRuntimeReceipt(path: string): CliChildRuntime {
  let value: unknown
  try {
    value = JSON.parse(readRegularFile(path, 'benchmark child resource receipt').toString('utf8')) as unknown
  } finally {
    try {
      unlinkSync(path)
    } catch (error: unknown) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }
  const record = objectRecord(value, 'benchmark child resource receipt')
  assertKeys(record, ['schemaVersion', 'maxRssBytes', 'cpuUserMs', 'cpuSystemMs', 'fsRead', 'fsWrite'], [], 'benchmark child resource receipt')
  if (record.schemaVersion !== 1) throw new Error('benchmark child resource receipt schemaVersion must be 1')
  const cpuUserMs = nonnegativeFiniteNumber(record.cpuUserMs, 'benchmark child resource receipt.cpuUserMs')
  const cpuSystemMs = nonnegativeFiniteNumber(record.cpuSystemMs, 'benchmark child resource receipt.cpuSystemMs')
  return {
    cpuUserMs,
    cpuSystemMs,
    cpuTotalMs: round(cpuUserMs + cpuSystemMs),
    maxRssBytes: positiveInteger(record.maxRssBytes, 'benchmark child resource receipt.maxRssBytes'),
    fsRead: nonnegativeInteger(record.fsRead, 'benchmark child resource receipt.fsRead'),
    fsWrite: nonnegativeInteger(record.fsWrite, 'benchmark child resource receipt.fsWrite'),
  }
}

function summarizeChildRuntime(samples: readonly CliChildRuntime[]): CliChildRuntime {
  if (samples.length === 0) throw new Error('benchmark child runtime requires at least one sample')
  return {
    cpuUserMs: round(samples.reduce((sum, sample) => sum + sample.cpuUserMs, 0)),
    cpuSystemMs: round(samples.reduce((sum, sample) => sum + sample.cpuSystemMs, 0)),
    cpuTotalMs: round(samples.reduce((sum, sample) => sum + sample.cpuTotalMs, 0)),
    maxRssBytes: Math.max(...samples.map(sample => sample.maxRssBytes)),
    fsRead: samples.reduce((sum, sample) => sum + sample.fsRead, 0),
    fsWrite: samples.reduce((sum, sample) => sum + sample.fsWrite, 0),
  }
}

function isSecretEnvironmentName(key: string): boolean {
  return SECRET_ENVIRONMENT_PATTERN.test(key)
}

async function readCliArtifact(): Promise<{ readonly sha256: string; readonly bytes: number }> {
  try {
    assertRegularFile(CLI_ENTRY, 'benchmark CLI artifact')
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`${detail}; run pnpm run build first`)
  }
  const artifact = await digestFile(CLI_ENTRY)
  if (artifact.bytes < 1) throw new Error(`benchmark CLI artifact is empty: ${CLI_ENTRY}`)
  return artifact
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

/** Validate one complete benchmark report before it can be compared or persisted.
 * @param value - Parsed or in-memory report candidate.
 * @param context - Human-readable report name used in validation failures.
 * @returns The strictly validated benchmark report.
 */
export function validateAgentBenchmarkReport(
  value: unknown,
  context = 'benchmark report',
): AgentBenchmarkReport {
  const record = objectRecord(value, context)
  assertKeys(record, REPORT_KEYS, [], context)
  if (record.schemaVersion !== AGENT_BENCHMARK_SCHEMA_VERSION) {
    throw new Error(`${context}.schemaVersion must be ${String(AGENT_BENCHMARK_SCHEMA_VERSION)}`)
  }
  const capturedAt = validateTimestamp(record.capturedAt, `${context}.capturedAt`)
  const commit = validateCommit(record.commit, `${context}.commit`)
  const worktreeFingerprint = validateSha256(record.worktreeFingerprint, `${context}.worktreeFingerprint`)
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) {
    throw new Error(`${context}.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  }
  const configurationFingerprint = validateSha256(
    record.configurationFingerprint,
    `${context}.configurationFingerprint`,
  )
  if (record.configurationFingerprintAlgorithm !== CONFIGURATION_FINGERPRINT_ALGORITHM) {
    throw new Error(`${context}.configurationFingerprintAlgorithm must be ${CONFIGURATION_FINGERPRINT_ALGORITHM}`)
  }
  if (record.cliLauncher !== AGENT_BENCHMARK_CLI_LAUNCHER) {
    throw new Error(`${context}.cliLauncher must be ${AGENT_BENCHMARK_CLI_LAUNCHER}`)
  }
  const cliArtifact = validateCliArtifact(record.cliArtifact, `${context}.cliArtifact`)
  const host = validateHost(record.host, `${context}.host`)
  const parameters = validateParameters(record.parameters, `${context}.parameters`)
  const cli = validateCliCases(record.cli, parameters.iterations, `${context}.cli`)
  const persistence = validatePersistenceCases(record.persistence, parameters.iterations, `${context}.persistence`)
  const runtime = validateRuntime(record.runtime, `${context}.runtime`)
  const regressions = stringArray(record.regressions, `${context}.regressions`, true)
  uniqueStrings(regressions, `${context}.regressions`)
  if (cli.length === 0 && persistence.length === 0) {
    throw new Error(`${context} must contain at least one measured case`)
  }
  validatePersistenceWorkload(persistence, parameters.sizes, `${context}.persistence`)
  return {
    schemaVersion: AGENT_BENCHMARK_SCHEMA_VERSION,
    capturedAt,
    durationMs: positiveNumber(record.durationMs, `${context}.durationMs`),
    commit,
    worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint,
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    cliLauncher: AGENT_BENCHMARK_CLI_LAUNCHER,
    cliArtifact,
    host,
    parameters,
    cli,
    persistence,
    runtime,
    regressions,
  }
}

/** Compare two validated report candidates using explicit timing and resource metrics.
 * Per-run RSS deltas remain descriptive because allocator release timing is not
 * a stable budget input; maximum RSS, CPU, filesystem counters, and wall time
 * are compared against the same host-bound workload identity.
 * @param currentValue - Current report candidate.
 * @param baselineValue - Historical baseline report candidate.
 * @param maxRegressionPercent - Allowed percentage increase for each timing metric.
 * @returns Human-readable timing or resource regressions; input mismatches throw instead.
 */
export function compareBenchmarkReports(
  currentValue: unknown,
  baselineValue: unknown,
  maxRegressionPercent: number,
): string[] {
  const current = validateAgentBenchmarkReport(currentValue, 'current benchmark report')
  const baseline = validateAgentBenchmarkReport(baselineValue, 'benchmark baseline')
  validateRegressionAllowance(maxRegressionPercent)
  assertComparableInputs(current, baseline)
  const failures: string[] = []
  for (const currentCase of current.cli) {
    const baselineCase = baseline.cli.find(item => item.command === currentCase.command)
    if (baselineCase === undefined) {
      throw new Error(`benchmark baseline is missing CLI workload ${currentCase.command}`)
    }
    compareDistribution(
      currentCase.startup,
      baselineCase.startup,
      `cli.${currentCase.command}.startup`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.cpuUserMs,
      baselineCase.childRuntime.cpuUserMs,
      `cli.${currentCase.command}.childRuntime.cpuUserMs`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.cpuSystemMs,
      baselineCase.childRuntime.cpuSystemMs,
      `cli.${currentCase.command}.childRuntime.cpuSystemMs`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.cpuTotalMs,
      baselineCase.childRuntime.cpuTotalMs,
      `cli.${currentCase.command}.childRuntime.cpuTotalMs`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.maxRssBytes,
      baselineCase.childRuntime.maxRssBytes,
      `cli.${currentCase.command}.childRuntime.maxRssBytes`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.fsRead,
      baselineCase.childRuntime.fsRead,
      `cli.${currentCase.command}.childRuntime.fsRead`,
      maxRegressionPercent,
      failures,
    )
    compareResourceMetric(
      currentCase.childRuntime.fsWrite,
      baselineCase.childRuntime.fsWrite,
      `cli.${currentCase.command}.childRuntime.fsWrite`,
      maxRegressionPercent,
      failures,
    )
  }
  for (const currentCase of current.persistence) {
    const baselineCase = baseline.persistence.find(item => item.events === currentCase.events)
    if (baselineCase === undefined) {
      throw new Error(`benchmark baseline is missing persistence workload ${String(currentCase.events)}`)
    }
    compareDistribution(
      currentCase.append,
      baselineCase.append,
      `persistence.${String(currentCase.events)}.append`,
      maxRegressionPercent,
      failures,
    )
    compareDistribution(
      currentCase.load,
      baselineCase.load,
      `persistence.${String(currentCase.events)}.load`,
      maxRegressionPercent,
      failures,
    )
  }
  compareResourceMetric(current.durationMs, baseline.durationMs, 'durationMs', maxRegressionPercent, failures)
  compareResourceMetric(
    current.runtime.cpuUserMs,
    baseline.runtime.cpuUserMs,
    'runtime.cpuUserMs',
    maxRegressionPercent,
    failures,
  )
  compareResourceMetric(
    current.runtime.cpuSystemMs,
    baseline.runtime.cpuSystemMs,
    'runtime.cpuSystemMs',
    maxRegressionPercent,
    failures,
  )
  compareResourceMetric(
    current.runtime.cpuTotalMs,
    baseline.runtime.cpuTotalMs,
    'runtime.cpuTotalMs',
    maxRegressionPercent,
    failures,
  )
  compareResourceMetric(
    current.runtime.maxRssBytes,
    baseline.runtime.maxRssBytes,
    'runtime.maxRssBytes',
    maxRegressionPercent,
    failures,
  )
  compareResourceMetric(
    current.runtime.fsRead,
    baseline.runtime.fsRead,
    'runtime.fsRead',
    maxRegressionPercent,
    failures,
  )
  compareResourceMetric(
    current.runtime.fsWrite,
    baseline.runtime.fsWrite,
    'runtime.fsWrite',
    maxRegressionPercent,
    failures,
  )
  return failures
}

/** Read and compare a JSON baseline through the same strict report validator.
 * @param currentValue - Current report candidate.
 * @param baselinePath - JSON file containing the historical baseline.
 * @param maxRegressionPercent - Allowed percentage increase for each timing metric.
 * @returns Human-readable timing or resource regressions; malformed or incomparable input throws.
 */
export async function compareBenchmarkBaseline(
  currentValue: unknown,
  baselinePath: string,
  maxRegressionPercent: number | undefined,
): Promise<string[]> {
  if (maxRegressionPercent === undefined) {
    throw new Error('--baseline requires --max-regression-percent')
  }
  let text: string
  try {
    text = await readFile(baselinePath, 'utf8')
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`benchmark baseline ${baselinePath} could not be read: ${detail}`)
  }
  if (text.trim() === '') throw new Error(`benchmark baseline ${baselinePath} is empty`)
  let baseline: unknown
  try {
    baseline = JSON.parse(text) as unknown
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`benchmark baseline ${baselinePath} is not valid JSON: ${detail}`)
  }
  return compareBenchmarkReports(currentValue, baseline, maxRegressionPercent)
}

function validateCliArtifact(value: unknown, context: string): AgentBenchmarkReport['cliArtifact'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['sha256', 'bytes'], [], context)
  return {
    sha256: validateSha256(record.sha256, `${context}.sha256`),
    bytes: positiveInteger(record.bytes, `${context}.bytes`),
  }
}

function validateHost(value: unknown, context: string): AgentBenchmarkReport['host'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['platform', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'], [], context)
  const platform = validateNonEmptyString(record.platform, `${context}.platform`)
  if (!NODE_PLATFORMS.includes(platform as NodeJS.Platform)) {
    throw new Error(`${context}.platform is not a supported Node platform`)
  }
  const node = validateVersion(record.node, `${context}.node`)
  const pnpm = validateVersion(record.pnpm, `${context}.pnpm`)
  return {
    platform: platform as NodeJS.Platform,
    arch: validateNonEmptyString(record.arch, `${context}.arch`),
    node,
    pnpm,
    cpuCount: positiveInteger(record.cpuCount, `${context}.cpuCount`),
    memoryBytes: positiveInteger(record.memoryBytes, `${context}.memoryBytes`),
  }
}

function validateParameters(value: unknown, context: string): AgentBenchmarkReport['parameters'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['iterations', 'warmups', 'sizes'], [], context)
  if (!Array.isArray(record.sizes) || record.sizes.length === 0) {
    throw new Error(`${context}.sizes must be a non-empty array`)
  }
  const sizes = record.sizes.map((value, index) => evenPositiveInteger(value, `${context}.sizes[${String(index)}]`))
  uniqueNumbers(sizes, `${context}.sizes`)
  return {
    iterations: positiveInteger(record.iterations, `${context}.iterations`),
    warmups: nonnegativeInteger(record.warmups, `${context}.warmups`),
    sizes,
  }
}

function validateCliCases(
  value: unknown,
  iterations: number,
  context: string,
): AgentBenchmarkReport['cli'] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  const cases = value.map((item, index) => {
    const itemContext = `${context}[${String(index)}]`
    const record = objectRecord(item, itemContext)
    assertKeys(record, ['command', 'args', 'startup', 'childRuntime'], [], itemContext)
    const startup = validateDistribution(record.startup, `${itemContext}.startup`)
    if (startup.count !== iterations) {
      throw new Error(`${itemContext}.startup.count must equal parameters.iterations`)
    }
    return {
      command: validateNonEmptyString(record.command, `${itemContext}.command`),
      args: stringArray(record.args, `${itemContext}.args`, true),
      startup,
      childRuntime: validateCliChildRuntime(record.childRuntime, `${itemContext}.childRuntime`),
    }
  })
  uniqueStrings(cases.map(item => item.command), context)
  return cases
}

function validateCliChildRuntime(value: unknown, context: string): CliChildRuntime {
  const record = objectRecord(value, context)
  assertKeys(record, ['cpuUserMs', 'cpuSystemMs', 'cpuTotalMs', 'maxRssBytes', 'fsRead', 'fsWrite'], [], context)
  const cpuUserMs = nonnegativeFiniteNumber(record.cpuUserMs, `${context}.cpuUserMs`)
  const cpuSystemMs = nonnegativeFiniteNumber(record.cpuSystemMs, `${context}.cpuSystemMs`)
  const cpuTotalMs = nonnegativeFiniteNumber(record.cpuTotalMs, `${context}.cpuTotalMs`)
  if (Math.abs(cpuTotalMs - (cpuUserMs + cpuSystemMs)) > 0.01) {
    throw new Error(`${context}.cpuTotalMs must equal cpuUserMs + cpuSystemMs`)
  }
  return {
    cpuUserMs,
    cpuSystemMs,
    cpuTotalMs,
    maxRssBytes: positiveInteger(record.maxRssBytes, `${context}.maxRssBytes`),
    fsRead: nonnegativeInteger(record.fsRead, `${context}.fsRead`),
    fsWrite: nonnegativeInteger(record.fsWrite, `${context}.fsWrite`),
  }
}

function validatePersistenceCases(
  value: unknown,
  iterations: number,
  context: string,
): AgentBenchmarkReport['persistence'] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  const cases = value.map((item, index) => {
    const itemContext = `${context}[${String(index)}]`
    const record = objectRecord(item, itemContext)
    assertKeys(record, ['events', 'append', 'load'], [], itemContext)
    const append = validateDistribution(record.append, `${itemContext}.append`)
    const load = validateDistribution(record.load, `${itemContext}.load`)
    if (append.count !== iterations || load.count !== iterations) {
      throw new Error(`${itemContext} distribution counts must equal parameters.iterations`)
    }
    return {
      events: evenPositiveInteger(record.events, `${itemContext}.events`),
      append,
      load,
    }
  })
  uniqueNumbers(cases.map(item => item.events), context)
  return cases
}

function validatePersistenceWorkload(
  cases: readonly PersistenceBenchmarkCase[],
  sizes: readonly number[],
  context: string,
): void {
  if (cases.length === 0) return
  if (cases.length !== sizes.length) {
    throw new Error(`${context} must contain exactly one case for every parameters.sizes value`)
  }
  const expected = new Set(sizes)
  for (const item of cases) {
    if (!expected.has(item.events)) throw new Error(`${context} contains an event count absent from parameters.sizes: ${String(item.events)}`)
  }
}

function validateDistribution(value: unknown, context: string): BenchmarkDistribution {
  const record = objectRecord(value, context)
  assertKeys(record, ['count', ...DISTRIBUTION_METRIC_NAMES], [], context)
  const distribution = {
    count: positiveInteger(record.count, `${context}.count`),
    minMs: positiveNumber(record.minMs, `${context}.minMs`),
    meanMs: positiveNumber(record.meanMs, `${context}.meanMs`),
    p50Ms: positiveNumber(record.p50Ms, `${context}.p50Ms`),
    p95Ms: positiveNumber(record.p95Ms, `${context}.p95Ms`),
    p99Ms: positiveNumber(record.p99Ms, `${context}.p99Ms`),
    maxMs: positiveNumber(record.maxMs, `${context}.maxMs`),
  }
  const ordered = [
    distribution.minMs,
    distribution.p50Ms,
    distribution.p95Ms,
    distribution.p99Ms,
    distribution.maxMs,
  ]
  if (ordered.some((item, index) => {
    const previous = ordered[index - 1]
    return previous !== undefined && item < previous
  })) {
    throw new Error(`${context} percentile values must be non-decreasing`)
  }
  if (distribution.meanMs < distribution.minMs || distribution.meanMs > distribution.maxMs) {
    throw new Error(`${context}.meanMs must be between minMs and maxMs`)
  }
  return distribution
}

function validateRuntime(value: unknown, context: string): AgentBenchmarkReport['runtime'] {
  const record = objectRecord(value, context)
  assertKeys(record, [
    'memoryBefore',
    'memoryAfter',
    'rssDeltaMb',
    'maxRssBytes',
    'heapUsedDeltaMb',
    'cpuUserMs',
    'cpuSystemMs',
    'cpuTotalMs',
    'fsRead',
    'fsWrite',
    'eventLoopDelayP95Ms',
    'activeResourcesBefore',
    'activeResourcesAfter',
  ], [], context)
  return {
    memoryBefore: validateMemoryUsage(record.memoryBefore, `${context}.memoryBefore`),
    memoryAfter: validateMemoryUsage(record.memoryAfter, `${context}.memoryAfter`),
    rssDeltaMb: finiteNumber(record.rssDeltaMb, `${context}.rssDeltaMb`),
    maxRssBytes: positiveInteger(record.maxRssBytes, `${context}.maxRssBytes`),
    heapUsedDeltaMb: finiteNumber(record.heapUsedDeltaMb, `${context}.heapUsedDeltaMb`),
    cpuUserMs: nonnegativeFiniteNumber(record.cpuUserMs, `${context}.cpuUserMs`),
    cpuSystemMs: nonnegativeFiniteNumber(record.cpuSystemMs, `${context}.cpuSystemMs`),
    cpuTotalMs: nonnegativeFiniteNumber(record.cpuTotalMs, `${context}.cpuTotalMs`),
    fsRead: nonnegativeInteger(record.fsRead, `${context}.fsRead`),
    fsWrite: nonnegativeInteger(record.fsWrite, `${context}.fsWrite`),
    eventLoopDelayP95Ms: nonnegativeFiniteNumber(record.eventLoopDelayP95Ms, `${context}.eventLoopDelayP95Ms`),
    activeResourcesBefore: stringArray(record.activeResourcesBefore, `${context}.activeResourcesBefore`, true),
    activeResourcesAfter: stringArray(record.activeResourcesAfter, `${context}.activeResourcesAfter`, true),
  }
}

function resourceUsageMetrics(
  before: ReturnType<typeof process.resourceUsage>,
  after: ReturnType<typeof process.resourceUsage>,
): Pick<
  AgentBenchmarkReport['runtime'],
  'maxRssBytes' | 'cpuUserMs' | 'cpuSystemMs' | 'cpuTotalMs' | 'fsRead' | 'fsWrite'
> {
  const cpuUserMicros = after.userCPUTime - before.userCPUTime
  const cpuSystemMicros = after.systemCPUTime - before.systemCPUTime
  const fsRead = after.fsRead - before.fsRead
  const fsWrite = after.fsWrite - before.fsWrite
  const maxRssBytes = after.maxRSS * 1024
  if (
    !Number.isFinite(cpuUserMicros) || cpuUserMicros < 0
    || !Number.isFinite(cpuSystemMicros) || cpuSystemMicros < 0
    || !Number.isSafeInteger(fsRead) || fsRead < 0
    || !Number.isSafeInteger(fsWrite) || fsWrite < 0
    || !Number.isSafeInteger(maxRssBytes) || maxRssBytes < 1
  ) {
    throw new Error('benchmark process resource counters were not monotonic and finite')
  }
  return {
    maxRssBytes,
    cpuUserMs: round(cpuUserMicros / 1_000),
    cpuSystemMs: round(cpuSystemMicros / 1_000),
    cpuTotalMs: round((cpuUserMicros + cpuSystemMicros) / 1_000),
    fsRead,
    fsWrite,
  }
}

function validateMemoryUsage(value: unknown, context: string): NodeJS.MemoryUsage {
  const record = objectRecord(value, context)
  assertKeys(record, ['rss', 'heapTotal', 'heapUsed', 'external', 'arrayBuffers'], [], context)
  return {
    rss: nonnegativeInteger(record.rss, `${context}.rss`),
    heapTotal: nonnegativeInteger(record.heapTotal, `${context}.heapTotal`),
    heapUsed: nonnegativeInteger(record.heapUsed, `${context}.heapUsed`),
    external: nonnegativeInteger(record.external, `${context}.external`),
    arrayBuffers: nonnegativeInteger(record.arrayBuffers, `${context}.arrayBuffers`),
  }
}

function assertComparableInputs(
  current: AgentBenchmarkReport,
  baseline: AgentBenchmarkReport,
): void {
  compareInput('configurationFingerprint', current.configurationFingerprint, baseline.configurationFingerprint)
  const hostKeys: readonly (keyof AgentBenchmarkReport['host'])[] = [
    'platform',
    'arch',
    'node',
    'pnpm',
    'cpuCount',
    'memoryBytes',
  ]
  for (const key of hostKeys) compareInput(`host.${key}`, current.host[key], baseline.host[key])
  compareInput('parameters.iterations', current.parameters.iterations, baseline.parameters.iterations)
  compareInput('parameters.warmups', current.parameters.warmups, baseline.parameters.warmups)
  if (!sameNumbers(current.parameters.sizes, baseline.parameters.sizes)) {
    throw new Error('benchmark reports are not comparable: parameters.sizes mismatch')
  }
  compareInput('cliLauncher', current.cliLauncher, baseline.cliLauncher)
  if ((current.cli.length === 0) !== (baseline.cli.length === 0)) {
    throw new Error('benchmark reports are not comparable: CLI workload coverage mismatch')
  }
  if ((current.persistence.length === 0) !== (baseline.persistence.length === 0)) {
    throw new Error('benchmark reports are not comparable: persistence workload coverage mismatch')
  }
  for (const currentCase of current.cli) {
    const baselineCase = baseline.cli.find(item => item.command === currentCase.command)
    if (baselineCase === undefined) continue
    if (!sameStrings(currentCase.args, baselineCase.args)) {
      throw new Error(`benchmark reports are not comparable: cli.${currentCase.command}.args mismatch`)
    }
  }
  for (const baselineCase of baseline.cli) {
    if (!current.cli.some(item => item.command === baselineCase.command)) {
      throw new Error(`benchmark reports are not comparable: CLI workload ${baselineCase.command} is missing`)
    }
  }
  for (const currentCase of current.persistence) {
    if (!baseline.persistence.some(item => item.events === currentCase.events)) {
      throw new Error(`benchmark reports are not comparable: persistence workload ${String(currentCase.events)} is missing`)
    }
  }
  for (const baselineCase of baseline.persistence) {
    if (!current.persistence.some(item => item.events === baselineCase.events)) {
      throw new Error(`benchmark reports are not comparable: persistence workload ${String(baselineCase.events)} is missing`)
    }
  }
}

function compareInput(label: string, current: unknown, baseline: unknown): void {
  if (current !== baseline) {
    throw new Error(`benchmark reports are not comparable: ${label} mismatch`)
  }
}

function compareDistribution(
  current: BenchmarkDistribution,
  baseline: BenchmarkDistribution,
  label: string,
  maxRegressionPercent: number,
  failures: string[],
): void {
  for (const metric of DISTRIBUTION_METRIC_NAMES) {
    const currentValue = current[metric]
    const baselineValue = baseline[metric]
    if (currentValue > baselineValue * (1 + maxRegressionPercent / 100)) {
      failures.push(`${label}.${metric} regressed from ${String(baselineValue)} to ${String(currentValue)} (${String(maxRegressionPercent)}% allowance)`)
    }
  }
}

/** Compare one non-negative resource or wall-time metric to its baseline. */
function compareResourceMetric(
  current: number,
  baseline: number,
  label: string,
  maxRegressionPercent: number,
  failures: string[],
): void {
  const limit = baseline === 0 ? 0 : baseline * (1 + maxRegressionPercent / 100)
  if (current > limit) {
    failures.push(`${label} regressed from ${String(baseline)} to ${String(current)} (${String(maxRegressionPercent)}% allowance)`)
  }
}

function validateRegressionAllowance(value: number): void {
  if (!Number.isFinite(value) || value < 0) throw new Error('maxRegressionPercent must be a non-negative finite number')
}

function uniqueStrings(values: readonly string[], context: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${context} contains duplicate values`)
}

function uniqueNumbers(values: readonly number[], context: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${context} contains duplicate values`)
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function sameNumbers(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function positiveInteger(value: unknown, context: string): number {
  const result = nonNegativeSafeInteger(value, context)
  if (result < 1) throw new Error(`${context} must be a positive safe integer`)
  return result
}

function evenPositiveInteger(value: unknown, context: string): number {
  const result = positiveInteger(value, context)
  if (result % 2 !== 0) throw new Error(`${context} must be even`)
  return result
}

function nonnegativeInteger(value: unknown, context: string): number {
  return nonNegativeSafeInteger(value, context)
}

function positiveNumber(value: unknown, context: string): number {
  const result = finiteNumber(value, context)
  if (result <= 0) throw new Error(`${context} must be positive`)
  return result
}

function nonnegativeFiniteNumber(value: unknown, context: string): number {
  const result = finiteNumber(value, context)
  if (result < 0) throw new Error(`${context} must be non-negative`)
  return result
}

function finiteNumber(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${context} must be a finite number`)
  return value
}

function validateVersion(value: unknown, context: string): string {
  const result = validateNonEmptyString(value, context)
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(result)) {
    throw new Error(`${context} must be a semantic version`)
  }
  return result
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
      uniqueNumbers(sizes, 'sizes')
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
  /* jscpd:ignore-start */
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`--${label} must be a non-negative integer`)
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
      console.log(`  runtime: rss Δ ${String(report.runtime.rssDeltaMb)} MiB; max RSS ${String(report.runtime.maxRssBytes)} bytes; CPU ${String(report.runtime.cpuTotalMs)} ms; I/O ${String(report.runtime.fsRead)} reads/${String(report.runtime.fsWrite)} writes; event-loop p95 ${String(report.runtime.eventLoopDelayP95Ms)} ms`)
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
