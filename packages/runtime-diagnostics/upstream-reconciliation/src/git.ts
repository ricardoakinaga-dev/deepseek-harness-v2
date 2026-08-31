/** No-shell Git process and object-query helpers used by reconciliation. */

import { spawn } from 'node:child_process'
import { TextDecoder } from 'node:util'
import { UpdateV2Error } from './errors.ts'

/** Captured result of one child process. */
export interface ProcessResult {
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
  readonly stdout: string
  readonly stderr: string
  readonly timedOut: boolean
}

/** Options for one no-shell Git invocation. */
export interface GitCommandOptions {
  readonly cwd: string
  readonly timeoutMs: number
  readonly env?: NodeJS.ProcessEnv
}

/** One status entry from `git diff --name-status -z`. */
export interface GitPathChange {
  readonly status: string
  readonly oldPath: string | null
  readonly path: string
  readonly similarity: number | null
}

const MAX_CAPTURE_BYTES = 4 * 1024 * 1024
const DEFAULT_GIT_TIMEOUT_MS = 120_000
const DISABLED_HOOKS_PATH = process.platform === 'win32' ? 'NUL' : '/dev/null'

/**
 * Run one executable without a shell and with bounded output and lifetime.
 * @param command - executable name or path.
 * @param args - arguments passed as separate argv entries.
 * @param options - working directory, timeout, and optional environment.
 * @returns the captured process result.
 */
export function runProcess(
  command: string,
  args: readonly string[],
  options: GitCommandOptions,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      detached: process.platform !== 'win32',
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let outputTruncated = false
    let timedOut = false
    let settled = false
    let decodingError: Error | null = null
    const stdoutDecoder = new TextDecoder('utf-8', { fatal: true })
    const stderrDecoder = new TextDecoder('utf-8', { fatal: true })
    const terminate = (signal: NodeJS.Signals): void => {
      if (process.platform !== 'win32' && child.pid !== undefined) {
        try {
          process.kill(-child.pid, signal)
          return
        } catch (cause) {
          if ((cause as NodeJS.ErrnoException | null)?.code !== 'ESRCH') child.kill(signal)
          return
        }
      }
      child.kill(signal)
    }
    const timer = setTimeout(() => {
      timedOut = true
      terminate('SIGTERM')
      setTimeout(() => {
        if (!settled) terminate('SIGKILL')
      }, 250).unref()
    }, options.timeoutMs)

    const append = (kind: 'stdout' | 'stderr', chunk: Buffer | string): void => {
      if (decodingError !== null) return
      let text: string
      try {
        text = typeof chunk === 'string'
          ? chunk
          : (kind === 'stdout' ? stdoutDecoder : stderrDecoder).decode(chunk, { stream: true })
      } catch (cause) {
        decodingError = cause instanceof Error ? cause : new Error(String(cause), { cause })
        terminate('SIGTERM')
        return
      }
      const current = kind === 'stdout' ? stdoutBytes : stderrBytes
      const remaining = MAX_CAPTURE_BYTES - current
      const retained = remaining <= 0 ? '' : truncateUtf8(text, remaining)
      if (retained.length !== text.length) outputTruncated = true
      if (kind === 'stdout') {
        stdout += retained
        stdoutBytes += Buffer.byteLength(retained)
      } else {
        stderr += retained
        stderrBytes += Buffer.byteLength(retained)
      }
    }

    child.stdout.on('data', (chunk) => { append('stdout', chunk as Buffer | string) })
    child.stderr.on('data', (chunk) => { append('stderr', chunk as Buffer | string) })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new UpdateV2Error('UPSTREAM_GIT_FAILURE', `${command} could not run`, {
        cwd: options.cwd,
        path: options.env?.PATH ?? process.env.PATH ?? null,
      }, error))
    })
    child.once('close', (exitCode, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (decodingError !== null) {
        reject(new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'Git emitted non-UTF-8 output', {}, decodingError))
        return
      }
      try {
        stdout += stdoutDecoder.decode()
        stderr += stderrDecoder.decode()
      } catch (cause) {
        reject(new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'Git emitted incomplete UTF-8 output', {}, cause))
        return
      }
      resolve({ exitCode, signal, stdout, stderr, timedOut })
    })

    // A process that exceeds the capture bound is terminated rather than
    // allowing untrusted Git output to consume the updater's memory.
    const checkOutput = (): void => {
      if (!outputTruncated || settled) return
      terminate('SIGTERM')
    }
    child.stdout.on('data', checkOutput)
    child.stderr.on('data', checkOutput)
  })
}

/**
 * Run Git with argv-only input and reject non-zero exits with captured diagnostics.
 * @param args - Git arguments passed as separate argv entries.
 * @param options - working directory, timeout, and optional environment.
 * @returns the successful captured process result.
 */
export async function runGit(
  args: readonly string[],
  options: Partial<GitCommandOptions> & Pick<GitCommandOptions, 'cwd'>,
): Promise<ProcessResult> {
  const result = await runGitResult(args, options)
  if (result.timedOut) {
    throw new UpdateV2Error(
      'UPSTREAM_GIT_FAILURE',
      `git ${args[0] ?? 'command'} timed out after ${String(options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS)}ms`,
      { timeoutMs: options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS },
    )
  }
  if (result.exitCode !== 0) {
    throw new UpdateV2Error(
      'UPSTREAM_GIT_FAILURE',
      `git ${args.join(' ')} exited with ${String(result.exitCode ?? result.signal ?? 'unknown')}: ${result.stderr.trim()}`,
      { exitCode: result.exitCode, stderr: result.stderr.trim().slice(0, 4_000) },
    )
  }
  return result
}

/**
 * Run Git with the same hardened environment as {@link runGit} without requiring exit 0.
 * @param args - Git arguments passed as separate argv entries.
 * @param options - working directory, timeout, and optional environment.
 * @returns the captured process result, including non-zero exits.
 */
export async function runGitResult(
  args: readonly string[],
  options: Partial<GitCommandOptions> & Pick<GitCommandOptions, 'cwd'>,
): Promise<ProcessResult> {
  const inherited: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries({ ...process.env, ...options.env })) {
    if (value === undefined) continue
    if (key === 'GIT_DIR' || key === 'GIT_WORK_TREE' || key === 'GIT_INDEX_FILE'
      || key === 'GIT_OBJECT_DIRECTORY' || key === 'GIT_ALTERNATE_OBJECT_DIRECTORIES'
      || key === 'GIT_SSH_COMMAND' || key === 'GIT_ASKPASS' || key === 'GIT_PROXY_COMMAND'
      || key === 'GIT_EXTERNAL_DIFF' || key === 'GIT_DIFF_OPTS'
      || key === 'GIT_CONFIG' || key === 'GIT_CONFIG_SYSTEM'
      || key === 'GIT_CONFIG_COUNT' || key === 'GIT_CONFIG_PARAMETERS'
      || key.startsWith('GIT_CONFIG_KEY_') || key.startsWith('GIT_CONFIG_VALUE_')) continue
    inherited[key] = value
  }
  return runProcess('git', args, {
    cwd: options.cwd,
    timeoutMs: options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS,
    env: {
      ...inherited,
      GIT_OPTIONAL_LOCKS: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_PAGER: 'cat',
      GIT_EDITOR: ':',
      GIT_SEQUENCE_EDITOR: ':',
      LANG: 'C',
      LC_ALL: 'C',
      GIT_ALLOW_PROTOCOL: 'file:https:ssh:git',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    },
  })
}

/**
 * Run Git and return trimmed UTF-8 stdout.
 * @param args - Git arguments passed as separate argv entries.
 * @param cwd - repository working directory.
 * @param timeoutMs - maximum process lifetime in milliseconds.
 * @returns trimmed standard output.
 */
export async function gitText(
  args: readonly string[],
  cwd: string,
  timeoutMs = DEFAULT_GIT_TIMEOUT_MS,
): Promise<string> {
  const result = await runGit(args, { cwd, timeoutMs })
  return result.stdout.trim()
}

/**
 * Resolve a repository root from any path inside a Git worktree.
 * @param cwd - path inside the repository.
 * @returns the absolute repository root.
 */
export async function repositoryRoot(cwd: string): Promise<string> {
  return gitText(['rev-parse', '--show-toplevel'], cwd)
}

/**
 * Return the current commit, or null when the directory is not a repository.
 * @param cwd - repository working directory.
 * @returns the exact HEAD commit, or null when no repository HEAD exists.
 */
export async function currentCommit(cwd: string): Promise<string | null> {
  try {
    return await gitText(['rev-parse', '--verify', '--end-of-options', 'HEAD^{commit}'], cwd)
  } catch (error) {
    if (error instanceof UpdateV2Error
      && error.details.exitCode === 128
      && typeof error.details.stderr === 'string'
      && /not a git repository|needed a single revision|unknown revision|bad object/iu.test(error.details.stderr)) return null
    throw error
  }
}

/**
 * Return the current branch name, with detached HEAD represented as null.
 * @param cwd - repository working directory.
 * @returns the current branch name, or null for detached HEAD.
 */
export async function currentBranch(cwd: string): Promise<string | null> {
  const branch = await gitText(['branch', '--show-current'], cwd)
  return branch === '' ? null : branch
}

/**
 * Return whether a worktree contains tracked or untracked modifications.
 * @param cwd - repository working directory.
 * @returns whether the worktree has any dirty path.
 */
export async function worktreeDirty(cwd: string): Promise<boolean> {
  return (await dirtyPaths(cwd)).length > 0
}

/**
 * Return dirty paths except for explicitly owned generated prefixes.
 * @param cwd - repository working directory.
 * @param ignoredPrefixes - repository-relative prefixes owned by the updater.
 * @returns sorted unique dirty paths.
 */
export async function dirtyPaths(cwd: string, ignoredPrefixes: readonly string[] = []): Promise<string[]> {
  const result = await runGit(['status', '--porcelain=v1', '--untracked-files=all', '-z'], { cwd })
  const tokens = result.stdout.split('\0').filter(Boolean)
  const paths: string[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === undefined || token.length < 3) continue
    const status = token.slice(0, 2)
    const firstPath = token.slice(3)
    const rename = status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C'
    const secondPath = rename ? tokens[index + 1] : undefined
    if (rename && secondPath !== undefined) index += 1
    const changedPaths = secondPath === undefined ? [firstPath] : [firstPath, secondPath]
    for (const path of changedPaths) {
      if (!ignoredPrefixes.some(prefix => path === prefix || path.startsWith(prefix))) paths.push(path)
    }
  }
  return [...new Set(paths)].sort()
}

/**
 * Verify and normalize one commit-ish to a commit object ID.
 * @param cwd - repository working directory.
 * @param value - hexadecimal commit object ID or prefix.
 * @returns the resolved full commit object ID.
 */
export async function resolveCommit(cwd: string, value: string): Promise<string> {
  if (!/^[0-9a-fA-F]{4,128}$/u.test(value)) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `commit must be a hexadecimal object id: ${JSON.stringify(value)}`)
  }
  return gitText(['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`], cwd)
}

/**
 * Resolve a generated full ref name to one exact commit without accepting revision operators.
 * @param cwd - repository working directory.
 * @param ref - full Git ref name.
 * @returns the resolved full commit object ID.
 */
export async function resolveRefCommit(cwd: string, ref: string): Promise<string> {
  if (!/^refs\/[A-Za-z0-9._/-]+$/u.test(ref) || ref.includes('..') || ref.includes('@{') || ref.endsWith('/')) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `ref is not a safe full ref: ${JSON.stringify(ref)}`)
  }
  return gitText(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], cwd)
}

/**
 * Compute the common ancestor of two exact commits.
 * @param cwd - repository working directory.
 * @param left - first exact commit.
 * @param right - second exact commit.
 * @returns the unique common ancestor commit.
 */
export async function mergeBase(cwd: string, left: string, right: string): Promise<string> {
  const bases = (await gitText(['merge-base', '--all', left, right], cwd)).split('\n').filter(Boolean)
  if (bases.length !== 1) {
    throw new UpdateV2Error(
      'UPSTREAM_HISTORY_DIVERGED',
      `git returned ${String(bases.length)} merge bases; refusing to select one implicitly`,
      { left, right, count: bases.length },
    )
  }
  return bases[0] as string
}

/**
 * Return whether one exact commit is an ancestor of another.
 * @param cwd - repository working directory.
 * @param ancestor - possible ancestor commit.
 * @param descendant - possible descendant commit.
 * @returns whether the ancestor relation holds.
 */
export async function isAncestor(cwd: string, ancestor: string, descendant: string): Promise<boolean> {
  const result = await runGitResult(['merge-base', '--is-ancestor', ancestor, descendant], { cwd })
  if (result.exitCode === 0) return true
  if (result.exitCode === 1) return false
  throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', `git could not compare commit ancestry: ${result.stderr.trim()}`, {
    exitCode: result.exitCode,
    stderr: result.stderr.trim().slice(0, 4_000),
  })
}

/**
 * Return left-only and right-only commit counts for an exact relation.
 * @param cwd - repository working directory.
 * @param left - left side of the symmetric difference.
 * @param right - right side of the symmetric difference.
 * @returns commit counts unique to each side.
 */
export async function divergenceCounts(
  cwd: string,
  left: string,
  right: string,
): Promise<{ readonly leftOnly: number; readonly rightOnly: number }> {
  const output = await gitText(['rev-list', '--left-right', '--count', `${left}...${right}`], cwd)
  const values = output.split(/\s+/u).map(Number)
  if (values.length !== 2 || values.some(value => !Number.isInteger(value) || value < 0)) {
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', `git returned an invalid divergence count: ${JSON.stringify(output)}`)
  }
  return { leftOnly: values[0] as number, rightOnly: values[1] as number }
}

/**
 * Return the number of commits reachable from left but not right.
 * @param cwd - repository working directory.
 * @param left - commit whose reachable history is counted.
 * @param right - optional commit whose reachable history is excluded.
 * @returns the reachable commit count.
 */
export async function commitCount(cwd: string, left: string, right?: string): Promise<number> {
  const range = right === undefined ? left : `${right}..${left}`
  const output = await gitText(['rev-list', '--count', range], cwd)
  const count = Number(output)
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', `git returned an invalid commit count: ${JSON.stringify(output)}`)
  }
  return count
}

/**
 * Return changed paths with rename/copy metadata and robust NUL parsing.
 * @param cwd - repository working directory.
 * @param from - exact diff base commit.
 * @param to - exact diff target commit.
 * @returns changed path records in Git's reported order.
 */
export async function diffNameStatus(
  cwd: string,
  from: string,
  to: string,
): Promise<GitPathChange[]> {
  const result = await runGit([
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--name-status',
    '--find-renames=50%',
    '--find-copies=50%',
    '-z',
    from,
    to,
    '--',
  ], { cwd })
  const tokens = result.stdout.split('\0')
  const changes: GitPathChange[] = []
  for (let index = 0; index < tokens.length;) {
    const status = tokens[index]
    index += 1
    if (status === undefined || status === '') continue
    const path = tokens[index]
    index += 1
    if (path === undefined || path === '') {
      throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'git returned a malformed NUL-delimited path record')
    }
    const kind = status[0] ?? ''
    const renamed = kind === 'R' || kind === 'C'
    const nextPath = renamed ? tokens[index] : undefined
    if (renamed) index += 1
    if (renamed && (nextPath === undefined || nextPath === '')) {
      throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'git returned a malformed rename record')
    }
    const similarityText = status.slice(1)
    const similarity = similarityText === '' ? null : Number(similarityText)
    changes.push({
      status,
      oldPath: renamed ? path : null,
      path: renamed ? nextPath as string : path,
      similarity: similarity === null || !Number.isFinite(similarity) ? null : similarity,
    })
  }
  return changes
}

/**
 * Return path names from one exact diff without rename folding.
 * @param cwd - repository working directory.
 * @param from - exact diff base commit.
 * @param to - exact diff target commit.
 * @returns changed repository-relative paths.
 */
export async function diffNames(cwd: string, from: string, to: string): Promise<string[]> {
  const result = await runGit(['diff', '--name-only', '--no-renames', '-z', from, to, '--'], { cwd })
  return result.stdout.split('\0').filter(Boolean)
}

/**
 * Return unresolved index paths from the current worktree.
 * @param cwd - repository working directory.
 * @returns repository-relative paths with unresolved index conflicts.
 */
export async function unmergedPaths(cwd: string): Promise<string[]> {
  const result = await runGit(['diff', '--name-only', '--diff-filter=U', '-z', '--'], { cwd })
  return result.stdout.split('\0').filter(Boolean)
}

/**
 * Fetch one configured ref without adding or changing a named remote.
 * @param cwd - repository working directory.
 * @param source - validated upstream URL and full ref.
 * @returns the exact fetched commit object ID.
 */
export async function fetchTarget(cwd: string, source: { readonly url: string; readonly ref: string }): Promise<string> {
  await runGit([
    'fetch',
    '--no-tags',
    '--no-prune',
    '--no-recurse-submodules',
    source.url,
    source.ref,
  ], { cwd })
  return gitText(['rev-parse', '--verify', '--end-of-options', 'FETCH_HEAD^{commit}'], cwd)
}

/**
 * Parse Git and configured merge-driver diagnostics into repository-relative paths.
 * @param output - combined stdout and stderr from a merge simulation.
 * @returns unique, sorted paths named by Git or a translation-pairing merge driver.
 */
export function parseMergeSimulationConflictPaths(output: string): string[] {
  const paths: string[] = []
  for (const rawLine of output.split('\n')) {
    const line = rawLine.replace(/\r$/u, '')
    const gitPath = line.match(/^CONFLICT \([^)]*\): .* in (.+)$/u)?.[1]
      ?? line.match(/^      (.+)$/u)?.[1]
    if (gitPath !== undefined && gitPath !== '') {
      paths.push(gitPath)
      continue
    }
    const contentPath = line.match(/^merge-translation-pairing: (.+) has content conflicts$/u)?.[1]
    if (contentPath !== undefined && contentPath !== '') {
      paths.push(contentPath)
      continue
    }
    const structuralPaths = line.match(
      /^merge-translation-pairing: (.+) clean merges diverge structurally:/u,
    )?.[1]
    if (structuralPaths !== undefined && structuralPaths !== '') {
      paths.push(...structuralPaths.split(' and ').filter(Boolean))
      continue
    }
    const invalidRecordPath = line.match(
      /^merge-translation-pairing: (?:ancestor|current|other) (.+) is not a valid two-hash pairing record$/u,
    )?.[1]
    if (invalidRecordPath !== undefined && invalidRecordPath !== '') {
      paths.push(invalidRecordPath)
    }
  }
  return [...new Set(paths)].sort()
}

/**
 * Simulate a two-parent merge without changing any ref or worktree.
 * @param cwd - repository working directory.
 * @param customHead - custom commit used as the first parent.
 * @param upstreamHead - upstream commit used as the second parent.
 * @returns merge cleanliness, diagnostics, and conflicted paths.
 */
export async function simulateMerge(
  cwd: string,
  customHead: string,
  upstreamHead: string,
): Promise<{ readonly clean: boolean; readonly output: string; readonly conflictedPaths: readonly string[] }> {
  const result = await runGitResult(['merge-tree', '--write-tree', customHead, upstreamHead], {
    cwd,
    timeoutMs: DEFAULT_GIT_TIMEOUT_MS,
  })
  const output = `${result.stdout}${result.stderr}`.trim()
  const conflictedPaths = parseMergeSimulationConflictPaths(output)
  return {
    clean: result.exitCode === 0 && !result.timedOut,
    output,
    conflictedPaths,
  }
}

/**
 * Create an isolated candidate branch and worktree from an exact custom commit.
 * @param cwd - repository working directory.
 * @param branch - candidate branch name.
 * @param worktree - candidate worktree path.
 * @param customHead - exact commit used to create the candidate.
 */
export async function addWorktree(
  cwd: string,
  branch: string,
  worktree: string,
  customHead: string,
): Promise<void> {
  await runGit(['-c', `core.hooksPath=${DISABLED_HOOKS_PATH}`, 'worktree', 'add', '-b', branch, worktree, customHead], { cwd })
}

/**
 * Remove an isolated worktree after its caller has stopped the candidate.
 * @param cwd - repository working directory.
 * @param worktree - candidate worktree path.
 */
export async function removeWorktree(cwd: string, worktree: string): Promise<void> {
  await runGit(['worktree', 'remove', '--force', '--', worktree], { cwd })
}

/**
 * Delete one candidate branch only when its ref still names the expected commit.
 * @param cwd - repository working directory.
 * @param branch - candidate branch name.
 * @param expectedCommit - commit that must still be named by the branch.
 */
export async function deleteBranch(cwd: string, branch: string, expectedCommit: string): Promise<void> {
  const ref = `refs/heads/${branch}`
  if (!/^refs\/heads\/[A-Za-z0-9._/-]+$/u.test(ref) || ref.includes('..') || ref.includes('@{') || ref.endsWith('/')) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `candidate branch is not a safe ref: ${JSON.stringify(branch)}`)
  }
  const result = await runGitResult(['update-ref', '-d', '--no-deref', ref, expectedCommit], { cwd })
  if (result.exitCode !== 0) {
    throw new UpdateV2Error('UPSTREAM_STALE', `candidate branch moved before ownership-safe deletion: ${branch}`, {
      exitCode: result.exitCode,
      stderr: result.stderr.trim().slice(0, 4_000),
    })
  }
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value) <= maxBytes) return value
  let low = 0
  let high = value.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (Buffer.byteLength(value.slice(0, middle)) <= maxBytes) low = middle
    else high = middle - 1
  }
  return value.slice(0, low)
}
