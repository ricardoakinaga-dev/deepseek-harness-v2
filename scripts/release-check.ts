/** Run the complete local release-readiness sequence without publishing anything. */

import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPnpmCommand } from './run-pnpm-command.ts'

const root = resolve(import.meta.dirname, '..')

/** Exact, generated-only directories used by the local packed-install rehearsal. */
export const RELEASE_PACK_DIRS = {
  dsh: '.artifacts/release-check/npm',
  vendor: '.artifacts/release-check/npm-vendor',
  landlock: join(root, '.artifacts/release-check/npm-landlock'),
} as const

/** Release-only environment that isolates process-heavy independent e2e files. */
export const RELEASE_E2E_ENV = { DSH_E2E_MAX_WORKERS: '1' } as const

/** Release-only environment that makes the dependency audit mandatory. */
export const RELEASE_SECURITY_ENV = { DSH_SKIP_DEPENDENCY_AUDIT: '0' } as const

/** Release-only environment that requires an enforcing Landlock kernel. */
export const RELEASE_NATIVE_ENV = { NALR_REQUIRE_LANDLOCK: '1' } as const

/** Release-readiness commands, in their required non-publishing order. */
export const RELEASE_CHECK_STEPS: readonly (readonly [string, readonly string[]])[] = [
  ['immutable install', ['install', '--frozen-lockfile']],
  ['DSH release family', ['run', 'release:verify', '--family', 'dsh']],
  ['vendored release family', ['run', 'release:verify', '--family', 'vendor']],
  ['security', ['run', 'security:check']],
  ['performance', ['run', 'perf:check']],
  ['CI primary gates', ['run', 'check:ci']],
  ['CI artifact and browser consumer gates', ['run', 'check:ci:consumers']],
  ['DSH packed artifacts', ['run', 'release:pack', '--family', 'dsh', '--out', RELEASE_PACK_DIRS.dsh]],
  ['vendored packed artifacts', ['run', 'release:pack', '--family', 'vendor', '--out', RELEASE_PACK_DIRS.vendor]],
  ['Landlock build', ['--dir', 'native/landlock-run', 'run', 'build:ts']],
  ['Landlock native build', ['--dir', 'native/landlock-run', 'run', 'build:native']],
  ['Landlock launcher tests', ['--dir', 'native/landlock-run', 'run', 'test']],
  ['Landlock packed artifact', [
    '--dir',
    'native/landlock-run',
    'run',
    'release:pack',
    '--',
    RELEASE_PACK_DIRS.landlock,
    '--current-platform-only',
  ]],
  ['Landlock packed install world-proof', [
    '--dir',
    'native/landlock-run',
    'run',
    'release:verify-packed-install',
    '--',
    RELEASE_PACK_DIRS.landlock,
    '--current-platform-only',
  ]],
  ['packed install smoke', [
    'run',
    'release:verify-packed-install',
    '--family',
    'dsh',
    '--from',
    RELEASE_PACK_DIRS.dsh,
    '--from',
    RELEASE_PACK_DIRS.vendor,
    '--from',
    RELEASE_PACK_DIRS.landlock,
  ]],
  ['real-API-independent e2e', ['run', 'test:e2e']],
]

function run(label: string, args: readonly string[]): number {
  const env = label === 'Landlock packed install world-proof'
    ? { ...process.env, ...RELEASE_NATIVE_ENV }
    : label === 'real-API-independent e2e'
      ? { ...process.env, ...RELEASE_E2E_ENV }
      : label === 'security'
        ? { ...process.env, ...RELEASE_SECURITY_ENV }
        : process.env
  return runPnpmCommand(root, 'release-check', label, args, env)
}

function main(): number {
  for (const [label, args] of RELEASE_CHECK_STEPS) {
    if (run(label, args) !== 0) return 1
  }
  console.log('release-check: all release checks passed; no publish operation was requested.')
  return 0
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`release-check: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
