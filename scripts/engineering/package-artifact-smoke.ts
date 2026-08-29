/** Smoke-test a public package subpath through Node's package export resolver. */

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { isEntry } from '../release/process.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const WORKFLOW_PACKAGE = resolve(ROOT, 'packages/workflow/workflow')
const WORKFLOW_CONTROL_FILE_PACKAGE = resolve(ROOT, 'packages/workflow/workflow-control-file')

/** Verify the files selected by the workflow package's publish manifest. */
function checkWorkflowPackageFileList(): void {
  const result = spawnSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: WORKFLOW_PACKAGE,
    encoding: 'utf8',
    env: { ...process.env, npm_config_loglevel: 'silent' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error(`workflow package file-list check failed (${String(result.status)}): ${result.stderr.trim()}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout) as unknown
  } catch (error: unknown) {
    throw new Error(`workflow package file-list check returned invalid JSON: ${result.stdout.trim()}`, { cause: error })
  }
  const files = Array.isArray(parsed) && parsed[0] !== null && typeof parsed[0] === 'object'
    ? (parsed[0] as { files?: unknown }).files
    : undefined
  if (!Array.isArray(files)) throw new Error('workflow package file-list check returned no files')
  const paths = files.flatMap(file => (
    file !== null && typeof file === 'object' && typeof (file as { path?: unknown }).path === 'string'
      ? [(file as { path: string }).path]
      : []
  ))
  if (!paths.includes('lib/types/control.js')) throw new Error('packed workflow package omits lib/types/control.js')
  if (paths.includes('lib/types/file-persistence.js')) throw new Error('packed workflow package contains removed file-persistence.js')
}

/** Verify the built workflow control subpath from the package's own directory. */
export function checkWorkflowControlArtifactExport(): void {
  const source = [
    "import * as control from '@deepseek-ai/dsh-workflow/control'",
    "if (typeof control.WorkflowController !== 'function') throw new Error('WorkflowController export is missing')",
    "if (control.WORKFLOW_CONTROL_VERSION !== 2) throw new Error('workflow control version export is missing')",
    "console.log('workflow control package export: ok')",
  ].join('; ')
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    cwd: WORKFLOW_PACKAGE,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error(`workflow control package export failed (${String(result.status)}): ${result.stderr.trim()}`)
  }
  if (result.stdout.trim() !== 'workflow control package export: ok') {
    throw new Error(`workflow control package export produced unexpected output: ${result.stdout.trim()}`)
  }
}

/** Verify the built local workflow-control provider through its package root. */
export function checkWorkflowControlFileArtifactExport(): void {
  const source = [
    "import provider, { FileWorkflowControlRegistry } from '@deepseek-ai/dsh-workflow-control-file'",
    "if (provider !== FileWorkflowControlRegistry || typeof provider !== 'function') throw new Error('workflow-control-file provider export is missing')",
    "if (typeof provider.prototype.open !== 'function' || typeof provider.prototype.list !== 'function') throw new Error('workflow-control-file registry methods are missing')",
    "console.log('workflow control file package export: ok')",
  ].join('; ')
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    cwd: WORKFLOW_CONTROL_FILE_PACKAGE,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error(`workflow-control-file package export failed (${String(result.status)}): ${result.stderr.trim()}`)
  }
  if (result.stdout.trim() !== 'workflow control file package export: ok') {
    throw new Error(`workflow-control-file package export produced unexpected output: ${result.stdout.trim()}`)
  }
}

if (isEntry(import.meta.url)) {
  try {
    checkWorkflowPackageFileList()
    checkWorkflowControlArtifactExport()
    checkWorkflowControlFileArtifactExport()
    console.log('production-candidate package smoke: passed')
  } catch (error: unknown) {
    console.error(`production-candidate package smoke: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
