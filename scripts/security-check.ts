/** Run the local security suites, source ownership checks, dependency audit, and secret scan. */

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPnpmCommand } from './run-pnpm-command.ts'
import { scanRepository } from './secret-scan.ts'

const root = resolve(import.meta.dirname, '..')

function run(label: string, args: readonly string[]): number {
  return runPnpmCommand(root, 'security-check', label, args)
}

function main(): number {
  const findings = scanRepository(root)
  if (findings.length > 0) {
    for (const finding of findings) console.error(`security-check: ${finding.path}:${String(finding.line)} matched ${finding.kind}`)
    return 1
  }
  const suites = [
    'packages/util/redaction/tests/redaction.spec.ts',
    'packages/util/extension-security/tests/extension-security.spec.ts',
    'packages/skill/skill-filesystem/tests/skill-filesystem.spec.ts',
    'packages/web/web-fetch-http/tests/policy-edge.spec.ts',
    'packages/web/web-fetch-http/tests/default-transport.spec.ts',
  ]
  if (run('security suites', ['exec', 'vitest', 'run', ...suites]) !== 0) return 1
  if (run('configuration ownership', ['run', 'verify-config-source-ownership']) !== 0) return 1
  if (run('package invariants', ['run', 'verify-package-invariants']) !== 0) return 1
  if (process.env.DSH_SKIP_DEPENDENCY_AUDIT !== '1' && run('production dependency audit', ['audit', '--prod', '--audit-level', 'high']) !== 0) return 1
  console.log('security-check: all enabled checks passed.')
  return 0
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`security-check: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
