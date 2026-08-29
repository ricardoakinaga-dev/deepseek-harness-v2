/** Measure the real incremental web watcher path without contacting a provider. */

import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { availableParallelism, totalmem } from 'node:os'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { join, resolve } from 'node:path'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from '../engineering/state-of-the-art-check.ts'
import { jsonText, writeJsonAtomically } from '../engineering/validation-utils.ts'
import { watchClientPlugins } from '../dev-web.ts'
import type { TsdownBundle } from 'tsdown'

/** Current Phase 5 web-performance report schema. */
export const PHASE5_WEB_PERFORMANCE_SCHEMA_VERSION = 1 as const

/** Target name for the incremental watcher fixture. */
export const PHASE5_WEB_PERFORMANCE_TARGET = 'linux-x64-tsdown-watch' as const

/** Default number of measured file edits. */
export const DEFAULT_WEB_PERFORMANCE_ITERATIONS = 5

/** Default incremental watcher polling interval. */
export const DEFAULT_WEB_PERFORMANCE_POLL_MS = 50

/** Default timeout for one incremental rebuild. */
export const DEFAULT_WEB_PERFORMANCE_TIMEOUT_MS = 30_000

/** Default output path for the web-performance report. */
export const DEFAULT_WEB_PERFORMANCE_OUTPUT = 'artifacts/engineering/phase5/web-performance.json'

/** One measured file-edit-to-bundle sample. */
export interface Phase5WebPerformanceSample {
  /** One-based edit number. */
  readonly iteration: number
  /** UTC time before the source write. */
  readonly startedAt: string
  /** UTC time after the rebuilt marker was observed. */
  readonly finishedAt: string
  /** Monotonic edit-to-bundle time. */
  readonly durationMs: number
  /** Process RSS after the rebuilt marker. */
  readonly rssBytes: number
  /** V8 heap used after the rebuilt marker. */
  readonly heapUsedBytes: number
  /** External allocation after the rebuilt marker. */
  readonly externalBytes: number
  /** Active Node resource names after the rebuilt marker. */
  readonly activeResources: readonly string[]
}

/** Percentile summary for one numeric sample family. */
export interface Phase5WebPerformancePercentiles {
  /** p50 value. */
  readonly p50: number
  /** p95 value. */
  readonly p95: number
  /** p99 value. */
  readonly p99: number
  /** Maximum value. */
  readonly max: number
}

/** The machine-readable web-performance report. */
export interface Phase5WebPerformanceReport {
  /** Report schema version. */
  readonly schemaVersion: typeof PHASE5_WEB_PERFORMANCE_SCHEMA_VERSION
  /** Report target. */
  readonly target: typeof PHASE5_WEB_PERFORMANCE_TARGET
  /** Report status; partial means the browser SSE/DOM path is not included. */
  readonly status: 'PROVEN' | 'PARTIAL' | 'FAILED' | 'NOT_RUN'
  /** Current checkout commit. */
  readonly commit: string
  /** Current non-ignored worktree fingerprint. */
  readonly worktreeFingerprint: string
  /** Worktree fingerprint algorithm. */
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  /** UTC report start. */
  readonly startedAt: string
  /** UTC report end. */
  readonly finishedAt: string
  /** Monotonic wall duration for the full measurement. */
  readonly durationMs: number
  /** Measurement inputs. */
  readonly parameters: {
    readonly iterations: number
    readonly pollIntervalMs: number
    readonly timeoutMs: number
  }
  /** Initial watcher build duration. */
  readonly startupMs: number
  /** Rebuild samples. */
  readonly samples: readonly Phase5WebPerformanceSample[]
  /** Latency percentiles. */
  readonly latencyMs: Phase5WebPerformancePercentiles
  /** RSS percentiles. */
  readonly rssBytes: Phase5WebPerformancePercentiles
  /** Heap percentiles. */
  readonly heapUsedBytes: Phase5WebPerformancePercentiles
  /** Linear slopes over the measured samples. */
  readonly slopes: {
    readonly latencyMsPerIteration: number
    readonly rssBytesPerIteration: number
    readonly heapBytesPerIteration: number
  }
  /** Resource counters before and after the watcher run. */
  readonly resourceUsage: {
    readonly fsReadBefore: number
    readonly fsReadAfter: number
    readonly fsWriteBefore: number
    readonly fsWriteAfter: number
    readonly userCpuMicros: number
    readonly systemCpuMicros: number
  }
  /** Event-loop delay p95 in milliseconds during the measurement. */
  readonly eventLoopP95Ms: number
  /** Host facts used to interpret this host-bound measurement. */
  readonly host: {
    readonly os: string
    readonly arch: string
    readonly node: string
    readonly cpuCount: number
    readonly memoryBytes: number
  }
  /** Explicit limitations and next evidence. */
  readonly limitations: readonly string[]
}

/** Options for one local watcher measurement. */
export interface Phase5WebPerformanceOptions {
  /** Repository root. */
  readonly repoRoot: string
  /** Number of source edits. */
  readonly iterations?: number
  /** Poll interval forwarded to the existing watcher. */
  readonly pollIntervalMs?: number
  /** Per-edit timeout. */
  readonly timeoutMs?: number
}

function percentile(values: readonly number[], rank: number): number {
  if (values.length === 0) throw new Error('cannot calculate a percentile for an empty sample set')
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.ceil(rank * sorted.length) - 1)
  return sorted[index] ?? 0
}

/** Calculate p50, p95, p99, and maximum for a non-empty numeric sample set. */
export function summarizeWebPerformance(values: readonly number[]): Phase5WebPerformancePercentiles {
  return { p50: percentile(values, 0.5), p95: percentile(values, 0.95), p99: percentile(values, 0.99), max: Math.max(...values) }
}

function slope(values: readonly number[]): number {
  if (values.length < 2) return 0
  const meanX = (values.length - 1) / 2
  const meanY = values.reduce((sum, value) => sum + value, 0) / values.length
  let numerator = 0
  let denominator = 0
  for (const [index, value] of values.entries()) {
    numerator += (index - meanX) * (value - meanY)
    denominator += (index - meanX) ** 2
  }
  return denominator === 0 ? 0 : numerator / denominator
}

function timestamp(): string {
  return new Date().toISOString()
}

function activeResources(): string[] {
  return typeof process.getActiveResourcesInfo === 'function' ? process.getActiveResourcesInfo().sort() : []
}

async function waitForMarker(path: string, marker: string, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    if ((await readFile(path, 'utf8')).includes(marker)) return
    await new Promise<void>((resolvePromise) => { setTimeout(resolvePromise, 10).unref() })
  }
  throw new Error(`watcher did not emit ${marker} within ${String(timeoutMs)}ms`)
}

async function settleWatcher(pollIntervalMs: number): Promise<void> {
  // tsdown's polling watcher compares file metadata on some supported filesystems
  // at one-second granularity, so a second edit needs a complete metadata tick.
  await new Promise<void>((resolvePromise) => { setTimeout(resolvePromise, Math.max(1_100, pollIntervalMs * 2)).unref() })
}

async function createFixture(
  repoRoot: string,
): Promise<{ readonly root: string; readonly sourcePath: string; readonly bundlePath: string }> {
  const root = await mkdtemp(join(repoRoot, '.phase5-web-watch-'))
  await symlink(join(repoRoot, 'node_modules'), join(root, 'node_modules'), 'dir')
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@dsh-test/phase5-web-watch', private: true, type: 'module' }))
  await writeFile(join(root, 'tsdown.config.ts'), `
import { defineConfig } from 'tsdown'
export default defineConfig({
  entry: { client: 'src.ts' }, outDir: 'lib', format: 'esm', platform: 'browser', dts: false, clean: false,
  outputOptions: { entryFileNames: 'client.js' },
})
`)
  const sourcePath = join(root, 'src.ts')
  const bundlePath = join(root, 'lib', 'client.js')
  await writeFile(sourcePath, 'export const marker = "phase5-initial"\n')
  return { root, sourcePath, bundlePath }
}

async function disposeBundles(bundles: readonly TsdownBundle[]): Promise<void> {
  const failures: unknown[] = []
  for (const bundle of bundles) {
    try {
      await bundle[Symbol.asyncDispose]()
    } catch (error) {
      failures.push(error)
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'web watcher cleanup failed')
}

/** Run the real incremental watcher fixture and collect host-bound metrics. */
export async function runPhase5WebPerformance(options: Phase5WebPerformanceOptions): Promise<Phase5WebPerformanceReport> {
  const iterations = options.iterations ?? DEFAULT_WEB_PERFORMANCE_ITERATIONS
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_WEB_PERFORMANCE_POLL_MS
  const timeoutMs = options.timeoutMs ?? DEFAULT_WEB_PERFORMANCE_TIMEOUT_MS
  if (!Number.isSafeInteger(iterations) || iterations < 1) throw new Error('iterations must be a positive integer')
  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1) throw new Error('pollIntervalMs must be a positive integer')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new Error('timeoutMs must be a positive integer')
  const identity = currentWorktreeIdentity(options.repoRoot)
  const startedAt = timestamp()
  const started = performance.now()
  const usageBefore = process.resourceUsage()
  const eventLoop = monitorEventLoopDelay({ resolution: 10 })
  eventLoop.enable()
  const fixture = await createFixture(options.repoRoot)
  let bundles: TsdownBundle[] = []
  const samples: Phase5WebPerformanceSample[] = []
  try {
    const startupStart = performance.now()
    bundles = await watchClientPlugins(fixture.root, ['.'], pollIntervalMs)
    const startupMs = Math.round((performance.now() - startupStart) * 1000) / 1000
    await settleWatcher(pollIntervalMs)
    for (let index = 1; index <= iterations; index += 1) {
      // Increase the payload size as well as changing its value. Some polling
      // backends coalesce same-sized writes whose timestamp resolution is
      // coarser than the configured interval; a monotonic size makes every
      // edit observable without adding an artificial sleep to the measurement.
      const marker = `phase5-edit-${String(index)}-${'x'.repeat(32 + index)}`
      const sampleStartedAt = timestamp()
      const sampleStart = performance.now()
      await writeFile(fixture.sourcePath, `export const marker = ${JSON.stringify(marker)}\n`)
      await waitForMarker(fixture.bundlePath, marker, timeoutMs)
      const memory = process.memoryUsage()
      samples.push({
        iteration: index,
        startedAt: sampleStartedAt,
        finishedAt: timestamp(),
        durationMs: Math.round((performance.now() - sampleStart) * 1000) / 1000,
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        externalBytes: memory.external,
        activeResources: activeResources(),
      })
      await settleWatcher(pollIntervalMs)
    }
    const usageAfter = process.resourceUsage()
    const finishedAt = timestamp()
    const latencies = samples.map(sample => sample.durationMs)
    const rss = samples.map(sample => sample.rssBytes)
    const heap = samples.map(sample => sample.heapUsedBytes)
    const eventLoopP95Ms = eventLoop.percentile(95) / 1_000_000
    eventLoop.disable()
    return {
      schemaVersion: PHASE5_WEB_PERFORMANCE_SCHEMA_VERSION,
      target: PHASE5_WEB_PERFORMANCE_TARGET,
      status: 'PARTIAL',
      commit: identity.commit,
      worktreeFingerprint: identity.worktreeFingerprint,
      fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
      startedAt,
      finishedAt,
      durationMs: Math.round((performance.now() - started) * 1000) / 1000,
      parameters: { iterations, pollIntervalMs, timeoutMs },
      startupMs,
      samples,
      latencyMs: summarizeWebPerformance(latencies),
      rssBytes: summarizeWebPerformance(rss),
      heapUsedBytes: summarizeWebPerformance(heap),
      slopes: { latencyMsPerIteration: slope(latencies), rssBytesPerIteration: slope(rss), heapBytesPerIteration: slope(heap) },
      resourceUsage: {
        fsReadBefore: usageBefore.fsRead,
        fsReadAfter: usageAfter.fsRead,
        fsWriteBefore: usageBefore.fsWrite,
        fsWriteAfter: usageAfter.fsWrite,
        userCpuMicros: usageAfter.userCPUTime - usageBefore.userCPUTime,
        systemCpuMicros: usageAfter.systemCPUTime - usageBefore.systemCPUTime,
      },
      eventLoopP95Ms,
      host: { os: process.platform, arch: process.arch, node: process.version, cpuCount: availableParallelism(), memoryBytes: totalmem() },
      limitations: [
        'This fixture measures file edit to incremental bundle rebuild; browser SSE and DOM paint are not included.',
        'The all-package watcher budget and browser HMR path require a separate real web run.',
        'This host-bound result is not a cross-machine performance baseline.',
      ],
    }
  } finally {
    eventLoop.disable()
    try {
      await disposeBundles(bundles)
    } finally {
      await rm(fixture.root, { recursive: true, force: true })
    }
  }
}

/** Validate the internal consistency of a completed web-performance report. */
export function validatePhase5WebPerformanceReport(report: Phase5WebPerformanceReport): void {
  if (report.samples.length === 0) throw new Error('web-performance report has no samples')
  const latencies = report.samples.map(sample => sample.durationMs)
  const summary = summarizeWebPerformance(latencies)
  if (report.latencyMs.p50 !== summary.p50 || report.latencyMs.p95 !== summary.p95 || report.latencyMs.p99 !== summary.p99) throw new Error('web-performance latency percentiles are inconsistent')
  if (report.parameters.iterations !== report.samples.length) throw new Error('web-performance sample count does not match iterations')
}

function main(): void {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const parsed = parseArgs({
    args,
    options: {
      iterations: { type: 'string', default: String(DEFAULT_WEB_PERFORMANCE_ITERATIONS) },
      poll: { type: 'string', default: String(DEFAULT_WEB_PERFORMANCE_POLL_MS) },
      timeout: { type: 'string', default: String(DEFAULT_WEB_PERFORMANCE_TIMEOUT_MS) },
      output: { type: 'string', default: DEFAULT_WEB_PERFORMANCE_OUTPUT },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })
  const reportPromise = runPhase5WebPerformance({
    repoRoot: resolve(import.meta.dirname, '../..'),
    iterations: Number(parsed.values.iterations),
    pollIntervalMs: Number(parsed.values.poll),
    timeoutMs: Number(parsed.values.timeout),
  })
  void reportPromise.then((report) => {
    validatePhase5WebPerformanceReport(report)
    writeJsonAtomically(resolve(import.meta.dirname, '../..', parsed.values.output), report)
    process.stdout.write(parsed.values.json ? jsonText(report) : `phase5 web performance: ${String(report.samples.length)} edits; p95 ${String(report.latencyMs.p95)}ms; status ${report.status}\n`)
  }).catch((error: unknown) => {
    process.stderr.write(`phase5 web performance: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}

if (import.meta.main) main()
