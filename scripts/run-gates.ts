/**
 * Run local and CI quality gates with bounded in-process scheduling.
 *
 * Package scripts own public aggregate names; this runner owns their validated
 * dependency graphs, scheduler environment, and process diagnostics.
 * @see ../.agents/notes/implemented/process/2026-07-06-parallel-pre-push-gates.md
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { CLIENT_BUILD_PROFILE_SELECTOR } from './client-build-environment.ts'
import { COVERAGE_EXEMPT_ENV, coverageExemptHeavySuites } from './coverage-exempt.ts'
import {
  COVERAGE_PARTITIONS_ENV,
  COVERAGE_TEST_TIMEOUT_ENV,
  coverageTestTimeoutArgs,
  parseCoveragePartitionCount,
} from './coverage-partitions.ts'
import { pnpmInvocation } from './pnpm-invocation.ts'

/** A named aggregate exposed by the gate runner. */
export type Mode =
  | 'ci-primary'
  | 'ci-linux-primary'
  | 'ci-static'
  | 'ci-lint-contracts-ready'
  | 'ci-coverage'
  | 'ci-snapshot'
  | 'ci-artifacts'
  | 'ci-consumers'
  | 'ci-windows-blocking'
  | 'ci-windows-complete'
  | 'ci-windows-observational'
  | 'node-compat'
  | 'check-all'
  | 'hygiene'
  | 'doc-sync'

type GateResultStatus = 'passed' | 'failed' | 'skipped'
type GateState = 'pending' | 'running' | GateResultStatus

/** A command and its dependency metadata inside one aggregate. */
export interface Gate {
  id: string
  label: string
  displayCommand: string
  command: string
  args: string[]
  needs?: string[]
  /** Gate ids that must settle, regardless of outcome, before this gate starts. */
  after?: string[]
  env?: Record<string, string | undefined>
  /** Keep a failure visible without failing the aggregate. */
  allowFailure?: boolean
  /** Write child output as it arrives instead of buffering it until completion. */
  streamOutput?: boolean
}

/** The observed outcome of one gate process. */
export interface GateResult {
  gate: Gate
  status: GateResultStatus
  durationMs: number
  output: GateOutputChunk[]
  exitCode: number | null
  signalCode: NodeJS.Signals | null
  error?: string
  /** Phase in which a non-ordinary process outcome was first observed. */
  phase?: GateProcessPhase
  /** Whether the gate exceeded its wallclock budget. */
  timedOut?: boolean
  /** Phase that exceeded the wallclock budget. */
  timeoutPhase?: GateProcessPhase
  /** Wallclock budget that was exceeded, in milliseconds. */
  timeoutMs?: number
  /** Result of the bounded process-tree cleanup after a timeout. */
  cleanup?: GateCleanupDiagnostic
}

/** Lifecycle phase used in gate process diagnostics. */
export type GateProcessPhase = 'startup' | 'execution' | 'teardown'

/** Environment variable that overrides the gate child startup budget. */
export const GATE_STARTUP_TIMEOUT_ENV = 'DSH_GATE_STARTUP_TIMEOUT_MS'

/** Environment variable that overrides the gate child execution budget. */
export const GATE_TIMEOUT_ENV = 'DSH_GATE_TIMEOUT_MS'

/** Environment variable that overrides the timeout cleanup budget. */
export const GATE_CLEANUP_TIMEOUT_ENV = 'DSH_GATE_CLEANUP_TIMEOUT_MS'

/** Validated budgets used by one gate child process. */
export interface GateProcessBudget {
  /** Maximum time from spawn request until the child reports that it started. */
  startupMs: number
  /** Maximum time from the child start event until it closes. */
  executionMs: number
  /** Maximum time allowed for process-tree termination after a timeout. */
  teardownMs: number
}

/** Outcome of the teardown phase after a child exceeds its wallclock budget. */
export interface GateCleanupDiagnostic {
  /** Cleanup always belongs to the teardown phase. */
  phase: 'teardown'
  /** Whether the owned process tree was confirmed gone. */
  status: 'completed' | 'failed' | 'timed-out'
  /** Human-readable cleanup fact safe to include in gate diagnostics. */
  detail: string
}

interface GateOutputChunk {
  stream: 'stdout' | 'stderr'
  text: string
}

interface RunningGate {
  gate: Gate
  promise: Promise<GateResult>
}

interface ConcurrencyDefault {
  workers: number
  source: string
}

type GateExecutor = (gate: Gate) => Promise<GateResult>
type ResultObserver = (result: GateResult) => void

const root = resolve(import.meta.dirname, '..')
const DEFAULT_GATE_STARTUP_TIMEOUT_MS = 30 * 1000
const DEFAULT_GATE_EXECUTION_TIMEOUT_MS = 30 * 60 * 1000
const DEFAULT_GATE_TEARDOWN_TIMEOUT_MS = 5 * 1000
const MAX_NODE_TIMER_DELAY_MS = 2_147_483_647
if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2))
}

async function main(args: string[]): Promise<number> {
  const mode = parseMode(args[0])
  const gates = gatesForMode(mode)
  const concurrencyDefault = defaultConcurrency(mode, gates.length)
  const concurrencyOverride = process.env.DSH_GATE_CONCURRENCY
  const maxConcurrency = concurrencyFromEnv('DSH_GATE_CONCURRENCY', concurrencyDefault.workers)
  const processBudget = gateProcessBudgetFromEnv()
  const concurrencySource = concurrencyOverride === undefined || concurrencyOverride === ''
    ? concurrencyDefault.source
    : '$DSH_GATE_CONCURRENCY'
  const startedAt = performance.now()
  console.log(`run-gates: ${mode} running ${gates.length} gate(s) with ${maxConcurrency} worker(s) from ${concurrencySource}.`)

  const results = await runGates(gates, maxConcurrency, gate => runGate(gate, processBudget), printResult)
  printSummary(results, performance.now() - startedAt)
  return results.some(result => result.gate.allowFailure !== true && (result.status === 'failed' || result.status === 'skipped'))
    ? 1
    : 0
}

function parseMode(raw: string | undefined): Mode {
  switch (raw) {
    case 'ci-primary':
    case 'ci-linux-primary':
    case 'ci-static':
    case 'ci-lint-contracts-ready':
    case 'ci-coverage':
    case 'ci-snapshot':
    case 'ci-artifacts':
    case 'ci-consumers':
    case 'ci-windows-blocking':
    case 'ci-windows-complete':
    case 'ci-windows-observational':
    case 'node-compat':
    case 'check-all':
    case 'hygiene':
    case 'doc-sync':
      return raw
    default:
      throw new Error(
        `run-gates: expected mode ci-primary | ci-linux-primary | ci-static | ci-lint-contracts-ready | ci-coverage | ci-snapshot | ci-artifacts | ci-consumers | ci-windows-blocking | ci-windows-complete | ci-windows-observational | node-compat | check-all | hygiene | doc-sync, got ${JSON.stringify(raw)}.`,
      )
  }
}

/**
 * Resolve the default worker count for one aggregate.
 * @param selectedMode - aggregate whose resource posture applies.
 * @param total - number of gates in the aggregate.
 * @param available - host CPU availability for ordinary modes.
 * @returns the default worker count and its diagnostic source.
 */
export function defaultConcurrency(
  selectedMode: Mode,
  total: number,
  available = availableParallelism(),
): ConcurrencyDefault {
  if (selectedMode === 'ci-consumers') return { workers: total, source: 'ci-consumers gate count' }
  // Local modes cap workers: several doc gates each build a full ts.Program,
  // so an uncapped default on a large host trades wall clock for memory blowups.
  const localCap = selectedMode === 'check-all' || selectedMode === 'hygiene' || selectedMode === 'doc-sync'
  const modeLimit = localCap ? Math.min(4, available) : available
  return {
    workers: Math.min(total, modeLimit),
    source: localCap
      ? `${available} available CPU(s), ${selectedMode} cap 4`
      : `${available} available CPU(s)`,
  }
}

function concurrencyFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`run-gates: ${name} must be a positive integer, got ${JSON.stringify(raw)}.`)
  }
  return parsed
}

/**
 * Read the validated wallclock and teardown budgets for gate children.
 * @returns the process budget applied to each gate child.
 */
export function gateProcessBudgetFromEnv(): GateProcessBudget {
  return {
    startupMs: positiveIntegerFromEnv(GATE_STARTUP_TIMEOUT_ENV, DEFAULT_GATE_STARTUP_TIMEOUT_MS),
    executionMs: positiveIntegerFromEnv(GATE_TIMEOUT_ENV, DEFAULT_GATE_EXECUTION_TIMEOUT_MS),
    teardownMs: positiveIntegerFromEnv(GATE_CLEANUP_TIMEOUT_ENV, DEFAULT_GATE_TEARDOWN_TIMEOUT_MS),
  }
}

function positiveIntegerFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || String(parsed) !== raw) {
    throw new Error(`run-gates: ${name} must be a positive integer, got ${JSON.stringify(raw)}.`)
  }
  if (parsed > MAX_NODE_TIMER_DELAY_MS) {
    throw new Error(`run-gates: ${name} must be no greater than ${MAX_NODE_TIMER_DELAY_MS}, got ${JSON.stringify(raw)}.`)
  }
  return parsed
}

function validateGateProcessBudget(budget: GateProcessBudget): void {
  validateBudgetValue(GATE_STARTUP_TIMEOUT_ENV, budget.startupMs)
  validateBudgetValue(GATE_TIMEOUT_ENV, budget.executionMs)
  validateBudgetValue(GATE_CLEANUP_TIMEOUT_ENV, budget.teardownMs)
}

function validateBudgetValue(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`run-gates: ${name} must be a positive integer, got ${JSON.stringify(value)}.`)
  }
  if (value > MAX_NODE_TIMER_DELAY_MS) {
    throw new Error(`run-gates: ${name} must be no greater than ${MAX_NODE_TIMER_DELAY_MS}, got ${JSON.stringify(value)}.`)
  }
}

function pnpmScript(id: string, script: string, options: Partial<Gate> = {}): Gate {
  return {
    id,
    label: options.label ?? script,
    displayCommand: `pnpm run ${script}`,
    ...pnpmInvocation(['run', script]),
    ...options,
  }
}

/** Build official client artifacts inside a CI aggregate without changing sibling gate environments. */
function ciBuildGate(id = 'build', options: Partial<Gate> = {}): Gate {
  return pnpmScript(id, 'build', {
    ...options,
    env: { ...options.env, [CLIENT_BUILD_PROFILE_SELECTOR]: 'official' },
  })
}

function pnpmExec(id: string, args: string[], options: Partial<Gate> = {}): Gate {
  return {
    id,
    label: options.label ?? `pnpm exec ${args.join(' ')}`,
    displayCommand: `pnpm exec ${args.join(' ')}`,
    ...pnpmInvocation(['exec', ...args]),
    ...options,
  }
}

/**
 * Construct the complete gate list for a named aggregate.
 * @param selected - aggregate mode to construct.
 * @returns the aggregate's gate graph.
 */
export function gatesForMode(selected: Mode): Gate[] {
  switch (selected) {
    case 'ci-primary':
      return ciPrimaryGates()
    case 'ci-linux-primary':
      return [...ciPrimaryGates(), webSnapshotGate(['built-package-invariants'])]
    case 'ci-static':
      return ciStaticGates({ ownsBuild: false })
    case 'ci-lint-contracts-ready':
      return [
        lintGate(),
        pnpmScript('duplication', 'duplication'),
      ]
    case 'ci-coverage':
      return coverageGates()
    case 'ci-snapshot':
      return [ciBuildGate(), snapshotGate()]
    case 'ci-artifacts':
      return ciArtifactGates()
    case 'ci-consumers':
      return ciConsumerGates()
    case 'ci-windows-blocking':
      return ciWindowsBlockingGates()
    case 'ci-windows-complete':
      return ciWindowsCompleteGates()
    case 'ci-windows-observational':
      return ciWindowsObservationalGates()
    case 'node-compat':
      return nodeCompatGates()
    case 'check-all':
      return [
        pnpmScript('runtime-closure', 'verify-runtime-closure', { label: 'runtime closure' }),
        pnpmScript('cordis-config', 'verify-cordis-config', { label: 'Cordis config' }),
        pnpmScript('client-domain-graph', 'verify-client-domain-graph', { label: 'client domain graph' }),
        pnpmScript('test', 'test'),
        pnpmScript('issue-management', 'test:issue-management', { label: 'Issue management policy' }),
        pnpmScript('duplication', 'duplication'),
        snapshotGate(),
        pnpmScript('build', 'build'),
        pnpmScript('build:web', 'build:web'),
        ...hygieneLeafGates({ artifactNeeds: ['build'] }),
        ...docSyncLeafGates({
          docTypecheckNeeds: ['build'],
          docTypecheckEnv: { DSH_DOC_TYPECHECK_USE_BUILD_OUTPUT: '1' },
          docTypecheckScript: 'doc-typecheck:contracts-ready',
        }),
        pnpmScript('module-graph', 'verify-module-graph', { label: 'module graph' }),
      ]
    case 'hygiene':
      return [
        ...hygieneLeafGates(),
        pnpmScript('cordis-config', 'verify-cordis-config', { label: 'Cordis config' }),
        pnpmScript('runtime-closure', 'verify-runtime-closure', { label: 'runtime closure' }),
        pnpmScript('vendored-links', 'verify-vendored-links', { label: 'vendored links' }),
      ]
    case 'doc-sync':
      return docSyncLeafGates()
  }
}

function ciSharedStaticGates(): Gate[] {
  return [
    pnpmScript('runtime-closure', 'verify-runtime-closure', { label: 'runtime closure' }),
    pnpmScript('constraints', 'constraints'),
    pnpmScript('dsh-package-licenses', 'verify-dsh-package-licenses', { label: 'DSH package licenses' }),
    pnpmScript('package-invariants', 'verify-package-invariants', { label: 'package invariants' }),
    pnpmScript('cordis-config', 'verify-cordis-config', { label: 'Cordis config' }),
    pnpmScript('optional-dependency-imports', 'verify-optional-dependency-imports', {
      label: 'optional dependency imports',
    }),
    pnpmScript('client-packages', 'verify-client-packages', { label: 'client packages' }),
    pnpmScript('issue-management', 'test:issue-management', { label: 'Issue management policy' }),
  ]
}

function ciPrimaryGates(): Gate[] {
  return [
    ...ciSharedStaticGates(),
    typertContractsGate(),
    pnpmScript('typecheck', 'typecheck:contracts-ready', { needs: ['typert-contracts'] }),
    lintGate({ needs: ['typert-contracts'] }),
    pnpmScript('duplication', 'duplication'),
    ...coverageGates(),
    ...nodeCompatSmokeGates(),
    snapshotGate(),
    ...docSyncLeafGates({
      docTypecheckNeeds: ['typert-contracts'],
      docTypecheckScript: 'doc-typecheck:contracts-ready',
    }),
    pnpmScript('module-graph', 'verify-module-graph', { label: 'module graph' }),
    pnpmScript('knip', 'knip'),
    // The prepared typecheck and build both drive Client tsc, while build also
    // repeats the Host contract pass. Wait for all three consumers so build
    // neither races tsbuildinfo nor replaces declarations while they are read.
    ciBuildGate('build', { needs: ['typecheck', 'lint', 'doc-typecheck'] }),
    pnpmScript('publint', 'publint', { needs: ['build'] }),
    pnpmScript('node-next-types', 'verify-node-next-types', {
      label: 'node-next types',
      needs: ['build'],
    }),
    builtPackageInvariantsGate(['build']),
    builtBinSmokeGate(),
  ]
}

function nodeCompatGates(): Gate[] {
  const typecheck = flagEnabled('DSH_NODE_COMPAT_SKIP_TYPECHECK')
    ? []
    : [pnpmScript('typecheck', 'typecheck')]
  if (runningNodeMajor() !== 22) {
    return [...typecheck, ...nodeCompatSmokeGates()]
  }
  return [
    ...typecheck,
    pnpmScript('build', 'build', {
      ...typecheck.length === 0 ? {} : { needs: ['typecheck'] },
    }),
    pnpmScript('build:web', 'build:web', {
      label: 'Web frontend build',
      needs: ['build'],
    }),
    ...nodeCompatSmokeGates({ cliSmoke: true }),
  ]
}

function nodeCompatSmokeGates(options: { cliSmoke?: boolean } = {}): Gate[] {
  const gates: Gate[] = [
    pnpmExec('source-worker-smoke', [
      'vitest',
      'run',
      'packages/workflow/workflow-worker-thread/tests/source-worker.compat.spec.ts',
    ], { label: 'source worker smoke' }),
    pnpmExec('jsonl-zstd-smoke', [
      'vitest',
      'run',
      'packages/session/session-persistence-jsonl/tests/zstd.compat.spec.ts',
    ], { label: 'JSONL Zstandard smoke' }),
    pnpmExec('dsh-source-launch-smoke', [
      'vitest',
      'run',
      'apps/cli/tests/source-launch.compat.spec.ts',
    ], { label: 'dsh source-launch smoke' }),
    pnpmExec('vitest-jsdom-smoke', [
      'vitest',
      'run',
      'scripts/vitest-environment.compat.spec.ts',
    ], { label: 'Vitest jsdom smoke' }),
  ]
  if (options.cliSmoke) {
    gates.push(
      pnpmExec('cli-lazy-search-startup-smoke', [
        'vitest',
        'run',
        'apps/cli/tests/lazy-search-startup.compat.spec.ts',
      ], {
        label: 'CLI lazy-search startup smoke',
        env: { DSH_REQUIRE_BUILT_CLI_SMOKE: '1' },
        needs: ['build:web'],
      }),
    )
  }
  return gates
}

/** Active Node major used to select version-specific compatibility checks. */
function runningNodeMajor(): number {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '', 10)
  if (!Number.isSafeInteger(major)) {
    throw new Error(`run-gates: cannot parse Node version ${JSON.stringify(process.versions.node)}.`)
  }
  return major
}

function ciStaticGates(options: { ownsBuild: boolean }): Gate[] {
  return [
    ...ciSharedStaticGates(),
    ...options.ownsBuild ? [ciBuildGate()] : [],
    ...docSyncLeafGates({
      includeDocTypecheck: options.ownsBuild,
      ...options.ownsBuild
        ? {
          docTypecheckNeeds: ['build'],
          docTypecheckEnv: { DSH_DOC_TYPECHECK_USE_BUILD_OUTPUT: '1' },
          docTypecheckScript: 'doc-typecheck:contracts-ready',
        }
        : {},
      docsBuildScript: 'docs:build:mpa',
    }),
    pnpmScript('module-graph', 'verify-module-graph', { label: 'module graph' }),
    pnpmScript('knip', 'knip'),
  ]
}

function ciArtifactGates(): Gate[] {
  return [
    ciBuildGate(),
    pnpmScript('publint', 'publint', { needs: ['build'] }),
    pnpmScript('node-next-types', 'verify-node-next-types', {
      label: 'node-next types',
      needs: ['build'],
    }),
    builtPackageInvariantsGate(['build']),
    builtBinSmokeGate(),
  ]
}

function ciConsumerGates(): Gate[] {
  const nodeCompat = pnpmScript('node-compat', 'check:node-compat', {
    label: 'Node compatibility',
    env: { [CLIENT_BUILD_PROFILE_SELECTOR]: 'official' },
    needs: ['build'],
  })
  // The compatibility lane performs its own build for the advertised Node
  // lines. Rebuild after it so every consumer reads one final artifact tree
  // whose client-build record describes the files it actually consumes.
  const consumerBuild = ciBuildGate('consumer-build', { needs: ['node-compat'] })
  const builtTree = ['consumer-build']
  const validatedBuild = ['built-package-invariants']
  return [
    ciBuildGate(),
    nodeCompat,
    consumerBuild,
    pnpmScript('publint', 'publint', { needs: builtTree }),
    builtPackageInvariantsGate(builtTree),
    pnpmScript('lint-and-duplication', 'check:ci:lint:contracts-ready', {
      label: 'lint and duplication',
      needs: validatedBuild,
    }),
    snapshotGate(validatedBuild),
    webSnapshotGate(validatedBuild),
    pnpmScript('doc-typecheck', 'doc-typecheck:contracts-ready', {
      needs: validatedBuild,
      env: { DSH_DOC_TYPECHECK_USE_BUILD_OUTPUT: '1' },
    }),
    pnpmScript('node-next-types', 'verify-node-next-types', {
      label: 'node-next types',
      needs: validatedBuild,
    }),
    builtBinSmokeGate(validatedBuild),
  ]
}

function webSnapshotGate(needs: string[]): Gate {
  const workerRaw = process.env.DSH_WEB_SNAPSHOT_WORKERS
  if (workerRaw !== undefined && workerRaw !== '') {
    const workers = Number.parseInt(workerRaw, 10)
    if (!Number.isSafeInteger(workers) || workers < 2 || String(workers) !== workerRaw) {
      throw new Error(`run-gates: DSH_WEB_SNAPSHOT_WORKERS must be an integer greater than 1, got ${JSON.stringify(workerRaw)}.`)
    }
    return pnpmScript('web-snapshot', 'test:web:ci', {
      label: 'web browser snapshot',
      displayCommand: `DSH_SNAPSHOT=replay DSH_WEB_SNAPSHOT_WORKERS=${workers} pnpm run test:web:ci`,
      env: { DSH_SNAPSHOT: 'replay' },
      needs,
      streamOutput: true,
    })
  }
  return pnpmScript('web-snapshot', 'test:web:built', {
    label: 'web browser snapshot',
    displayCommand: 'DSH_SNAPSHOT=replay pnpm run test:web:built',
    env: { DSH_SNAPSHOT: 'replay' },
    needs,
  })
}

function ciWindowsBlockingGates(): Gate[] {
  return [
    ciBuildGate('windows-build', { label: 'build' }),
    pnpmScript('windows-site', 'docs:build', { label: 'production site' }),
  ]
}

function ciWindowsCompleteGates(): Gate[] {
  const coverage = coverageGates().map(gate => gate.id === 'coverage-exempt-heavy'
    ? { ...gate, needs: [...new Set(['build', ...(gate.needs ?? [])])] }
    : gate)
  const coverageAfter = coverage.map(gate => gate.id)
  const observational = ciWindowsObservationalGates()
    // The required production site replaces the observational MPA build; both
    // VitePress modes write the same output directory and cannot overlap.
    .filter(gate => gate.id !== 'build' && gate.id !== 'docs-site-build')
    .map(gate => ({
      ...gate,
      allowFailure: true,
      after: [...new Set([...coverageAfter, ...(gate.after ?? [])])],
    }))
  return [
    ciBuildGate(),
    pnpmScript('windows-site', 'docs:build', { label: 'production site' }),
    ...coverage,
    ...observational,
  ]
}

function ciWindowsObservationalGates(): Gate[] {
  return [
    ...ciStaticGates({ ownsBuild: true }),
    // Linux owns required lint and snapshots; Windows omits those duplicates.
    pnpmScript('duplication', 'duplication'),
    pnpmScript('publint', 'publint', { needs: ['build'] }),
    pnpmScript('node-next-types', 'verify-node-next-types', {
      label: 'node-next types',
      needs: ['build'],
    }),
    builtPackageInvariantsGate(['build']),
    builtBinSmokeGate(),
  ]
}

function typertContractsGate(): Gate {
  return pnpmScript('typert-contracts', 'build:lib:host', { label: 'Typert contracts' })
}

function lintGate(options: { needs?: string[] } = {}): Gate {
  const raw = process.env.DSH_OXLINT_THREADS
  const script = 'lint:contracts-ready'
  return pnpmScript('lint', script, {
    ...raw === undefined || raw === ''
      ? {}
      : { displayCommand: `DSH_OXLINT_THREADS=${raw} pnpm run ${script}` },
    ...options.needs === undefined ? {} : { needs: options.needs },
  })
}

// The heavy suites run uninstrumented beside the thresholded gate: their
// compiler- and subprocess-bound fixtures pay a multiple of their runtime
// under v8 instrumentation while contributing nothing the thresholds need
// (membership rules in scripts/coverage-exempt.ts).
//
// DSH_COVERAGE_MAX_WORKERS is the ordinary lane's worker budget, so the two
// parallel gates split it instead of each claiming it whole. When
// DSH_COVERAGE_PARTITIONS is set, its single-worker processes replace the
// instrumented share while this budget still sizes the exempt gate. The exempt
// gate's wall clock is dominated by its longest single file, so it takes the
// small share. A budget of 1 gives each gate 1 worker; lanes that need a strict
// total of one (the serial reference jobs) also set DSH_GATE_CONCURRENCY=1,
// which keeps the gates from overlapping at all.
// DSH_COVERAGE_TEST_TIMEOUT_MS raises Vitest's per-test and expect.poll
// defaults together for instrumented lanes whose scheduling overhead exceeds
// those defaults. Explicit fixture timeouts remain authoritative.
function coverageWorkerArgs(): { instrumented: string[]; exempt: string[] } {
  const [flag] = positiveIntArg('DSH_COVERAGE_MAX_WORKERS', '--maxWorkers')
  if (flag === undefined) return { instrumented: [], exempt: [] }
  const total = Number.parseInt(flag.split('=')[1] ?? '', 10)
  const exempt = Math.max(1, Math.floor(total / 3))
  const instrumented = Math.max(1, total - exempt)
  return {
    instrumented: [`--maxWorkers=${String(instrumented)}`],
    exempt: [`--maxWorkers=${String(exempt)}`],
  }
}

function coverageGates(): Gate[] {
  const workers = coverageWorkerArgs()
  const timeouts = coverageTestTimeoutArgs(process.env[COVERAGE_TEST_TIMEOUT_ENV])
  const partitions = parseCoveragePartitionCount(process.env[COVERAGE_PARTITIONS_ENV])
  const instrumented = partitions === undefined
    ? pnpmExec('coverage', [
      'vitest',
      'run',
      '--coverage',
      ...workers.instrumented,
      ...timeouts,
    ], {
      label: 'test:coverage',
      env: { [COVERAGE_EXEMPT_ENV]: '1' },
    })
    : pnpmScript('coverage', 'test:coverage:partitioned', {
      label: 'test:coverage',
      displayCommand: `${COVERAGE_PARTITIONS_ENV}=${partitions} pnpm run test:coverage:partitioned`,
      env: { [COVERAGE_EXEMPT_ENV]: '1' },
      streamOutput: true,
    })
  return [
    instrumented,
    pnpmExec('coverage-exempt-heavy', [
      'vitest',
      'run',
      ...coverageExemptHeavySuites.map(suite => suite.filter),
      ...workers.exempt,
      ...timeouts,
    ], {
      label: 'test:coverage-exempt-heavy',
    }),
  ]
}

// Example and package snapshots boot their bins in `lib` mode (built artifacts under plain Node,
// plugins via real exports); script snapshots execute their real source entry path.
// Callers wait either on `build` or on a validation gate that transitively owns that build.
function snapshotGate(needs: string[] = ['build']): Gate {
  return pnpmScript('snapshot', 'test:snapshot', {
    env: { DSH_EXAMPLE_MODE: 'lib' },
    needs,
  })
}

function builtPackageInvariantsGate(needs?: string[]): Gate {
  return pnpmScript('built-package-invariants', 'verify-built-package-invariants', {
    label: 'built package invariants',
    ...needs === undefined ? {} : { needs },
  })
}

function positiveIntArg(envName: string, flag: string): string[] {
  const raw = process.env[envName]
  if (raw === undefined || raw === '') return []
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || String(parsed) !== raw) {
    throw new Error(`run-gates: ${envName} must be a positive integer, got ${JSON.stringify(raw)}.`)
  }
  return [`${flag}=${raw}`]
}

function flagEnabled(envName: string): boolean {
  const raw = process.env[envName]
  if (raw === undefined || raw === '') return false
  if (raw !== '1') throw new Error(`run-gates: ${envName} must be 1 when set, got ${JSON.stringify(raw)}.`)
  return true
}

function hygieneLeafGates(options: { artifactNeeds?: string[] } = {}): Gate[] {
  const artifactOptions = options.artifactNeeds === undefined ? {} : { needs: options.artifactNeeds }
  return [
    pnpmScript('rescope-vendor', 'rescope-vendor:check', { label: 'vendor rescope' }),
    pnpmScript('knip', 'knip'),
    pnpmScript('publint', 'publint', artifactOptions),
    pnpmScript('constraints', 'constraints'),
    pnpmScript('dsh-package-licenses', 'verify-dsh-package-licenses', { label: 'DSH package licenses' }),
    pnpmScript('package-invariants', 'verify-package-invariants', { label: 'package invariants' }),
    builtPackageInvariantsGate(options.artifactNeeds),
    pnpmScript('node-next-types', 'verify-node-next-types', {
      label: 'node-next types',
      ...artifactOptions,
    }),
    pnpmScript('optional-dependency-imports', 'verify-optional-dependency-imports', {
      label: 'optional dependency imports',
    }),
    pnpmScript('client-packages', 'verify-client-packages', { label: 'client packages' }),
  ]
}

function docSyncLeafGates(options: {
  includeDocTypecheck?: boolean
  docTypecheckNeeds?: string[]
  docTypecheckEnv?: Record<string, string | undefined>
  docTypecheckScript?: 'doc-typecheck' | 'doc-typecheck:contracts-ready'
  docsBuildScript?: 'docs:build' | 'docs:build:mpa'
} = {}): Gate[] {
  const docTypecheckOptions: Partial<Gate> = {}
  if (options.docTypecheckNeeds !== undefined) docTypecheckOptions.needs = options.docTypecheckNeeds
  if (options.docTypecheckEnv !== undefined) docTypecheckOptions.env = options.docTypecheckEnv
  return [
    // Stable FIFO starts the longest leaves first; only docs-site-build writes website/.generated.
    ...options.includeDocTypecheck === false
      ? []
      : [pnpmScript('doc-typecheck', options.docTypecheckScript ?? 'doc-typecheck', docTypecheckOptions)],
    pnpmScript('docs-site-build', options.docsBuildScript ?? 'docs:build', { label: 'documentation build' }),
    pnpmScript('doc-graphs', 'verify-doc-graphs', { label: 'doc graphs' }),
    pnpmScript('markdown-links', 'verify-md-links', { label: 'markdown links' }),
    pnpmScript('type-equivalence', 'verify-type-equiv', { label: 'type equivalence' }),
    pnpmScript('cordis-catalog', 'verify-cordis-catalog', { label: 'cordis catalog' }),
    pnpmScript('mermaid', 'verify-mermaid'),
    pnpmScript('scoped-events', 'verify-scoped-events', { label: 'scoped events' }),
    pnpmScript('translation-pairing', 'verify-translation-pairing', { label: 'translation pairing' }),
    pnpmScript('markdown-wrap', 'verify-md-wrap', { label: 'markdown wrap' }),
    pnpmScript('client-catalog', 'verify-client-catalog', { label: 'client catalog' }),
    pnpmScript('export-jsdoc', 'verify-export-jsdoc', { label: 'export jsdoc' }),
    pnpmScript('tool-catalog', 'verify-tool-catalog', { label: 'tool catalog' }),
    pnpmScript('config-catalog', 'verify-config-catalog', { label: 'config catalog' }),
    pnpmScript('persistence-catalog', 'verify-persistence-catalog', { label: 'persistence catalog' }),
    pnpmScript('public-repository-links', 'verify-public-repository-links', { label: 'public repository links' }),
    pnpmScript('doc-refs', 'verify-doc-refs', { label: 'doc refs' }),
    pnpmScript('package-paths', 'verify-package-paths', { label: 'package paths' }),
    pnpmScript('config-source-ownership', 'verify-config-source-ownership', { label: 'config source ownership' }),
    pnpmScript('package-readme-model-experience', 'verify-package-readme-model-experience', { label: 'package README model experience' }),
    pnpmScript('agent-note-classification', 'verify-agent-note-classification', { label: 'agent note classification' }),
    pnpmScript('agent-note-format', 'verify-agent-note-format', { label: 'agent note format' }),
    pnpmScript('archived-agent-notes', 'verify-archived-agent-notes', { label: 'archived agent notes' }),
    pnpmScript('skill-invocation-metadata', 'verify-skill-invocation-metadata', { label: 'skill invocation metadata' }),
    pnpmScript('translation-prompt', 'verify-translation-prompt', { label: 'translation prompt' }),
    pnpmScript('doc-budgets', 'verify-doc-budgets', { label: 'doc budgets' }),
    pnpmExec('docs-site-projection', ['vitest', 'run', 'scripts/project-doc-site.spec.ts', 'scripts/verify-doc-site-fragments.spec.ts'], {
      label: 'documentation site checks',
    }),
    pnpmScript('package-readme-limitations', 'verify-package-readme-limitations', { label: 'package README limitations' }),
  ]
}

function builtBinSmokeGate(needs: string[] = ['build']): Gate {
  return pnpmExec('built-bin-smoke', [
    'vitest',
    'run',
    '--config',
    'vitest.e2e.config.ts',
    'examples/headless-agent/tests/keyless-smoke.e2e.ts',
    'apps/cli/tests/built-bin.e2e.ts',
    'packages/examples/acp-demo/tests/built-bin.e2e.ts',
    'packages/host/directory-picker-native/tests/built-worker.e2e.ts',
    'packages/sdk/server/tests/built-scope-carrier.e2e.ts',
    'packages/subagent/subagent-codex/tests/loader-composition.e2e.ts',
    'packages/subagent/subagent-claude-code/tests/loader-composition.e2e.ts',
    'packages/api/remotes/tests/built-lib.e2e.ts',
    // Built execution consumers: the only automated proof that package-name
    // imports reach their lib/ entrypoints under plain Node. The e2e lane runs
    // unbuilt, so these files self-skip there.
    'packages/workflow/workflow-worker-thread/tests/built-worker.e2e.ts',
    'packages/code-runtime/code-runtime-worker-thread/tests/built-lib.e2e.ts',
    'packages/lsp/lsp-stdio/tests/built-lib.e2e.ts',
  ], {
    label: 'built-bin smoke',
    needs,
    env: { DSH_EXAMPLE_MODE: 'lib' },
  })
}

/**
 * Reject a gate list whose graph cannot be executed unambiguously.
 * @param gates - complete aggregate to validate.
 */
function validateGateGraph(gates: readonly Gate[]): void {
  if (gates.length === 0) throw new Error('run-gates: gate graph has no gates.')

  const ids = new Set<string>()
  for (const gate of gates) {
    if (ids.has(gate.id)) throw new Error(`run-gates: duplicate gate id ${JSON.stringify(gate.id)}.`)
    ids.add(gate.id)
  }
  for (const gate of gates) {
    for (const dependency of gate.needs ?? []) {
      if (!ids.has(dependency)) {
        throw new Error(`run-gates: gate ${JSON.stringify(gate.id)} depends on unknown gate ${JSON.stringify(dependency)}.`)
      }
    }
    for (const predecessor of gate.after ?? []) {
      if (!ids.has(predecessor)) {
        throw new Error(`run-gates: gate ${JSON.stringify(gate.id)} waits for unknown gate ${JSON.stringify(predecessor)}.`)
      }
    }
  }

  const cycle = findDependencyCycle(gates)
  if (cycle !== undefined) throw new Error(`run-gates: dependency cycle: ${cycle.join(' -> ')}.`)
}

function findDependencyCycle(gates: readonly Gate[]): string[] | undefined {
  const byId = new Map(gates.map(gate => [gate.id, gate]))
  const complete = new Set<string>()
  const active = new Map<string, number>()
  const path: string[] = []

  const visit = (id: string): string[] | undefined => {
    if (complete.has(id)) return undefined
    const cycleStart = active.get(id)
    if (cycleStart !== undefined) return [...path.slice(cycleStart), id]
    const gate = byId.get(id)
    if (gate === undefined) return undefined

    active.set(id, path.length)
    path.push(id)
    for (const predecessor of [...(gate.needs ?? []), ...(gate.after ?? [])]) {
      const cycle = visit(predecessor)
      if (cycle !== undefined) return cycle
    }
    path.pop()
    active.delete(id)
    complete.add(id)
    return undefined
  }

  for (const gate of gates) {
    const cycle = visit(gate.id)
    if (cycle !== undefined) return cycle
  }
  return undefined
}

/**
 * Validate and run one aggregate before the injected executor can start a child.
 * @param gates - complete aggregate to execute.
 * @param maxActive - maximum concurrent child count.
 * @param execute - child-process executor.
 * @param observe - result observer invoked when each gate settles.
 * @returns results in aggregate order.
 */
export async function runGates(
  gates: Gate[],
  maxActive: number,
  execute: GateExecutor,
  observe: ResultObserver = () => {},
): Promise<GateResult[]> {
  validateGateGraph(gates)
  if (!Number.isSafeInteger(maxActive) || maxActive < 1) {
    throw new Error(`run-gates: max concurrency must be a positive integer, got ${JSON.stringify(maxActive)}.`)
  }
  const states = new Map<string, GateState>(gates.map(gate => [gate.id, 'pending']))
  const results = new Map<string, GateResult>()
  const running: RunningGate[] = []

  for (;;) {
    let madeProgress = false
    while (running.length < maxActive) {
      const ready = gates.find(gate => states.get(gate.id) === 'pending' && predecessorsReady(gate, states))
      if (ready === undefined) break
      states.set(ready.id, 'running')
      running.push({ gate: ready, promise: execute(ready) })
      console.log(`run-gates: start ${ready.label}`)
      madeProgress = true
    }

    if (running.length === 0) {
      const pending = gates.filter(gate => states.get(gate.id) === 'pending')
      if (pending.length === 0) break
      const gate = pending.find(item => (item.needs ?? []).some(id => gateFailed(states.get(id))))
      if (gate === undefined) throw new Error('run-gates: validated graph stalled without a failed dependency.')
      const failedDeps = (gate.needs ?? []).filter(id => gateFailed(states.get(id)))
      const result: GateResult = {
        gate,
        status: 'skipped',
        durationMs: 0,
        output: [],
        exitCode: null,
        signalCode: null,
        error: `dependency failed or skipped: ${failedDeps.join(', ')}`,
      }
      states.set(gate.id, 'skipped')
      results.set(gate.id, result)
      observe(result)
      continue
    }

    if (!madeProgress) {
      const settled = await Promise.race(running.map(async item => ({ item, result: await item.promise })))
      running.splice(running.indexOf(settled.item), 1)
      states.set(settled.item.gate.id, settled.result.status)
      results.set(settled.item.gate.id, settled.result)
      observe(settled.result)
    }
  }

  return gates.map((gate) => {
    const result = results.get(gate.id)
    if (result === undefined) throw new Error(`run-gates: missing result for ${gate.id}.`)
    return result
  })
}

function predecessorsReady(gate: Gate, states: Map<string, GateState>): boolean {
  return (gate.needs ?? []).every(id => states.get(id) === 'passed')
    && (gate.after ?? []).every(id => gateSettled(states.get(id)))
}

function gateSettled(state: GateState | undefined): boolean {
  return state === 'passed' || state === 'failed' || state === 'skipped'
}

function gateFailed(state: GateState | undefined): boolean {
  return state === 'failed' || state === 'skipped'
}

/**
 * Execute one gate through the real shell-free child-process boundary.
 * @param gate - command and scheduler environment to execute.
 * @param budget - validated wallclock and teardown budgets for this child.
 * @returns the complete process outcome.
 */
export async function runGate(
  gate: Gate,
  budget = gateProcessBudgetFromEnv(),
): Promise<GateResult> {
  validateGateProcessBudget(budget)
  const started = performance.now()
  const output: GateOutputChunk[] = []
  const outcome = await new Promise<GateProcessOutcome>((resolveOutcome) => {
    let child: ChildProcess
    let phase: GateProcessPhase = 'startup'
    let exitCode: number | null = null
    let signalCode: NodeJS.Signals | null = null
    let spawnError: string | undefined
    let timedOut = false
    let timeoutPhase: GateProcessPhase | undefined
    let timeoutMs: number | undefined
    let cleanup: GateCleanupDiagnostic | undefined
    let closed = false
    let cleanupDone = false
    let settled = false
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    let resolveSpawn: ((spawned: boolean) => void) | undefined
    let resolveClose: (() => void) | undefined
    const spawnPromise = new Promise<boolean>((resolveSpawnPromise) => {
      resolveSpawn = resolveSpawnPromise
    })
    const closePromise = new Promise<void>((resolveClosePromise) => {
      resolveClose = resolveClosePromise
    })

    const finish = (): void => {
      if (settled || (timedOut && !cleanupDone)) return
      settled = true
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      const outcome: GateProcessOutcome = {
        exitCode,
        signalCode,
        timedOut,
      }
      if (spawnError !== undefined) outcome.spawnError = spawnError
      if (timeoutPhase !== undefined) outcome.timeoutPhase = timeoutPhase
      if (timeoutMs !== undefined) outcome.timeoutMs = timeoutMs
      if (cleanup !== undefined) outcome.cleanup = cleanup
      if (spawnError !== undefined || timedOut) outcome.phase = timeoutPhase ?? phase
      resolveOutcome(outcome)
    }

    const beginCleanup = (): void => {
      if (timedOut) return
      timedOut = true
      timeoutPhase = phase
      timeoutMs = phase === 'startup' ? budget.startupMs : budget.executionMs
      void cleanupGateProcessTree(child, budget.teardownMs, spawnPromise, closePromise, () => closed)
        .then((diagnostic) => {
          cleanup = diagnostic
          if (diagnostic.status !== 'completed') releaseUnreapedChild(child)
          cleanupDone = true
          finish()
        }, (error: unknown) => {
          cleanup = {
            phase: 'teardown',
            status: 'failed',
            detail: `process-tree cleanup threw: ${errorMessage(error)}`,
          }
          releaseUnreapedChild(child)
          cleanupDone = true
          finish()
        })
    }

    const armPhaseTimeout = (phaseTimeoutMs: number): void => {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      timeoutTimer = setTimeout(beginCleanup, phaseTimeoutMs)
    }

    try {
      child = spawn(gate.command, gate.args, {
        cwd: root,
        env: { ...process.env, ...gate.env },
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error: unknown) {
      resolveOutcome({
        exitCode: null,
        signalCode: null,
        spawnError: `failed to start command: ${errorMessage(error)}`,
        timedOut: false,
        phase: 'startup',
      })
      return
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (gate.streamOutput === true) process.stdout.write(chunk)
      else output.push({ stream: 'stdout', text: chunk })
    })
    child.stderr?.on('data', (chunk: string) => {
      if (gate.streamOutput === true) process.stderr.write(chunk)
      else output.push({ stream: 'stderr', text: chunk })
    })
    child.once('spawn', () => {
      resolveSpawn?.(true)
      if (!timedOut) {
        phase = 'execution'
        armPhaseTimeout(budget.executionMs)
      }
    })
    child.once('error', (error: Error) => {
      if (settled) return
      spawnError = `failed to start command: ${error.message}`
      phase = 'startup'
      resolveSpawn?.(false)
      finish()
    })
    child.once('close', (closedExitCode, closedSignalCode) => {
      exitCode = closedExitCode
      signalCode = closedSignalCode
      closed = true
      resolveClose?.()
      finish()
    })
    armPhaseTimeout(budget.startupMs)
    child.stdin?.end()
  })

  const { exitCode, signalCode, spawnError } = outcome
  const status: GateResultStatus = exitCode === 0
    && signalCode === null
    && spawnError === undefined
    && !outcome.timedOut
    ? 'passed'
    : 'failed'
  const result: GateResult = {
    gate,
    status,
    durationMs: performance.now() - started,
    output,
    exitCode,
    signalCode,
  }
  if (spawnError !== undefined) result.error = spawnError
  if (outcome.phase !== undefined) result.phase = outcome.phase
  if (outcome.timedOut) {
    result.timedOut = true
    if (outcome.timeoutPhase !== undefined) result.timeoutPhase = outcome.timeoutPhase
    if (outcome.timeoutMs !== undefined) result.timeoutMs = outcome.timeoutMs
  }
  if (outcome.cleanup !== undefined) result.cleanup = outcome.cleanup
  return result
}

interface GateProcessOutcome {
  exitCode: number | null
  signalCode: NodeJS.Signals | null
  spawnError?: string
  timedOut: boolean
  timeoutPhase?: GateProcessPhase
  timeoutMs?: number
  cleanup?: GateCleanupDiagnostic
  phase?: GateProcessPhase
}

async function cleanupGateProcessTree(
  child: ChildProcess,
  timeoutMs: number,
  spawnPromise: Promise<boolean>,
  closePromise: Promise<void>,
  isClosed: () => boolean,
): Promise<GateCleanupDiagnostic> {
  const deadline = performance.now() + timeoutMs
  let pid = child.pid
  if (pid === undefined) {
    await waitForSpawn(spawnPromise, remainingMs(deadline))
    pid = child.pid
  }
  if (pid === undefined) {
    let killError: string | undefined
    try {
      child.kill('SIGKILL')
    } catch (error: unknown) {
      killError = `direct child kill failed: ${errorMessage(error)}`
    }
    const exited = await waitForClose(closePromise, isClosed, remainingMs(deadline))
    if (exited) {
      return {
        phase: 'teardown',
        status: killError === undefined ? 'completed' : 'failed',
        detail: killError ?? 'child exited before a process-tree id was available',
      }
    }
    return {
      phase: 'teardown',
      status: 'timed-out',
      detail: killError ?? 'child did not close after direct cleanup',
    }
  }

  if (process.platform === 'win32') {
    return await cleanupWindowsProcessTree(pid, remainingMs(deadline), closePromise, isClosed)
  }

  const diagnostics: string[] = []
  const termError = signalProcessGroup(pid, 'SIGTERM')
  if (termError !== undefined) diagnostics.push(termError)

  const termGraceDeadline = Math.min(
    deadline,
    performance.now() + Math.min(250, Math.max(1, Math.floor(timeoutMs / 2))),
  )
  let groupGone = await waitForProcessGroupExit(pid, termGraceDeadline)
  if (!groupGone) {
    const killError = signalProcessGroup(pid, 'SIGKILL')
    if (killError !== undefined) diagnostics.push(killError)
    groupGone = await waitForProcessGroupExit(pid, deadline)
  }
  const childGone = isClosed() || await waitForClose(closePromise, isClosed, remainingMs(deadline))
  if (!groupGone || !childGone) {
    return {
      phase: 'teardown',
      status: 'timed-out',
      detail: diagnostics.length === 0
        ? 'process tree remained alive after SIGTERM/SIGKILL'
        : diagnostics.join('; '),
    }
  }
  return {
    phase: 'teardown',
    status: diagnostics.length === 0 ? 'completed' : 'failed',
    detail: diagnostics.length === 0 ? 'process tree terminated' : diagnostics.join('; '),
  }
}

async function cleanupWindowsProcessTree(
  pid: number,
  timeoutMs: number,
  closePromise: Promise<void>,
  isClosed: () => boolean,
): Promise<GateCleanupDiagnostic> {
  const deadline = performance.now() + timeoutMs
  const snapshot = await snapshotWindowsProcessTree(pid)
  const taskkill = await runTaskkill(pid, Math.max(1, remainingMs(deadline)))
  const childGone = isClosed() || await waitForClose(closePromise, isClosed, remainingMs(deadline))
  if (!childGone) {
    return {
      phase: 'teardown',
      status: taskkill.timedOut ? 'timed-out' : 'failed',
      detail: taskkill.error ?? 'taskkill did not close the process tree before teardown deadline',
    }
  }
  if (snapshot.error !== undefined) {
    return {
      phase: 'teardown',
      status: taskkill.timedOut ? 'timed-out' : 'failed',
      detail: `${snapshot.error}; process tree could not be verified after taskkill /T /F`,
    }
  }
  const remainingIdentities = await waitForWindowsProcessTreeExit(snapshot, deadline)
  if (remainingIdentities.length > 0) {
    return {
      phase: 'teardown',
      status: 'timed-out',
      detail: `process tree remained alive after taskkill /T /F: ${remainingIdentities.map(identity => identity.pid).join(', ')}`,
    }
  }
  if (taskkill.timedOut) {
    return {
      phase: 'teardown',
      status: 'timed-out',
      detail: 'process tree confirmed gone, but the taskkill helper exceeded the teardown deadline',
    }
  }
  if (taskkill.error !== undefined) {
    return { phase: 'teardown', status: 'failed', detail: taskkill.error }
  }
  return {
    phase: 'teardown',
    status: 'completed',
    detail: taskkill.exitCode === 0
      ? 'process tree confirmed gone after taskkill /T /F'
      : `process tree confirmed gone while taskkill reported exit ${String(taskkill.exitCode)}`,
  }
}

interface WindowsProcessTreeSnapshot {
  identities: readonly WindowsProcessIdentity[]
  isAlive: (identity: WindowsProcessIdentity) => boolean
  error?: string
}

interface WindowsProcessIdentity {
  pid: number
  started: string
}

/** Capture creation-time identities before taskkill removes the parent links. */
async function snapshotWindowsProcessTree(pid: number): Promise<WindowsProcessTreeSnapshot> {
  try {
    const { createWindowsProcessInspector } = await import('../packages/subprocess/subprocess-local/src/windows-inspector.ts')
    const inspector = createWindowsProcessInspector()
    const identities = inspector.processTree(pid)
    if (!identities.some(identity => identity.pid === pid)) {
      return {
        identities: [],
        isAlive: () => false,
        error: 'Windows process-tree snapshot omitted the root process',
      }
    }
    return { identities, isAlive: identity => inspector.isAlive(identity) }
  } catch (error: unknown) {
    return {
      identities: [],
      isAlive: () => false,
      error: `Windows process-tree snapshot failed: ${errorMessage(error)}`,
    }
  }
}

async function waitForWindowsProcessTreeExit(
  snapshot: WindowsProcessTreeSnapshot,
  deadline: number,
): Promise<readonly WindowsProcessIdentity[]> {
  for (;;) {
    const remainingIdentities = snapshot.identities.filter((identity) => {
      try {
        return snapshot.isAlive(identity)
      } catch {
        // An unreadable process is an unknown observation, not proof of exit.
        return true
      }
    })
    if (remainingIdentities.length === 0) return remainingIdentities
    const remaining = remainingMs(deadline)
    if (remaining <= 0) return remainingIdentities
    await waitMs(Math.min(25, remaining))
  }
}

interface TaskkillOutcome {
  exitCode: number | null
  error?: string
  timedOut: boolean
}

function runTaskkill(pid: number, timeoutMs: number): Promise<TaskkillOutcome> {
  return new Promise((resolveTaskkill) => {
    let helper: ChildProcess | undefined
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        helper?.kill('SIGKILL')
        helper?.unref()
      } catch {
        // The taskkill helper may have exited between the timeout and this fallback.
      }
      resolveTaskkill({ exitCode: null, timedOut: true })
    }, timeoutMs)
    const finish = (outcome: TaskkillOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveTaskkill(outcome)
    }
    try {
      helper = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
    } catch (error: unknown) {
      finish({ exitCode: null, error: `taskkill spawn failed: ${errorMessage(error)}`, timedOut: false })
      return
    }
    const spawnedHelper = helper
    spawnedHelper.once('error', (error: Error) => {
      finish({ exitCode: null, error: `taskkill failed: ${error.message}`, timedOut: false })
    })
    spawnedHelper.once('close', (exitCode) => { finish({ exitCode, timedOut: false }) })
  })
}

async function waitForSpawn(spawnPromise: Promise<boolean>, timeoutMs: number): Promise<boolean> {
  if (timeoutMs <= 0) return false
  return await new Promise<boolean>((resolveWait) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolveWait(false)
    }, timeoutMs)
    void spawnPromise.then((spawned) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveWait(spawned)
    })
  })
}

async function waitForClose(
  closePromise: Promise<void>,
  isClosed: () => boolean,
  timeoutMs: number,
): Promise<boolean> {
  if (isClosed()) return true
  if (timeoutMs <= 0) return false
  return await new Promise<boolean>((resolveWait) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolveWait(false)
    }, timeoutMs)
    void closePromise.then(() => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveWait(true)
    })
  })
}

async function waitForProcessGroupExit(pid: number, deadline: number): Promise<boolean> {
  for (;;) {
    if (!processGroupExists(pid)) return true
    const remaining = remainingMs(deadline)
    if (remaining <= 0) return false
    await waitMs(Math.min(25, remaining))
  }
}

function processGroupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error: unknown) {
    return errorCode(error) !== 'ESRCH'
  }
}

function signalProcessGroup(pid: number, signal: NodeJS.Signals): string | undefined {
  try {
    process.kill(-pid, signal)
    return undefined
  } catch (error: unknown) {
    if (errorCode(error) === 'ESRCH') return undefined
    return `${signal} process-group signal failed: ${errorMessage(error)}`
  }
}

function remainingMs(deadline: number): number {
  return Math.max(0, deadline - performance.now())
}

function waitMs(timeoutMs: number): Promise<void> {
  return new Promise(resolveWait => setTimeout(resolveWait, timeoutMs))
}

function releaseUnreapedChild(child: ChildProcess): void {
  child.stdin?.destroy()
  child.stdout?.destroy()
  child.stderr?.destroy()
  child.unref()
}

function errorCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error)) return undefined
  const code = error.code
  return typeof code === 'string' ? code : undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Format every independently observed failure fact for the aggregate summary.
 * @param result - unsuccessful gate result.
 * @returns error, exit, and signal facts without allowing one to hide another.
 */
export function formatGateResultReason(result: GateResult): string {
  const facts: string[] = []
  if (result.error !== undefined) facts.push(result.error)
  if (result.timedOut === true) {
    const phase = result.timeoutPhase ?? 'execution'
    const budget = result.timeoutMs === undefined ? '' : ` after ${result.timeoutMs}ms`
    facts.push(`${phase} phase timed out${budget}`)
  }
  if (result.cleanup !== undefined) {
    facts.push(`${result.cleanup.phase} phase ${result.cleanup.status}: ${result.cleanup.detail}`)
  }
  if (result.exitCode !== null) facts.push(`exit ${result.exitCode}`)
  if (result.signalCode !== null) facts.push(`signal ${result.signalCode}`)
  return facts.length === 0 ? 'no exit code or signal' : facts.join(', ')
}

function printResult(result: GateResult): void {
  const verbose = process.env.DSH_GATE_VERBOSE === '1'
  const seconds = (result.durationMs / 1000).toFixed(2)
  if (result.status === 'passed' && !verbose) {
    console.log(`run-gates: PASS ${result.gate.label} (${seconds}s)`)
    return
  }

  const heading = `${result.status.toUpperCase()} ${result.gate.label} (${seconds}s)`
  const writeHeading = result.status === 'passed' ? console.log : console.error
  writeHeading(`\n== ${heading} ==`)
  if (result.status !== 'passed') {
    console.error(`command: ${result.gate.displayCommand}`)
    console.error(`outcome: ${formatGateResultReason(result)}`)
  }
  if (result.gate.streamOutput !== true) printOutput(result.output)
}

function printSummary(results: GateResult[], durationMs: number): void {
  const passed = results.filter(result => result.status === 'passed').length
  const failed = results.filter(result => result.status === 'failed').length
  const skipped = results.filter(result => result.status === 'skipped').length
  const seconds = (durationMs / 1000).toFixed(2)
  console.log(`\nrun-gates: ${passed} passed, ${failed} failed, ${skipped} skipped in ${seconds}s.`)

  const unsuccessful = results.filter(result => result.status === 'failed' || result.status === 'skipped')
  if (unsuccessful.length === 0) return

  console.error('run-gates: unsuccessful gates:')
  for (const result of unsuccessful) {
    const duration = (result.durationMs / 1000).toFixed(2)
    const reason = formatGateResultReason(result)
    const disposition = result.gate.allowFailure === true ? 'NON-BLOCKING ' : ''
    console.error(`  - ${disposition}${result.status.toUpperCase()} ${result.gate.label} (${duration}s, ${reason})`)
    console.error(`    ${result.gate.displayCommand}`)
  }
}

function printOutput(output: GateOutputChunk[]): void {
  for (const chunk of output) {
    if (chunk.stream === 'stdout') process.stdout.write(chunk.text)
    else process.stderr.write(chunk.text)
  }
}
