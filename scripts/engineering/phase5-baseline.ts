/** Capture the reproducible Linux baseline for the Phase 5 engineering program. */

import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { availableParallelism, cpus, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
} from './state-of-the-art-check.ts'
import { jsonText, writeJsonAtomically } from './validation-utils.ts'

/** The current Phase 5 baseline schema. */
export const PHASE5_BASELINE_SCHEMA_VERSION = 1 as const

/** The machine-readable Phase 5 baseline identifier. */
export const PHASE5_BASELINE_PROGRAM = 'phase5-linux-production-completion' as const

/** The default output path for the baseline record. */
export const DEFAULT_PHASE5_BASELINE_PATH = 'artifacts/engineering/phase5/baseline.json' as const

const CONFIGURATION_PATHS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'tsconfig.host.json',
  'tsconfig.client.json',
  'tsconfig.base.client.json',
  'vitest.config.ts',
  'vitest.shared.ts',
  'vitest.e2e.config.ts',
  'vitest.snapshot.config.ts',
  'vitest.web.config.ts',
  'vitest.web.perf.config.ts',
  'vitest.web-stress.config.ts',
] as const

interface CommandObservation {
  readonly id: string
  readonly command: string
  readonly status: 'passed' | 'failed' | 'unavailable' | 'not-run'
  readonly startedAt: string
  readonly finishedAt: string
  readonly durationMs: number
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly peakRssBytes: number
  readonly childRssAvailable: false
  readonly outputBytes: number
  readonly outputSha256: string
  readonly warnings: readonly string[]
  readonly tests: {
    readonly passed: number
    readonly failed: number
    readonly skipped: number
  }
  readonly skips: readonly string[]
  readonly reason?: string
}

interface Phase5Host {
  readonly os: string
  readonly arch: string
  readonly kernel: string
  readonly node: string
  readonly pnpm: string
  readonly cpuCount: number
  readonly logicalCpuCount: number
  readonly memoryBytes: number
  readonly filesystem: string
  readonly bwrap: string
  readonly muslGcc: string
  readonly landlockLsm: string
  readonly userNamespaces: string
  readonly effectiveCapabilities: string
  readonly noNewPrivileges: string
}

interface Phase5Baseline {
  readonly schemaVersion: typeof PHASE5_BASELINE_SCHEMA_VERSION
  readonly program: typeof PHASE5_BASELINE_PROGRAM
  readonly createdAt: string
  readonly updatedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly configurationFingerprint: string
  readonly configurationPaths: readonly string[]
  readonly host: Phase5Host
  readonly command: string
  readonly commands: readonly CommandObservation[]
  readonly phase4ArtifactState: {
    readonly status: 'stale' | 'not-checked'
    readonly reason: string
  }
  readonly limitations: readonly string[]
}

function now(): string {
  return new Date().toISOString()
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return 'unavailable'
  }
}

function commandVersion(command: string, args: readonly string[]): string {
  const result = spawnSync(command, [...args], { encoding: 'utf8', timeout: 10_000 })
  if (result.error !== undefined || result.status !== 0) return 'unavailable'
  return result.stdout.trim().split(/\r?\n/, 1)[0] ?? 'unavailable'
}

function commandOutput(command: string, args: readonly string[]): string {
  const result = spawnSync(command, [...args], { encoding: 'utf8', timeout: 10_000 })
  if (result.error !== undefined || result.status !== 0) return 'unavailable'
  return result.stdout.trim()
}

function sanitizedEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!/(?:API_KEY|ACCESS_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY|CREDENTIAL)/i.test(key) && value !== undefined) {
      environment[key] = value
    }
  }
  return environment
}

function parseCount(output: string, pattern: RegExp): number {
  const match = output.match(pattern)
  return match === null ? 0 : Number.parseInt(match[1] ?? '0', 10)
}

function outputWarnings(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => /\bwarn(?:ing)?\b/i.test(line))
    .map(line => line.replace(/(?:DEEPSEEK|OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE|GITHUB)[_-]?(?:API[_-]?KEY|ACCESS[_-]?KEY|SECRET|TOKEN)\s*[:=]\s*\S+/gi, '[redacted]'))
    .slice(0, 20)
}

function runCommand(repoRoot: string, id: string, args: readonly string[], timeoutMs: number): CommandObservation {
  const startedAt = now()
  const start = performance.now()
  const before = process.memoryUsage().rss
  const result = spawnSync(args[0] ?? '', args.slice(1), {
    cwd: repoRoot,
    env: sanitizedEnvironment(),
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 2_000_000,
  })
  const durationMs = Math.round((performance.now() - start) * 1000) / 1000
  const finishedAt = now()
  const output = `${result.stdout}${result.stderr}`
  const timedOut = result.error?.name === 'Error' && result.error.message.includes('ETIMEDOUT')
  const unavailable = result.error !== undefined && !timedOut && result.status === null
  const status = timedOut || result.status !== 0
    ? unavailable ? 'unavailable' : 'failed'
    : 'passed'
  const reason = result.error?.message
  return {
    id,
    command: args.join(' '),
    status,
    startedAt,
    finishedAt,
    durationMs,
    exitCode: result.status,
    signal: result.signal,
    timedOut,
    peakRssBytes: Math.max(before, process.memoryUsage().rss),
    childRssAvailable: false,
    outputBytes: Buffer.byteLength(output, 'utf8'),
    outputSha256: createHash('sha256').update(output, 'utf8').digest('hex'),
    warnings: outputWarnings(output),
    tests: {
      passed: parseCount(output, /(\d+)\s+passed\b/i),
      failed: parseCount(output, /(\d+)\s+failed\b/i),
      skipped: parseCount(output, /(\d+)\s+skipped\b/i),
    },
    skips: output
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => /\bskip(?:ped)?\b/i.test(line))
      .slice(0, 20),
    ...(reason === undefined ? {} : { reason: reason.replace(/\s+/g, ' ').slice(0, 240) }),
  }
}

function configurationFingerprint(repoRoot: string): { readonly digest: string; readonly paths: string[] } {
  const hash = createHash('sha256')
  const paths: string[] = []
  for (const path of CONFIGURATION_PATHS) {
    const absolute = resolve(repoRoot, path)
    if (!existsSync(absolute)) continue
    hash.update(`${path}\u0000`)
    hash.update(readFileSync(absolute))
    paths.push(path)
  }
  return { digest: hash.digest('hex'), paths }
}

function hostIdentity(): Phase5Host {
  const filesystem = commandOutput('findmnt', ['-T', '.', '-no', 'FSTYPE,TARGET'])
  return {
    os: process.platform,
    arch: process.arch,
    kernel: commandVersion('uname', ['-srvm']),
    node: process.version,
    pnpm: commandVersion('pnpm', ['--version']),
    cpuCount: availableParallelism(),
    logicalCpuCount: cpus().length,
    memoryBytes: totalmem(),
    filesystem,
    bwrap: commandVersion('bwrap', ['--version']),
    muslGcc: commandVersion('musl-gcc', ['--version']),
    landlockLsm: readText('/sys/kernel/security/lsm'),
    userNamespaces: readText('/proc/sys/kernel/unprivileged_userns_clone'),
    effectiveCapabilities: readText('/proc/self/status').match(/^CapEff:\s*(\S+)/m)?.[1] ?? 'unavailable',
    noNewPrivileges: readText('/proc/self/status').match(/^NoNewPrivs:\s*(\S+)/m)?.[1] ?? 'unavailable',
  }
}

function parseOutputPath(): string {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const parsed = parseArgs({
    args,
    options: { output: { type: 'string', default: DEFAULT_PHASE5_BASELINE_PATH } },
    allowPositionals: true,
  })
  return parsed.values.output
}

/** Capture and atomically write the current Linux Phase 5 baseline. */
export function writePhase5Baseline(repoRoot: string, outputPath: string = DEFAULT_PHASE5_BASELINE_PATH): Phase5Baseline {
  const root = realpathSync(repoRoot)
  const identity = currentWorktreeIdentity(root)
  const configuration = configurationFingerprint(root)
  const commands = [
    runCommand(root, 'node-version', ['node', '--version'], 10_000),
    runCommand(root, 'pnpm-version', ['pnpm', '--version'], 10_000),
    runCommand(root, 'git-status', ['git', 'status', '--short', '--branch'], 10_000),
    runCommand(root, 'phase4-candidate-freshness', ['pnpm', 'run', 'production-candidate:check', '--', 'check', '--json'], 30_000),
    runCommand(root, 'state-of-the-art-freshness', ['pnpm', 'run', 'state-of-the-art:check', '--', 'check', '--json'], 30_000),
  ]
  const phase4Check = commands.find(command => command.id === 'phase4-candidate-freshness')
  const phase4ArtifactState = phase4Check?.status === 'passed'
    ? { status: 'not-checked' as const, reason: 'The Phase 4 checker returned success; no stale artifact was observed by this baseline.' }
    : { status: 'stale' as const, reason: 'The existing Phase 4 candidate checker does not validate against this checkout; Phase 4 evidence remains historical.' }
  const timestamp = now()
  const baseline: Phase5Baseline = {
    schemaVersion: PHASE5_BASELINE_SCHEMA_VERSION,
    program: PHASE5_BASELINE_PROGRAM,
    createdAt: timestamp,
    updatedAt: timestamp,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint: configuration.digest,
    configurationPaths: configuration.paths,
    host: hostIdentity(),
    command: 'pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json',
    commands,
    phase4ArtifactState,
    limitations: [
      'The supplied Phase 5 brief is truncated after section 52 leak criteria begins.',
      'Child-process RSS is not sampled by this baseline runner; only the baseline process RSS is recorded.',
      'Provider credentials, native Windows/macOS, signing, publication, deployment, and production data-policy evidence are outside local authority.',
      ...(phase4ArtifactState.status === 'stale' ? ['Phase 4 generated records are stale against the current checkout and are not reused as Phase 5 proof.'] : []),
    ],
  }
  writeJsonAtomically(resolve(root, outputPath), baseline)
  return baseline
}

function main(): void {
  const root = process.cwd()
  const outputPath = parseOutputPath()
  const baseline = writePhase5Baseline(root, outputPath)
  process.stdout.write(jsonText({ status: 'written', path: outputPath, commit: baseline.commit, host: baseline.host, phase4ArtifactState: baseline.phase4ArtifactState }))
}

if (import.meta.main) main()
