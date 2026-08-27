/**
 * Boot-free launcher diagnostics for `dsh doctor`.
 *
 * The command checks the runtime, optional package-manager availability, the
 * user-data root, the built launcher artifact, and an optional profile status.
 * It never creates a directory, rewrites a profile, loads Cordis, or starts a
 * plugin.
 * @module @deepseek-ai/dsh/doctor
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveDshHome, dshHomeDisplay } from '@deepseek-ai/dsh-home-paths'
import { INSTALL_ANCHOR } from './profile-boot.ts'
import { readProfileStatus } from './status.ts'

/** Output formats supported by the doctor command. */
export type DoctorFormat = 'human' | 'json'

/** Severity of one diagnostic check. */
type DoctorCheckStatus = 'pass' | 'warn' | 'fail'

/** One stable, actionable launcher diagnostic. */
interface DoctorCheck {
  /** Stable identifier for scripts and support tooling. */
  readonly id: string
  /** Result severity. */
  readonly status: DoctorCheckStatus
  /** Safe human-readable result; it contains no credentials or config values. */
  readonly message: string
  /** Suggested recovery when the check is not a pass. */
  readonly remediation?: string
}

/** Stable machine-readable `dsh doctor` payload. */
export interface DoctorReport {
  readonly schemaVersion: 1
  /** Symbolic user-data root, never an absolute machine path. */
  readonly home: string
  /** Profile checked when `--profile` was supplied. */
  readonly profile?: string
  /** Whether every required check passed. Warnings do not fail the command. */
  readonly ok: boolean
  readonly checks: readonly DoctorCheck[]
}

/** Test seams for deterministic doctor checks; the CLI uses the defaults. */
export interface DoctorProbeOptions {
  /** Node version to validate; defaults to the running process version. */
  readonly nodeVersion?: string
  /** Pnpm version, or `undefined` when the probe cannot execute pnpm. */
  readonly pnpmVersion?: string | undefined
  /** Whether the built launcher artifact exists. */
  readonly launcherArtifactPresent?: boolean
}

const MIN_NODE_MAJOR = 22
const MIN_NODE_MINOR = 19

/** Probe pnpm without creating or changing user files. */
function probePnpmVersion(): string | undefined {
  const result = spawnSync('pnpm', ['--version'], {
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
    timeout: 3_000,
    shell: process.platform === 'win32',
  })
  if (result.error !== undefined || result.status !== 0) return undefined
  const version = result.stdout.trim().split(/\s+/u, 1)[0] ?? ''
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(version) ? version : 'available'
}

/** Determine whether a Node version satisfies the repository runtime range. */
function supportsNodeVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\./.exec(version)
  if (match === null) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR) || major >= 24
}

/** Add one check to a mutable diagnostic list. */
function addCheck(checks: DoctorCheck[], check: DoctorCheck): void {
  checks.push(check)
}

/** Collect launcher diagnostics without booting a profile. */
export function collectDoctorReport(
  profile?: string,
  home: string = resolveDshHome(),
  probes: DoctorProbeOptions = {},
): DoctorReport {
  const checks: DoctorCheck[] = []
  const nodeVersion = probes.nodeVersion ?? process.versions.node
  addCheck(checks, supportsNodeVersion(nodeVersion)
    ? { id: 'runtime.node', status: 'pass', message: `Node.js ${nodeVersion} satisfies the supported runtime range.` }
    : {
      id: 'runtime.node',
      status: 'fail',
      message: `Node.js ${nodeVersion} is outside the supported runtime range (^22.19.0 or >=24.0.0).`,
      remediation: 'Use the repository toolchain or install Node.js 22.19+ or 24+.',
    })

  const pnpmVersion = probes.pnpmVersion === undefined && 'pnpmVersion' in probes
    ? undefined
    : probes.pnpmVersion ?? probePnpmVersion()
  addCheck(checks, pnpmVersion === undefined
    ? {
      id: 'runtime.pnpm',
      status: 'warn',
      message: 'pnpm is not available on PATH; profile plugin management is unavailable.',
      remediation: 'Install pnpm 11.7.0 or make the package manager available on PATH.',
    }
    : { id: 'runtime.pnpm', status: 'pass', message: `pnpm ${pnpmVersion} is available on PATH.` })

  addCheck(checks, existsSync(home)
    ? { id: 'home.directory', status: 'pass', message: `Harness home ${dshHomeDisplay(home)} exists.` }
    : {
      id: 'home.directory',
      status: 'warn',
      message: `Harness home ${dshHomeDisplay(home)} does not exist yet.`,
      remediation: 'Run a profile once to initialize its user-data directory.',
    })

  const launcherArtifactPresent = probes.launcherArtifactPresent
    ?? existsSync(join(dirname(INSTALL_ANCHOR), 'lib', 'bin.js'))
  addCheck(checks, launcherArtifactPresent
    ? { id: 'artifact.launcher', status: 'pass', message: 'The built launcher artifact is present.' }
    : {
      id: 'artifact.launcher',
      status: 'warn',
      message: 'The built launcher artifact is absent; source execution is still available through pnpm dsh.',
      remediation: 'Run pnpm run build before using the installed production entrypoint.',
    })

  if (profile !== undefined) {
    try {
      const status = readProfileStatus(profile, home, INSTALL_ANCHOR)
      addCheck(checks, {
        id: 'profile.composition',
        status: 'pass',
        message: `Profile ${JSON.stringify(status.profile)} resolves ${status.entries.length} configured plugin entries without booting.`,
      })
    } catch {
      addCheck(checks, {
        id: 'profile.composition',
        status: 'fail',
        message: `Profile ${JSON.stringify(profile)} could not be resolved.`,
        remediation: `Run dsh status --profile ${JSON.stringify(profile)} --format json for the full composition diagnostic.`,
      })
    }
  }

  return {
    schemaVersion: 1,
    home: dshHomeDisplay(home),
    ...(profile === undefined ? {} : { profile }),
    ok: checks.every(check => check.status !== 'fail'),
    checks,
  }
}

/** Render a doctor report as stable human-readable text or formatted JSON. */
export function renderDoctorReport(report: DoctorReport, format: DoctorFormat = 'human'): string {
  if (format === 'json') return `${JSON.stringify(report, undefined, 2)}\n`
  const lines = [
    `Doctor: ${report.ok ? 'PASS' : 'FAIL'}`,
    `Harness home: ${report.home}`,
    ...(report.profile === undefined ? [] : [`Profile: ${report.profile}`]),
    'Checks:',
    ...report.checks.flatMap(check => [
      `  [${check.status.toUpperCase()}] ${check.id}: ${check.message}`,
      ...(check.remediation === undefined ? [] : [`    Fix: ${check.remediation}`]),
    ]),
  ]
  return `${lines.join('\n')}\n`
}

/** Print a doctor report and return its process exit code. */
export function runDoctor(profile: string | undefined, format: DoctorFormat): number {
  const report = collectDoctorReport(profile)
  process.stdout.write(renderDoctorReport(report, format))
  return report.ok ? 0 : 1
}
