/** Validated `.upstream` documents, hashes, locks, and repository paths. */

import { randomBytes, createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { hostname } from 'node:os'
import { access, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { UpdateV2Error } from './errors.ts'
import { currentCommit, gitText, isAncestor, resolveCommit, runProcess } from './git.ts'
import type {
  BaseDocument,
  CustomInvariantManifest,
  IntegrationState,
  MigrationManifest,
  PatchLedger,
  ProtectedPathPolicy,
  ToolchainIdentity,
  UpdateV2Config,
  UpstreamSource,
} from './types.ts'
import { UPSTREAM_SCHEMA_VERSION } from './types.ts'

/** Default source used when a repository's checked-in config selects upstream. */
export const DEFAULT_UPSTREAM_URL = 'https://github.com/ricardoakinaga-dev/deepseek-harness.git'
/** Default branch ref used by the public updater. */
export const DEFAULT_UPSTREAM_REF = 'refs/heads/master'
/** Relative state directory owned by the updater. */
export const DEFAULT_STATE_DIRECTORY = '.upstream'
/** Relative ignored worktree directory owned by the updater. */
export const DEFAULT_WORKTREE_DIRECTORY = '.worktrees/upstream-v2'
/** Maximum duration for one Git or gate process in the default config. */
export const DEFAULT_COMMAND_TIMEOUT_MS = 120_000

/** Repository-relative outputs owned by the updater and excluded from clean-worktree checks. */
export const UPSTREAM_OWNED_GENERATED_PATHS = [
  '.upstream/state.json',
  '.upstream/lock.json',
  '.upstream/evidence/',
  '.upstream/history/',
  'docs/engineering/upstream-reconciliation/current-divergence.md',
  'docs/engineering/upstream-reconciliation/current-divergence.zh.md',
] as const

interface UpdateLockContext {
  readonly path: string
  readonly integrationId: string
  readonly nonce: string
}

const updateLockContext = new AsyncLocalStorage<UpdateLockContext>()

/**
 * Return repository-relative outputs owned by the updater for one configuration.
 * @param config - updater configuration whose generated paths are owned.
 * @returns normalized repository-relative owned prefixes.
 */
export function updaterOwnedPaths(config: UpdateV2Config): readonly string[] {
  const stateDirectory = config.stateDirectory.replaceAll('\\', '/').replace(/\/+$/u, '')
  const worktree = config.worktreeDirectory.replaceAll('\\', '/').replace(/\/+$/u, '')
  return [...new Set([
    ...UPSTREAM_OWNED_GENERATED_PATHS,
    `${stateDirectory}/state.json`,
    `${stateDirectory}/lock.json`,
    `${stateDirectory}/evidence/`,
    `${stateDirectory}/history/`,
    `${worktree}/`,
  ])]
}

/**
 * Return repository paths whose contents define the reconciliation policy.
 * @param config - updater configuration containing the state directory.
 * @returns normalized policy and state prefixes.
 */
export function reconciliationControlPlanePaths(config: UpdateV2Config): readonly string[] {
  const stateDirectory = config.stateDirectory.replaceAll('\\', '/').replace(/\/+$/u, '')
  return [...new Set([
    '.upstream/',
    `${stateDirectory}/`,
    'docs/engineering/upstream-reconciliation/current-divergence.md',
    'docs/engineering/upstream-reconciliation/current-divergence.zh.md',
  ])]
}

/**
 * Return exact checked-in control-plane files that a candidate must preserve.
 * @param config - updater configuration naming the policy manifests.
 * @returns repository-relative control-plane file paths.
 */
export function reconciliationControlPlaneFiles(config: UpdateV2Config): readonly string[] {
  const stateDirectory = config.stateDirectory.replaceAll('\\', '/').replace(/\/+$/u, '')
  return [...new Set([
    '.upstream/config.json',
    `${stateDirectory}/${config.customInvariants}`,
    `${stateDirectory}/${config.patchLedger}`,
    `${stateDirectory}/${config.protectedPathPolicy}`,
    `${stateDirectory}/${config.migrations}`,
  ])]
}

/**
 * Verify that an accepted base still belongs to the configured repository history and source.
 * @param root - custom repository root to inspect.
 * @param documents - configuration and accepted-base documents.
 */
export async function assertIntegratedBaseBinding(root: string, documents: Pick<RepositoryDocuments, 'config' | 'base'>): Promise<void> {
  const base = documents.base
  if (base.integratedCommit === null) return
  if (base.repository !== documents.config.repository || base.branch !== documents.config.branch) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'base.json repository or branch does not match config.json')
  }
  if (base.upstream === null
    || base.upstream.url !== documents.config.upstream.url
    || base.upstream.ref !== documents.config.upstream.ref) {
    throw new UpdateV2Error('UPSTREAM_BASE_REQUIRED', 'configured upstream source changed; explicitly reinitialize the integrated base before continuing')
  }
  const head = await currentCommit(root)
  if (head === null) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'repository has no commit at HEAD')
  await resolveCommit(root, base.integratedCommit)
  if (!await isAncestor(root, base.integratedCommit, head)) {
    throw new UpdateV2Error('UPSTREAM_HISTORY_DIVERGED', 'integrated base is not an ancestor of the current custom HEAD')
  }
  if (base.customHeadAtIntegration !== null) {
    await resolveCommit(root, base.customHeadAtIntegration)
    if (!await isAncestor(root, base.customHeadAtIntegration, head)) {
      throw new UpdateV2Error('UPSTREAM_HISTORY_DIVERGED', 'base.json customHeadAtIntegration is not an ancestor of the current custom HEAD')
    }
  }
  if (base.integrationCommit !== null) {
    await resolveCommit(root, base.integrationCommit)
    if (!await isAncestor(root, base.integrationCommit, head)) {
      throw new UpdateV2Error('UPSTREAM_HISTORY_DIVERGED', 'base.json integrationCommit is not an ancestor of the current custom HEAD')
    }
  }
}

/** All validated repository documents loaded together. */
export interface RepositoryDocuments {
  readonly config: UpdateV2Config
  readonly base: BaseDocument
  readonly invariants: CustomInvariantManifest
  readonly ledger: PatchLedger
  readonly protectedPaths: ProtectedPathPolicy
  readonly migrations: MigrationManifest
  readonly state: IntegrationState | null
  readonly stateDirectory: string
  readonly evidenceDirectory: string
  readonly historyDirectory: string
}

/**
 * Return a safe default configuration for scaffolding tests or a new repo.
 * @returns a validated default updater configuration.
 */
export function defaultConfig(): UpdateV2Config {
  return {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    repository: 'ricardoakinaga-dev/deepseek-harness-v2',
    branch: 'master',
    remoteName: 'upstream',
    upstream: { url: DEFAULT_UPSTREAM_URL, ref: DEFAULT_UPSTREAM_REF },
    stateDirectory: DEFAULT_STATE_DIRECTORY,
    worktreeDirectory: DEFAULT_WORKTREE_DIRECTORY,
    integrationBranchPrefix: 'integration/upstream',
    protectedPathPolicy: 'protected-paths.json',
    patchLedger: 'patch-ledger.json',
    customInvariants: 'custom-invariants.json',
    migrations: 'migrations.json',
    maxCommandMs: DEFAULT_COMMAND_TIMEOUT_MS,
    maxAutoRisk: 'MEDIUM',
    validationProfile: 'local-focused',
    promotionPolicy: 'explicit-confirmation',
    autoResolveCategories: ['DOCS', 'TESTS', 'TOOLING'],
  }
}

/**
 * Create a fresh uninitialized base document.
 * @returns an empty integrated-base document.
 */
export function emptyBase(): BaseDocument {
  return {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    repository: 'ricardoakinaga-dev/deepseek-harness-v2',
    branch: 'master',
    integratedCommit: null,
    integratedAt: null,
    integrationCommit: null,
    customHeadAtIntegration: null,
    upstream: null,
  }
}

/**
 * Create an empty integration state used before any updater run.
 * @returns a fresh discovered integration state.
 */
export function emptyIntegrationState(): IntegrationState {
  return {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    integrationId: null,
    status: 'DISCOVERED',
    customHead: null,
    baseCommit: null,
    upstream: null,
    mergeBase: null,
    candidateBranch: null,
    candidateWorktree: null,
    candidateMergeCommit: null,
    candidateCommit: null,
    evidenceDirectory: null,
    conflicts: [],
    staleReason: null,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Resolve a repository-relative path while rejecting traversal and absolutes.
 * @param root - repository root that owns the path.
 * @param value - clean repository-relative path.
 * @param label - operator-facing name for the path.
 * @returns the resolved absolute path.
 */
export function resolveRepositoryPath(root: string, value: string, label: string): string {
  if (isAbsolute(value) || value === '' || value.trim() !== value) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} must be a clean relative path`)
  }
  const resolvedRoot = resolve(root)
  const target = resolve(resolvedRoot, value)
  const rel = relative(resolvedRoot, target)
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} must remain below the repository root`)
  }
  if (rel === '.git' || rel.startsWith(`.git${sep}`)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} cannot be inside the Git metadata directory`)
  }
  return target
}

/**
 * Resolve an updater worktree path and keep it separate from `.upstream`.
 * @param root - repository root that owns the worktree.
 * @param config - updater configuration naming the worktree and state paths.
 * @returns the resolved absolute worktree path.
 */
export function resolveWorktreePath(root: string, config: UpdateV2Config): string {
  const worktree = resolveRepositoryPath(root, config.worktreeDirectory, 'worktreeDirectory')
  const state = resolveRepositoryPath(root, config.stateDirectory, 'stateDirectory')
  if (worktree === state || worktree.startsWith(`${state}${sep}`) || state.startsWith(`${worktree}${sep}`)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'worktreeDirectory cannot overlap stateDirectory')
  }
  return worktree
}

/**
 * Reject symlinked components before the updater writes below a repository path.
 * @param root - repository root that owns the path.
 * @param target - resolved path that the updater will inspect or write.
 * @param label - operator-facing name for the path.
 * @returns a promise that resolves when every existing component is non-symbolic.
 */
export async function assertNoSymlinkPath(root: string, target: string, label: string): Promise<void> {
  const resolvedRoot = resolve(root)
  const resolvedTarget = resolve(target)
  try {
    if ((await lstat(resolvedRoot)).isSymbolicLink()) {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} root is a symlink: ${resolvedRoot}`)
    }
  } catch (cause) {
    if (cause instanceof UpdateV2Error) throw cause
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} root cannot be inspected: ${resolvedRoot}`, {}, cause)
  }
  const targetRelative = relative(resolvedRoot, resolvedTarget)
  if (targetRelative === '..' || targetRelative.startsWith(`..${sep}`) || isAbsolute(targetRelative)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} must remain below the repository root`)
  }
  let current = resolvedRoot
  for (const component of targetRelative.split(sep).filter(Boolean)) {
    current = join(current, component)
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} contains a symlink: ${current}`)
      }
    } catch (cause) {
      if (cause instanceof UpdateV2Error) throw cause
      if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} cannot be inspected: ${current}`, {}, cause)
    }
  }
}

/**
 * Validate the configured source and numeric process policy.
 * @param value - decoded configuration value to validate.
 * @returns the typed updater configuration.
 */
export function validateConfig(value: unknown): UpdateV2Config {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'config.json has an unsupported schemaVersion')
  }
  const upstream = value.upstream
  if (!isRecord(upstream) || typeof upstream.url !== 'string' || typeof upstream.ref !== 'string') {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'config.json upstream must contain url and ref')
  }
  validateSource({ url: upstream.url, ref: upstream.ref })
  const repository = stringField(value, 'repository')
  const branch = stringField(value, 'branch')
  const remoteName = stringField(value, 'remoteName')
  const stateDirectory = stringField(value, 'stateDirectory')
  const worktreeDirectory = stringField(value, 'worktreeDirectory')
  const integrationBranchPrefix = stringField(value, 'integrationBranchPrefix')
  const protectedPathPolicy = stringField(value, 'protectedPathPolicy')
  const patchLedger = stringField(value, 'patchLedger')
  const customInvariants = stringField(value, 'customInvariants')
  const migrations = stringField(value, 'migrations')
  for (const [label, path] of [
    ['stateDirectory', stateDirectory],
    ['worktreeDirectory', worktreeDirectory],
    ['protectedPathPolicy', protectedPathPolicy],
    ['patchLedger', patchLedger],
    ['customInvariants', customInvariants],
    ['migrations', migrations],
  ] as const) validateRelativeSpec(path, label)
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/u.test(remoteName)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'remoteName is not a safe Git remote name')
  }
  if (!/^[A-Za-z0-9._/-]+$/u.test(branch) || branch.includes('..') || branch.includes('@{') || branch.endsWith('/')) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'branch is not a safe Git branch name')
  }
  if (!/^[A-Za-z0-9._/-]+$/u.test(integrationBranchPrefix) || integrationBranchPrefix.includes('..') || integrationBranchPrefix.includes('@{') || integrationBranchPrefix.endsWith('/')) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'integrationBranchPrefix is not a safe Git branch prefix')
  }
  const maxCommandMs = value.maxCommandMs
  if (typeof maxCommandMs !== 'number' || !Number.isSafeInteger(maxCommandMs) || maxCommandMs < 1_000 || maxCommandMs > 3_600_000) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'maxCommandMs must be an integer between 1000 and 3600000')
  }
  if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(String(value.maxAutoRisk))) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'maxAutoRisk must be LOW, MEDIUM, HIGH, or CRITICAL')
  }
  const validationProfile = stringField(value, 'validationProfile')
  if (value.promotionPolicy !== 'explicit-confirmation') {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'promotionPolicy must be explicit-confirmation')
  }
  if (!Array.isArray(value.autoResolveCategories)
    || value.autoResolveCategories.some(category => !isPathCategory(category))) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'autoResolveCategories must be an array of strings')
  }
  return {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    repository,
    branch,
    remoteName,
    upstream: { url: upstream.url, ref: upstream.ref },
    stateDirectory,
    worktreeDirectory,
    integrationBranchPrefix,
    protectedPathPolicy,
    patchLedger,
    customInvariants,
    migrations,
    maxCommandMs,
    maxAutoRisk: value.maxAutoRisk as UpdateV2Config['maxAutoRisk'],
    validationProfile,
    promotionPolicy: 'explicit-confirmation',
    autoResolveCategories: value.autoResolveCategories as UpdateV2Config['autoResolveCategories'],
  }
}

/**
 * Validate a source URL/ref before either is passed to Git.
 * @param source - upstream URL and full ref to validate.
 */
export function validateSource(source: UpstreamSource): void {
  let parsed: URL
  try {
    parsed = new URL(source.url)
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `upstream url is invalid: ${JSON.stringify(source.url)}`, {}, cause)
  }
  if (!['https:', 'ssh:', 'git:', 'file:'].includes(parsed.protocol)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `upstream url protocol is not allowed: ${parsed.protocol}`)
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'upstream url must not embed credentials')
  }
  if (!/^refs\/(heads|tags)\/[A-Za-z0-9._/-]+$/u.test(source.ref)
    || source.ref.includes('..')
    || source.ref.includes('@{')
    || source.ref.includes('//')
    || source.ref.includes('/./')
    || source.ref.startsWith('./')
    || source.ref.endsWith('/')) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `upstream ref is not a safe full ref: ${JSON.stringify(source.ref)}`)
  }
}

/**
 * Apply command-line source overrides without writing them to config.json.
 * @param config - persisted updater configuration.
 * @param upstreamUrl - optional replacement upstream URL.
 * @param upstreamRef - optional replacement full upstream ref.
 * @returns a configuration with the validated effective source.
 */
export function overrideConfig(
  config: UpdateV2Config,
  upstreamUrl: string | undefined,
  upstreamRef: string | undefined,
): UpdateV2Config {
  const source = {
    url: upstreamUrl ?? config.upstream.url,
    ref: upstreamRef ?? config.upstream.ref,
  }
  validateSource(source)
  return { ...config, upstream: source }
}

/**
 * Load and validate all required `.upstream` documents.
 * @param root - repository root containing the updater state.
 * @param configOverride - optional already-validated configuration.
 * @returns the complete repository document set and resolved paths.
 */
export async function loadDocuments(root: string, configOverride?: UpdateV2Config): Promise<RepositoryDocuments> {
  const configuredRoot = resolve(root)
  const configPath = resolveRepositoryPath(configuredRoot, DEFAULT_STATE_DIRECTORY, 'stateDirectory')
  await assertNoSymlinkPath(configuredRoot, configPath, 'stateDirectory')
  const config = configOverride ?? validateConfig(await readJsonFile(resolve(configPath, 'config.json'), 'config.json'))
  const stateDirectory = resolveRepositoryPath(configuredRoot, config.stateDirectory, 'stateDirectory')
  const worktreeDirectory = resolveWorktreePath(configuredRoot, config)
  await assertNoSymlinkPath(configuredRoot, stateDirectory, 'stateDirectory')
  await assertNoSymlinkPath(configuredRoot, worktreeDirectory, 'worktreeDirectory')
  const configuredFiles = [
    [resolve(configPath, 'config.json'), 'config.json'],
    [resolve(stateDirectory, 'base.json'), 'base.json'],
    [resolve(stateDirectory, config.customInvariants), config.customInvariants],
    [resolve(stateDirectory, config.patchLedger), config.patchLedger],
    [resolve(stateDirectory, config.protectedPathPolicy), config.protectedPathPolicy],
    [resolve(stateDirectory, config.migrations), config.migrations],
    [resolve(stateDirectory, 'state.json'), 'state.json'],
    [resolve(stateDirectory, 'evidence'), 'evidence directory'],
    [resolve(stateDirectory, 'history'), 'history directory'],
  ] as const
  for (const [path, label] of configuredFiles) await assertNoSymlinkPath(configuredRoot, path, label)
  const rawBase = await readOptionalJson(resolve(stateDirectory, 'base.json'), 'base.json')
  const base = rawBase === null ? emptyBase() : validateBase(rawBase)
  const invariants = validateInvariants(await readJsonFile(resolve(stateDirectory, config.customInvariants), config.customInvariants))
  const ledger = validateLedger(await readJsonFile(resolve(stateDirectory, config.patchLedger), config.patchLedger))
  const protectedPaths = validateProtected(
    await readJsonFile(resolve(stateDirectory, config.protectedPathPolicy), config.protectedPathPolicy),
  )
  const migrations = validateMigrations(await readJsonFile(resolve(stateDirectory, config.migrations), config.migrations))
  const rawState = await readOptionalJson(resolve(stateDirectory, 'state.json'), 'state.json')
  const parsedState = rawState === null ? null : validateState(rawState)
  const state = parsedState === null ? null : validateStateOwnership(configuredRoot, config, stateDirectory, parsedState)
  await assertNoSymlinkPath(configuredRoot, resolve(stateDirectory, 'evidence'), 'evidence directory')
  await assertNoSymlinkPath(configuredRoot, resolve(stateDirectory, 'history'), 'history directory')
  return {
    config,
    base,
    invariants,
    ledger,
    protectedPaths,
    migrations,
    state,
    stateDirectory,
    evidenceDirectory: resolve(stateDirectory, 'evidence'),
    historyDirectory: resolve(stateDirectory, 'history'),
  }
}

/**
 * Write a validated JSON document using atomic replacement.
 * @param path - destination path.
 * @param value - JSON-compatible document to serialize.
 * @param mode - file mode for the replacement.
 */
export async function writeJsonFile(path: string, value: unknown, mode = 0o644): Promise<void> {
  await writeFileAtomic(path, `${stableStringify(value)}\n`, { mode, dirMode: 0o755 })
}

/**
 * Persist one integration state while keeping it complete and parseable.
 * @param documents - loaded repository documents and updater paths.
 * @param state - integration state to persist.
 */
export async function writeIntegrationState(documents: RepositoryDocuments, state: IntegrationState): Promise<void> {
  await assertUpdateLockOwner(documents)
  await writeJsonFile(resolve(documents.stateDirectory, 'state.json'), state)
}

/**
 * Persist an updated base only after the caller has completed promotion.
 * @param documents - loaded repository documents and updater paths.
 * @param base - accepted integrated-base document.
 */
export async function writeBase(documents: RepositoryDocuments, base: BaseDocument): Promise<void> {
  await assertUpdateLockOwner(documents)
  await writeJsonFile(resolve(documents.stateDirectory, 'base.json'), base)
}

/**
 * Verify that the current async operation still owns the durable updater lock.
 * @param documents - loaded repository documents containing the lock path.
 */
export async function assertUpdateLockOwner(documents: RepositoryDocuments): Promise<void> {
  const context = updateLockContext.getStore()
  if (context === undefined || context.path !== resolve(documents.stateDirectory, 'lock.json')) {
    throw new UpdateV2Error('UPSTREAM_LOCK_HELD', 'upstream reconciliation mutation requires its active lock')
  }
  let lock: unknown
  try {
    lock = JSON.parse(await readFile(context.path, 'utf8')) as unknown
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_LOCK_HELD', 'upstream reconciliation lock disappeared during the operation', {}, cause)
  }
  if (!isRecord(lock) || lock.integrationId !== context.integrationId || lock.nonce !== context.nonce || lock.pid !== process.pid) {
    throw new UpdateV2Error('UPSTREAM_LOCK_HELD', 'upstream reconciliation lock ownership changed during the operation')
  }
}

/**
 * Return a stable SHA-256 digest of a JSON-compatible document.
 * @param value - JSON-compatible document to hash.
 * @returns the SHA-256 digest in hexadecimal form.
 */
export function documentDigest(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex')
}

/**
 * Return stable JSON with recursively sorted object keys for evidence hashes.
 * @param value - JSON-compatible value to serialize.
 * @returns canonical JSON text.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortJson(value))
}

/**
 * Read toolchain versions without allowing missing optional tools to hide Git evidence.
 * @param root - repository root used for tool invocation.
 * @param timeoutMs - maximum lifetime for each tool query.
 * @returns recorded Node, Git, platform, and package-manager identity.
 */
export async function toolchainIdentity(root: string, timeoutMs: number): Promise<ToolchainIdentity> {
  const git = await gitText(['--version'], root, timeoutMs).catch(() => 'unavailable')
  const packageManagerResult = await runProcess('pnpm', ['--version'], { cwd: root, timeoutMs }).catch(() => null)
  return {
    node: process.version,
    git,
    platform: `${process.platform}/${process.arch}`,
    packageManager: packageManagerResult?.exitCode === 0 ? packageManagerResult.stdout.trim() : 'unavailable',
  }
}

/**
 * Acquire the updater lock and release only the lock owned by this process/id.
 * @param documents - loaded repository documents containing the lock directory.
 * @param integrationId - identity recorded in the lock.
 * @param operation - mutation to run while the lock is held.
 * @returns the operation result.
 */
export async function withUpdateLock<T>(
  documents: RepositoryDocuments,
  integrationId: string,
  operation: () => Promise<T>,
): Promise<T> {
  await mkdir(documents.stateDirectory, { recursive: true, mode: 0o755 })
  const lockPath = resolve(documents.stateDirectory, 'lock.json')
  const lock = {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    integrationId,
    nonce: randomBytes(16).toString('hex'),
    pid: process.pid,
    host: hostname(),
    createdAt: new Date().toISOString(),
  }
  try {
    await writeFile(lockPath, `${stableStringify(lock)}\n`, { flag: 'wx', mode: 0o600 })
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException | null)?.code
    if (code === 'EEXIST') {
      let owner = 'unknown'
      try {
        owner = (await readFile(lockPath, 'utf8')).trim()
      } catch {
        owner = 'unreadable'
      }
      throw new UpdateV2Error('UPSTREAM_LOCK_HELD', `upstream reconciliation lock is held: ${owner}`)
    }
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', `cannot create updater lock at ${lockPath}`, {}, cause)
  }
  try {
    return await updateLockContext.run({ path: lockPath, integrationId, nonce: lock.nonce }, operation)
  } finally {
    let owned = false
    try {
      const current = JSON.parse(await readFile(lockPath, 'utf8')) as { integrationId?: unknown; nonce?: unknown; pid?: unknown }
      owned = current.integrationId === integrationId && current.nonce === lock.nonce && current.pid === process.pid
    } catch {
      owned = false
    }
    if (owned) await rm(lockPath, { force: true })
  }
}

/**
 * Create the standard state tree and checked-in manifests for a new repository.
 * @param root - repository root where the state tree is created.
 * @returns the loaded initialized repository documents.
 */
export async function writeDefaultDocuments(root: string): Promise<RepositoryDocuments> {
  const configuredRoot = resolve(root)
  const config = defaultConfig()
  const stateDirectory = resolveRepositoryPath(configuredRoot, config.stateDirectory, 'stateDirectory')
  await mkdir(resolve(stateDirectory, 'history'), { recursive: true, mode: 0o755 })
  await mkdir(resolve(stateDirectory, 'evidence'), { recursive: true, mode: 0o755 })
  await writeJsonFile(resolve(stateDirectory, 'config.json'), config)
  await writeJsonFile(resolve(stateDirectory, 'base.json'), emptyBase())
  await writeJsonFile(resolve(stateDirectory, config.customInvariants), { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries: [] })
  await writeJsonFile(resolve(stateDirectory, config.patchLedger), { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries: [] })
  await writeJsonFile(resolve(stateDirectory, config.protectedPathPolicy), { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries: [] })
  await writeJsonFile(resolve(stateDirectory, config.migrations), { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries: [] })
  return loadDocuments(configuredRoot)
}

async function readJsonFile(path: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT') throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} is missing at ${path}`)
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} is not valid JSON`, {}, cause)
  }
}

async function readOptionalJson(path: string, label: string): Promise<unknown> {
  try {
    await access(path)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} cannot be read`, {}, cause)
  }
  return readJsonFile(path, label)
}

function validateBase(value: unknown): BaseDocument {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION
    || typeof value.repository !== 'string' || typeof value.branch !== 'string'
    || !isNullableString(value.integratedCommit)
    || !isNullableString(value.integratedAt)
    || !isNullableString(value.integrationCommit)
    || !isNullableString(value.customHeadAtIntegration)
    || (value.upstream !== null && !isRecord(value.upstream))) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'base.json is malformed')
  }
  const upstream = value.upstream
  if (value.integratedCommit === null
    && (value.integratedAt !== null || value.integrationCommit !== null || value.customHeadAtIntegration !== null || upstream !== null)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'uninitialized base.json must contain only null integration fields')
  }
  if (value.integratedCommit !== null
    && (value.integratedAt === null || value.customHeadAtIntegration === null || upstream === null)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'initialized base.json must contain integration time, custom HEAD, and source')
  }
  if (!isNullableCommit(value.integratedCommit) || !isNullableCommit(value.integrationCommit)
    || !isNullableCommit(value.customHeadAtIntegration)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'base.json contains an invalid commit object id')
  }
  if (upstream !== null) {
    if (typeof upstream.url !== 'string' || typeof upstream.ref !== 'string') {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'base.json upstream is malformed')
    }
    validateSource({ url: upstream.url, ref: upstream.ref })
  }
  return {
    schemaVersion: UPSTREAM_SCHEMA_VERSION,
    repository: value.repository,
    branch: value.branch,
    integratedCommit: value.integratedCommit,
    integratedAt: value.integratedAt,
    integrationCommit: value.integrationCommit,
    customHeadAtIntegration: value.customHeadAtIntegration,
    upstream: upstream === null ? null : { url: upstream.url as string, ref: upstream.ref as string },
  }
}

function validateInvariants(value: unknown): CustomInvariantManifest {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION || !Array.isArray(value.entries)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'custom-invariants.json is malformed')
  }
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.description !== 'string'
      || !['critical', 'high', 'medium'].includes(String(entry.severity))
      || typeof entry.area !== 'string' || typeof entry.owner !== 'string'
      || !['active', 'deferred'].includes(String(entry.status))
      || !Array.isArray(entry.command) || entry.command.length === 0
      || entry.command.some(item => typeof item !== 'string' || item === '')
      || !Array.isArray(entry.testFiles) || entry.testFiles.some(item => typeof item !== 'string' || item === '')
      || !Array.isArray(entry.protectedPaths) || entry.protectedPaths.some(item => typeof item !== 'string' || item === '')
      || typeof entry.critical !== 'boolean') {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `custom-invariants entry ${String(index)} is malformed`)
    }
    for (const testFile of entry.testFiles as unknown[]) validateRelativeSpec(testFile, `custom-invariants entry ${String(index)} testFiles`)
    for (const protectedPath of entry.protectedPaths as unknown[]) validateRelativeSpec(protectedPath, `custom-invariants entry ${String(index)} protectedPaths`)
    return {
      id: entry.id,
      description: entry.description,
      severity: entry.severity as CustomInvariantManifest['entries'][number]['severity'],
      area: entry.area,
      owner: entry.owner,
      status: entry.status as CustomInvariantManifest['entries'][number]['status'],
      command: entry.command as string[],
      testFiles: entry.testFiles as string[],
      protectedPaths: entry.protectedPaths as string[],
      critical: entry.critical,
    }
  })
  return { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries }
}

function validateLedger(value: unknown): PatchLedger {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION || !Array.isArray(value.entries)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'patch-ledger.json is malformed')
  }
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.title !== 'string'
      || typeof entry.area !== 'string' || typeof entry.description !== 'string'
      || !Array.isArray(entry.paths) || entry.paths.some(path => typeof path !== 'string' || path === '')
      || typeof entry.introducedAt !== 'string' || !isNullableString(entry.upstreamBase)
      || !Array.isArray(entry.relatedInvariants) || entry.relatedInvariants.some(id => typeof id !== 'string')
      || !Array.isArray(entry.tests) || entry.tests.some(path => typeof path !== 'string')
      || !['AUTO_ACCEPT_UPSTREAM', 'ACCEPT_IF_INVARIANTS_PASS', 'MANUAL_RECONCILIATION', 'CUSTOM_AUTHORITATIVE_UNTIL_SUPERSEDED', 'DEPRECATED'].includes(String(entry.replacementPolicy))
      || !['active', 'partially-upstreamed', 'fully-upstreamed', 'deprecated'].includes(String(entry.status))) {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `patch-ledger entry ${String(index)} is malformed`)
    }
    for (const path of entry.paths as unknown[]) validateRelativeSpec(path, `patch-ledger entry ${String(index)} paths`)
    for (const path of entry.tests as unknown[]) validateRelativeSpec(path, `patch-ledger entry ${String(index)} tests`)
    return {
      id: entry.id,
      title: entry.title,
      area: entry.area,
      description: entry.description,
      paths: entry.paths as string[],
      introducedAt: entry.introducedAt,
      upstreamBase: entry.upstreamBase,
      relatedInvariants: entry.relatedInvariants as string[],
      tests: entry.tests as string[],
      replacementPolicy: entry.replacementPolicy as PatchLedger['entries'][number]['replacementPolicy'],
      status: entry.status as PatchLedger['entries'][number]['status'],
    }
  })
  return { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries }
}

function validateProtected(value: unknown): ProtectedPathPolicy {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION || !Array.isArray(value.entries)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'protected-paths.json is malformed')
  }
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.prefix !== 'string' || entry.prefix === ''
      || !['critical', 'high'].includes(String(entry.severity)) || typeof entry.reason !== 'string') {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `protected-path entry ${String(index)} is malformed`)
    }
    validateRelativeSpec(entry.prefix, `protected-path entry ${String(index)} prefix`)
    return {
      prefix: entry.prefix,
      severity: entry.severity as ProtectedPathPolicy['entries'][number]['severity'],
      reason: entry.reason,
    }
  })
  return { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries }
}

function validateMigrations(value: unknown): MigrationManifest {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION || !Array.isArray(value.entries)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'migrations.json is malformed')
  }
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !Array.isArray(entry.paths)
      || entry.paths.some(path => typeof path !== 'string' || path === '')
      || typeof entry.required !== 'boolean' || typeof entry.notes !== 'string') {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `migration entry ${String(index)} is malformed`)
    }
    for (const path of entry.paths as unknown[]) validateRelativeSpec(path, `migration entry ${String(index)} paths`)
    return {
      id: entry.id,
      paths: entry.paths as string[],
      required: entry.required,
      notes: entry.notes,
    }
  })
  return { schemaVersion: UPSTREAM_SCHEMA_VERSION, entries }
}

function validateState(value: unknown): IntegrationState {
  if (!isRecord(value) || value.schemaVersion !== UPSTREAM_SCHEMA_VERSION
    || !isNullableString(value.integrationId) || typeof value.status !== 'string'
    || !isNullableString(value.customHead) || !isNullableString(value.baseCommit)
    || (value.upstream !== null && !isRecord(value.upstream))
    || !isNullableString(value.mergeBase) || !isNullableString(value.candidateBranch)
    || !isNullableString(value.candidateWorktree) || !isNullableString(value.candidateMergeCommit)
    || !isNullableString(value.candidateCommit)
    || !isNullableString(value.evidenceDirectory) || !Array.isArray(value.conflicts)
    || value.conflicts.some(path => typeof path !== 'string') || !isNullableString(value.staleReason)
    || typeof value.updatedAt !== 'string') {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json is malformed')
  }
  const statuses: IntegrationState['status'][] = [
    'DISCOVERED', 'ANALYZED', 'PLANNED', 'MERGING', 'CONFLICTED', 'RECONCILED',
    'VERIFYING', 'VERIFIED', 'REJECTED', 'STALE', 'PROMOTED', 'ABORTED',
  ]
  if (!statuses.includes(value.status as IntegrationState['status'])) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `state.json has unknown status ${JSON.stringify(value.status)}`)
  }
  const upstream = value.upstream
  if (upstream !== null) {
    if (typeof upstream.url !== 'string' || typeof upstream.ref !== 'string'
      || typeof upstream.commit !== 'string' || typeof upstream.fetchedAt !== 'string') {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json upstream is malformed')
    }
    if (!isCommit(upstream.commit)) throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json upstream commit is malformed')
    validateSource({ url: upstream.url, ref: upstream.ref })
  }
  for (const [label, commit] of [
    ['customHead', value.customHead],
    ['baseCommit', value.baseCommit],
    ['mergeBase', value.mergeBase],
    ['candidateMergeCommit', value.candidateMergeCommit],
    ['candidateCommit', value.candidateCommit],
  ] as const) {
    if (!isNullableCommit(commit)) throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `state.json ${label} is not a full commit object id`)
  }
  return value as unknown as IntegrationState
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isCommit(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40,128}$/iu.test(value)
}

function isNullableCommit(value: unknown): value is string | null {
  return value === null || isCommit(value)
}

/**
 * Validate owned state paths and rebase them when a record is read from another worktree.
 * @param root - repository root that owns the current worktree.
 * @param config - updater configuration naming the owned worktree tree.
 * @param stateDirectory - resolved control-plane directory for the current worktree.
 * @param state - parsed integration state.
 * @returns the state with owned paths anchored to the current worktree.
 */
function validateStateOwnership(root: string, config: UpdateV2Config, stateDirectory: string, state: IntegrationState): IntegrationState {
  if (state.integrationId === null) {
    if (state.candidateBranch !== null || state.candidateWorktree !== null || state.evidenceDirectory !== null) {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json has candidate paths without an integrationId')
    }
    return state
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u.test(state.integrationId)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json integrationId is not safe')
  }
  const expectedEvidence = resolve(stateDirectory, 'evidence', state.integrationId)
  let normalized = state
  if (state.evidenceDirectory !== null) {
    const evidenceDirectory = rebaseOwnedStatePath(
      state.evidenceDirectory,
      expectedEvidence,
      resolve(stateDirectory, 'evidence'),
      state.integrationId,
    )
    if (evidenceDirectory === null) {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json evidenceDirectory is outside the updater evidence tree')
    }
    normalized = { ...normalized, evidenceDirectory }
  }
  const expectedWorktree = resolve(resolveWorktreePath(root, config), state.integrationId)
  if (state.candidateWorktree !== null) {
    const candidateWorktree = rebaseOwnedStatePath(
      state.candidateWorktree,
      expectedWorktree,
      resolveWorktreePath(root, config),
      state.integrationId,
    )
    if (candidateWorktree === null) {
      throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json candidateWorktree is outside the configured worktree tree')
    }
    normalized = { ...normalized, candidateWorktree }
  }
  if (normalized.candidateBranch !== null
    && normalized.candidateBranch !== `${config.integrationBranchPrefix}/${state.integrationId}`) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', 'state.json candidateBranch is not owned by the configured prefix')
  }
  return normalized
}

function rebaseOwnedStatePath(value: string, expected: string, parent: string, integrationId: string): string | null {
  const resolved = resolve(value)
  if (resolved === expected) return expected
  if (isAbsolute(value) && resolved.endsWith(`${sep}${basename(parent)}${sep}${integrationId}`)) return expected
  return null
}

function validateRelativeSpec(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value === '' || isAbsolute(value) || value.includes('\\')
    || value.includes('\0') || value === '.' || value.startsWith('./') || value.includes('//') || value.endsWith('/')
    || value === '.git' || value.startsWith('.git/') || /(^|\/)\.\.(?:\/|$)/u.test(value)) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${label} must be a safe repository-relative path`)
  }
}

function isPathCategory(value: unknown): boolean {
  return typeof value === 'string' && [
    'BUILD', 'TOOLING', 'DEPENDENCIES', 'TYPES', 'PUBLIC_API', 'SESSION', 'PERSISTENCE',
    'AGENT_LOOP', 'COMPACTION', 'SANDBOX', 'SECURITY', 'WORKFLOW', 'PROVIDER', 'CLI',
    'WEB', 'DOCS', 'TESTS', 'RELEASE', 'SCHEMA', 'OTHER',
  ].includes(value)
}

function stringField(value: Record<string, unknown>, key: string): string {
  const field = value[key]
  if (typeof field !== 'string' || field === '' || field.trim() !== field) {
    throw new UpdateV2Error('UPSTREAM_CONFIG_INVALID', `${key} must be a non-blank string`)
  }
  return field
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortJson(child)]),
  )
}
