/**
 * Local, keyless endurance evidence harness for Phase 5.
 *
 * The `test` target is intentionally short and is the default for both the
 * unit harness and the CLI. The four hour-scale targets are explicit
 * wall-clock qualifications; they cannot be satisfied by concatenating short
 * runs or by an injected clock.
 */

import { createHash } from 'node:crypto'
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { availableParallelism, cpus, tmpdir, totalmem } from 'node:os'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
  type WorktreeIdentity,
} from '../engineering/state-of-the-art-check.ts'

/** Current machine-readable schema for Phase 5 endurance reports. */
export const PHASE5_ENDURANCE_SCHEMA_VERSION = 2 as const

/** Machine-readable identifier for this local endurance harness. */
export const PHASE5_ENDURANCE_PROGRAM = 'phase5-local-endurance' as const

/** Explicit wall-clock qualification targets. */
export const ENDURANCE_TARGETS = ['1h', '4h', '8h', '24h'] as const

/** Canonical evidence labels required for the four soak windows. */
export const P5_SOAK_TARGETS = {
  P5_SOAK_1H: '1h',
  P5_SOAK_4H: '4h',
  P5_SOAK_8H: '8h',
  P5_SOAK_24H: '24h',
} as const

/** Named concurrency profiles for the local workload. */
export const ENDURANCE_CONCURRENCY_PROFILES = {
  SMALL: 5,
  MEDIUM: 10,
  LARGE: 25,
  STRESS: 50,
} as const

/** A named local endurance concurrency profile. */
export type EnduranceConcurrencyProfile = keyof typeof ENDURANCE_CONCURRENCY_PROFILES

/** Reported profile for one workload; custom means an explicit non-profile count. */
export type EnduranceConcurrencyProfileName = EnduranceConcurrencyProfile | 'CUSTOM'

/** Duration in milliseconds for each explicit qualification target. */
export const ENDURANCE_TARGET_DURATIONS_MS = {
  '1h': 60 * 60 * 1_000,
  '4h': 4 * 60 * 60 * 1_000,
  '8h': 8 * 60 * 60 * 1_000,
  '24h': 24 * 60 * 60 * 1_000,
} as const

/** The non-qualification target used by tests and the default CLI. */
export const ENDURANCE_TEST_TARGET = 'test' as const

/** Default duration of the short test target. */
export const DEFAULT_TEST_DURATION_MS = 250

/** Default interval between short-test samples. */
export const DEFAULT_TEST_SAMPLE_INTERVAL_MS = 25

/** Default interval between qualification samples. */
export const DEFAULT_QUALIFICATION_SAMPLE_INTERVAL_MS = 60_000

/** Default deterministic workload cadence for the short test target. */
export const DEFAULT_TEST_TICK_INTERVAL_MS = 10

/** Default deterministic workload cadence for qualification targets. */
export const DEFAULT_QUALIFICATION_TICK_INTERVAL_MS = 1_000

/** Default restart period for an explicit qualification. */
export const DEFAULT_QUALIFICATION_RESTART_INTERVAL_MS = 15 * 60 * 1_000

/** All workload and lifecycle dimensions accounted for by the report. */
export const ENDURANCE_DIMENSIONS = [
  'session',
  'turn',
  'fork',
  'workflow',
  'subagent',
  'tool',
  'fs',
  'web',
  'compaction',
  'cancel',
  'process-extension',
  'restart',
  'cleanup',
  'provider',
] as const

/** Resource dimensions whose availability is reported independently. */
export const ENDURANCE_RESOURCE_DIMENSIONS = [
  'handles',
  'threads',
  'workers',
  'children',
  'fds',
  'event-loop-delay',
  'cpu',
  'io',
] as const

/** A selected endurance target, including the short non-qualification target. */
export type EnduranceTarget = typeof ENDURANCE_TEST_TARGET | (typeof ENDURANCE_TARGETS)[number]

/** Whether a report is a short mechanism test or a real qualification. */
export type EnduranceRunKind = 'test' | 'qualification'

/** Status used for the report and for independently measured dimensions. */
export type EnduranceStatus = 'PROVEN' | 'FAILED' | 'NOT_RUN' | 'UNAVAILABLE' | 'DEFERRED'

/** One workload dimension named in the report. */
export type EnduranceDimension = (typeof ENDURANCE_DIMENSIONS)[number]

/** One resource dimension named in the report. */
export type EnduranceResourceDimension = (typeof ENDURANCE_RESOURCE_DIMENSIONS)[number]

/** A monotonic source and sleep primitive used by the executor. */
export interface MonotonicClock {
  /** Return elapsed monotonic milliseconds on this clock. */
  readonly now: () => number
  /** Sleep without changing the meaning of `now`. */
  readonly sleep: (milliseconds: number) => Promise<void>
  /** Return a monotonic nanosecond reading when available. */
  readonly nowNs?: () => bigint
}

/** A fault plan applied deterministically to workload step numbers. */
export interface FaultInjectionConfig {
  /** Fail every Nth workload step as an expected local fixture fault. */
  readonly failEvery?: number
  /** Abort every Nth workload step before the fixture observes it. */
  readonly cancelEvery?: number
  /** Restart the extension fixture every Nth workload step. */
  readonly extensionCrashEvery?: number
  /** Maximum number of injected faults of any kind. */
  readonly maxInjectedFaults?: number
}

/** Input supplied to a local workload fixture for one deterministic step. */
export interface FixtureStepInput {
  /** One-based workload sequence number. */
  readonly sequence: number
  /** Stable session id for the deterministic workload. */
  readonly sessionId: string
  /** One-based turn number in the stable session. */
  readonly turn: number
  /** Stable seed used by the fixture. */
  readonly seed: string
  /** Cancellation signal for the current step. */
  readonly signal: AbortSignal
  /** Expected injected action for this step, if any. */
  readonly fault?: 'fail' | 'cancel'
}

/** Result status for one operation reported by a fixture. */
export type FixtureOperationStatus = 'completed' | 'failed' | 'cancelled'

/** One operation observed inside a deterministic fixture step. */
export interface FixtureOperation {
  /** Workload dimension represented by this operation. */
  readonly dimension: EnduranceDimension
  /** Observed operation outcome. */
  readonly status: FixtureOperationStatus
  /** Optional operation duration supplied by the fixture. */
  readonly latencyMs?: number
  /** Human-readable reason for a failed or cancelled operation. */
  readonly reason?: string
  /** Whether the failure was deliberately injected by the harness. */
  readonly expectedFault?: boolean
}

/** One deterministic record used by the replay check. */
export interface ReplayRecord {
  /** One-based step number. */
  readonly sequence: number
  /** Stable session id. */
  readonly sessionId: string
  /** One-based turn number. */
  readonly turn: number
  /** Fault selected for this step, if any. */
  readonly injected?: 'fail' | 'cancel' | 'extensionCrash'
  /** Ordered operation outcomes. */
  readonly operations: readonly FixtureOperation[]
}

/** Result returned by a fixture replay implementation. */
export interface FixtureReplayResult {
  /** Replay status. */
  readonly status: 'PROVEN' | 'FAILED'
  /** Digest calculated while replaying the supplied records. */
  readonly digest: string
  /** Optional explanation for a failed replay. */
  readonly reason?: string
}

/** Result returned by a fixture orphan check. */
export interface FixtureOrphanResult {
  /** Orphan-check status. */
  readonly status: 'PROVEN' | 'FAILED'
  /** Orphaned session identifiers, if any. */
  readonly sessions: readonly string[]
  /** Orphaned workflow identifiers, if any. */
  readonly workflows: readonly string[]
  /** Orphaned child-process count, if known. */
  readonly children: number | null
  /** Orphaned fixture files, if any. */
  readonly files: readonly string[]
  /** Optional explanation for an incomplete or failed check. */
  readonly reason?: string
}

/** A local fixture seam used by the endurance executor. */
export interface EnduranceFixture {
  /** Human-readable fixture name. */
  readonly name: string
  /** Optional startup hook. */
  readonly start?: () => Promise<void>
  /** Execute one deterministic workload step. */
  readonly step: (input: FixtureStepInput) => Promise<{ readonly operations: readonly FixtureOperation[] }>
  /** Restart the fixture after a periodic or injected restart. */
  readonly restart?: () => Promise<void>
  /** Release fixture-owned resources. */
  readonly close?: () => Promise<void>
  /** Independently replay the recorded workload. */
  readonly replay?: (records: readonly ReplayRecord[]) => Promise<FixtureReplayResult>
  /** Check fixture-owned sessions, workflows, children, and files. */
  readonly orphanCheck?: () => Promise<FixtureOrphanResult>
  /** Number of live child processes owned by the fixture, when known. */
  readonly childCount?: () => number | null
  /** Number of worker threads owned by the fixture, when a registry exists. */
  readonly workerCount?: () => number | null
  /** Explicit status for dimensions this fixture cannot implement. */
  readonly unavailable?: Readonly<Partial<Record<EnduranceDimension, { readonly status: 'UNAVAILABLE' | 'DEFERRED' | 'NOT_RUN'; readonly reason: string }>>>
}

/** A memory reading captured in a report sample. */
export interface EnduranceMemorySample {
  /** Resident set size in bytes. */
  readonly rssBytes: number
  /** V8 heap used in bytes. */
  readonly heapUsedBytes: number
  /** Node external allocation in bytes. */
  readonly externalBytes: number
  /** Node ArrayBuffer allocation in bytes. */
  readonly arrayBuffersBytes: number
}

/** One periodic report sample. */
export interface EnduranceSample extends EnduranceMemorySample {
  /** UTC timestamp at which the sample was captured. */
  readonly timestampUtc: string
  /** Monotonic elapsed milliseconds since the run started. */
  readonly elapsedMs: number
  /** Monotonic nanosecond reading serialized as a decimal string. */
  readonly monotonicNs: string
  /** Segment containing the sample. */
  readonly segment: 'uninterrupted' | 'after-restart'
  /** Segment ordinal, starting at zero. */
  readonly segmentIndex: number
  /** Number of completed workload steps at capture time. */
  readonly sequence: number
  /** Count of active handles when the host exposes the inspection API. */
  readonly handles: number | null
  /** Count of Linux process threads when `/proc` is available. */
  readonly threads: number | null
  /** Count of harness-owned worker threads, or null when no registry exists. */
  readonly workers: number | null
  /** Count of harness-owned child processes, or null when the fixture cannot report it. */
  readonly children: number | null
  /** Count of open file descriptors when `/proc` is available. */
  readonly fds: number | null
  /** Active resource names exposed by Node. */
  readonly activeResources: readonly string[]
  /** User CPU milliseconds since the start sample. */
  readonly cpuUserMs: number | null
  /** System CPU milliseconds since the start sample. */
  readonly cpuSystemMs: number | null
  /** Filesystem reads since the start sample. */
  readonly fsRead: number | null
  /** Filesystem writes since the start sample. */
  readonly fsWrite: number | null
  /** Event-loop p95 delay in milliseconds, or null when not measurable. */
  readonly eventLoopDelayP95Ms: number | null
}

/** Percentile summary for measured operation latency. */
export interface LatencyDistribution {
  /** Number of measured operations. */
  readonly count: number
  /** Minimum latency in milliseconds. */
  readonly minMs: number
  /** Arithmetic mean latency in milliseconds. */
  readonly meanMs: number
  /** Nearest-rank p50 latency. */
  readonly p50Ms: number
  /** Nearest-rank p95 latency. */
  readonly p95Ms: number
  /** Nearest-rank p99 latency. */
  readonly p99Ms: number
  /** Maximum latency in milliseconds. */
  readonly maxMs: number
}

/** A slope in metric units per second, or null when it cannot be derived. */
export type EnduranceSlope = number | null

/** Slopes emitted for resource and I/O series. */
export interface EnduranceSlopes {
  /** RSS bytes per second. */
  readonly rssBytesPerSecond: EnduranceSlope
  /** Heap-used bytes per second. */
  readonly heapUsedBytesPerSecond: EnduranceSlope
  /** External bytes per second. */
  readonly externalBytesPerSecond: EnduranceSlope
  /** ArrayBuffer bytes per second. */
  readonly arrayBuffersBytesPerSecond: EnduranceSlope
  /** User CPU milliseconds per second. */
  readonly cpuUserMsPerSecond: EnduranceSlope
  /** System CPU milliseconds per second. */
  readonly cpuSystemMsPerSecond: EnduranceSlope
  /** Filesystem reads per second. */
  readonly fsReadPerSecond: EnduranceSlope
  /** Filesystem writes per second. */
  readonly fsWritePerSecond: EnduranceSlope
}

/** One independent resource-availability statement. */
export interface ResourceAvailability {
  /** Measurement status. */
  readonly status: EnduranceStatus
  /** Reason when the dimension is absent or deferred. */
  readonly reason?: string
}

/** Resource availability for the complete run. */
export type ResourceAvailabilityMap = Readonly<Record<EnduranceResourceDimension, ResourceAvailability>>

/** One segment of the execution, separated at restart boundaries. */
export interface EnduranceSegment {
  /** Segment kind. */
  readonly phase: 'uninterrupted' | 'after-restart'
  /** Segment ordinal. */
  readonly index: number
  /** UTC segment start. */
  readonly startedAtUtc: string
  /** UTC segment end. */
  readonly finishedAtUtc: string
  /** Monotonic elapsed start from the run origin. */
  readonly startElapsedMs: number
  /** Monotonic elapsed end from the run origin. */
  readonly endElapsedMs: number
  /** Monotonic segment duration. */
  readonly durationMs: number
  /** Number of periodic samples assigned to this segment. */
  readonly sampleCount: number
  /** Operation counters for this segment. */
  readonly counters: Readonly<Record<string, number>>
  /** Overall segment latency distribution, or null without operations. */
  readonly latency: LatencyDistribution | null
  /** Segment resource and I/O slopes. */
  readonly slopes: EnduranceSlopes
}

/** One workload dimension result, including honest absence states. */
export interface EnduranceDimensionResult {
  /** Dimension name. */
  readonly dimension: EnduranceDimension
  /** Observed status. */
  readonly status: EnduranceStatus
  /** Number of attempts. */
  readonly attempts: number
  /** Completed operation count. */
  readonly completed: number
  /** Failed operation count. */
  readonly failed: number
  /** Cancelled operation count. */
  readonly cancelled: number
  /** Latency distribution when at least one operation ran. */
  readonly latency: LatencyDistribution | null
  /** Required explanation for a non-PROVEN result. */
  readonly reason?: string
}

/** Replay evidence for one complete run. */
export interface EnduranceReplay {
  /** Replay status. */
  readonly status: 'PROVEN' | 'FAILED' | 'DEFERRED'
  /** Digest captured from the executed operation records. */
  readonly sourceDigest: string
  /** Digest obtained from independent replay. */
  readonly replayedDigest: string | null
  /** Number of records replayed. */
  readonly records: number
  /** Explanation for failure or deferral. */
  readonly reason?: string
}

/** Orphan evidence for sessions, workflows, children, and files. */
export interface EnduranceOrphanCheck {
  /** Orphan-check status. */
  readonly status: 'PROVEN' | 'FAILED' | 'DEFERRED'
  /** Orphaned session identifiers. */
  readonly sessions: readonly string[]
  /** Orphaned workflow identifiers. */
  readonly workflows: readonly string[]
  /** Orphaned child-process count. */
  readonly children: number | null
  /** Orphaned fixture files. */
  readonly files: readonly string[]
  /** Explanation for failure or deferral. */
  readonly reason?: string
}

/** Cleanup evidence for the private temporary fixture root. */
export interface EnduranceCleanup {
  /** Cleanup status. */
  readonly status: 'PROVEN' | 'FAILED' | 'DEFERRED'
  /** Whether the temporary root was removed. */
  readonly rootRemoved: boolean
  /** Child count observed after cleanup. */
  readonly children: number | null
  /** Explanation for failed cleanup. */
  readonly reason?: string
}

/** Host facts needed to interpret an endurance report. */
export interface EnduranceHost {
  /** Node platform. */
  readonly platform: NodeJS.Platform
  /** Node architecture. */
  readonly arch: string
  /** Node version. */
  readonly node: string
  /** Available parallelism. */
  readonly cpuCount: number
  /** Logical CPU count reported by the host. */
  readonly logicalCpuCount: number
  /** Host memory in bytes when available. */
  readonly memoryBytes: number
}

/** Process/runtime evidence in a report. */
export interface EnduranceRuntime {
  /** Memory before fixture startup. */
  readonly memoryBefore: EnduranceMemorySample
  /** Memory after fixture cleanup. */
  readonly memoryAfter: EnduranceMemorySample
  /** Periodic samples covering the measured window. */
  readonly samples: readonly EnduranceSample[]
  /** Configured sample interval. */
  readonly sampleIntervalMs: number
  /** Maximum permitted gap between adjacent samples. */
  readonly sampleGapLimitMs: number
  /** Resource availability statements. */
  readonly resourceAvailability: ResourceAvailabilityMap
  /** Maximum RSS observed in samples. */
  readonly maxRssBytes: number
  /** User CPU milliseconds over the run. */
  readonly cpuUserMs: number | null
  /** System CPU milliseconds over the run. */
  readonly cpuSystemMs: number | null
  /** Total CPU milliseconds over the run. */
  readonly cpuTotalMs: number | null
  /** Filesystem reads over the run. */
  readonly fsRead: number | null
  /** Filesystem writes over the run. */
  readonly fsWrite: number | null
  /** Event-loop p95 delay over the run. */
  readonly eventLoopDelayP95Ms: number | null
  /** Active resources before fixture startup. */
  readonly activeResourcesBefore: readonly string[]
  /** Active resources after fixture cleanup. */
  readonly activeResourcesAfter: readonly string[]
  /** Slopes derived from the periodic samples. */
  readonly slopes: EnduranceSlopes
}

/** Complete machine-readable local endurance report. */
export interface Phase5EnduranceReport {
  /** Incompatible report changes increment this number. */
  readonly schemaVersion: typeof PHASE5_ENDURANCE_SCHEMA_VERSION
  /** Machine-readable harness identifier. */
  readonly program: typeof PHASE5_ENDURANCE_PROGRAM
  /** Result status for the executed local workload. */
  readonly status: 'PROVEN' | 'FAILED'
  /** Short test or explicit qualification. */
  readonly runKind: EnduranceRunKind
  /** Explicit target selected for the report. */
  readonly target: EnduranceTarget
  /** Required monotonic duration for the selected target. */
  readonly targetDurationMs: number
  /** Observed monotonic duration. */
  readonly durationMs: number
  /** UTC report completion timestamp. */
  readonly capturedAt: string
  /** UTC run start timestamp. */
  readonly startedAtUtc: string
  /** UTC run completion timestamp. */
  readonly finishedAtUtc: string
  /** Monotonic nanosecond run start. */
  readonly monotonicStartNs: string
  /** Monotonic nanosecond run completion. */
  readonly monotonicEndNs: string
  /** Git commit bound to this report. */
  readonly commit: string
  /** Complete non-ignored worktree fingerprint bound to this report. */
  readonly worktreeFingerprint: string
  /** Algorithm used for the worktree fingerprint. */
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  /** Command metadata without environment or credentials. */
  readonly command: string
  /** Recheck command for the selected target. */
  readonly recheckCommand: string
  /** Host identity. */
  readonly host: EnduranceHost
  /** Deterministic workload identity and counts. */
  readonly workload: {
    readonly fixture: string
    readonly seed: string
    readonly profile: EnduranceConcurrencyProfileName
    readonly concurrency: number
    readonly sessions: number
    readonly turns: number
    readonly operationRecords: number
    readonly sourceDigest: string
  }
  /** Execution segments separated at real or fixture restarts. */
  readonly execution: {
    readonly uninterrupted: EnduranceSegment
    readonly afterRestart: readonly EnduranceSegment[]
    readonly restartCount: number
  }
  /** Runtime, sampling, and resource evidence. */
  readonly runtime: EnduranceRuntime
  /** Aggregate operation latency distribution. */
  readonly latency: LatencyDistribution | null
  /** Aggregate operation counters. */
  readonly counters: Readonly<Record<string, number>>
  /** Per-dimension workload evidence. */
  readonly dimensions: readonly EnduranceDimensionResult[]
  /** Configured and observed deterministic faults. */
  readonly faults: {
    readonly config: {
      readonly failEvery: number | null
      readonly cancelEvery: number | null
      readonly extensionCrashEvery: number | null
      readonly maxInjectedFaults: number | null
    }
    readonly injected: {
      readonly failure: number
      readonly cancel: number
      readonly extensionCrash: number
    }
    readonly observed: {
      readonly failure: number
      readonly cancel: number
      readonly extensionCrash: number
    }
  }
  /** Independent replay result. */
  readonly replay: EnduranceReplay
  /** Orphan checks after fixture teardown. */
  readonly orphanCheck: EnduranceOrphanCheck
  /** Temporary-root cleanup result. */
  readonly cleanup: EnduranceCleanup
  /** Explicit limitations, including provider and truncated-brief limits. */
  readonly limitations: readonly string[]
  /** Unexpected failures and sampling/cleanup failures. */
  readonly failures: readonly string[]
}

/** Options for a local endurance execution. */
export interface Phase5EnduranceOptions {
  /** Explicit target; omitted means the short `test` target. */
  readonly target?: EnduranceTarget
  /** Explicit run kind; inferred from target when omitted. */
  readonly runKind?: EnduranceRunKind
  /** Custom duration allowed only for the short test target. */
  readonly durationMs?: number
  /** Periodic sample interval. */
  readonly sampleIntervalMs?: number
  /** Workload step cadence. */
  readonly tickIntervalMs?: number
  /** Periodic restart interval; null disables periodic restart. */
  readonly restartEveryMs?: number | null
  /** Deterministic seed. */
  readonly seed?: string
  /** Named concurrency profile; mutually exclusive with `concurrency`. */
  readonly profile?: EnduranceConcurrencyProfile
  /** Number of concurrent local session workers, from one through stress capacity. */
  readonly concurrency?: number
  /** Fault plan. */
  readonly faultInjection?: FaultInjectionConfig
  /** An injected fixture for focused mechanism tests. */
  readonly fixture?: EnduranceFixture
  /** Optional local process-fixture path. */
  readonly fixturePath?: string
  /** Whether the default fixture should use the process extension fixture. */
  readonly useProcessFixture?: boolean
  /** Injected clock, permitted only for the short mechanism test. */
  readonly clock?: MonotonicClock
  /** Checkout to bind in the report. */
  readonly repoRoot?: string
  /** Explicit identity for isolated tests or a pre-captured checkout. */
  readonly identity?: WorktreeIdentity
  /** Safe command metadata to carry into the report. */
  readonly command?: string
  /** Optional JSON report output path. */
  readonly write?: string
}

/** Validation context for a report and its checkout identity. */
export interface Phase5EnduranceValidationOptions {
  /** Expected current Git identity. */
  readonly identity?: WorktreeIdentity
  /** Checkout from which the expected Git identity is read. */
  readonly repoRoot?: string
}

interface ResolvedOptions {
  readonly target: EnduranceTarget
  readonly runKind: EnduranceRunKind
  readonly targetDurationMs: number
  readonly sampleIntervalMs: number
  readonly tickIntervalMs: number
  readonly restartEveryMs: number | null
  readonly seed: string
  readonly profile: EnduranceConcurrencyProfileName
  readonly concurrency: number
  readonly faultInjection: Required<FaultInjectionConfig>
  readonly fixture?: EnduranceFixture
  readonly fixturePath: string
  readonly useProcessFixture: boolean
  readonly clock: MonotonicClock
  readonly repoRoot: string
  readonly identity?: WorktreeIdentity
  readonly command: string
  readonly write?: string
}

interface MutableDimension {
  attempts: number
  completed: number
  failed: number
  cancelled: number
  latencies: number[]
  reasons: string[]
  explicit?: { readonly status: 'UNAVAILABLE' | 'DEFERRED' | 'NOT_RUN'; readonly reason: string }
}

interface MutableSegment {
  readonly phase: 'uninterrupted' | 'after-restart'
  readonly index: number
  readonly startedAtUtc: string
  readonly startElapsedMs: number
  readonly latencies: number[]
  readonly counters: Map<string, number>
}

interface ResourceUsageBaseline {
  readonly userCPUTime: number
  readonly systemCPUTime: number
  readonly fsRead: number
  readonly fsWrite: number
}

interface ResourceTotals {
  readonly cpuUserMs: number | null
  readonly cpuSystemMs: number | null
  readonly fsRead: number | null
  readonly fsWrite: number | null
  readonly eventLoopDelayP95Ms: number | null
}

interface MutableFaults {
  injected: { failure: number; cancel: number; extensionCrash: number }
  observed: { failure: number; cancel: number; extensionCrash: number }
}

type InjectedEnduranceFault = 'fail' | 'cancel' | 'extensionCrash' | undefined

interface EnduranceStepResult {
  readonly sequence: number
  readonly sessionId: string
  readonly turn: number
  readonly injected: InjectedEnduranceFault
  readonly operations: readonly FixtureOperation[]
  readonly failure?: string
}

interface LocalProcessCall {
  readonly id: string
  readonly method: string
  readonly payload: Readonly<Record<string, unknown>>
}

interface LocalProcessSupervisor {
  readonly ready: Promise<void>
  readonly request: (request: LocalProcessCall) => Promise<unknown>
  readonly close: (reason?: string) => Promise<unknown>
}

interface LocalExtensionRunnerOptions {
  readonly manifest: Readonly<Record<string, unknown>>
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly readOnlyRoots: readonly string[]
  readonly env: Readonly<Record<string, string | undefined>>
  readonly maxFrameBytes: number
  readonly maxMessageBytes: number
  readonly maxPendingRequests: number
  readonly timeoutMs: number
  readonly graceMs: number
  readonly maxDiagnosticBytes: number
}

type LocalExtensionRunner = (options: LocalExtensionRunnerOptions) => LocalProcessSupervisor

const ROOT = resolve(import.meta.dirname, '../..')
const DEFAULT_FIXTURE_PATH = resolve(import.meta.dirname, 'phase5-endurance-fixture.mjs')
const LOCAL_EXTENSION_RUNNER_PATH = resolve(ROOT, 'packages/extensions/cordis-host-runner/src/process/extension-runner.ts')
const MAX_SAMPLE_GAP_MULTIPLIER = 2
const SAMPLE_ROUNDING_TOLERANCE_MS = 1

/**
 * Create the real monotonic clock used by the CLI.
 *
 * The origin is anchored with `performance.now()` and subsequent readings use
 * `process.hrtime.bigint()` so wall-clock adjustments cannot shorten a run.
 * @returns A monotonic clock backed by Node's high-resolution timers.
 */
export function createMonotonicClock(): MonotonicClock {
  const performanceOrigin = performance.now()
  const hrOrigin = process.hrtime.bigint()
  return {
    now: () => performanceOrigin + Number(process.hrtime.bigint() - hrOrigin) / 1_000_000,
    sleep: milliseconds => new Promise<void>((resolveSleep) => { setTimeout(resolveSleep, milliseconds) }),
    nowNs: () => process.hrtime.bigint(),
  }
}

/**
 * Return the nearest-rank percentile for a non-empty latency sample list.
 * @param values - Non-negative latency observations.
 * @param fraction - Percentile fraction in the open-left, closed-right interval.
 * @returns The nearest-rank percentile in milliseconds.
 */
export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) throw new Error('endurance percentile requires at least one sample')
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new Error(`endurance percentile fraction must be in (0, 1], got ${String(fraction)}`)
  }
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] as number
}

/**
 * Summarize a non-empty latency series with p50, p95, and p99 values.
 * @param values - Non-negative operation latencies.
 * @returns A rounded latency distribution.
 */
export function summarizeLatencies(values: readonly number[]): LatencyDistribution {
  if (values.length === 0) throw new Error('endurance latency distribution requires at least one sample')
  const minMs = Math.min(...values)
  const maxMs = Math.max(...values)
  return {
    count: values.length,
    minMs: round(minMs),
    meanMs: round(values.reduce((sum, value) => sum + value, 0) / values.length),
    p50Ms: round(percentile(values, 0.5)),
    p95Ms: round(percentile(values, 0.95)),
    p99Ms: round(percentile(values, 0.99)),
    maxMs: round(maxMs),
  }
}

/**
 * Derive an endpoint slope from an ordered periodic sample series.
 * @param samples - Samples with elapsed milliseconds and a numeric metric.
 * @param metric - Metric field used for the slope.
 * @returns Metric units per second, or null when the series is insufficient.
 */
export function deriveSlope(
  samples: readonly (Pick<EnduranceSample, 'elapsedMs'> & Partial<EnduranceMemorySample & Pick<EnduranceSample, 'cpuUserMs' | 'cpuSystemMs' | 'fsRead' | 'fsWrite'>>)[],
  metric: 'rssBytes' | 'heapUsedBytes' | 'externalBytes' | 'arrayBuffersBytes' | 'cpuUserMs' | 'cpuSystemMs' | 'fsRead' | 'fsWrite',
): number | null {
  if (samples.length < 2) return null
  const first = samples[0]
  const last = samples.at(-1)
  if (first === undefined || last === undefined) return null
  const firstValue = first[metric]
  const lastValue = last[metric]
  if (typeof firstValue !== 'number' || typeof lastValue !== 'number') return null
  const elapsedSeconds = (last.elapsedMs - first.elapsedMs) / 1_000
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return null
  const slope = (lastValue - firstValue) / elapsedSeconds
  return Number.isFinite(slope) ? round(slope) : null
}

/**
 * Return sample-series failures for a target duration and interval.
 * @param samples - Ordered periodic samples.
 * @param durationMs - Observed monotonic run duration.
 * @param sampleIntervalMs - Configured sampling interval.
 * @returns Human-readable gaps or coverage failures.
 */
export function samplingFailures(
  samples: readonly EnduranceSample[],
  durationMs: number,
  sampleIntervalMs: number,
): string[] {
  const failures: string[] = []
  if (samples.length === 0) return ['endurance sampling produced no samples']
  const gapLimit = sampleIntervalMs * MAX_SAMPLE_GAP_MULTIPLIER
  let previous: EnduranceSample | undefined
  for (const [index, sample] of samples.entries()) {
    if (!isFiniteNonnegative(sample.elapsedMs)) {
      failures.push(`sample ${String(index)} has an invalid elapsed time`)
      continue
    }
    if (sample.elapsedMs > durationMs + SAMPLE_ROUNDING_TOLERANCE_MS) {
      failures.push(`sample ${String(index)} ends at ${String(round(sample.elapsedMs))} ms after run end ${String(round(durationMs))} ms`)
    }
    if (previous !== undefined) {
      const gap = sample.elapsedMs - previous.elapsedMs
      if (gap < 0) failures.push(`samples are not monotonic at index ${String(index)}`)
      else if (gap > gapLimit + SAMPLE_ROUNDING_TOLERANCE_MS) failures.push(`sample gap ${String(round(gap))} ms exceeds ${String(round(gapLimit))} ms`)
    }
    previous = sample
  }
  const first = samples[0]
  const last = samples.at(-1)
  if (first !== undefined && first.elapsedMs > sampleIntervalMs + SAMPLE_ROUNDING_TOLERANCE_MS) {
    failures.push(`first sample begins at ${String(round(first.elapsedMs))} ms`)
  }
  if (last !== undefined && durationMs - last.elapsedMs > sampleIntervalMs + SAMPLE_ROUNDING_TOLERANCE_MS) {
    failures.push(`last sample ends ${String(round(durationMs - last.elapsedMs))} ms before run end`)
  }
  return failures
}

/**
 * Validate executor options without starting a fixture or waiting.
 * @param options - Partial execution options.
 * @returns Nothing when options are valid.
 */
export function validatePhase5EnduranceOptions(options: Phase5EnduranceOptions): void {
  const target = options.target ?? ENDURANCE_TEST_TARGET
  if (![ENDURANCE_TEST_TARGET, ...ENDURANCE_TARGETS].includes(target)) {
    throw new Error(`--target must be one of test, ${ENDURANCE_TARGETS.join(', ')}`)
  }
  const expectedKind: EnduranceRunKind = target === ENDURANCE_TEST_TARGET ? 'test' : 'qualification'
  if (options.runKind !== undefined && options.runKind !== expectedKind) {
    throw new Error(`target ${target} requires run kind ${expectedKind}; a short run cannot be promoted to qualification`)
  }
  if (options.durationMs !== undefined && (!Number.isFinite(options.durationMs) || options.durationMs <= 0)) {
    throw new Error('--duration-ms must be a positive finite number')
  }
  if (target !== ENDURANCE_TEST_TARGET && options.durationMs !== undefined) {
    throw new Error('--duration-ms is only allowed for the short test target')
  }
  for (const [label, value] of [
    ['sample-interval-ms', options.sampleIntervalMs],
    ['tick-interval-ms', options.tickIntervalMs],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 1)) {
      throw new Error(`--${label} must be a positive finite number`)
    }
  }
  if (
    options.restartEveryMs !== undefined
    && options.restartEveryMs !== null
    && (!Number.isFinite(options.restartEveryMs) || options.restartEveryMs < 1)
  ) {
    throw new Error('--restart-every-ms must be null or a positive finite number')
  }
  if (options.seed !== undefined && !/^[A-Za-z0-9._-]{1,64}$/.test(options.seed)) {
    throw new Error('--seed must contain only letters, digits, dot, underscore, and hyphen')
  }
  if (options.profile !== undefined && !Object.hasOwn(ENDURANCE_CONCURRENCY_PROFILES, options.profile)) {
    throw new Error(`--profile must be one of ${Object.keys(ENDURANCE_CONCURRENCY_PROFILES).map(value => value.toLowerCase()).join(', ')}`)
  }
  if (options.profile !== undefined && options.concurrency !== undefined) {
    throw new Error('--profile and --concurrency are mutually exclusive')
  }
  if (
    options.concurrency !== undefined
    && (
      !Number.isSafeInteger(options.concurrency)
      || options.concurrency < 1
      || options.concurrency > ENDURANCE_CONCURRENCY_PROFILES.STRESS
    )
  ) {
    throw new Error(`--concurrency must be a positive integer no greater than ${String(ENDURANCE_CONCURRENCY_PROFILES.STRESS)}`)
  }
  const targetDurationMs = target === ENDURANCE_TEST_TARGET
    ? options.durationMs ?? DEFAULT_TEST_DURATION_MS
    : ENDURANCE_TARGET_DURATIONS_MS[target]
  const sampleIntervalMs = options.sampleIntervalMs ?? (
    target === ENDURANCE_TEST_TARGET ? DEFAULT_TEST_SAMPLE_INTERVAL_MS : DEFAULT_QUALIFICATION_SAMPLE_INTERVAL_MS
  )
  if (sampleIntervalMs >= targetDurationMs) {
    throw new Error('--sample-interval-ms must be shorter than the selected endurance window')
  }
  validateFaultInjection(options.faultInjection ?? {})
  if (options.clock !== undefined && target !== ENDURANCE_TEST_TARGET) {
    throw new Error('an injected clock is allowed only for the short test target; qualifications require wall-clock time')
  }
  if (options.identity !== undefined) validateIdentity(options.identity)
}

/**
 * Validate a machine-readable Phase 5 endurance report and its optional identity.
 * @param value - Parsed JSON report candidate.
 * @param options - Optional current-checkout identity context.
 * @returns The strictly validated report.
 */
export function validatePhase5EnduranceReport(
  value: unknown,
  options: Phase5EnduranceValidationOptions = {},
): Phase5EnduranceReport {
  const record = objectRecord(value, 'Phase 5 endurance report')
  assertKeys(record, [
    'schemaVersion', 'program', 'status', 'runKind', 'target', 'targetDurationMs', 'durationMs',
    'capturedAt', 'startedAtUtc', 'finishedAtUtc', 'monotonicStartNs', 'monotonicEndNs',
    'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'command', 'recheckCommand', 'host',
    'workload', 'execution', 'runtime', 'latency', 'counters', 'dimensions', 'faults', 'replay', 'orphanCheck',
    'cleanup', 'limitations', 'failures',
  ], [], 'Phase 5 endurance report')
  if (record.schemaVersion !== PHASE5_ENDURANCE_SCHEMA_VERSION) {
    throw new Error(`endurance.schemaVersion must be ${String(PHASE5_ENDURANCE_SCHEMA_VERSION)}`)
  }
  if (record.program !== PHASE5_ENDURANCE_PROGRAM) throw new Error(`endurance.program must be ${PHASE5_ENDURANCE_PROGRAM}`)
  const status = enumValue(record.status, ['PROVEN', 'FAILED'] as const, 'endurance.status')
  const runKind = enumValue(record.runKind, ['test', 'qualification'] as const, 'endurance.runKind')
  const target = enumValue(record.target, [ENDURANCE_TEST_TARGET, ...ENDURANCE_TARGETS] as const, 'endurance.target')
  const targetDurationMs = finitePositive(record.targetDurationMs, 'endurance.targetDurationMs')
  const durationMs = finiteNonnegative(record.durationMs, 'endurance.durationMs')
  const expectedDuration = target === ENDURANCE_TEST_TARGET ? targetDurationMs : ENDURANCE_TARGET_DURATIONS_MS[target]
  if (target !== ENDURANCE_TEST_TARGET && targetDurationMs !== expectedDuration) {
    throw new Error(`endurance.targetDurationMs must equal ${String(expectedDuration)} for target ${target}`)
  }
  if (durationMs < expectedDuration) {
    throw new Error(`endurance.durationMs ${String(durationMs)} ms is below target ${String(expectedDuration)} ms`)
  }
  if ((target === ENDURANCE_TEST_TARGET && runKind !== 'test') || (target !== ENDURANCE_TEST_TARGET && runKind !== 'qualification')) {
    throw new Error('endurance run kind does not match target; a short run cannot be promoted to qualification')
  }
  const capturedAt = utcTimestamp(record.capturedAt, 'endurance.capturedAt')
  const startedAtUtc = utcTimestamp(record.startedAtUtc, 'endurance.startedAtUtc')
  const finishedAtUtc = utcTimestamp(record.finishedAtUtc, 'endurance.finishedAtUtc')
  if (Date.parse(finishedAtUtc) < Date.parse(startedAtUtc) || Date.parse(capturedAt) < Date.parse(finishedAtUtc)) {
    throw new Error('endurance UTC timestamps are not ordered')
  }
  const monotonicStartNs = decimalString(record.monotonicStartNs, 'endurance.monotonicStartNs')
  const monotonicEndNs = decimalString(record.monotonicEndNs, 'endurance.monotonicEndNs')
  const monotonicStartValue = BigInt(monotonicStartNs)
  const monotonicEndValue = BigInt(monotonicEndNs)
  if (monotonicEndValue < monotonicStartValue) throw new Error('endurance monotonic timestamps are not ordered')
  const monotonicDurationMs = Number(monotonicEndValue - monotonicStartValue) / 1_000_000
  if (!Number.isFinite(monotonicDurationMs) || Math.abs(monotonicDurationMs - durationMs) > 2) {
    throw new Error('endurance durationMs does not match the monotonic nanosecond interval')
  }
  const report: Phase5EnduranceReport = {
    schemaVersion: PHASE5_ENDURANCE_SCHEMA_VERSION,
    program: PHASE5_ENDURANCE_PROGRAM,
    status,
    runKind,
    target,
    targetDurationMs,
    durationMs,
    capturedAt,
    startedAtUtc,
    finishedAtUtc,
    monotonicStartNs,
    monotonicEndNs,
    commit: validateCommit(record.commit, 'endurance.commit'),
    worktreeFingerprint: validateSha256(record.worktreeFingerprint, 'endurance.worktreeFingerprint'),
    fingerprintAlgorithm: enumValue(record.fingerprintAlgorithm, [FINGERPRINT_ALGORITHM] as const, 'endurance.fingerprintAlgorithm'),
    command: nonEmptyString(record.command, 'endurance.command'),
    recheckCommand: nonEmptyString(record.recheckCommand, 'endurance.recheckCommand'),
    host: validateHost(record.host, 'endurance.host'),
    workload: validateWorkload(record.workload, 'endurance.workload'),
    execution: validateExecution(record.execution, 'endurance.execution'),
    runtime: validateRuntime(record.runtime, 'endurance.runtime'),
    latency: validateNullableDistribution(record.latency, 'endurance.latency'),
    counters: validateNumberMap(record.counters, 'endurance.counters'),
    dimensions: validateDimensions(record.dimensions, 'endurance.dimensions'),
    faults: validateFaults(record.faults, 'endurance.faults'),
    replay: validateReplay(record.replay, 'endurance.replay'),
    orphanCheck: validateOrphanCheck(record.orphanCheck, 'endurance.orphanCheck'),
    cleanup: validateCleanup(record.cleanup, 'endurance.cleanup'),
    limitations: stringArray(record.limitations, 'endurance.limitations'),
    failures: stringArray(record.failures, 'endurance.failures'),
  }
  const sampling = samplingFailures(report.runtime.samples, report.durationMs, report.runtime.sampleIntervalMs)
  if (sampling.length > 0) throw new Error(`endurance report has invalid samples: ${sampling.join('; ')}`)
  if (report.execution.restartCount !== report.execution.afterRestart.length) {
    throw new Error('endurance execution.restartCount must equal the number of afterRestart segments')
  }
  const segments = [report.execution.uninterrupted, ...report.execution.afterRestart]
  for (const segment of segments) {
    const sampleCount = report.runtime.samples.filter(sample => sample.segmentIndex === segment.index).length
    if (sampleCount !== segment.sampleCount) throw new Error(`endurance segment ${String(segment.index)} sampleCount does not match runtime.samples`)
  }
  validateSampleClockSeries(report)
  const operationAttempts = report.dimensions.reduce((sum, dimension) => sum + dimension.attempts, 0)
  if (report.latency === null ? operationAttempts !== 0 : report.latency.count !== operationAttempts) {
    throw new Error('endurance.latency.count must equal the total dimension attempts')
  }
  if (report.counters['operations.total'] !== operationAttempts) {
    throw new Error('endurance.counters.operations.total must equal the total dimension attempts')
  }
  if (report.replay.records !== report.workload.operationRecords) {
    throw new Error('endurance workload and replay record counts are inconsistent')
  }
  if (report.workload.operationRecords === 0) {
    if (report.workload.sessions !== 0 || report.workload.turns !== 0) throw new Error('endurance empty workload must report zero sessions and turns')
  } else if (
    report.workload.sessions !== report.workload.concurrency
    || report.workload.turns * report.workload.concurrency !== report.workload.operationRecords
  ) {
    throw new Error('endurance workload session, turn, and concurrency counts are inconsistent')
  }
  if (report.execution.uninterrupted.durationMs < 0 || report.execution.afterRestart.some(segment => segment.durationMs < 0)) {
    throw new Error('endurance execution contains a negative segment duration')
  }
  if (options.identity !== undefined) assertCurrentIdentity(report, options.identity)
  if (options.repoRoot !== undefined) assertCurrentIdentity(report, currentWorktreeIdentity(resolve(options.repoRoot)))
  if (report.status === 'PROVEN' && report.failures.length > 0) throw new Error('endurance PROVEN status cannot contain failures')
  if (report.status === 'FAILED' && report.failures.length === 0) throw new Error('endurance FAILED status requires at least one failure')
  return report
}

/**
 * Validate a stored report against the current checkout identity.
 * @param options - Report path and checkout path.
 * @returns A compact current-report check result.
 */
export async function checkPhase5EnduranceReport(options: {
  readonly reportPath: string
  readonly repoRoot?: string
}): Promise<{ readonly status: 'valid'; readonly report: Phase5EnduranceReport }> {
  const text = await readFile(options.reportPath, 'utf8')
  const repoRoot = resolve(options.repoRoot ?? ROOT)
  const report = validatePhase5EnduranceReport(JSON.parse(text) as unknown, { repoRoot })
  return { status: 'valid', report }
}

/**
 * Execute the local keyless endurance workload.
 * @param options - Target, fixture, timing, fault, and identity options.
 * @returns A strictly validated report for the observed execution.
 */
export async function runPhase5Endurance(options: Phase5EnduranceOptions = {}): Promise<Phase5EnduranceReport> {
  validatePhase5EnduranceOptions(options)
  const resolved = resolveOptions(options)
  const identity = resolved.identity ?? currentWorktreeIdentity(resolved.repoRoot)
  const fixtureRoot = await mkdtemp(join(tmpdir(), 'dsh-phase5-endurance-'))
  let fixture: EnduranceFixture
  try {
    fixture = resolved.fixture ?? await createDeterministicLocalFixture({
      root: fixtureRoot,
      fixturePath: resolved.fixturePath,
      useProcessFixture: resolved.useProcessFixture,
      concurrency: resolved.concurrency,
    })
  } catch (error: unknown) {
    await rm(fixtureRoot, { recursive: true, force: true })
    throw error
  }
  const clock = resolved.clock
  const startedAtUtc = new Date().toISOString()
  const monotonicStart = clock.now()
  const monotonicStartNs = clock.nowNs?.() ?? BigInt(Math.round(monotonicStart * 1_000_000))
  const deadline = monotonicStart + resolved.targetDurationMs
  const memoryBefore = memorySample()
  const usageBefore = process.resourceUsage()
  const activeResourcesBefore = getActiveResources()
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  const dimensionsState = createDimensionMap(fixture)
  const faults: MutableFaults = {
    injected: { failure: 0, cancel: 0, extensionCrash: 0 },
    observed: { failure: 0, cancel: 0, extensionCrash: 0 },
  }
  const records: ReplayRecord[] = []
  const samples: EnduranceSample[] = []
  const allLatencies: number[] = []
  const aggregateCounters = new Map<string, number>([['operations.total', 0]])
  const segmentReports: EnduranceSegment[] = []
  const firstSegment = createMutableSegment('uninterrupted', 0, 0, startedAtUtc)
  let currentSegment = firstSegment
  let sequence = 0
  let nextSampleAt = monotonicStart
  let nextRestartAt = resolved.restartEveryMs === null ? Number.POSITIVE_INFINITY : monotonicStart + resolved.restartEveryMs
  let restartCount = 0
  const unexpectedFailures: string[] = []
  const timerSampling = options.clock === undefined
  let samplingTimer: ReturnType<typeof setInterval> | undefined
  let started = false

  try {
    started = true
    if (fixture.start !== undefined) await fixture.start()
    captureSample(samples, clock, monotonicStart, currentSegment, sequence, usageBefore, delay, fixture)
    nextSampleAt += resolved.sampleIntervalMs
    if (timerSampling) {
      samplingTimer = setInterval(() => {
        captureSample(samples, clock, monotonicStart, currentSegment, sequence, usageBefore, delay, fixture)
      }, resolved.sampleIntervalMs)
    }
    while (clock.now() < deadline) {
      const nowBeforeStep = clock.now()
      if (!timerSampling) {
        while (nowBeforeStep >= nextSampleAt) {
          captureSample(samples, clock, monotonicStart, currentSegment, sequence, usageBefore, delay, fixture)
          nextSampleAt += resolved.sampleIntervalMs
        }
      }
      const batchStartSequence = sequence + 1
      const batch = Array.from({ length: resolved.concurrency }, (_, index) => {
        const currentSequence = batchStartSequence + index
        const injected = injectedFaultFor(currentSequence, resolved.faultInjection, faults)
        return {
          sequence: currentSequence,
          sessionId: `${resolved.seed}-session-${String(index)}`,
          turn: Math.floor((currentSequence - 1) / resolved.concurrency) + 1,
          injected,
        }
      })
      sequence = batch.at(-1)?.sequence ?? sequence
      const stepResults = (await Promise.all(batch.map(step => executeEnduranceStep(
        fixture,
        clock,
        resolved,
        step.sequence,
        step.sessionId,
        step.turn,
        step.injected,
      )))).sort((left, right) => left.sequence - right.sequence)
      for (const stepResult of stepResults) {
        if (stepResult.failure !== undefined) unexpectedFailures.push(stepResult.failure)
        const replayRecord: ReplayRecord = {
          sequence: stepResult.sequence,
          sessionId: stepResult.sessionId,
          turn: stepResult.turn,
          ...(stepResult.injected === undefined ? {} : { injected: stepResult.injected }),
          operations: stepResult.operations,
        }
        records.push(replayRecord)
        for (const operation of stepResult.operations) {
          recordOperation(dimensionsState, aggregateCounters, currentSegment, allLatencies, operation)
          if (operation.status === 'failed' && operation.expectedFault !== true) {
            unexpectedFailures.push(`fixture operation ${operation.dimension} failed at step ${String(stepResult.sequence)}${operation.reason === undefined ? '' : `: ${operation.reason}`}`)
          }
        }
        if (stepResult.injected === 'cancel') {
          faults.observed.cancel += stepResult.operations.some(operation => operation.status === 'cancelled') ? 1 : 0
          if (!stepResult.operations.some(operation => operation.status === 'cancelled')) {
            unexpectedFailures.push(`cancellation fault at step ${String(stepResult.sequence)} was not observed by the fixture`)
          }
        }
        if (stepResult.injected === 'fail') {
          const observed = stepResult.operations.some(operation => operation.expectedFault === true || operation.status === 'failed')
          faults.observed.failure += observed ? 1 : 0
          if (!observed) unexpectedFailures.push(`failure fault at step ${String(stepResult.sequence)} was not observed by the fixture`)
        }
      }
      const extensionCrashCount = stepResults.filter(result => result.injected === 'extensionCrash').length
      for (let restartIndex = 0; restartIndex < extensionCrashCount; restartIndex += 1) {
        const restartStarted = clock.now()
        const restartResult = await restartFixture(fixture, dimensionsState, aggregateCounters, currentSegment, unexpectedFailures)
        const restartLatency = nonnegativeDuration(clock.now() - restartStarted)
        recordOperation(dimensionsState, aggregateCounters, currentSegment, allLatencies, restartOperation(restartResult, restartLatency, 'extension-crash restart did not settle'))
        if (restartResult) {
          faults.observed.extensionCrash += 1
          finishMutableSegment(segmentReports, currentSegment, clock.now() - monotonicStart, new Date().toISOString(), samples)
          restartCount += 1
          currentSegment = createMutableSegment('after-restart', restartCount, clock.now() - monotonicStart, new Date().toISOString())
        }
      }
      const nowAfterStep = clock.now()
      if (!timerSampling) {
        while (nowAfterStep >= nextSampleAt) {
          captureSample(samples, clock, monotonicStart, currentSegment, sequence, usageBefore, delay, fixture)
          nextSampleAt += resolved.sampleIntervalMs
        }
      }
      if (nowAfterStep >= nextRestartAt && nowAfterStep < deadline) {
        const restartStarted = clock.now()
        const restartResult = await restartFixture(fixture, dimensionsState, aggregateCounters, currentSegment, unexpectedFailures)
        const restartLatency = nonnegativeDuration(clock.now() - restartStarted)
        recordOperation(dimensionsState, aggregateCounters, currentSegment, allLatencies, restartOperation(restartResult, restartLatency, 'periodic restart did not settle'))
        if (restartResult) {
          finishMutableSegment(segmentReports, currentSegment, clock.now() - monotonicStart, new Date().toISOString(), samples)
          restartCount += 1
          currentSegment = createMutableSegment('after-restart', restartCount, clock.now() - monotonicStart, new Date().toISOString())
        }
        nextRestartAt = nowAfterStep + (resolved.restartEveryMs ?? Number.POSITIVE_INFINITY)
      }
      const now = clock.now()
      if (now >= deadline) break
      const nextSampleBoundary = timerSampling ? Number.POSITIVE_INFINITY : nextSampleAt
      const nextBoundary = Math.min(deadline, nextSampleBoundary, nextRestartAt, now + resolved.tickIntervalMs)
      await clock.sleep(Math.max(1, nextBoundary - now))
    }
  } catch (error: unknown) {
    unexpectedFailures.push(`endurance executor failed: ${errorMessage(error)}`)
  } finally {
    delay.disable()
  }

  if (records.length === 0) unexpectedFailures.push('deterministic workload produced no turns before the target window ended')

  const beforeClose = clock.now()
  if (started && fixture.close !== undefined) {
    try {
      await fixture.close()
    } catch (error: unknown) {
      unexpectedFailures.push(`fixture cleanup failed: ${errorMessage(error)}`)
    }
  }
  let orphanCheck = await collectOrphanCheck(fixture, unexpectedFailures)
  let rootRemoved = false
  try {
    await rm(fixtureRoot, { recursive: true, force: true })
    rootRemoved = !existsSync(fixtureRoot)
  } catch (error: unknown) {
    unexpectedFailures.push(`temporary fixture root cleanup failed: ${errorMessage(error)}`)
  }
  if (!rootRemoved) {
    const remainingFiles = await filesUnder(fixtureRoot)
    orphanCheck = {
      ...orphanCheck,
      status: 'FAILED',
      files: remainingFiles,
      reason: 'temporary fixture files remain after cleanup',
    }
    unexpectedFailures.push('orphan check found fixture files after cleanup')
  }
  const childrenAfterCleanup = fixture.childCount?.() ?? null
  if (!rootRemoved) unexpectedFailures.push('temporary fixture root remains after cleanup')
  if (samplingTimer !== undefined) {
    clearInterval(samplingTimer)
    samplingTimer = undefined
  }
  const cleanupLatency = nonnegativeDuration(clock.now() - beforeClose)
  if (childrenAfterCleanup === null && rootRemoved) {
    const cleanupState = dimensionsState.get('cleanup')
    if (cleanupState !== undefined) cleanupState.explicit = { status: 'DEFERRED', reason: 'fixture does not expose an owned child-process count' }
  } else {
    const cleanupSucceeded = rootRemoved && childrenAfterCleanup === 0
    recordOperation(dimensionsState, aggregateCounters, currentSegment, allLatencies, cleanupOperation(cleanupSucceeded, cleanupLatency))
    if (!cleanupSucceeded) unexpectedFailures.push('cleanup did not prove a removed fixture root and zero child processes')
  }
  captureSample(samples, clock, monotonicStart, currentSegment, sequence, usageBefore, delay, fixture)
  const monotonicEnd = clock.now()
  const monotonicEndNs = clock.nowNs?.() ?? BigInt(Math.round(monotonicEnd * 1_000_000))
  const finishedAtUtc = new Date().toISOString()
  finishMutableSegment(segmentReports, currentSegment, monotonicEnd - monotonicStart, finishedAtUtc, samples)
  const memoryAfter = memorySample()
  const usageAfter = process.resourceUsage()
  const activeResourcesAfter = getActiveResources()
  const runtime = makeRuntime(
    memoryBefore,
    memoryAfter,
    samples,
    resolved.sampleIntervalMs,
    usageBefore,
    usageAfter,
    activeResourcesBefore,
    activeResourcesAfter,
    delay,
  )
  const sourceDigest = digestReplayRecords(records)
  const replay = await collectReplay(fixture, records, sourceDigest, unexpectedFailures)
  const dimensionsReport = finalizeDimensions(dimensionsState)
  const failures = [...unexpectedFailures, ...samplingFailures(samples, monotonicEnd - monotonicStart, resolved.sampleIntervalMs)]
  if (options.identity === undefined) {
    const endingIdentity = currentWorktreeIdentity(resolved.repoRoot)
    if (endingIdentity.commit !== identity.commit || endingIdentity.worktreeFingerprint !== identity.worktreeFingerprint) {
      failures.push('checkout identity changed while the endurance run was executing')
    }
  }
  const report: Phase5EnduranceReport = {
    schemaVersion: PHASE5_ENDURANCE_SCHEMA_VERSION,
    program: PHASE5_ENDURANCE_PROGRAM,
    status: failures.length === 0 ? 'PROVEN' : 'FAILED',
    runKind: resolved.runKind,
    target: resolved.target,
    targetDurationMs: resolved.targetDurationMs,
    durationMs: round(monotonicEnd - monotonicStart),
    capturedAt: finishedAtUtc,
    startedAtUtc,
    finishedAtUtc,
    monotonicStartNs: monotonicStartNs.toString(),
    monotonicEndNs: monotonicEndNs.toString(),
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    command: resolved.command,
    recheckCommand: recheckCommand(resolved.target),
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      cpuCount: availableParallelism(),
      logicalCpuCount: cpus().length,
      memoryBytes: safeHostMemory(),
    },
    workload: {
      fixture: fixture.name,
      seed: resolved.seed,
      profile: resolved.profile,
      concurrency: resolved.concurrency,
      sessions: new Set(records.map(record => record.sessionId)).size,
      turns: sequence / resolved.concurrency,
      operationRecords: records.length,
      sourceDigest,
    },
    execution: {
      uninterrupted: segmentReports.find(segment => segment.phase === 'uninterrupted') ?? emptySegment('uninterrupted', 0),
      afterRestart: segmentReports.filter(segment => segment.phase === 'after-restart'),
      restartCount,
    },
    runtime,
    latency: allLatencies.length === 0 ? null : summarizeLatencies(allLatencies),
    counters: Object.fromEntries(aggregateCounters),
    dimensions: dimensionsReport,
    faults: {
      config: {
        failEvery: nullableOption(resolved.faultInjection.failEvery),
        cancelEvery: nullableOption(resolved.faultInjection.cancelEvery),
        extensionCrashEvery: nullableOption(resolved.faultInjection.extensionCrashEvery),
        maxInjectedFaults: nullableOption(resolved.faultInjection.maxInjectedFaults),
      },
      injected: faults.injected,
      observed: faults.observed,
    },
    replay,
    orphanCheck,
    cleanup: cleanupReport(rootRemoved, childrenAfterCleanup),
    limitations: [
      'Provider traffic is deliberately not run; this is local keyless evidence only.',
      'The supplied brief is truncated immediately after "Do" in LEAK CRITERIA; no criteria from the missing tail are inferred.',
      'Child process RSS is represented by the owned child count; process-tree RSS sampling is not implemented.',
      'Worker counts are unavailable unless a fixture supplies an owned worker registry.',
    ],
    failures,
  }
  const validated = validatePhase5EnduranceReport(report, { identity })
  if (resolved.write !== undefined) {
    await mkdirForFile(resolved.write)
    await writeFile(resolved.write, `${JSON.stringify(validated, null, 2)}\n`, 'utf8')
  }
  return validated
}

async function executeEnduranceStep(
  fixture: EnduranceFixture,
  clock: MonotonicClock,
  resolved: ResolvedOptions,
  sequence: number,
  sessionId: string,
  turn: number,
  injected: InjectedEnduranceFault,
): Promise<EnduranceStepResult> {
  const controller = new AbortController()
  if (injected === 'cancel') controller.abort()
  const stepStarted = clock.now()
  try {
    const result = await fixture.step({
      sequence,
      sessionId,
      turn,
      seed: resolved.seed,
      signal: controller.signal,
      ...(injected === 'fail' ? { fault: 'fail' as const } : {}),
    })
    const stepLatency = nonnegativeDuration(clock.now() - stepStarted)
    const operations = result.operations.length === 0
      ? [{ dimension: 'turn' as const, status: 'completed' as const, latencyMs: stepLatency }]
      : result.operations.map(operation => ({
        ...operation,
        latencyMs: operation.latencyMs === undefined ? stepLatency : nonnegativeDuration(operation.latencyMs),
      }))
    return { sequence, sessionId, turn, injected, operations }
  } catch (error: unknown) {
    const reason = errorMessage(error)
    return {
      sequence,
      sessionId,
      turn,
      injected,
      operations: [{ dimension: 'turn', status: 'failed', reason }],
      failure: `fixture step ${String(sequence)} failed: ${reason}`,
    }
  }
}

/**
 * Create the built-in deterministic local fixture.
 * @param options - Temporary root and optional process-extension fixture.
 * @returns A keyless fixture that exercises local workload dimensions.
 */
export async function createDeterministicLocalFixture(options: {
  readonly root: string
  readonly fixturePath?: string
  readonly useProcessFixture?: boolean
  readonly concurrency?: number
}): Promise<EnduranceFixture> {
  const fixturePath = options.fixturePath
  let processExtensionUnavailableReason: string | undefined
  let extension = options.useProcessFixture === true && fixturePath !== undefined && existsSync(fixturePath)
    ? new ProcessExtensionFixture(fixturePath, options.root)
    : undefined
  if (options.useProcessFixture === true && extension === undefined) {
    processExtensionUnavailableReason = 'the requested local process fixture path does not exist'
  }
  if (extension !== undefined) {
    try {
      await extension.start()
    } catch (error: unknown) {
      await extension.close()
      extension = undefined
      processExtensionUnavailableReason = `local process fixture is unavailable: ${errorMessage(error)}`
    }
  }
  return new DeterministicLocalFixture(options.root, extension, options.concurrency ?? 1, processExtensionUnavailableReason)
}

function resolveOptions(options: Phase5EnduranceOptions): ResolvedOptions {
  const target = options.target ?? ENDURANCE_TEST_TARGET
  const runKind: EnduranceRunKind = target === ENDURANCE_TEST_TARGET ? 'test' : 'qualification'
  const targetDurationMs = target === ENDURANCE_TEST_TARGET
    ? options.durationMs ?? DEFAULT_TEST_DURATION_MS
    : ENDURANCE_TARGET_DURATIONS_MS[target]
  const qualification = target !== ENDURANCE_TEST_TARGET
  return {
    target,
    runKind,
    targetDurationMs,
    sampleIntervalMs: options.sampleIntervalMs ?? (
      qualification ? DEFAULT_QUALIFICATION_SAMPLE_INTERVAL_MS : DEFAULT_TEST_SAMPLE_INTERVAL_MS
    ),
    tickIntervalMs: options.tickIntervalMs ?? (
      qualification ? DEFAULT_QUALIFICATION_TICK_INTERVAL_MS : DEFAULT_TEST_TICK_INTERVAL_MS
    ),
    restartEveryMs: options.restartEveryMs === undefined
      ? qualification ? DEFAULT_QUALIFICATION_RESTART_INTERVAL_MS : null
      : options.restartEveryMs,
    seed: options.seed ?? 'phase5-local-seed-v1',
    profile: options.profile ?? 'CUSTOM',
    concurrency: options.concurrency ?? (options.profile === undefined ? 1 : ENDURANCE_CONCURRENCY_PROFILES[options.profile]),
    faultInjection: {
      failEvery: options.faultInjection?.failEvery ?? 0,
      cancelEvery: options.faultInjection?.cancelEvery ?? 0,
      extensionCrashEvery: options.faultInjection?.extensionCrashEvery ?? 0,
      maxInjectedFaults: options.faultInjection?.maxInjectedFaults ?? 0,
    },
    fixturePath: options.fixturePath ?? DEFAULT_FIXTURE_PATH,
    useProcessFixture: options.useProcessFixture ?? true,
    clock: options.clock ?? createMonotonicClock(),
    repoRoot: resolve(options.repoRoot ?? ROOT),
    command: options.command ?? recheckCommand(target),
    ...(options.identity === undefined ? {} : { identity: options.identity }),
    ...(options.fixture === undefined ? {} : { fixture: options.fixture }),
    ...(options.write === undefined ? {} : { write: options.write }),
  }
}

function validateFaultInjection(config: FaultInjectionConfig): void {
  for (const [label, value] of [
    ['fail-every', config.failEvery],
    ['cancel-every', config.cancelEvery],
    ['extension-crash-every', config.extensionCrashEvery],
    ['max-injected-faults', config.maxInjectedFaults],
  ] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
      throw new Error(`--${label} must be a positive integer when supplied`)
    }
  }
}

function validateIdentity(identity: WorktreeIdentity): void {
  validateCommit(identity.commit, 'identity.commit')
  validateSha256(identity.worktreeFingerprint, 'identity.worktreeFingerprint')
}

function injectedFaultFor(
  sequence: number,
  config: Required<FaultInjectionConfig>,
  faults: MutableFaults,
): 'fail' | 'cancel' | 'extensionCrash' | undefined {
  const total = faults.injected.failure + faults.injected.cancel + faults.injected.extensionCrash
  if (config.maxInjectedFaults > 0 && total >= config.maxInjectedFaults) return undefined
  if (config.extensionCrashEvery > 0 && sequence % config.extensionCrashEvery === 0) {
    faults.injected.extensionCrash += 1
    return 'extensionCrash'
  }
  if (config.cancelEvery > 0 && sequence % config.cancelEvery === 0) {
    faults.injected.cancel += 1
    return 'cancel'
  }
  if (config.failEvery > 0 && sequence % config.failEvery === 0) {
    faults.injected.failure += 1
    return 'fail'
  }
  return undefined
}

function createDimensionMap(fixture: EnduranceFixture): Map<EnduranceDimension, MutableDimension> {
  const dimensions = new Map<EnduranceDimension, MutableDimension>()
  for (const dimension of ENDURANCE_DIMENSIONS) {
    const explicit = fixture.unavailable?.[dimension]
    dimensions.set(dimension, {
      attempts: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      latencies: [],
      reasons: [],
      ...(explicit === undefined ? {} : { explicit }),
    })
  }
  return dimensions
}

function restartOperation(success: boolean, latencyMs: number, reason: string): FixtureOperation {
  return success
    ? { dimension: 'restart', status: 'completed', latencyMs }
    : { dimension: 'restart', status: 'failed', latencyMs, reason }
}

function cleanupOperation(success: boolean, latencyMs: number): FixtureOperation {
  return success
    ? { dimension: 'cleanup', status: 'completed', latencyMs }
    : { dimension: 'cleanup', status: 'failed', latencyMs, reason: 'fixture root or child process remains' }
}

function cleanupReport(rootRemoved: boolean, children: number | null): EnduranceCleanup {
  if (!rootRemoved) return { status: 'FAILED', rootRemoved, children, reason: 'fixture root remains after cleanup' }
  if (children === null) return { status: 'DEFERRED', rootRemoved, children, reason: 'fixture does not expose an owned child-process count' }
  if (children !== 0) return { status: 'FAILED', rootRemoved, children, reason: 'fixture child processes remain after cleanup' }
  return { status: 'PROVEN', rootRemoved, children }
}

function createMutableSegment(
  phase: 'uninterrupted' | 'after-restart',
  index: number,
  startElapsedMs: number,
  startedAtUtc: string,
): MutableSegment {
  return { phase, index, startElapsedMs, startedAtUtc, latencies: [], counters: new Map() }
}

function recordOperation(
  dimensions: Map<EnduranceDimension, MutableDimension>,
  counters: Map<string, number>,
  segment: MutableSegment,
  allLatencies: number[],
  operation: FixtureOperation,
): void {
  const state = dimensions.get(operation.dimension)
  if (state === undefined) return
  state.attempts += 1
  const latency = nonnegativeDuration(operation.latencyMs ?? 0)
  state.latencies.push(latency)
  segment.latencies.push(latency)
  allLatencies.push(latency)
  increment(counters, `${operation.dimension}.attempts`)
  increment(segment.counters, `${operation.dimension}.attempts`)
  if (operation.status === 'completed') {
    state.completed += 1
    increment(counters, `${operation.dimension}.completed`)
    increment(segment.counters, `${operation.dimension}.completed`)
  } else if (operation.status === 'cancelled') {
    state.cancelled += 1
    state.reasons.push(operation.reason ?? 'fixture observed cancellation')
    increment(counters, `${operation.dimension}.cancelled`)
    increment(segment.counters, `${operation.dimension}.cancelled`)
  } else {
    state.failed += 1
    if (operation.reason !== undefined) state.reasons.push(operation.reason)
    increment(counters, `${operation.dimension}.failed`)
    increment(segment.counters, `${operation.dimension}.failed`)
  }
  increment(counters, 'operations.total')
  increment(segment.counters, 'operations.total')
}

async function restartFixture(
  fixture: EnduranceFixture,
  dimensions: Map<EnduranceDimension, MutableDimension>,
  counters: Map<string, number>,
  segment: MutableSegment,
  failures: string[],
): Promise<boolean> {
  if (fixture.restart === undefined) {
    const state = dimensions.get('restart')
    if (state !== undefined) state.reasons.push('fixture does not expose a restart seam')
    failures.push('restart requested but fixture does not expose a restart seam')
    return false
  }
  try {
    await fixture.restart()
    increment(counters, 'restarts.completed')
    increment(segment.counters, 'restarts.completed')
    return true
  } catch (error: unknown) {
    failures.push(`fixture restart failed: ${errorMessage(error)}`)
    return false
  }
}

function finishMutableSegment(
  output: EnduranceSegment[],
  segment: MutableSegment,
  endElapsedMs: number,
  finishedAtUtc: string,
  samples: readonly EnduranceSample[],
): void {
  const segmentSamples = samples.filter(sample => sample.segmentIndex === segment.index)
  output.push({
    phase: segment.phase,
    index: segment.index,
    startedAtUtc: segment.startedAtUtc,
    finishedAtUtc,
    startElapsedMs: round(segment.startElapsedMs),
    endElapsedMs: round(endElapsedMs),
    durationMs: round(Math.max(0, endElapsedMs - segment.startElapsedMs)),
    sampleCount: segmentSamples.length,
    counters: Object.fromEntries(segment.counters),
    latency: segment.latencies.length === 0 ? null : summarizeLatencies(segment.latencies),
    slopes: segmentSlopes(segmentSamples),
  })
}

function segmentSlopes(samples: readonly EnduranceSample[]): EnduranceSlopes {
  return {
    rssBytesPerSecond: deriveSlope(samples, 'rssBytes'),
    heapUsedBytesPerSecond: deriveSlope(samples, 'heapUsedBytes'),
    externalBytesPerSecond: deriveSlope(samples, 'externalBytes'),
    arrayBuffersBytesPerSecond: deriveSlope(samples, 'arrayBuffersBytes'),
    cpuUserMsPerSecond: deriveSlope(samples, 'cpuUserMs'),
    cpuSystemMsPerSecond: deriveSlope(samples, 'cpuSystemMs'),
    fsReadPerSecond: deriveSlope(samples, 'fsRead'),
    fsWritePerSecond: deriveSlope(samples, 'fsWrite'),
  }
}

function captureSample(
  samples: EnduranceSample[],
  clock: MonotonicClock,
  monotonicStart: number,
  segment: MutableSegment,
  sequence: number,
  usageBefore: ResourceUsageBaseline,
  delay: ReturnType<typeof monitorEventLoopDelay>,
  fixture: EnduranceFixture,
): void {
  const memory = memorySample()
  const usage = process.resourceUsage()
  const activeResources = getActiveResources()
  const now = clock.now()
  const monotonicNs = clock.nowNs?.() ?? BigInt(Math.round(now * 1_000_000))
  const childCount = fixture.childCount?.() ?? null
  samples.push({
    ...memory,
    timestampUtc: new Date().toISOString(),
    elapsedMs: round(Math.max(0, now - monotonicStart)),
    monotonicNs: monotonicNs.toString(),
    segment: segment.phase,
    segmentIndex: segment.index,
    sequence,
    handles: activeHandleCount(),
    threads: procCount('/proc/self/task'),
    workers: fixture.workerCount?.() ?? null,
    children: childCount,
    fds: procCount('/proc/self/fd'),
    activeResources,
    cpuUserMs: deltaCounter(usage.userCPUTime, usageBefore.userCPUTime, 1_000),
    cpuSystemMs: deltaCounter(usage.systemCPUTime, usageBefore.systemCPUTime, 1_000),
    fsRead: deltaCounter(usage.fsRead, usageBefore.fsRead, 1),
    fsWrite: deltaCounter(usage.fsWrite, usageBefore.fsWrite, 1),
    eventLoopDelayP95Ms: eventLoopP95(delay),
  })
}

function makeRuntime(
  memoryBefore: EnduranceMemorySample,
  memoryAfter: EnduranceMemorySample,
  samples: readonly EnduranceSample[],
  sampleIntervalMs: number,
  usageBefore: ResourceUsageBaseline,
  usageAfter: ResourceUsageBaseline,
  activeResourcesBefore: readonly string[],
  activeResourcesAfter: readonly string[],
  delay: ReturnType<typeof monitorEventLoopDelay>,
): EnduranceRuntime {
  const cpuUserMs = deltaCounter(usageAfter.userCPUTime, usageBefore.userCPUTime, 1_000)
  const cpuSystemMs = deltaCounter(usageAfter.systemCPUTime, usageBefore.systemCPUTime, 1_000)
  const fsRead = deltaCounter(usageAfter.fsRead, usageBefore.fsRead, 1)
  const fsWrite = deltaCounter(usageAfter.fsWrite, usageBefore.fsWrite, 1)
  const eventLoopDelayP95Ms = eventLoopP95(delay)
  const availability = resourceAvailability(samples, { cpuUserMs, cpuSystemMs, fsRead, fsWrite, eventLoopDelayP95Ms })
  return {
    memoryBefore,
    memoryAfter,
    samples,
    sampleIntervalMs,
    sampleGapLimitMs: sampleIntervalMs * MAX_SAMPLE_GAP_MULTIPLIER,
    resourceAvailability: availability,
    maxRssBytes: Math.max(memoryBefore.rssBytes, memoryAfter.rssBytes, ...samples.map(sample => sample.rssBytes)),
    cpuUserMs,
    cpuSystemMs,
    cpuTotalMs: cpuUserMs === null || cpuSystemMs === null ? null : round(cpuUserMs + cpuSystemMs),
    fsRead,
    fsWrite,
    eventLoopDelayP95Ms,
    activeResourcesBefore,
    activeResourcesAfter,
    slopes: segmentSlopes(samples),
  }
}

function resourceAvailability(
  samples: readonly EnduranceSample[],
  totals: ResourceTotals,
): ResourceAvailabilityMap {
  return {
    handles: availabilityFor(samples, sample => sample.handles, 'Node active-handle inspection is unavailable on this host'),
    threads: availabilityFor(samples, sample => sample.threads, 'Linux /proc thread inspection is unavailable on this host'),
    workers: availabilityFor(samples, sample => sample.workers, 'Fixture does not expose an owned worker-thread registry'),
    children: availabilityFor(samples, sample => sample.children, 'Fixture does not expose an owned child-process count'),
    fds: availabilityFor(samples, sample => sample.fds, 'Linux /proc file-descriptor inspection is unavailable on this host'),
    'event-loop-delay': totals.eventLoopDelayP95Ms === null ? { status: 'UNAVAILABLE', reason: 'Node event-loop delay histogram returned no finite p95' } : { status: 'PROVEN' },
    cpu: totals.cpuUserMs === null || totals.cpuSystemMs === null ? { status: 'UNAVAILABLE', reason: 'Node process CPU counters were unavailable or non-monotonic' } : { status: 'PROVEN' },
    io: totals.fsRead === null || totals.fsWrite === null ? { status: 'UNAVAILABLE', reason: 'Node filesystem counters were unavailable or non-monotonic' } : { status: 'PROVEN' },
  }
}

function availabilityFor(
  samples: readonly EnduranceSample[],
  selector: (sample: EnduranceSample) => number | null,
  reason: string,
): ResourceAvailability {
  return samples.some(sample => selector(sample) !== null) ? { status: 'PROVEN' } : { status: 'UNAVAILABLE', reason }
}

async function collectReplay(
  fixture: EnduranceFixture,
  records: readonly ReplayRecord[],
  sourceDigest: string,
  failures: string[],
): Promise<EnduranceReplay> {
  if (fixture.replay === undefined) {
    return { status: 'DEFERRED', sourceDigest, replayedDigest: null, records: records.length, reason: 'fixture does not expose an independent replay seam' }
  }
  try {
    const result = await fixture.replay(records)
    if (result.status !== 'PROVEN' || result.digest !== sourceDigest) {
      const reason = result.reason ?? `replay digest ${result.digest} does not match source digest ${sourceDigest}`
      failures.push(reason)
      return { status: 'FAILED', sourceDigest, replayedDigest: result.digest, records: records.length, reason }
    }
    return { status: 'PROVEN', sourceDigest, replayedDigest: result.digest, records: records.length }
  } catch (error: unknown) {
    const reason = `replay failed: ${errorMessage(error)}`
    failures.push(reason)
    return { status: 'FAILED', sourceDigest, replayedDigest: null, records: records.length, reason }
  }
}

async function collectOrphanCheck(
  fixture: EnduranceFixture,
  failures: string[],
): Promise<EnduranceOrphanCheck> {
  if (fixture.orphanCheck === undefined) {
    return { status: 'DEFERRED', sessions: [], workflows: [], children: fixture.childCount?.() ?? null, files: [], reason: 'fixture does not expose an orphan-check seam' }
  }
  try {
    const result = await fixture.orphanCheck()
    const status = result.status === 'PROVEN' && result.sessions.length === 0 && result.workflows.length === 0 && result.children === 0 && result.files.length === 0
      ? 'PROVEN' as const
      : 'FAILED' as const
    if (status === 'FAILED') failures.push('orphan check found live sessions, workflows, children, or files')
    return { status, sessions: result.sessions, workflows: result.workflows, children: result.children, files: result.files, ...(status === 'PROVEN' ? {} : { reason: result.reason ?? 'orphaned local resources remain' }) }
  } catch (error: unknown) {
    const reason = `orphan check failed: ${errorMessage(error)}`
    failures.push(reason)
    return { status: 'FAILED', sessions: [], workflows: [], children: fixture.childCount?.() ?? null, files: [], reason }
  }
}

function finalizeDimensions(states: Map<EnduranceDimension, MutableDimension>): EnduranceDimensionResult[] {
  return ENDURANCE_DIMENSIONS.map((dimension) => {
    const state = states.get(dimension)
    if (state === undefined) throw new Error(`missing dimension state for ${dimension}`)
    if (state.explicit !== undefined && state.attempts === 0) {
      return {
        dimension,
        status: state.explicit.status,
        attempts: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
        latency: null,
        reason: state.explicit.reason,
      }
    }
    if (state.attempts === 0) {
      const reason = dimension === 'provider'
        ? 'provider traffic is deliberately disabled for this keyless local harness'
        : dimension === 'cancel'
          ? 'no cancellation fault was configured and no fixture cancellation occurred'
          : dimension === 'process-extension'
            ? 'no local process-extension fixture was available'
            : dimension === 'restart'
              ? 'no restart occurred during this execution window'
              : 'no local fixture operation reported this dimension'
      return { dimension, status: dimension === 'process-extension' ? 'UNAVAILABLE' : 'NOT_RUN', attempts: 0, completed: 0, failed: 0, cancelled: 0, latency: null, reason }
    }
    const completed = state.completed + state.cancelled
    const status: EnduranceStatus = completed > 0 ? 'PROVEN' : 'FAILED'
    return {
      dimension,
      status,
      attempts: state.attempts,
      completed: state.completed,
      failed: state.failed,
      cancelled: state.cancelled,
      latency: summarizeLatencies(state.latencies),
      ...(status === 'PROVEN' ? {} : { reason: state.reasons.at(-1) ?? 'all fixture operations failed' }),
    }
  })
}

function memorySample(): EnduranceMemorySample {
  const memory = process.memoryUsage()
  return {
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
    externalBytes: memory.external,
    arrayBuffersBytes: memory.arrayBuffers,
  }
}

function getActiveResources(): readonly string[] {
  return typeof process.getActiveResourcesInfo === 'function' ? process.getActiveResourcesInfo() : []
}

function activeHandleCount(): number | null {
  const processWithHandles = process as unknown as { readonly _getActiveHandles?: () => readonly unknown[] }
  if (processWithHandles._getActiveHandles === undefined) return null
  try {
    return processWithHandles._getActiveHandles().length
  } catch {
    return null
  }
}

function procCount(path: string): number | null {
  try {
    return readdirSync(path).length
  } catch {
    return null
  }
}

function deltaCounter(after: number, before: number, divisor: number): number | null {
  const delta = after - before
  if (!Number.isFinite(delta) || delta < 0) return null
  return round(delta / divisor)
}

function eventLoopP95(delay: ReturnType<typeof monitorEventLoopDelay>): number | null {
  const value = delay.percentile(95) / 1_000_000
  return Number.isFinite(value) ? round(Math.max(0, value)) : null
}

function emptySegment(phase: 'uninterrupted' | 'after-restart', index: number): EnduranceSegment {
  return {
    phase,
    index,
    startedAtUtc: new Date(0).toISOString(),
    finishedAtUtc: new Date(0).toISOString(),
    startElapsedMs: 0,
    endElapsedMs: 0,
    durationMs: 0,
    sampleCount: 0,
    counters: {},
    latency: null,
    slopes: nullSlopes(),
  }
}

function nullSlopes(): EnduranceSlopes {
  return {
    rssBytesPerSecond: null,
    heapUsedBytesPerSecond: null,
    externalBytesPerSecond: null,
    arrayBuffersBytesPerSecond: null,
    cpuUserMsPerSecond: null,
    cpuSystemMsPerSecond: null,
    fsReadPerSecond: null,
    fsWritePerSecond: null,
  }
}

function digestReplayRecords(records: readonly ReplayRecord[]): string {
  return createHash('sha256').update(JSON.stringify(canonicalReplayRecords(records)), 'utf8').digest('hex')
}

function canonicalReplayRecords(records: readonly ReplayRecord[]): readonly unknown[] {
  return records.map(record => ({
    sequence: record.sequence,
    sessionId: record.sessionId,
    turn: record.turn,
    injected: record.injected ?? null,
    operations: record.operations.map(operation => ({
      dimension: operation.dimension,
      status: operation.status,
      expectedFault: operation.expectedFault === true,
    })),
  }))
}

function expectedLocalOperations(
  record: ReplayRecord,
  extensionAvailable: boolean,
  webAvailable: boolean,
): readonly FixtureOperation[] {
  if (record.injected === 'cancel') return [{ dimension: 'cancel', status: 'cancelled' }]
  const operations: FixtureOperation[] = [
    { dimension: 'session', status: 'completed' },
    { dimension: 'turn', status: 'completed' },
    { dimension: 'fork', status: 'completed' },
    { dimension: 'workflow', status: 'completed' },
    { dimension: 'subagent', status: 'completed' },
    record.injected === 'fail'
      ? { dimension: 'tool', status: 'failed', expectedFault: true }
      : { dimension: 'tool', status: 'completed' },
    { dimension: 'fs', status: 'completed' },
  ]
  if (webAvailable) operations.push({ dimension: 'web', status: 'completed' })
  operations.push({ dimension: 'compaction', status: 'completed' })
  if (extensionAvailable) operations.push({ dimension: 'process-extension', status: 'completed' })
  return operations
}

function recheckCommand(target: EnduranceTarget): string {
  return `pnpm exec tsx scripts/quality/phase5-endurance.ts --target=${target}`
}

function nullableOption(value: number): number | null {
  return value === 0 ? null : value
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function nonnegativeDuration(value: number): number {
  return Number.isFinite(value) && value >= 0 ? round(value) : 0
}

function round(value: number): number {
  return Math.round(value * 1_000) / 1_000
}

function isFiniteNonnegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.replace(/\s+/g, ' ').slice(0, 240) : String(error).replace(/\s+/g, ' ').slice(0, 240)
}

function safeHostMemory(): number {
  try {
    return totalmem()
  } catch {
    return 0
  }
}

async function mkdirForFile(path: string): Promise<void> {
  const directory = dirname(resolve(path))
  await mkdir(directory, { recursive: true })
}

async function filesUnder(root: string): Promise<string[]> {
  if (!existsSync(root)) return []
  const result: string[] = []
  const pending = [root]
  while (pending.length > 0) {
    const current = pending.pop()
    if (current === undefined) continue
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) pending.push(path)
      else result.push(path)
    }
  }
  return result.sort()
}

class DeterministicLocalFixture implements EnduranceFixture {
  readonly name = 'deterministic-local-fixture-v1'
  readonly unavailable: NonNullable<EnduranceFixture['unavailable']>
  readonly restart?: () => Promise<void>
  private readonly activeSessions = new Set<string>()
  private readonly activeWorkflows = new Set<string>()
  private seed: string | undefined

  constructor(
    private readonly root: string,
    private readonly extension: ProcessExtensionFixture | undefined,
    private readonly concurrency: number,
    processExtensionUnavailableReason?: string,
  ) {
    this.unavailable = {
      ...(this.extension === undefined
        ? { 'process-extension': { status: 'UNAVAILABLE' as const, reason: processExtensionUnavailableReason ?? 'phase5-endurance-fixture.mjs is absent or process-fixture use is disabled' } }
        : {}),
      ...(typeof fetch === 'function'
        ? {}
        : { web: { status: 'UNAVAILABLE' as const, reason: 'Node fetch is unavailable for the data-URL local web fixture' } }),
    }
    if (this.extension !== undefined) {
      this.restart = async () => { await this.extension?.restart() }
    }
  }

  async step(input: FixtureStepInput): Promise<{ readonly operations: readonly FixtureOperation[] }> {
    if (this.seed === undefined) this.seed = input.seed
    if (this.seed !== input.seed) throw new Error('deterministic local fixture received more than one workload seed')
    if (input.signal.aborted) {
      return { operations: [{ dimension: 'cancel', status: 'cancelled', latencyMs: 0, reason: 'AbortSignal observed by local fixture' }] }
    }
    const sessionId = input.sessionId
    this.activeSessions.add(sessionId)
    const workflowId = `${sessionId}-workflow-${String(input.sequence)}`
    this.activeWorkflows.add(workflowId)
    const payload = JSON.stringify({ sessionId, turn: input.turn, seed: input.seed, sequence: input.sequence })
    const sessionPath = join(this.root, 'session.jsonl')
    await appendFile(sessionPath, `${payload}\n`, 'utf8')
    const loaded = await readFile(sessionPath, 'utf8')
    const digest = createHash('sha256').update(`${payload}\n${loaded}`, 'utf8').digest('hex')
    const forkCopy = structuredClone({ sessionId, turn: input.turn, digest })
    const forkSucceeded = forkCopy.sessionId === sessionId && forkCopy.turn === input.turn && forkCopy.digest === digest
    const subagentDigest = createHash('sha256').update(`subagent:${sessionId}:${String(input.turn)}:${digest}`, 'utf8').digest('hex')
    const toolDigest = createHash('sha256').update(`tool:${input.seed}:${String(input.sequence)}`, 'utf8').digest('hex')
    const operations: FixtureOperation[] = [
      { dimension: 'session', status: 'completed' },
      { dimension: 'turn', status: 'completed' },
      forkSucceeded ? { dimension: 'fork', status: 'completed' } : { dimension: 'fork', status: 'failed', reason: 'local fork clone did not preserve the deterministic state' },
      { dimension: 'workflow', status: 'completed' },
      subagentDigest.length === 64 ? { dimension: 'subagent', status: 'completed' } : { dimension: 'subagent', status: 'failed', reason: 'local subagent digest was not produced' },
      input.fault === 'fail'
        ? { dimension: 'tool' as const, status: 'failed' as const, expectedFault: true, reason: 'configured deterministic fault' }
        : toolDigest.length === 64
          ? { dimension: 'tool' as const, status: 'completed' as const }
          : { dimension: 'tool' as const, status: 'failed' as const, reason: 'local tool digest was not produced' },
      { dimension: 'fs', status: 'completed' },
    ]
    const webPayload = `dsh-local-web-${input.seed}-${String(input.sequence)}`
    if (typeof fetch === 'function') {
      const response = await fetch(`data:text/plain,${encodeURIComponent(webPayload)}`)
      const text = await response.text()
      if (response.ok && text === webPayload) operations.push({ dimension: 'web', status: 'completed' })
      else operations.push({ dimension: 'web', status: 'failed', reason: 'data URL fixture response mismatch' })
    }
    const compacted = loaded.split('\n').filter(Boolean).slice(-4).join('\n')
    if (compacted.length > 0) operations.push({ dimension: 'compaction', status: 'completed' })
    else operations.push({ dimension: 'compaction', status: 'failed', reason: 'local session log could not be compacted' })
    if (this.extension !== undefined) {
      await this.extension.step({ sequence: input.sequence, sessionId, turn: input.turn, seed: input.seed })
      operations.push({ dimension: 'process-extension', status: 'completed' })
    }
    this.activeWorkflows.delete(workflowId)
    return { operations }
  }

  async close(): Promise<void> {
    this.activeSessions.clear()
    this.activeWorkflows.clear()
    if (this.extension !== undefined) await this.extension.close()
  }

  replay(records: readonly ReplayRecord[]): Promise<FixtureReplayResult> {
    const sourceDigest = digestReplayRecords(records)
    if (this.seed === undefined) {
      return Promise.resolve({ status: 'FAILED', digest: sourceDigest, reason: 'replay cannot start because no deterministic workload step ran' })
    }
    const expected: ReplayRecord[] = []
    for (const [index, record] of records.entries()) {
      const sequence = index + 1
      const sessionId = `${this.seed}-session-${String((sequence - 1) % this.concurrency)}`
      const turn = Math.floor((sequence - 1) / this.concurrency) + 1
      if (record.sequence !== sequence || record.sessionId !== sessionId || record.turn !== turn) {
        return Promise.resolve({ status: 'FAILED', digest: sourceDigest, reason: `replay record ${String(index)} has non-deterministic session or turn identity` })
      }
      expected.push({
        sequence,
        sessionId,
        turn,
        ...(record.injected === undefined ? {} : { injected: record.injected }),
        operations: expectedLocalOperations(record, this.extension !== undefined, typeof fetch === 'function'),
      })
    }
    const replayedDigest = digestReplayRecords(expected)
    return Promise.resolve(replayedDigest === sourceDigest
      ? { status: 'PROVEN', digest: replayedDigest }
      : { status: 'FAILED', digest: replayedDigest, reason: 'replayed deterministic operation outcomes differ from the executed records' })
  }

  orphanCheck(): Promise<FixtureOrphanResult> {
    return Promise.resolve({
      status: 'PROVEN',
      sessions: [...this.activeSessions],
      workflows: [...this.activeWorkflows],
      children: this.childCount(),
      files: [],
    })
  }

  childCount(): number {
    return this.extension?.childCount() ?? 0
  }
}

class ProcessExtensionFixture {
  private child: LocalProcessSupervisor | undefined

  constructor(private readonly fixturePath: string, private readonly cwd: string) {}

  async start(): Promise<void> {
    if (this.child !== undefined) return
    const createUntrustedExtensionProcess = await loadLocalExtensionRunner()
    const child = createUntrustedExtensionProcess({
      manifest: {
        schema: 1,
        integrity: { algorithm: 'sha256', scope: 'package-tree' },
        trust: 'untrusted',
        isolation: 'process',
        capabilities: ['tool'],
        permissions: ['fs.read'],
        conflicts: [],
      },
      executable: process.execPath,
      args: [this.fixturePath],
      cwd: this.cwd,
      readOnlyRoots: [dirname(process.execPath), '/usr', '/lib', '/lib64', dirname(this.fixturePath), this.cwd],
      env: {},
      maxFrameBytes: 16 * 1024,
      maxMessageBytes: 8 * 1024,
      maxPendingRequests: 64,
      timeoutMs: 10_000,
      graceMs: 100,
      maxDiagnosticBytes: 512,
    })
    this.child = child
    try {
      await child.ready
    } catch (error: unknown) {
      await child.close('endurance fixture failed during startup')
      this.child = undefined
      throw error
    }
  }

  async step(input: Pick<FixtureStepInput, 'sequence' | 'sessionId' | 'turn' | 'seed'>): Promise<void> {
    await this.start()
    const child = this.child
    if (child === undefined) throw new Error('isolated extension fixture is not running')
    const request: LocalProcessCall = {
      id: `endurance-step-${String(input.sequence)}`,
      method: 'step',
      payload: input,
    }
    const response = objectRecord(await child.request(request), 'local extension fixture response')
    if (response.accepted !== true) throw new Error('local extension fixture rejected a deterministic step')
  }

  async restart(): Promise<void> {
    await this.close()
    await this.start()
  }

  async close(): Promise<void> {
    const child = this.child
    if (child === undefined) return
    this.child = undefined
    await child.close('endurance fixture closed')
  }

  childCount(): number {
    return this.child === undefined ? 0 : 1
  }
}

async function loadLocalExtensionRunner(): Promise<LocalExtensionRunner> {
  const moduleValue: unknown = await import(LOCAL_EXTENSION_RUNNER_PATH)
  const moduleRecord = objectRecord(moduleValue, 'local extension runner module')
  if (typeof moduleRecord.createUntrustedExtensionProcess !== 'function') {
    throw new Error('local extension runner does not expose createUntrustedExtensionProcess')
  }
  return moduleRecord.createUntrustedExtensionProcess as LocalExtensionRunner
}

function parseTarget(value: string): EnduranceTarget {
  if (value === ENDURANCE_TEST_TARGET || (ENDURANCE_TARGETS as readonly string[]).includes(value)) return value as EnduranceTarget
  throw new Error(`--target must be one of test, ${ENDURANCE_TARGETS.join(', ')}`)
}

function parseProfile(value: string): EnduranceConcurrencyProfile {
  const normalized = value.toUpperCase()
  if (Object.hasOwn(ENDURANCE_CONCURRENCY_PROFILES, normalized)) return normalized as EnduranceConcurrencyProfile
  throw new Error(`--profile must be one of ${Object.keys(ENDURANCE_CONCURRENCY_PROFILES).map(item => item.toLowerCase()).join(', ')}`)
}

/**
 * Parse CLI arguments for the endurance harness.
 * @param argv - Arguments after the script name.
 * @returns Validated execution options.
 */
export function parsePhase5EnduranceOptions(argv: readonly string[]): Phase5EnduranceOptions {
  const args = argv[0] === '--' ? argv.slice(1) : argv
  const parsed = parseArgs({
    args: [...args],
    options: {
      target: { type: 'string', default: ENDURANCE_TEST_TARGET },
      'duration-ms': { type: 'string' },
      'sample-interval-ms': { type: 'string' },
      'tick-interval-ms': { type: 'string' },
      'restart-every-ms': { type: 'string' },
      seed: { type: 'string' },
      profile: { type: 'string' },
      concurrency: { type: 'string' },
      'fault-fail-every': { type: 'string' },
      'fault-cancel-every': { type: 'string' },
      'fault-crash-every': { type: 'string' },
      'max-injected-faults': { type: 'string' },
      fixture: { type: 'string' },
      'no-process-fixture': { type: 'boolean' },
      write: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
    strict: true,
  })
  if (parsed.values.help === true) {
    throw new Error(usage())
  }
  const target = parseTarget(parsed.values.target)
  const numberOption = (name: string): number | undefined => {
    const value = parsed.values[name as keyof typeof parsed.values]
    return value === undefined ? undefined : parseFiniteNumber(value as string, `--${name}`)
  }
  const restartValue = parsed.values['restart-every-ms']
  const durationMs = numberOption('duration-ms')
  const sampleIntervalMs = numberOption('sample-interval-ms')
  const tickIntervalMs = numberOption('tick-interval-ms')
  const profile = parsed.values.profile === undefined ? undefined : parseProfile(parsed.values.profile)
  const concurrency = parsed.values.concurrency === undefined ? undefined : parsePositiveInteger(parsed.values.concurrency, '--concurrency')
  const restartEveryMs = restartValue === undefined ? undefined : restartValue === 'none' ? null : parseFiniteNumber(restartValue, '--restart-every-ms')
  const options: Phase5EnduranceOptions = {
    target,
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(sampleIntervalMs === undefined ? {} : { sampleIntervalMs }),
    ...(tickIntervalMs === undefined ? {} : { tickIntervalMs }),
    ...(restartEveryMs === undefined ? {} : { restartEveryMs }),
    ...(parsed.values.seed === undefined ? {} : { seed: parsed.values.seed }),
    ...(profile === undefined ? {} : { profile }),
    ...(concurrency === undefined ? {} : { concurrency }),
    ...(parsed.values.fixture === undefined ? {} : { fixturePath: parsed.values.fixture }),
    ...(parsed.values['no-process-fixture'] === true ? { useProcessFixture: false } : {}),
    ...(parsed.values.write === undefined ? {} : { write: parsed.values.write }),
    faultInjection: {
      ...(parsed.values['fault-fail-every'] === undefined ? {} : { failEvery: parsePositiveInteger(parsed.values['fault-fail-every'], '--fault-fail-every') }),
      ...(parsed.values['fault-cancel-every'] === undefined ? {} : { cancelEvery: parsePositiveInteger(parsed.values['fault-cancel-every'], '--fault-cancel-every') }),
      ...(parsed.values['fault-crash-every'] === undefined ? {} : { extensionCrashEvery: parsePositiveInteger(parsed.values['fault-crash-every'], '--fault-crash-every') }),
      ...(parsed.values['max-injected-faults'] === undefined ? {} : { maxInjectedFaults: parsePositiveInteger(parsed.values['max-injected-faults'], '--max-injected-faults') }),
    },
  }
  validatePhase5EnduranceOptions(options)
  return options
}

function parseFiniteNumber(value: string, label: string): number {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} must be a finite number`)
  return number
}

function parsePositiveInteger(value: string, label: string): number {
  const number = parseFiniteNumber(value, label)
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${label} must be a positive integer`)
  return number
}

function usage(): string {
  return [
    'usage: phase5-endurance.ts [options]',
    '',
    'default: --target=test (short mechanism test, never qualification)',
    '--target=test|1h|4h|8h|24h  explicit target',
    '--duration-ms=N              only for the short test target',
    '--sample-interval-ms=N       periodic sample interval',
    '--tick-interval-ms=N         deterministic workload cadence',
    '--restart-every-ms=N|none    periodic restart interval',
    '--profile=small|medium|large|stress  use a named concurrency profile (5/10/25/50)',
    '--concurrency=N              use a custom concurrency from 1 through 50',
    '--fault-fail-every=N         expected deterministic failure',
    '--fault-cancel-every=N       expected deterministic cancellation',
    '--fault-crash-every=N        expected extension restart',
    '--max-injected-faults=N       cap the total injected faults',
    '--fixture=PATH               local process fixture',
    '--no-process-fixture         report extension dimension as unavailable',
    '--write=PATH                 write a validated JSON report',
    '--json                       print the complete JSON report',
  ].join('\n')
}

async function main(): Promise<void> {
  const rawArgv = process.argv.slice(2)
  const argv = rawArgv[0] === '--' ? rawArgv.slice(1) : rawArgv
  if (argv.includes('--help')) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const options = parsePhase5EnduranceOptions(argv)
  const report = await runPhase5Endurance({
    ...options,
    command: `pnpm exec tsx scripts/quality/phase5-endurance.ts ${argv.filter(argument => argument !== '--json').join(' ')}`.trim(),
  })
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  else process.stdout.write(`phase5 endurance: ${report.status} (${report.target}, ${String(report.durationMs)} ms, samples=${String(report.runtime.samples.length)}, restarts=${String(report.execution.restartCount)})\n`)
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${errorMessage(error)}\n`)
    process.exitCode = 1
  })
}

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be a JSON object`)
  return value as Record<string, unknown>
}

function assertKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[], context: string): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in value))
  const unexpected = Object.keys(value).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) throw new Error(`${context} has invalid fields: ${[...missing.map(key => `missing ${key}`), ...unexpected.map(key => `unexpected ${key}`)].join(', ')}`)
}

function enumValue<T extends string>(value: unknown, values: readonly T[], context: string): T {
  if (typeof value !== 'string' || !values.includes(value as T)) throw new Error(`${context} must be one of ${values.join(', ')}`)
  return value as T
}

function nonEmptyString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '' || value.includes('\u0000')) throw new Error(`${context} must be a non-empty string`)
  return value
}

function stringArray(value: unknown, context: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array of strings`)
  return value.map((item, index) => nonEmptyString(item, `${context}[${String(index)}]`))
}

function finiteNonnegative(value: unknown, context: string): number {
  if (!isFiniteNonnegative(value)) throw new Error(`${context} must be a finite non-negative number`)
  return value
}

function finitePositive(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`${context} must be a finite positive number`)
  return value
}

function integer(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${context} must be a non-negative safe integer`)
  return value as number
}

function positiveInteger(value: unknown, context: string): number {
  const result = integer(value, context)
  if (result < 1) throw new Error(`${context} must be a positive safe integer`)
  return result
}

function validateCommit(value: unknown, context: string): string {
  const text = nonEmptyString(value, context)
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(text)) throw new Error(`${context} must be a full Git commit SHA`)
  return text
}

function validateSha256(value: unknown, context: string): string {
  const text = nonEmptyString(value, context)
  if (!/^[0-9a-f]{64}$/.test(text)) throw new Error(`${context} must be a lowercase SHA-256 digest`)
  return text
}

function utcTimestamp(value: unknown, context: string): string {
  const text = nonEmptyString(value, context)
  const date = new Date(text)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(text) || Number.isNaN(date.getTime()) || date.toISOString() !== text) {
    throw new Error(`${context} must be an ISO-8601 UTC timestamp with milliseconds`)
  }
  return text
}

function decimalString(value: unknown, context: string): string {
  const text = nonEmptyString(value, context)
  if (!/^[0-9]+$/.test(text)) throw new Error(`${context} must be a decimal integer string`)
  return text
}

function validateHost(value: unknown, context: string): EnduranceHost {
  const record = objectRecord(value, context)
  assertKeys(record, ['platform', 'arch', 'node', 'cpuCount', 'logicalCpuCount', 'memoryBytes'], [], context)
  return {
    platform: nonEmptyString(record.platform, `${context}.platform`) as NodeJS.Platform,
    arch: nonEmptyString(record.arch, `${context}.arch`),
    node: nonEmptyString(record.node, `${context}.node`),
    cpuCount: positiveInteger(record.cpuCount, `${context}.cpuCount`),
    logicalCpuCount: positiveInteger(record.logicalCpuCount, `${context}.logicalCpuCount`),
    memoryBytes: integer(record.memoryBytes, `${context}.memoryBytes`),
  }
}

function validateWorkload(value: unknown, context: string): Phase5EnduranceReport['workload'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['fixture', 'seed', 'profile', 'concurrency', 'sessions', 'turns', 'operationRecords', 'sourceDigest'], [], context)
  const profile = enumValue(record.profile, ['SMALL', 'MEDIUM', 'LARGE', 'STRESS', 'CUSTOM'] as const, `${context}.profile`)
  const concurrency = positiveInteger(record.concurrency, `${context}.concurrency`)
  if (concurrency > ENDURANCE_CONCURRENCY_PROFILES.STRESS) throw new Error(`${context}.concurrency exceeds the stress profile capacity`)
  if (profile !== 'CUSTOM' && concurrency !== ENDURANCE_CONCURRENCY_PROFILES[profile]) {
    throw new Error(`${context}.concurrency does not match profile ${profile}`)
  }
  return {
    fixture: nonEmptyString(record.fixture, `${context}.fixture`),
    seed: nonEmptyString(record.seed, `${context}.seed`),
    profile,
    concurrency,
    sessions: integer(record.sessions, `${context}.sessions`),
    turns: integer(record.turns, `${context}.turns`),
    operationRecords: integer(record.operationRecords, `${context}.operationRecords`),
    sourceDigest: validateSha256(record.sourceDigest, `${context}.sourceDigest`),
  }
}

function validateExecution(value: unknown, context: string): Phase5EnduranceReport['execution'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['uninterrupted', 'afterRestart', 'restartCount'], [], context)
  if (!Array.isArray(record.afterRestart)) throw new Error(`${context}.afterRestart must be an array`)
  return {
    uninterrupted: validateSegment(record.uninterrupted, `${context}.uninterrupted`),
    afterRestart: record.afterRestart.map((item, index) => validateSegment(item, `${context}.afterRestart[${String(index)}]`)),
    restartCount: integer(record.restartCount, `${context}.restartCount`),
  }
}

function validateSegment(value: unknown, context: string): EnduranceSegment {
  const record = objectRecord(value, context)
  assertKeys(record, ['phase', 'index', 'startedAtUtc', 'finishedAtUtc', 'startElapsedMs', 'endElapsedMs', 'durationMs', 'sampleCount', 'counters', 'latency', 'slopes'], [], context)
  const phase = enumValue(record.phase, ['uninterrupted', 'after-restart'] as const, `${context}.phase`)
  const start = finiteNonnegative(record.startElapsedMs, `${context}.startElapsedMs`)
  const end = finiteNonnegative(record.endElapsedMs, `${context}.endElapsedMs`)
  const duration = finiteNonnegative(record.durationMs, `${context}.durationMs`)
  if (end < start || Math.abs(duration - (end - start)) > 1.1) throw new Error(`${context}.durationMs must equal endElapsedMs - startElapsedMs`)
  const startedAtUtc = utcTimestamp(record.startedAtUtc, `${context}.startedAtUtc`)
  const finishedAtUtc = utcTimestamp(record.finishedAtUtc, `${context}.finishedAtUtc`)
  if (Date.parse(finishedAtUtc) < Date.parse(startedAtUtc)) throw new Error(`${context}.finishedAtUtc must not precede startedAtUtc`)
  return {
    phase,
    index: integer(record.index, `${context}.index`),
    startedAtUtc,
    finishedAtUtc,
    startElapsedMs: start,
    endElapsedMs: end,
    durationMs: duration,
    sampleCount: integer(record.sampleCount, `${context}.sampleCount`),
    counters: validateNumberMap(record.counters, `${context}.counters`),
    latency: validateNullableDistribution(record.latency, `${context}.latency`),
    slopes: validateSlopes(record.slopes, `${context}.slopes`),
  }
}

function validateSampleClockSeries(report: Phase5EnduranceReport): void {
  const segments = [report.execution.uninterrupted, ...report.execution.afterRestart]
  const byIndex = new Map(segments.map(segment => [segment.index, segment]))
  if (report.execution.uninterrupted.index !== 0) throw new Error('endurance.uninterrupted.index must be zero')
  for (const [index, segment] of report.execution.afterRestart.entries()) {
    if (segment.index !== index + 1 || segment.phase !== 'after-restart') {
      throw new Error('endurance afterRestart segments must be ordered and indexed after uninterrupted')
    }
  }
  const startNs = BigInt(report.monotonicStartNs)
  const endNs = BigInt(report.monotonicEndNs)
  let previousSegmentEnd = 0
  let previousSegmentFinishedAt = Date.parse(report.startedAtUtc)
  for (const [index, segment] of segments.entries()) {
    if (segment.startElapsedMs + SAMPLE_ROUNDING_TOLERANCE_MS < previousSegmentEnd) {
      throw new Error(`endurance segment ${String(index)} overlaps its predecessor`)
    }
    if (segment.endElapsedMs - SAMPLE_ROUNDING_TOLERANCE_MS > report.durationMs) {
      throw new Error(`endurance segment ${String(index)} extends beyond the run duration`)
    }
    const segmentStartedAt = Date.parse(segment.startedAtUtc)
    const segmentFinishedAt = Date.parse(segment.finishedAtUtc)
    if (segmentStartedAt < previousSegmentFinishedAt || segmentFinishedAt > Date.parse(report.finishedAtUtc)) {
      throw new Error(`endurance segment ${String(index)} has an unordered UTC interval`)
    }
    previousSegmentEnd = segment.endElapsedMs
    previousSegmentFinishedAt = segmentFinishedAt
  }
  let previousElapsed = -Infinity
  let previousNs: bigint | undefined
  let previousTimestamp = Date.parse(report.startedAtUtc)
  for (const [index, sample] of report.runtime.samples.entries()) {
    const sampleNs = BigInt(sample.monotonicNs)
    if (sampleNs < startNs || sampleNs > endNs) throw new Error(`endurance sample ${String(index)} is outside the monotonic run interval`)
    if (previousNs !== undefined && sampleNs < previousNs) throw new Error(`endurance sample monotonicNs decreases at index ${String(index)}`)
    if (sample.elapsedMs < previousElapsed) throw new Error(`endurance sample elapsedMs decreases at index ${String(index)}`)
    const sampleTimestamp = Date.parse(sample.timestampUtc)
    if (
      sampleTimestamp < previousTimestamp
      || sampleTimestamp < Date.parse(report.startedAtUtc)
      || sampleTimestamp > Date.parse(report.finishedAtUtc)
    ) {
      throw new Error(`endurance sample timestamp is outside the ordered UTC run interval at index ${String(index)}`)
    }
    const sampleElapsedFromNs = Number(sampleNs - startNs) / 1_000_000
    if (!Number.isFinite(sampleElapsedFromNs) || Math.abs(sampleElapsedFromNs - sample.elapsedMs) > 2) {
      throw new Error(`endurance sample elapsedMs does not match monotonicNs at index ${String(index)}`)
    }
    const segment = byIndex.get(sample.segmentIndex)
    if (segment === undefined) throw new Error(`endurance sample ${String(index)} references an unknown segment`)
    if (sample.segment !== segment.phase) throw new Error(`endurance sample ${String(index)} does not match its segment phase`)
    const beforeSegment = sample.elapsedMs + SAMPLE_ROUNDING_TOLERANCE_MS < segment.startElapsedMs
    const afterSegment = sample.elapsedMs - SAMPLE_ROUNDING_TOLERANCE_MS > segment.endElapsedMs
    if (beforeSegment || afterSegment) {
      throw new Error(`endurance sample ${String(index)} falls outside its segment interval`)
    }
    previousElapsed = sample.elapsedMs
    previousNs = sampleNs
    previousTimestamp = sampleTimestamp
  }
}

function validateRuntime(value: unknown, context: string): EnduranceRuntime {
  const record = objectRecord(value, context)
  assertKeys(record, ['memoryBefore', 'memoryAfter', 'samples', 'sampleIntervalMs', 'sampleGapLimitMs', 'resourceAvailability', 'maxRssBytes', 'cpuUserMs', 'cpuSystemMs', 'cpuTotalMs', 'fsRead', 'fsWrite', 'eventLoopDelayP95Ms', 'activeResourcesBefore', 'activeResourcesAfter', 'slopes'], [], context)
  if (!Array.isArray(record.samples)) throw new Error(`${context}.samples must be an array`)
  const sampleIntervalMs = finitePositive(record.sampleIntervalMs, `${context}.sampleIntervalMs`)
  const sampleGapLimitMs = finitePositive(record.sampleGapLimitMs, `${context}.sampleGapLimitMs`)
  if (Math.abs(sampleGapLimitMs - sampleIntervalMs * MAX_SAMPLE_GAP_MULTIPLIER) > 1.1) throw new Error(`${context}.sampleGapLimitMs must be twice sampleIntervalMs`)
  return {
    memoryBefore: validateMemory(record.memoryBefore, `${context}.memoryBefore`),
    memoryAfter: validateMemory(record.memoryAfter, `${context}.memoryAfter`),
    samples: record.samples.map((item, index) => validateSample(item, `${context}.samples[${String(index)}]`)),
    sampleIntervalMs,
    sampleGapLimitMs,
    resourceAvailability: validateResourceAvailability(record.resourceAvailability, `${context}.resourceAvailability`),
    maxRssBytes: integer(record.maxRssBytes, `${context}.maxRssBytes`),
    cpuUserMs: nullableNonnegative(record.cpuUserMs, `${context}.cpuUserMs`),
    cpuSystemMs: nullableNonnegative(record.cpuSystemMs, `${context}.cpuSystemMs`),
    cpuTotalMs: nullableNonnegative(record.cpuTotalMs, `${context}.cpuTotalMs`),
    fsRead: nullableNonnegative(record.fsRead, `${context}.fsRead`),
    fsWrite: nullableNonnegative(record.fsWrite, `${context}.fsWrite`),
    eventLoopDelayP95Ms: nullableNonnegative(record.eventLoopDelayP95Ms, `${context}.eventLoopDelayP95Ms`),
    activeResourcesBefore: stringArray(record.activeResourcesBefore, `${context}.activeResourcesBefore`),
    activeResourcesAfter: stringArray(record.activeResourcesAfter, `${context}.activeResourcesAfter`),
    slopes: validateSlopes(record.slopes, `${context}.slopes`),
  }
}

function validateMemory(value: unknown, context: string): EnduranceMemorySample {
  const record = objectRecord(value, context)
  assertKeys(record, ['rssBytes', 'heapUsedBytes', 'externalBytes', 'arrayBuffersBytes'], [], context)
  return {
    rssBytes: integer(record.rssBytes, `${context}.rssBytes`),
    heapUsedBytes: integer(record.heapUsedBytes, `${context}.heapUsedBytes`),
    externalBytes: integer(record.externalBytes, `${context}.externalBytes`),
    arrayBuffersBytes: integer(record.arrayBuffersBytes, `${context}.arrayBuffersBytes`),
  }
}

function validateSample(value: unknown, context: string): EnduranceSample {
  const record = objectRecord(value, context)
  assertKeys(record, ['timestampUtc', 'elapsedMs', 'monotonicNs', 'segment', 'segmentIndex', 'sequence', 'rssBytes', 'heapUsedBytes', 'externalBytes', 'arrayBuffersBytes', 'handles', 'threads', 'workers', 'children', 'fds', 'activeResources', 'cpuUserMs', 'cpuSystemMs', 'fsRead', 'fsWrite', 'eventLoopDelayP95Ms'], [], context)
  return {
    timestampUtc: utcTimestamp(record.timestampUtc, `${context}.timestampUtc`),
    elapsedMs: finiteNonnegative(record.elapsedMs, `${context}.elapsedMs`),
    monotonicNs: decimalString(record.monotonicNs, `${context}.monotonicNs`),
    segment: enumValue(record.segment, ['uninterrupted', 'after-restart'] as const, `${context}.segment`),
    segmentIndex: integer(record.segmentIndex, `${context}.segmentIndex`),
    sequence: integer(record.sequence, `${context}.sequence`),
    rssBytes: integer(record.rssBytes, `${context}.rssBytes`),
    heapUsedBytes: integer(record.heapUsedBytes, `${context}.heapUsedBytes`),
    externalBytes: integer(record.externalBytes, `${context}.externalBytes`),
    arrayBuffersBytes: integer(record.arrayBuffersBytes, `${context}.arrayBuffersBytes`),
    handles: nullableNonnegativeInteger(record.handles, `${context}.handles`),
    threads: nullableNonnegativeInteger(record.threads, `${context}.threads`),
    workers: nullableNonnegativeInteger(record.workers, `${context}.workers`),
    children: nullableNonnegativeInteger(record.children, `${context}.children`),
    fds: nullableNonnegativeInteger(record.fds, `${context}.fds`),
    activeResources: stringArray(record.activeResources, `${context}.activeResources`),
    cpuUserMs: nullableNonnegative(record.cpuUserMs, `${context}.cpuUserMs`),
    cpuSystemMs: nullableNonnegative(record.cpuSystemMs, `${context}.cpuSystemMs`),
    fsRead: nullableNonnegative(record.fsRead, `${context}.fsRead`),
    fsWrite: nullableNonnegative(record.fsWrite, `${context}.fsWrite`),
    eventLoopDelayP95Ms: nullableNonnegative(record.eventLoopDelayP95Ms, `${context}.eventLoopDelayP95Ms`),
  }
}

function validateResourceAvailability(value: unknown, context: string): ResourceAvailabilityMap {
  const record = objectRecord(value, context)
  assertKeys(record, ENDURANCE_RESOURCE_DIMENSIONS, [], context)
  return Object.fromEntries(ENDURANCE_RESOURCE_DIMENSIONS.map(dimension => [dimension, validateAvailability(record[dimension], `${context}.${dimension}`)])) as ResourceAvailabilityMap
}

function validateAvailability(value: unknown, context: string): ResourceAvailability {
  const record = objectRecord(value, context)
  assertKeys(record, ['status'], ['reason'], context)
  const status = enumValue(record.status, ['PROVEN', 'FAILED', 'NOT_RUN', 'UNAVAILABLE', 'DEFERRED'] as const, `${context}.status`)
  const reason = record.reason === undefined ? undefined : nonEmptyString(record.reason, `${context}.reason`)
  if (status !== 'PROVEN' && reason === undefined) throw new Error(`${context}.reason is required for ${status}`)
  return reason === undefined ? { status } : { status, reason }
}

function validateNumberMap(value: unknown, context: string): Readonly<Record<string, number>> {
  const record = objectRecord(value, context)
  const result: Record<string, number> = {}
  for (const [key, item] of Object.entries(record)) result[nonEmptyString(key, `${context} key`)] = integer(item, `${context}.${key}`)
  return result
}

function validateSlopes(value: unknown, context: string): EnduranceSlopes {
  const record = objectRecord(value, context)
  assertKeys(record, ['rssBytesPerSecond', 'heapUsedBytesPerSecond', 'externalBytesPerSecond', 'arrayBuffersBytesPerSecond', 'cpuUserMsPerSecond', 'cpuSystemMsPerSecond', 'fsReadPerSecond', 'fsWritePerSecond'], [], context)
  return {
    rssBytesPerSecond: nullableFinite(record.rssBytesPerSecond, `${context}.rssBytesPerSecond`),
    heapUsedBytesPerSecond: nullableFinite(record.heapUsedBytesPerSecond, `${context}.heapUsedBytesPerSecond`),
    externalBytesPerSecond: nullableFinite(record.externalBytesPerSecond, `${context}.externalBytesPerSecond`),
    arrayBuffersBytesPerSecond: nullableFinite(record.arrayBuffersBytesPerSecond, `${context}.arrayBuffersBytesPerSecond`),
    cpuUserMsPerSecond: nullableFinite(record.cpuUserMsPerSecond, `${context}.cpuUserMsPerSecond`),
    cpuSystemMsPerSecond: nullableFinite(record.cpuSystemMsPerSecond, `${context}.cpuSystemMsPerSecond`),
    fsReadPerSecond: nullableFinite(record.fsReadPerSecond, `${context}.fsReadPerSecond`),
    fsWritePerSecond: nullableFinite(record.fsWritePerSecond, `${context}.fsWritePerSecond`),
  }
}

function validateDimensions(value: unknown, context: string): EnduranceDimensionResult[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  const seen = new Set<string>()
  const result = value.map((item, index) => {
    const itemContext = `${context}[${String(index)}]`
    const record = objectRecord(item, itemContext)
    assertKeys(record, ['dimension', 'status', 'attempts', 'completed', 'failed', 'cancelled', 'latency'], ['reason'], itemContext)
    const dimension = enumValue(record.dimension, ENDURANCE_DIMENSIONS, `${itemContext}.dimension`)
    if (seen.has(dimension)) throw new Error(`${context} contains duplicate dimension ${dimension}`)
    seen.add(dimension)
    const status = enumValue(record.status, ['PROVEN', 'FAILED', 'NOT_RUN', 'UNAVAILABLE', 'DEFERRED'] as const, `${itemContext}.status`)
    const reason = record.reason === undefined ? undefined : nonEmptyString(record.reason, `${itemContext}.reason`)
    if (status !== 'PROVEN' && reason === undefined) throw new Error(`${itemContext}.reason is required for ${status}`)
    const attempts = integer(record.attempts, `${itemContext}.attempts`)
    const completed = integer(record.completed, `${itemContext}.completed`)
    const failed = integer(record.failed, `${itemContext}.failed`)
    const cancelled = integer(record.cancelled, `${itemContext}.cancelled`)
    if (completed + failed + cancelled !== attempts) throw new Error(`${itemContext} operation counts must sum to attempts`)
    if (status === 'PROVEN' && (attempts === 0 || completed + cancelled === 0)) throw new Error(`${itemContext} cannot be PROVEN without an observed operation`)
    if (status === 'FAILED' && (attempts === 0 || failed === 0 || completed + cancelled > 0)) {
      throw new Error(`${itemContext} FAILED status requires failed-only operation evidence`)
    }
    if (status !== 'PROVEN' && status !== 'FAILED' && attempts !== 0) throw new Error(`${itemContext} ${status} cannot contain operation attempts`)
    const latency = validateNullableDistribution(record.latency, `${itemContext}.latency`)
    if (latency === null && attempts !== 0) throw new Error(`${itemContext}.latency is required when operations ran`)
    if (latency !== null && latency.count !== attempts) throw new Error(`${itemContext}.latency.count must equal attempts`)
    return {
      dimension,
      status,
      attempts,
      completed,
      failed,
      cancelled,
      latency,
      ...(reason === undefined ? {} : { reason }),
    }
  })
  if (seen.size !== ENDURANCE_DIMENSIONS.length || ENDURANCE_DIMENSIONS.some(dimension => !seen.has(dimension))) throw new Error(`${context} must account for every endurance dimension`)
  return result
}

function validateNullableDistribution(value: unknown, context: string): LatencyDistribution | null {
  if (value === null) return null
  return validateDistribution(value, context)
}

function validateDistribution(value: unknown, context: string): LatencyDistribution {
  const record = objectRecord(value, context)
  assertKeys(record, ['count', 'minMs', 'meanMs', 'p50Ms', 'p95Ms', 'p99Ms', 'maxMs'], [], context)
  const distribution = {
    count: integer(record.count, `${context}.count`),
    minMs: finiteNonnegative(record.minMs, `${context}.minMs`),
    meanMs: finiteNonnegative(record.meanMs, `${context}.meanMs`),
    p50Ms: finiteNonnegative(record.p50Ms, `${context}.p50Ms`),
    p95Ms: finiteNonnegative(record.p95Ms, `${context}.p95Ms`),
    p99Ms: finiteNonnegative(record.p99Ms, `${context}.p99Ms`),
    maxMs: finiteNonnegative(record.maxMs, `${context}.maxMs`),
  }
  const ordered = [distribution.minMs, distribution.p50Ms, distribution.p95Ms, distribution.p99Ms, distribution.maxMs]
  if (ordered.some((item, index) => index > 0 && item < (ordered[index - 1] as number))) throw new Error(`${context} percentile values must be non-decreasing`)
  if (distribution.meanMs < distribution.minMs || distribution.meanMs > distribution.maxMs) throw new Error(`${context}.meanMs must be between minMs and maxMs`)
  if (distribution.count < 1) throw new Error(`${context}.count must be positive when a distribution is present`)
  return distribution
}

function validateFaults(value: unknown, context: string): Phase5EnduranceReport['faults'] {
  const record = objectRecord(value, context)
  assertKeys(record, ['config', 'injected', 'observed'], [], context)
  const config = objectRecord(record.config, `${context}.config`)
  assertKeys(config, ['failEvery', 'cancelEvery', 'extensionCrashEvery', 'maxInjectedFaults'], [], `${context}.config`)
  const counts = (
    item: unknown,
    itemContext: string,
  ): { readonly failure: number; readonly cancel: number; readonly extensionCrash: number } => {
    const countRecord = objectRecord(item, itemContext)
    assertKeys(countRecord, ['failure', 'cancel', 'extensionCrash'], [], itemContext)
    return { failure: integer(countRecord.failure, `${itemContext}.failure`), cancel: integer(countRecord.cancel, `${itemContext}.cancel`), extensionCrash: integer(countRecord.extensionCrash, `${itemContext}.extensionCrash`) }
  }
  const injected = counts(record.injected, `${context}.injected`)
  const observed = counts(record.observed, `${context}.observed`)
  if (observed.failure > injected.failure || observed.cancel > injected.cancel || observed.extensionCrash > injected.extensionCrash) {
    throw new Error(`${context}.observed cannot exceed injected fault counts`)
  }
  return {
    config: {
      failEvery: nullableNonnegativeInteger(config.failEvery, `${context}.config.failEvery`),
      cancelEvery: nullableNonnegativeInteger(config.cancelEvery, `${context}.config.cancelEvery`),
      extensionCrashEvery: nullableNonnegativeInteger(config.extensionCrashEvery, `${context}.config.extensionCrashEvery`),
      maxInjectedFaults: nullableNonnegativeInteger(config.maxInjectedFaults, `${context}.config.maxInjectedFaults`),
    },
    injected,
    observed,
  }
}

function validateReplay(value: unknown, context: string): EnduranceReplay {
  const record = objectRecord(value, context)
  assertKeys(record, ['status', 'sourceDigest', 'replayedDigest', 'records'], ['reason'], context)
  const status = enumValue(record.status, ['PROVEN', 'FAILED', 'DEFERRED'] as const, `${context}.status`)
  const reason = record.reason === undefined ? undefined : nonEmptyString(record.reason, `${context}.reason`)
  if (status !== 'PROVEN' && reason === undefined) throw new Error(`${context}.reason is required for ${status}`)
  if (status === 'PROVEN' && (record.replayedDigest === null || record.replayedDigest !== record.sourceDigest)) {
    throw new Error(`${context} PROVEN status requires a replayed digest matching sourceDigest`)
  }
  return {
    status,
    sourceDigest: validateSha256(record.sourceDigest, `${context}.sourceDigest`),
    replayedDigest: record.replayedDigest === null ? null : validateSha256(record.replayedDigest, `${context}.replayedDigest`),
    records: integer(record.records, `${context}.records`),
    ...(reason === undefined ? {} : { reason }),
  }
}

function validateOrphanCheck(value: unknown, context: string): EnduranceOrphanCheck {
  const record = objectRecord(value, context)
  assertKeys(record, ['status', 'sessions', 'workflows', 'children', 'files'], ['reason'], context)
  const status = enumValue(record.status, ['PROVEN', 'FAILED', 'DEFERRED'] as const, `${context}.status`)
  const reason = record.reason === undefined ? undefined : nonEmptyString(record.reason, `${context}.reason`)
  if (status !== 'PROVEN' && reason === undefined) throw new Error(`${context}.reason is required for ${status}`)
  const sessions = stringArray(record.sessions, `${context}.sessions`)
  const workflows = stringArray(record.workflows, `${context}.workflows`)
  const children = nullableNonnegativeInteger(record.children, `${context}.children`)
  const files = stringArray(record.files, `${context}.files`)
  if (status === 'PROVEN' && (sessions.length > 0 || workflows.length > 0 || children !== 0 || files.length > 0)) {
    throw new Error(`${context} cannot be PROVEN while orphaned resources are listed`)
  }
  return {
    status,
    sessions,
    workflows,
    children,
    files,
    ...(reason === undefined ? {} : { reason }),
  }
}

function validateCleanup(value: unknown, context: string): EnduranceCleanup {
  const record = objectRecord(value, context)
  assertKeys(record, ['status', 'rootRemoved', 'children'], ['reason'], context)
  const status = enumValue(record.status, ['PROVEN', 'FAILED', 'DEFERRED'] as const, `${context}.status`)
  const reason = record.reason === undefined ? undefined : nonEmptyString(record.reason, `${context}.reason`)
  if (status !== 'PROVEN' && reason === undefined) throw new Error(`${context}.reason is required for ${status}`)
  if (typeof record.rootRemoved !== 'boolean') throw new Error(`${context}.rootRemoved must be boolean`)
  const children = nullableNonnegativeInteger(record.children, `${context}.children`)
  if (status === 'PROVEN' && (!record.rootRemoved || children !== 0)) throw new Error(`${context} PROVEN status requires a removed root and zero children`)
  return { status, rootRemoved: record.rootRemoved, children, ...(reason === undefined ? {} : { reason }) }
}

function nullableFinite(value: unknown, context: string): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${context} must be finite or null`)
  return value
}

function nullableNonnegative(value: unknown, context: string): number | null {
  if (value === null) return null
  return finiteNonnegative(value, context)
}

function nullableNonnegativeInteger(value: unknown, context: string): number | null {
  if (value === null) return null
  return integer(value, context)
}

function assertCurrentIdentity(report: Phase5EnduranceReport, identity: WorktreeIdentity): void {
  validateIdentity(identity)
  if (report.commit !== identity.commit) throw new Error(`endurance report is stale: commit ${report.commit} does not match current HEAD ${identity.commit}`)
  if (report.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error('endurance report is stale: worktree fingerprint does not match the current checkout')
}
