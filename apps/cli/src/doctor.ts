/** Boot-free runtime and profile diagnostics for the `dsh doctor` command. */

import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  readFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { arch, platform, release, version as osVersion } from 'node:os'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { resolveProfileDir, PROFILE_TEMPLATES } from '@deepseek-ai/dsh-app-boot'
import type { DshInvocation } from './args.ts'
import { CLI_EXIT_CODES } from './exit-codes.ts'

/** A diagnostic severity. `warn` is actionable but does not imply corruption. */
type DoctorSeverity = 'ok' | 'warn' | 'error'

/** One stable, credential-free diagnostic result. */
interface DoctorCheck {
  /** Stable identifier for scripts and support reports. */
  id: string
  /** Human-readable check label. */
  label: string
  /** Severity of the observed condition. */
  severity: DoctorSeverity
  /** Evidence that is safe to print. Never contains credential values. */
  detail: string
  /** Optional remediation that names the next operator action. */
  remedy?: string
}

/** Stable profile facts included when `--profile` is supplied. */
interface DoctorProfile {
  /** Requested profile name. */
  name: string
  /** Absolute directory inspected by the read-only report. */
  path: string
  /** Whether the directory exists. */
  exists: boolean
}

/** Machine-readable `dsh doctor` report. */
export interface DoctorReport {
  /** Report format version; increment only for incompatible report changes. */
  schemaVersion: 1
  /** Installed dsh package version. */
  dshVersion: string
  /** Host facts used to interpret the checks. */
  host: {
    platform: NodeJS.Platform
    arch: string
    node: string
    osRelease: string
  }
  /** Symbolic home location; an absolute path is intentionally omitted. */
  home: string
  /** Optional profile-specific facts. */
  profile?: DoctorProfile
  /** Ordered checks; order is stable for shell and JSON consumers. */
  checks: readonly DoctorCheck[]
  /** Summary counts for automation. */
  summary: {
    ok: number
    warn: number
    error: number
  }
}

interface ManifestSlice {
  dsh?: { profile?: { bundles?: unknown } }
}

/** Read a package version without importing the application or evaluating config. */
function readDshVersion(): string {
  const manifestPath = new URL('../package.json', import.meta.url)
  try {
    const value = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: unknown }
    return typeof value.version === 'string' ? value.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** Return the symbolic home label used by the user-facing report. */
function homeLabel(): string {
  return process.env.DSH_HOME === undefined || process.env.DSH_HOME.trim().length === 0
    ? '~/.dsh'
    : '$DSH_HOME'
}

/** Build one profile check without creating, healing, or parsing its plugin tree. */
function inspectProfile(name: string): { profile: DoctorProfile; checks: DoctorCheck[] } {
  let directory: string
  try {
    directory = resolveProfileDir(name)
  } catch (error) {
    return {
      profile: { name, path: '<invalid>', exists: false },
      checks: [{
        id: 'profile.name',
        label: 'Profile name',
        severity: 'error',
        detail: error instanceof Error ? error.message : 'profile name is invalid',
        remedy: 'Use a single path-free profile name.',
      }],
    }
  }

  const profile = { name, path: directory, exists: existsSync(directory) }
  const checks: DoctorCheck[] = []
  if (!profile.exists) {
    const template = PROFILE_TEMPLATES[name]
    checks.push({
      id: 'profile.directory',
      label: 'Profile directory',
      severity: template === undefined ? 'error' : 'warn',
      detail: `profile directory ${directory} does not exist`,
      remedy: template === undefined
        ? `Create it with "dsh plugin --profile ${name} add <package> --yes" after reviewing the package.`
        : `Run "dsh --profile ${name}" to initialize the shipped template.`,
    })
    return { profile, checks }
  }

  const manifestPath = join(directory, 'package.json')
  if (!existsSync(manifestPath)) {
    checks.push({
      id: 'profile.manifest',
      label: 'Profile manifest',
      severity: 'error',
      detail: `missing ${manifestPath}`,
      remedy: `Recreate the profile with "dsh plugin --profile ${name} add <package> --yes" after preserving any needed patch files.`,
    })
  } else {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ManifestSlice | null
      const bundles = manifest?.dsh?.profile?.bundles
      const valid = Array.isArray(bundles) && bundles.every(bundle => typeof bundle === 'string' && bundle.length > 0)
      checks.push(valid
        ? {
          id: 'profile.manifest',
          label: 'Profile manifest',
          severity: 'ok',
          detail: 'package.json is valid JSON and declares a bundle list',
        }
        : {
          id: 'profile.manifest',
          label: 'Profile manifest',
          severity: 'error',
          detail: 'package.json does not contain a valid dsh.profile.bundles string list',
          remedy: 'Repair the profile manifest before booting it.',
        })
    } catch (error) {
      checks.push({
        id: 'profile.manifest',
        label: 'Profile manifest',
        severity: 'error',
        detail: `package.json cannot be parsed: ${error instanceof Error ? error.message : String(error)}`,
        remedy: 'Repair the JSON without asking dsh to boot the profile.',
      })
    }
  }

  for (const [file, label] of [
    ['cordis.patch.yml', 'Profile patch layer'],
    ['pnpm-workspace.yaml', 'Profile package-manager settings'],
  ] as const) {
    const path = join(directory, file)
    checks.push(existsSync(path)
      ? { id: `profile.${file}`, label, severity: 'ok', detail: `${file} exists` }
      : {
        id: `profile.${file}`,
        label,
        severity: 'warn',
        detail: `${file} is absent`,
        remedy: 'Initialize the profile before using profile-local plugin operations.',
      })
  }
  return { profile, checks }
}

/** Add read-only host checks; this never probes a provider or reads a secret. */
function hostChecks(home: string): DoctorCheck[] {
  const checks: DoctorCheck[] = []
  const [majorText = '0', minorText = '0'] = process.versions.node.split('.')
  const major = Number(majorText)
  const minor = Number(minorText)
  const supported = major > 24 || (major === 24) || (major === 22 && minor >= 19)
  checks.push(supported
    ? { id: 'runtime.node', label: 'Node.js runtime', severity: 'ok', detail: `Node ${process.versions.node} satisfies the declared engine range` }
    : {
      id: 'runtime.node',
      label: 'Node.js runtime',
      severity: 'error',
      detail: `Node ${process.versions.node} is below the declared engine range ^22.19.0 || >=24.0.0`,
      remedy: 'Use Node 22.19.0 or a supported Node 24 release.',
    })

  if (!existsSync(home)) {
    checks.push({
      id: 'home.directory',
      label: 'Harness home',
      severity: 'warn',
      detail: 'the configured harness home does not exist; a profile command may create it',
      remedy: 'Run a profile command when you intend to initialize user state.',
    })
  } else {
    try {
      const stat = lstatSync(home)
      checks.push(stat.isDirectory()
        ? { id: 'home.directory', label: 'Harness home', severity: 'ok', detail: 'the configured harness home is a directory' }
        : {
          id: 'home.directory',
          label: 'Harness home',
          severity: 'error',
          detail: 'the configured harness home is not a directory',
          remedy: 'Move the conflicting file and rerun doctor.',
        })
    } catch (error) {
      checks.push({ id: 'home.directory', label: 'Harness home', severity: 'error', detail: `cannot inspect the harness home: ${String(error)}` })
    }
    try {
      accessSync(home, constants.R_OK | constants.W_OK)
      checks.push({ id: 'home.access', label: 'Harness home access', severity: 'ok', detail: 'the current user can read and write the existing home directory' })
    } catch {
      checks.push({
        id: 'home.access',
        label: 'Harness home access',
        severity: 'error',
        detail: 'the current user cannot read and write the existing home directory',
        remedy: 'Fix filesystem permissions or set DSH_HOME to an accessible directory.',
      })
    }
  }

  checks.push({
    id: 'provider.live',
    label: 'Credentialed provider probe',
    severity: 'warn',
    detail: 'not probed; doctor never reads API keys or makes paid provider calls',
    remedy: 'Run the explicit real-provider test lane with operator-provided credentials when needed.',
  })
  checks.push({
    id: 'platform.host',
    label: 'Host platform',
    severity: 'ok',
    detail: `${platform()} ${arch()} (${release()}; ${osVersion().split(' ')[0] ?? 'unknown'})`,
  })
  return checks
}

/** Create the deterministic report shared by human and JSON rendering. */
export function collectDoctorReport(profileName?: string): DoctorReport {
  const home = resolveDshHome()
  const profileResult = profileName === undefined ? undefined : inspectProfile(profileName)
  const checks = [
    ...hostChecks(home),
    ...(profileResult?.checks ?? []),
  ]
  const summary = checks.reduce((result, check) => {
    result[check.severity] += 1
    return result
  }, { ok: 0, warn: 0, error: 0 })
  return {
    schemaVersion: 1,
    dshVersion: readDshVersion(),
    host: { platform: process.platform, arch: process.arch, node: process.versions.node, osRelease: release() },
    home: homeLabel(),
    ...(profileResult === undefined ? {} : { profile: profileResult.profile }),
    checks: Object.freeze(checks.map(check => Object.freeze(check))),
    summary,
  }
}

/** Render and return the exit status for one boot-free doctor invocation. */
export function runDoctor(invocation: Extract<DshInvocation, { mode: 'doctor' }>): number {
  const report = collectDoctorReport(invocation.profile)
  if (invocation.json) {
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    renderHumanReport('doctor', report)
  }
  return report.summary.error > 0
    ? CLI_EXIT_CODES.configuration
    : invocation.strict && report.summary.warn > 0
      ? CLI_EXIT_CODES.validation
      : CLI_EXIT_CODES.success
}

/** Render the same boot-free checks under the operational `status`/`health` names. */
export function runStatus(invocation: Extract<DshInvocation, { mode: 'status' }>): number {
  const report = collectDoctorReport(invocation.profile)
  if (invocation.json) {
    process.stdout.write(`${JSON.stringify({ operation: invocation.operation, ...report })}\n`)
  } else {
    renderHumanReport(invocation.operation, report)
  }
  return report.summary.error > 0
    ? CLI_EXIT_CODES.configuration
    : invocation.strict && report.summary.warn > 0
      ? CLI_EXIT_CODES.validation
      : CLI_EXIT_CODES.success
}

/** Render diagnostic checks without adding a second set of status semantics. */
function renderHumanReport(operation: string, report: DoctorReport): void {
  process.stdout.write(`dsh ${operation} (${report.dshVersion}) — ${report.home}\n`)
  for (const check of report.checks) {
    process.stdout.write(`${check.severity.toUpperCase().padEnd(5)} ${check.label}: ${check.detail}\n`)
    if (check.remedy !== undefined) process.stdout.write(`      remedy: ${check.remedy}\n`)
  }
  process.stdout.write(`summary: ${report.summary.ok} ok, ${report.summary.warn} warning(s), ${report.summary.error} error(s)\n`)
}
