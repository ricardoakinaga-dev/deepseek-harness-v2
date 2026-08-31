/** Custom-invariant manifest validation and bounded gate execution. */

import { access } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { runProcess } from './git.ts'
import { UpdateV2Error } from './errors.ts'
import type { CustomInvariantEntry, CustomInvariantManifest, GateResult } from './types.ts'

/** Machine-readable result of the custom invariant gate. */
export interface CustomInvariantCheck {
  readonly schemaVersion: 1
  readonly generatedAt: string
  readonly passed: boolean
  readonly results: readonly GateResult[]
}

/**
 * Validate manifest structure, test references, and safe command vocabulary.
 * @param root - repository root used to resolve test-file references.
 * @param manifest - custom invariant manifest to validate.
 * @returns preflight results for missing referenced files.
 */
export async function validateCustomInvariantManifest(
  root: string,
  manifest: CustomInvariantManifest,
): Promise<readonly GateResult[]> {
  if (manifest.entries.length === 0) {
    throw new UpdateV2Error('UPSTREAM_GATE_FAILED', 'custom-invariants.json must contain at least one executable invariant')
  }
  const ids = new Set<string>()
  const results: GateResult[] = []
  for (const entry of manifest.entries) {
    if (ids.has(entry.id)) throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `duplicate custom invariant id ${JSON.stringify(entry.id)}`)
    ids.add(entry.id)
    validateEntry(entry)
    const missing = [] as string[]
    for (const testFile of entry.testFiles) {
      try {
        await access(resolve(root, testFile))
      } catch {
        missing.push(testFile)
      }
    }
    if (missing.length > 0) {
      results.push({
        layer: 'G3',
        id: entry.id,
        command: entry.command,
        status: 'MISSING',
        exitCode: null,
        durationMs: 0,
        stdout: '',
        stderr: `missing test file(s): ${missing.join(', ')}`,
      })
    }
  }
  return results
}

/**
 * Execute every active custom-invariant gate with bounded no-shell argv.
 * @param root - repository root in which gates run.
 * @param manifest - custom invariant manifest to execute.
 * @param timeoutMs - maximum lifetime for each gate process.
 * @param environment - sanitized process environment for gate execution.
 * @returns the complete machine-readable gate result.
 */
export async function runCustomInvariantGates(
  root: string,
  manifest: CustomInvariantManifest,
  timeoutMs: number,
  environment = safeGateEnvironment(),
): Promise<CustomInvariantCheck> {
  const preflight = await validateCustomInvariantManifest(root, manifest)
  const preflightById = new Map(preflight.map(result => [result.id, result]))
  const results: GateResult[] = []
  for (const entry of manifest.entries) {
    const missing = preflightById.get(entry.id)
    if (missing !== undefined) {
      results.push(missing)
      continue
    }
    const started = Date.now()
    const executable = entry.command[0]
    if (executable === undefined) throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `invariant ${entry.id} has no executable`)
    let result
    try {
      result = await runProcess(executable, entry.command.slice(1), {
        cwd: root,
        timeoutMs,
        env: environment,
      })
    } catch (cause) {
      results.push({
        layer: 'G3',
        id: entry.id,
        command: entry.command,
        status: 'FAIL',
        exitCode: null,
        durationMs: Date.now() - started,
        stdout: '',
        stderr: cause instanceof Error ? cause.message : String(cause),
      })
      continue
    }
    const passed = result.exitCode === 0 && !result.timedOut
    results.push({
      layer: 'G3',
      id: entry.id,
      command: entry.command,
      status: passed ? 'PASS' : 'FAIL',
      exitCode: result.exitCode,
      durationMs: Date.now() - started,
      stdout: result.stdout,
      stderr: result.timedOut ? `${result.stderr}\nprocess timed out` : result.stderr,
    })
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    passed: results.length > 0 && results.every(result => result.status === 'PASS'),
    results,
  }
}

function validateEntry(entry: CustomInvariantEntry): void {
  if (entry.id.trim() !== entry.id || entry.id === '' || entry.description.trim() === ''
    || entry.area.trim() === '' || entry.owner.trim() === ''
    || !['critical', 'high', 'medium'].includes(entry.severity)
    || !['active', 'deferred'].includes(entry.status)) {
    throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `custom invariant ${JSON.stringify(entry.id)} has invalid metadata`)
  }
  if (entry.status === 'active' && entry.command.length === 0) {
    throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `active custom invariant ${entry.id} has no executable gate`)
  }
  const executable = entry.command[0]
  if (executable !== 'pnpm' && executable !== 'npm' && executable !== 'node' && executable !== 'tsx') {
    throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `custom invariant ${entry.id} uses a non-allowlisted executable ${JSON.stringify(executable)}`)
  }
  if (entry.testFiles.length === 0 && entry.critical) {
    throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `critical custom invariant ${entry.id} has no test file reference`)
  }
  for (const path of [...entry.testFiles, ...entry.protectedPaths]) {
    if (isAbsolute(path) || path.includes('\\') || path.includes('\0') || /(^|\/)\.\.(?:\/|$)/u.test(path)) {
      throw new UpdateV2Error('UPSTREAM_GATE_FAILED', `custom invariant ${entry.id} contains an unsafe repository path`)
    }
  }
}

/**
 * Return an environment without host credentials or user tool configuration.
 * @param homeDirectory - optional isolated home directory for child processes.
 * @returns the sanitized child-process environment.
 */
export function safeGateEnvironment(homeDirectory?: string): NodeJS.ProcessEnv {
  const blocked = new Set([
    'NODE_OPTIONS',
    'NODE_PATH',
    'BASH_ENV',
    'ENV',
    'CDPATH',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_CONFIG_PARAMETERS',
    'GIT_SSH_COMMAND',
    'GIT_ASKPASS',
    'GIT_PROXY_COMMAND',
    'GIT_EXTERNAL_DIFF',
    'GIT_DIFF_OPTS',
    'GIT_CONFIG',
    'GIT_CONFIG_SYSTEM',
    'GIT_SSH',
    'GIT_SSH_VARIANT',
    'GIT_PROXY',
    'SSH_AUTH_SOCK',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'DEEPSEEK_API_KEY',
    'DEEPSEEK_BASE_URL',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_SHARED_CREDENTIALS_FILE',
    'AZURE_CLIENT_ID',
    'AZURE_CLIENT_SECRET',
    'AZURE_TENANT_ID',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GITHUB_TOKEN',
    'GH_TOKEN',
    'NPM_TOKEN',
    'NODE_AUTH_TOKEN',
    'NPM_CONFIG_USERCONFIG',
    'npm_config_userconfig',
    'CURL_HOME',
    'COREPACK_HOME',
  ])
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || blocked.has(key)) continue
    if (key === 'GIT_CONFIG_COUNT' || key.startsWith('GIT_CONFIG_KEY_') || key.startsWith('GIT_CONFIG_VALUE_')
      || key.startsWith('npm_config_') || key.startsWith('NPM_CONFIG_')
      || /(?:API[_-]?KEY|ACCESS[_-]?KEY|TOKEN|SECRET|PASSWORD|PRIVATE[_-]?KEY|CREDENTIAL|AUTHORIZATION)/iu.test(key)) continue
    environment[key] = value
  }
  environment.GIT_CONFIG_NOSYSTEM = '1'
  environment.GIT_TERMINAL_PROMPT = '0'
  environment.LANG = 'C'
  environment.LC_ALL = 'C'
  environment.GIT_ALLOW_PROTOCOL = 'file:https:ssh:git'
  environment.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
  environment.CI = '1'
  environment.npm_config_ignore_scripts = 'true'
  environment.COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
  if (homeDirectory !== undefined) {
    environment.HOME = homeDirectory
    environment.USERPROFILE = homeDirectory
    environment.XDG_CONFIG_HOME = homeDirectory
    environment.XDG_CACHE_HOME = homeDirectory
    environment.TMPDIR = homeDirectory
  }
  return environment
}
