/**
 * Validate and record the State-of-the-Art evidence ledger.
 *
 * The default `check` command reads only the required documents, the two
 * generated JSON records, and the current Git worktree. It never starts a
 * test, build, provider, or release command. `write` creates a fresh ledger
 * from an explicit JSON input file; `update` changes an existing current
 * ledger from an explicit partial input file.
 */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { parseArgs } from 'node:util'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { isEntry } from '../release/process.ts'

/** The directory that contains the generated readiness records. */
export const DEFAULT_ARTIFACT_ROOT = 'artifacts/engineering'

/** The evidence record file name. */
export const EVIDENCE_FILE = 'evidence.json'

/** The readiness record file name. */
export const READINESS_FILE = 'readiness.json'

/** The current State-of-the-Art evidence record version. */
export const EVIDENCE_SCHEMA_VERSION = 1

/** The current State-of-the-Art readiness record version. */
export const READINESS_SCHEMA_VERSION = 1

/** The algorithm used to bind records to the complete non-ignored worktree. */
export const FINGERPRINT_ALGORITHM = 'git-head-diff-untracked-sha256-v1'

/** The machine-readable program identifier carried by both records. */
export const PROGRAM_ID = 'state-of-the-art'

/** The nine readiness scorecard categories from the supplied program. */
export const READINESS_CATEGORIES = [
  'architecture',
  'security',
  'reliability',
  'performance',
  'cross-platform',
  'provider',
  'CLI',
  'DX',
  'release',
] as const

/** The thirteen required English Phase-0 document names. */
export const PHASE_ZERO_DOCUMENTS = [
  'current-architecture.md',
  'runtime-graph.md',
  'plugin-graph.md',
  'capability-graph.md',
  'security-boundaries.md',
  'cli-gap-analysis.md',
  'agent-management-gap-analysis.md',
  'workflow-gap-analysis.md',
  'cross-platform-gap-analysis.md',
  'performance-gap-analysis.md',
  'long-run-gap-analysis.md',
  'sdk-gap-analysis.md',
  'release-gap-analysis.md',
] as const

/** The eleven required English Phase-3 production-boundary document names. */
export const PHASE_THREE_DOCUMENTS = [
  '00-current-baseline.md',
  '01-quality-bar-and-classification.md',
  '02-runtime-and-capability-map.md',
  '03-plugin-isolation.md',
  '04-provider-qualification.md',
  '05-cross-platform-qualification.md',
  '06-workflow-and-session-lifecycle.md',
  '07-long-run-reliability.md',
  '08-release-data-and-performance.md',
  '09-knowledge-and-operations.md',
  '10-phase3-execution-plan.md',
] as const

/** The five required English current-state knowledge document names. */
export const KNOWLEDGE_DOCUMENTS = [
  'README.md',
  'architecture-current.md',
  'security-current.md',
  'testing-current.md',
  'release-current.md',
] as const

/** The required final-audit English and Chinese document paths. */
export const FINAL_AUDIT_DOCUMENTS = [
  'docs/engineering/state-of-the-art-final-audit.md',
  'docs/engineering/state-of-the-art-final-audit.zh.md',
  'docs/engineering/production-boundary/final-audit.md',
  'docs/engineering/production-boundary/final-audit.zh.md',
] as const

/** The accepted command result states. */
export const COMMAND_STATUSES = ['passed', 'failed', 'skipped', 'unavailable', 'not-run'] as const

/** The accepted claim states in the readiness scorecard. */
export const CLAIM_STATUSES = ['proven', 'failed', 'unavailable', 'not-run'] as const

/** The readiness classifications defined by the supplied program. */
export const READINESS_CLASSIFICATIONS = [
  'MVP',
  'Release Candidate',
  'Production Candidate',
  'Production Ready',
] as const

type CommandStatus = (typeof COMMAND_STATUSES)[number]
type ClaimStatus = (typeof CLAIM_STATUSES)[number]
type ReadinessCategory = (typeof READINESS_CATEGORIES)[number]
type ReadinessClassification = (typeof READINESS_CLASSIFICATIONS)[number]

/** Runtime details recorded with an evidence run. */
export interface PlatformInfo {
  readonly os: string
  readonly arch: string
  readonly node: string
}

/** Git identity used to bind a ledger to one checkout. */
export interface WorktreeIdentity {
  readonly commit: string
  readonly worktreeFingerprint: string
}

/** One command result supplied to `write` or `update`. */
export interface StateOfArtCommandInput {
  readonly id: string
  readonly category: ReadinessCategory
  readonly command: string
  readonly status: CommandStatus
  readonly startedAt: string
  readonly finishedAt: string
  readonly evidence: readonly string[]
  readonly artifactPaths: readonly string[]
  readonly reason?: string
}

/** One skipped or unavailable scorecard category. */
export interface SkippedCategoryInput {
  readonly category: ReadinessCategory
  readonly reason: string
  readonly evidenceRefs: readonly string[]
}

/** One explicit readiness claim, with references to its evidence. */
export interface ReadinessClaimInput {
  readonly category: ReadinessCategory
  readonly status: ClaimStatus
  readonly evidenceRefs: readonly string[]
}

/** The readiness decision supplied by the lead. */
export interface ReadinessInput {
  readonly classification: ReadinessClassification
  readonly claims: readonly ReadinessClaimInput[]
  readonly limitations: readonly string[]
}

/** Complete input accepted by `write`. */
export interface StateOfArtWriteInput {
  readonly commands: readonly StateOfArtCommandInput[]
  readonly artifacts: readonly string[]
  readonly skippedCategories: readonly SkippedCategoryInput[]
  readonly readiness: ReadinessInput
}

/** Partial input accepted by `update`. */
export interface StateOfArtUpdateInput {
  readonly commands?: readonly StateOfArtCommandInput[]
  readonly artifacts?: readonly string[]
  readonly skippedCategories?: readonly SkippedCategoryInput[]
  readonly readiness?: ReadinessInput
}

/** A hashed regular file recorded in the evidence ledger. */
export interface StateOfArtArtifact {
  readonly path: string
  readonly sha256: string
  readonly bytes: number
}

/** A normalized command result in the evidence ledger. */
export interface StateOfArtCommand extends StateOfArtCommandInput {}

/** A normalized skipped-category record in the evidence ledger. */
export interface SkippedCategory extends SkippedCategoryInput {}

/** A normalized readiness claim in the readiness ledger. */
export interface ReadinessClaim extends ReadinessClaimInput {}

/** The machine-readable evidence record. */
export interface StateOfArtEvidence {
  readonly schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
  readonly program: typeof PROGRAM_ID
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly createdAt: string
  readonly updatedAt: string
  readonly platform: PlatformInfo
  readonly commands: readonly StateOfArtCommand[]
  readonly artifacts: readonly StateOfArtArtifact[]
  readonly skippedCategories: readonly SkippedCategory[]
}

/** The machine-readable readiness record. */
export interface StateOfArtReadiness {
  readonly schemaVersion: typeof READINESS_SCHEMA_VERSION
  readonly program: typeof PROGRAM_ID
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly evidenceSha256: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly platform: PlatformInfo
  readonly classification: ReadinessClassification
  readonly claims: readonly ReadinessClaim[]
  readonly limitations: readonly string[]
}

/** The result printed by a successful check. */
export interface StateOfArtCheckReport {
  readonly status: 'valid'
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly classification: ReadinessClassification
  readonly commandCounts: Readonly<Record<CommandStatus, number>>
  readonly artifactCount: number
  readonly skippedCategories: readonly ReadinessCategory[]
  readonly platform: PlatformInfo
}

interface FileDigest {
  readonly sha256: string
  readonly bytes: number
}

interface NormalizedInput {
  readonly commands: readonly StateOfArtCommand[]
  readonly artifacts: readonly string[]
  readonly skippedCategories: readonly SkippedCategory[]
  readonly readiness: ReadinessInput
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const COMMIT_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const SECRET_PATTERN = new RegExp([
  'DEEPSEEK_API_KEY\\s*=',
  '(?:Bearer|Basic)\\s+[-A-Za-z0-9._~+/=]{20,}',
  'sk-[A-Za-z0-9]{20,}',
  '-----BEGIN [^-\\n]+ PRIVATE KEY-----',
].join('|'), 'i')
const PHASE_ZERO_ROOT = 'docs/engineering/v2-state-of-the-art'
const PHASE_THREE_ROOT = 'docs/engineering/production-boundary'
const KNOWLEDGE_ROOT = 'docs/knowledge'

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${context} must be a JSON object`)
  }
  return value as Record<string, unknown>
}

function assertKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  context: string,
): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in record))
  const unexpected = Object.keys(record).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) {
    const details = [...missing.map(key => `missing ${key}`), ...unexpected.map(key => `unexpected ${key}`)]
    throw new Error(`${context} has invalid fields: ${details.join(', ')}`)
  }
}

function nonEmptyString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${context} must be a non-empty string`)
  if (value.includes('\u0000')) throw new Error(`${context} must not contain NUL`)
  if (SECRET_PATTERN.test(value)) throw new Error(`${context} looks like it contains a credential; record sanitized metadata only`)
  return value
}

function stringArray(value: unknown, context: string, allowEmpty: boolean): string[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw new Error(`${context} must be a${allowEmpty ? 'n' : ' non-empty'} array of strings`)
  }
  return value.map((item, index) => nonEmptyString(item, `${context}[${String(index)}]`))
}

function enumValue<T extends string>(value: unknown, values: readonly T[], context: string): T {
  if (typeof value !== 'string' || !values.includes(value as T)) {
    throw new Error(`${context} must be one of ${values.join(', ')}`)
  }
  return value as T
}

function timestamp(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!ISO_TIMESTAMP_PATTERN.test(result) || Number.isNaN(Date.parse(result))) {
    throw new Error(`${context} must be an ISO-8601 UTC timestamp with milliseconds`)
  }
  return result
}

function sha256(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!SHA256_PATTERN.test(result)) throw new Error(`${context} must be a lowercase SHA-256 digest`)
  return result
}

function commit(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!COMMIT_PATTERN.test(result)) throw new Error(`${context} must be a full Git commit SHA`)
  return result
}

function normalizedPath(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (
    isAbsolute(result)
    || result.includes('\\')
    || result.split('/').some(part => part === '' || part === '.' || part === '..')
  ) {
    throw new Error(`${context} must be a normalized relative POSIX path`)
  }
  return result
}

function safeOptionalReason(value: unknown, context: string): string | undefined {
  if (value === undefined) return undefined
  return nonEmptyString(value, context)
}

function parseCommand(value: unknown, context: string): StateOfArtCommand {
  const record = objectRecord(value, context)
  assertKeys(record, ['id', 'category', 'command', 'status', 'startedAt', 'finishedAt', 'evidence', 'artifactPaths'], ['reason'], context)
  const id = nonEmptyString(record.id, `${context}.id`)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new Error(`${context}.id contains unsupported characters`)
  const status = enumValue(record.status, COMMAND_STATUSES, `${context}.status`)
  const reason = safeOptionalReason(record.reason, `${context}.reason`)
  if (status !== 'passed' && reason === undefined) throw new Error(`${context}.reason is required for ${status} results`)
  return {
    id,
    category: enumValue(record.category, READINESS_CATEGORIES, `${context}.category`),
    command: nonEmptyString(record.command, `${context}.command`),
    status,
    startedAt: timestamp(record.startedAt, `${context}.startedAt`),
    finishedAt: timestamp(record.finishedAt, `${context}.finishedAt`),
    evidence: stringArray(record.evidence, `${context}.evidence`, false),
    artifactPaths: stringArray(record.artifactPaths, `${context}.artifactPaths`, true).map((path, index) => normalizedPath(path, `${context}.artifactPaths[${String(index)}]`)),
    ...(reason === undefined ? {} : { reason }),
  }
}

function parseSkippedCategory(value: unknown, context: string): SkippedCategory {
  const record = objectRecord(value, context)
  assertKeys(record, ['category', 'reason', 'evidenceRefs'], [], context)
  return {
    category: enumValue(record.category, READINESS_CATEGORIES, `${context}.category`),
    reason: nonEmptyString(record.reason, `${context}.reason`),
    evidenceRefs: stringArray(record.evidenceRefs, `${context}.evidenceRefs`, false),
  }
}

function parseClaim(value: unknown, context: string): ReadinessClaim {
  const record = objectRecord(value, context)
  assertKeys(record, ['category', 'status', 'evidenceRefs'], [], context)
  return {
    category: enumValue(record.category, READINESS_CATEGORIES, `${context}.category`),
    status: enumValue(record.status, CLAIM_STATUSES, `${context}.status`),
    evidenceRefs: stringArray(record.evidenceRefs, `${context}.evidenceRefs`, false),
  }
}

function parseReadiness(value: unknown, context: string): ReadinessInput {
  const record = objectRecord(value, context)
  assertKeys(record, ['classification', 'claims', 'limitations'], [], context)
  if (!Array.isArray(record.claims) || record.claims.length === 0) throw new Error(`${context}.claims must be a non-empty array`)
  const claims = record.claims.map((item, index) => parseClaim(item, `${context}.claims[${String(index)}]`))
  const limitations = stringArray(record.limitations, `${context}.limitations`, true)
  return {
    classification: enumValue(record.classification, READINESS_CLASSIFICATIONS, `${context}.classification`),
    claims,
    limitations,
  }
}

function parseFullInput(value: unknown): StateOfArtWriteInput {
  const record = objectRecord(value, 'State-of-Art input')
  assertKeys(record, ['commands', 'artifacts', 'skippedCategories', 'readiness'], [], 'State-of-Art input')
  if (!Array.isArray(record.commands) || record.commands.length === 0) throw new Error('State-of-Art input.commands must be a non-empty array')
  if (!Array.isArray(record.skippedCategories)) throw new Error('State-of-Art input.skippedCategories must be an array')
  return {
    commands: record.commands.map((item, index) => parseCommand(item, `State-of-Art input.commands[${String(index)}]`)),
    artifacts: stringArray(record.artifacts, 'State-of-Art input.artifacts', true).map((path, index) => normalizedPath(path, `State-of-Art input.artifacts[${String(index)}]`)),
    skippedCategories: record.skippedCategories.map((item, index) => parseSkippedCategory(item, `State-of-Art input.skippedCategories[${String(index)}]`)),
    readiness: parseReadiness(record.readiness, 'State-of-Art input.readiness'),
  }
}

function parseUpdateInput(value: unknown): StateOfArtUpdateInput {
  const record = objectRecord(value, 'State-of-Art update')
  assertKeys(record, [], ['commands', 'artifacts', 'skippedCategories', 'readiness'], 'State-of-Art update')
  const commands = record.commands === undefined
    ? undefined
    : parseCommandArray(record.commands, 'State-of-Art update.commands')
  const artifacts = record.artifacts === undefined
    ? undefined
    : stringArray(record.artifacts, 'State-of-Art update.artifacts', true).map((path, index) => normalizedPath(path, `State-of-Art update.artifacts[${String(index)}]`))
  const skippedCategories = record.skippedCategories === undefined
    ? undefined
    : parseSkippedArray(record.skippedCategories, 'State-of-Art update.skippedCategories')
  return {
    ...(commands === undefined ? {} : { commands }),
    ...(artifacts === undefined ? {} : { artifacts }),
    ...(skippedCategories === undefined ? {} : { skippedCategories }),
    ...(record.readiness === undefined ? {} : { readiness: parseReadiness(record.readiness, 'State-of-Art update.readiness') }),
  }
}

function parseCommandArray(value: unknown, context: string): StateOfArtCommand[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  return value.map((item, index) => parseCommand(item, `${context}[${String(index)}]`))
}

function parseSkippedArray(value: unknown, context: string): SkippedCategory[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  return value.map((item, index) => parseSkippedCategory(item, `${context}[${String(index)}]`))
}

function requiredDocumentPaths(): string[] {
  const paths: string[] = []
  for (const [root, documents] of [
    [PHASE_ZERO_ROOT, PHASE_ZERO_DOCUMENTS],
    [PHASE_THREE_ROOT, PHASE_THREE_DOCUMENTS],
    [KNOWLEDGE_ROOT, KNOWLEDGE_DOCUMENTS],
  ] as const) {
    for (const english of documents) {
      const stem = english.slice(0, -'.md'.length)
      paths.push(join(root, english).replaceAll('\\', '/'))
      paths.push(join(root, `${stem}.zh.md`).replaceAll('\\', '/'))
      paths.push(join(root, `${stem}.i18n.yaml`).replaceAll('\\', '/'))
    }
  }
  for (const audit of FINAL_AUDIT_DOCUMENTS) {
    paths.push(audit)
  }
  paths.push('docs/engineering/state-of-the-art-final-audit.i18n.yaml')
  paths.push('docs/engineering/production-boundary/final-audit.i18n.yaml')
  return paths
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function assertRegularFile(path: string, context: string): void {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat === undefined) throw new Error(`${context} is missing: ${path}`)
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${context} must be a regular file: ${path}`)
}

/**
 * Validate the required bilingual Phase-0, Phase-3, current-state, and final-audit document set.
 * @param repoRoot - repository checkout to inspect.
 * @returns The normalized paths that must be hash-bound to the evidence.
 */
export function validateProgramDocuments(repoRoot: string): readonly string[] {
  const root = resolve(repoRoot)
  const paths = requiredDocumentPaths()
  for (const path of paths) {
    const absolute = resolve(root, path)
    assertRegularFile(absolute, 'required program document')
    if (readFileSync(absolute, 'utf8').trim() === '') throw new Error(`required program document is empty: ${path}`)
  }
  return paths
}

function gitBuffer(repoRoot: string, args: readonly string[]): Buffer {
  try {
    return execFileSync('git', ['-C', repoRoot, ...args], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`unable to read Git worktree with ${args.join(' ')}: ${detail}`)
  }
}

function untrackedPaths(repoRoot: string): readonly string[] {
  const output = gitBuffer(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z'])
  return output.toString('utf8').split('\u0000').filter(Boolean).sort(compareStrings)
}

function updateHashWithUntracked(hash: ReturnType<typeof createHash>, repoRoot: string, path: string): void {
  const absolute = resolve(repoRoot, path)
  const relativePath = relative(repoRoot, absolute)
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`Git returned an untracked path outside the repository: ${path}`)
  }
  const stat = lstatSync(absolute, { throwIfNoEntry: false })
  if (stat === undefined) throw new Error(`untracked path disappeared while fingerprinting: ${path}`)
  hash.update(`path\u0000${path}\u0000`)
  if (stat.isSymbolicLink()) {
    hash.update(`symlink\u0000${readlinkSync(absolute, 'utf8')}`)
    return
  }
  if (!stat.isFile()) throw new Error(`unsupported untracked path in fingerprint: ${path}`)
  hash.update(readFileSync(absolute))
}

/**
 * Compute the commit and content fingerprint for a checkout.
 *
 * Tracked index/worktree changes are represented by Git's binary diff. Other
 * non-ignored files are hashed individually. Ignored generated output is
 * deliberately excluded so checking a ledger does not make the ledger stale.
 * @param repoRoot - repository checkout to fingerprint.
 * @returns The current commit and worktree fingerprint.
 */
export function currentWorktreeIdentity(repoRoot: string): WorktreeIdentity {
  const root = resolve(repoRoot)
  const commitSha = gitBuffer(root, ['rev-parse', '--verify', 'HEAD^{commit}']).toString('utf8').trim()
  commit(commitSha, 'Git HEAD')
  const hash = createHash('sha256')
  hash.update(`${FINGERPRINT_ALGORITHM}\u0000${commitSha}\u0000`)
  hash.update(gitBuffer(root, ['status', '--porcelain=v1', '--untracked-files=all']))
  hash.update(gitBuffer(root, ['diff', '--no-ext-diff', '--binary', 'HEAD', '--']))
  for (const path of untrackedPaths(root)) updateHashWithUntracked(hash, root, path)
  return { commit: commitSha, worktreeFingerprint: hash.digest('hex') }
}

function currentPlatform(): PlatformInfo {
  return { os: process.platform, arch: process.arch, node: process.versions.node }
}

/** Reject a ledger recorded by a different runtime than the checker host. */
function checkPlatform(recorded: PlatformInfo, current: PlatformInfo): void {
  const mismatches = (['os', 'arch', 'node'] as const)
    .filter(key => recorded[key] !== current[key])
  if (mismatches.length === 0) return
  const details = mismatches
    .map(key => `${key}=${JSON.stringify(recorded[key])} (current ${JSON.stringify(current[key])})`)
    .join(', ')
  throw new Error(`evidence is stale: platform does not match the current host (${details})`)
}

function validatePlatform(value: unknown, context: string): PlatformInfo {
  const record = objectRecord(value, context)
  assertKeys(record, ['os', 'arch', 'node'], [], context)
  return {
    os: nonEmptyString(record.os, `${context}.os`),
    arch: nonEmptyString(record.arch, `${context}.arch`),
    node: nonEmptyString(record.node, `${context}.node`),
  }
}

function validateCommandTimes(command: StateOfArtCommand, context: string): void {
  if (Date.parse(command.finishedAt) < Date.parse(command.startedAt)) {
    throw new Error(`${context}.finishedAt must not precede startedAt`)
  }
}

function unique(values: readonly string[], context: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) throw new Error(`${context} contains a duplicate value ${JSON.stringify(value)}`)
    seen.add(value)
  }
}

function validateClaims(
  readiness: ReadinessInput,
  commands: readonly StateOfArtCommand[],
  artifacts: readonly StateOfArtArtifact[],
  skippedCategories: readonly SkippedCategory[],
): void {
  if (readiness.claims.length !== READINESS_CATEGORIES.length) {
    throw new Error(`readiness.claims must contain exactly ${String(READINESS_CATEGORIES.length)} categories`)
  }
  unique(readiness.claims.map(claim => claim.category), 'readiness.claims')
  const claimByCategory = new Map(readiness.claims.map(claim => [claim.category, claim]))
  for (const category of READINESS_CATEGORIES) {
    if (!claimByCategory.has(category)) throw new Error(`readiness.claims is missing category ${category}`)
  }
  unique(skippedCategories.map(item => item.category), 'skippedCategories')
  const skippedByCategory = new Map(skippedCategories.map(item => [item.category, item]))
  const commandById = new Map<string, StateOfArtCommand>()
  for (const [index, command] of commands.entries()) {
    validateCommandTimes(command, `commands[${String(index)}]`)
    if (commandById.has(command.id)) throw new Error(`commands contains duplicate id ${JSON.stringify(command.id)}`)
    commandById.set(command.id, command)
  }
  const artifactByPath = new Map(artifacts.map(artifact => [artifact.path, artifact]))
  const referencedCommandIds = new Set<string>()
  for (const [index, claim] of readiness.claims.entries()) {
    const context = `readiness.claims[${String(index)}]`
    unique(claim.evidenceRefs, `${context}.evidenceRefs`)
    const referencedCommands: StateOfArtCommand[] = []
    for (const reference of claim.evidenceRefs) {
      const parsed = parseEvidenceReference(reference, `${context}.evidenceRefs`)
      if (parsed.kind === 'command') {
        const command = commandById.get(parsed.value)
        if (command === undefined) throw new Error(`${context} references missing command ${parsed.value}`)
        if (command.category !== claim.category) throw new Error(`${context} references command ${parsed.value} from category ${command.category}`)
        referencedCommands.push(command)
        referencedCommandIds.add(command.id)
      } else if (!artifactByPath.has(parsed.value)) {
        throw new Error(`${context} references missing artifact ${parsed.value}`)
      }
    }
    if (claim.status === 'proven') {
      if (referencedCommands.length === 0 || referencedCommands.some(command => command.status !== 'passed')) {
        throw new Error(`${context} marked proven but does not reference only passed command evidence`)
      }
    }
    if (claim.status === 'failed' && !referencedCommands.some(command => command.status === 'failed')) {
      throw new Error(`${context} marked failed without a failed command result`)
    }
    if (claim.status === 'unavailable' && !referencedCommands.some(command => command.status === 'unavailable') && !skippedByCategory.has(claim.category)) {
      throw new Error(`${context} marked unavailable without unavailable evidence or a skipped-category record`)
    }
    if (claim.status === 'not-run' && !referencedCommands.some(command => command.status === 'not-run' || command.status === 'skipped') && !skippedByCategory.has(claim.category)) {
      throw new Error(`${context} marked not-run without skipped evidence or a skipped-category record`)
    }
    const skipped = skippedByCategory.get(claim.category)
    if (skipped !== undefined) {
      if (claim.status !== 'unavailable' && claim.status !== 'not-run') {
        throw new Error(`${context} must be unavailable or not-run when its category is skipped`)
      }
      for (const reference of skipped.evidenceRefs) {
        const parsed = parseEvidenceReference(reference, `skippedCategories.${claim.category}.evidenceRefs`)
        if (parsed.kind === 'command') {
          const command = commandById.get(parsed.value)
          if (command === undefined) throw new Error(`skipped category ${claim.category} references missing command ${parsed.value}`)
          if (command.category !== claim.category) throw new Error(`skipped category ${claim.category} references command ${parsed.value} from category ${command.category}`)
        } else if (!artifactByPath.has(parsed.value)) {
          throw new Error(`skipped category ${claim.category} references missing artifact ${parsed.value}`)
        }
      }
    }
  }
  for (const command of commands) {
    if (!referencedCommandIds.has(command.id)) throw new Error(`command ${command.id} is not referenced by a readiness claim`)
  }
  if (readiness.claims.some(claim => claim.status !== 'proven') && readiness.limitations.length === 0) {
    throw new Error('readiness.limitations must explain every non-proven category')
  }
  if (readiness.classification !== 'MVP' && readiness.claims.some(claim => claim.status !== 'proven')) {
    throw new Error(`${readiness.classification} requires proven evidence for every scorecard category`)
  }
}

interface EvidenceReference {
  readonly kind: 'command' | 'artifact'
  readonly value: string
}

function parseEvidenceReference(value: string, context: string): EvidenceReference {
  const separator = value.indexOf(':')
  if (separator <= 0 || separator === value.length - 1) throw new Error(`${context} must use command:<id> or artifact:<path>`)
  const kind = value.slice(0, separator)
  const reference = value.slice(separator + 1)
  if (kind === 'command') {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(reference)) throw new Error(`${context} has invalid command reference ${value}`)
    return { kind, value: reference }
  }
  if (kind === 'artifact') return { kind, value: normalizedPath(reference, context) }
  throw new Error(`${context} must use command:<id> or artifact:<path>`)
}

function validateInput(
  input: NormalizedInput,
  artifacts: readonly StateOfArtArtifact[],
): void {
  unique(input.artifacts, 'input.artifacts')
  for (const [index, command] of input.commands.entries()) {
    validateCommandTimes(command, `commands[${String(index)}]`)
    for (const path of command.artifactPaths) {
      if (!input.artifacts.includes(path)) throw new Error(`commands[${String(index)}].artifactPaths references an unlisted artifact ${path}`)
    }
  }
  validateClaims(input.readiness, input.commands, artifacts, input.skippedCategories)
  for (const skipped of input.skippedCategories) {
    unique(skipped.evidenceRefs, `skippedCategories.${skipped.category}.evidenceRefs`)
  }
}

function inputFromFull(value: StateOfArtWriteInput): NormalizedInput {
  return {
    commands: value.commands,
    artifacts: value.artifacts,
    skippedCategories: value.skippedCategories,
    readiness: value.readiness,
  }
}

function resolveRepoFile(repoRoot: string, path: string): string {
  const root = resolve(repoRoot)
  const absolute = resolve(root, path)
  const relativePath = relative(root, absolute)
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`artifact path must stay inside the repository: ${path}`)
  }
  return absolute
}

async function digestFile(path: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0
  const stream = createReadStream(path)
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    bytes += chunk.byteLength
    hash.update(chunk)
  }
  return { sha256: hash.digest('hex'), bytes }
}

async function hashArtifacts(repoRoot: string, paths: readonly string[]): Promise<StateOfArtArtifact[]> {
  const normalized = [...new Set(paths)].sort(compareStrings)
  const artifacts = await Promise.all(normalized.map(async (path) => {
    const absolute = resolveRepoFile(repoRoot, path)
    assertRegularFile(absolute, 'evidence artifact')
    const digest = await digestFile(absolute)
    return { path, ...digest }
  }))
  return artifacts
}

function artifactRootPath(repoRoot: string, artifactRoot: string): string {
  return isAbsolute(artifactRoot) ? resolve(artifactRoot) : resolve(repoRoot, artifactRoot)
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

function digestText(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function writeJsonAtomically(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${String(process.pid)}`
  writeFileSync(temporary, jsonText(value), { encoding: 'utf8' })
  renameSync(temporary, path)
}

function readJson(path: string, context: string): unknown {
  if (!existsSync(path)) throw new Error(`${context} is missing: ${path}`)
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`${context} is not valid JSON: ${detail}`)
  }
}

function validateArtifactList(value: unknown, context: string): StateOfArtArtifact[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${context} must contain at least one artifact`)
  const artifacts = value.map((item, index) => {
    const itemContext = `${context}[${String(index)}]`
    const record = objectRecord(item, itemContext)
    assertKeys(record, ['path', 'sha256', 'bytes'], [], itemContext)
    return {
      path: normalizedPath(record.path, `${itemContext}.path`),
      sha256: sha256(record.sha256, `${itemContext}.sha256`),
      bytes: (() => {
        if (!Number.isSafeInteger(record.bytes) || (record.bytes as number) < 0) throw new Error(`${itemContext}.bytes must be a non-negative safe integer`)
        return record.bytes as number
      })(),
    }
  })
  unique(artifacts.map(artifact => artifact.path), context)
  const sorted = [...artifacts].sort((left, right) => compareStrings(left.path, right.path))
  if (sorted.some((artifact, index) => artifact.path !== artifacts[index]?.path)) throw new Error(`${context} must be sorted by path`)
  return artifacts
}

function validateEvidenceRecord(value: unknown): StateOfArtEvidence {
  const record = objectRecord(value, 'evidence')
  assertKeys(record, ['schemaVersion', 'program', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'createdAt', 'updatedAt', 'platform', 'commands', 'artifacts', 'skippedCategories'], [], 'evidence')
  if (record.schemaVersion !== EVIDENCE_SCHEMA_VERSION) throw new Error(`evidence.schemaVersion must be ${String(EVIDENCE_SCHEMA_VERSION)}`)
  if (record.program !== PROGRAM_ID) throw new Error(`evidence.program must be ${PROGRAM_ID}`)
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`evidence.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  if (!Array.isArray(record.commands) || record.commands.length === 0) throw new Error('evidence.commands must be a non-empty array')
  if (!Array.isArray(record.skippedCategories)) throw new Error('evidence.skippedCategories must be an array')
  const commands = record.commands.map((item, index) => parseCommand(item, `evidence.commands[${String(index)}]`))
  const skippedCategories = record.skippedCategories.map((item, index) => parseSkippedCategory(item, `evidence.skippedCategories[${String(index)}]`))
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    program: PROGRAM_ID,
    commit: commit(record.commit, 'evidence.commit'),
    worktreeFingerprint: sha256(record.worktreeFingerprint, 'evidence.worktreeFingerprint'),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    createdAt: timestamp(record.createdAt, 'evidence.createdAt'),
    updatedAt: timestamp(record.updatedAt, 'evidence.updatedAt'),
    platform: validatePlatform(record.platform, 'evidence.platform'),
    commands,
    artifacts: validateArtifactList(record.artifacts, 'evidence.artifacts'),
    skippedCategories,
  }
}

function validateReadinessRecord(value: unknown): StateOfArtReadiness {
  const record = objectRecord(value, 'readiness')
  assertKeys(record, ['schemaVersion', 'program', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'evidenceSha256', 'createdAt', 'updatedAt', 'platform', 'classification', 'claims', 'limitations'], [], 'readiness')
  if (record.schemaVersion !== READINESS_SCHEMA_VERSION) throw new Error(`readiness.schemaVersion must be ${String(READINESS_SCHEMA_VERSION)}`)
  if (record.program !== PROGRAM_ID) throw new Error(`readiness.program must be ${PROGRAM_ID}`)
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`readiness.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  if (!Array.isArray(record.claims) || record.claims.length === 0) throw new Error('readiness.claims must be a non-empty array')
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: PROGRAM_ID,
    commit: commit(record.commit, 'readiness.commit'),
    worktreeFingerprint: sha256(record.worktreeFingerprint, 'readiness.worktreeFingerprint'),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    evidenceSha256: sha256(record.evidenceSha256, 'readiness.evidenceSha256'),
    createdAt: timestamp(record.createdAt, 'readiness.createdAt'),
    updatedAt: timestamp(record.updatedAt, 'readiness.updatedAt'),
    platform: validatePlatform(record.platform, 'readiness.platform'),
    classification: enumValue(record.classification, READINESS_CLASSIFICATIONS, 'readiness.classification'),
    claims: record.claims.map((item, index) => parseClaim(item, `readiness.claims[${String(index)}]`)),
    limitations: stringArray(record.limitations, 'readiness.limitations', true),
  }
}

function commandCounts(commands: readonly StateOfArtCommand[]): Record<CommandStatus, number> {
  const counts = Object.fromEntries(COMMAND_STATUSES.map(status => [status, 0])) as Record<CommandStatus, number>
  for (const command of commands) counts[command.status] += 1
  return counts
}

function checkIdentity(
  evidence: StateOfArtEvidence,
  readiness: StateOfArtReadiness,
  identity: WorktreeIdentity,
): void {
  for (const [label, value] of [['evidence', evidence], ['readiness', readiness] ] as const) {
    if (value.commit !== identity.commit) throw new Error(`${label} is stale: commit ${value.commit} does not match current HEAD ${identity.commit}`)
    if (value.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error(`${label} is stale: worktree fingerprint does not match the current checkout`)
  }
  if (evidence.commit !== readiness.commit || evidence.worktreeFingerprint !== readiness.worktreeFingerprint) {
    throw new Error('evidence and readiness do not bind to the same checkout')
  }
  if (JSON.stringify(evidence.platform) !== JSON.stringify(readiness.platform)) throw new Error('evidence and readiness platform records differ')
}

async function verifyArtifactBytes(repoRoot: string, artifacts: readonly StateOfArtArtifact[]): Promise<void> {
  const actual = await hashArtifacts(repoRoot, artifacts.map(artifact => artifact.path))
  for (const [index, expected] of artifacts.entries()) {
    const observed = actual[index]
    if (observed === undefined || observed.path !== expected.path) throw new Error(`evidence artifact disappeared: ${expected.path}`)
    if (observed.bytes !== expected.bytes || observed.sha256 !== expected.sha256) throw new Error(`evidence artifact checksum mismatch: ${expected.path}`)
  }
}

function validateDocumentCoverage(artifacts: readonly StateOfArtArtifact[], documents: readonly string[]): void {
  const paths = new Set(artifacts.map(artifact => artifact.path))
  for (const document of documents) if (!paths.has(document)) throw new Error(`evidence does not hash required program document: ${document}`)
}

function validateEvidenceAndReadiness(evidence: StateOfArtEvidence, readiness: StateOfArtReadiness): void {
  const artifacts = evidence.artifacts
  const input: NormalizedInput = {
    commands: evidence.commands,
    artifacts: artifacts.map(artifact => artifact.path),
    skippedCategories: evidence.skippedCategories,
    readiness: {
      classification: readiness.classification,
      claims: readiness.claims,
      limitations: readiness.limitations,
    },
  }
  validateInput(input, artifacts)
}

function normalizeFullInput(input: StateOfArtWriteInput): NormalizedInput {
  return inputFromFull(input)
}

function makeEvidence(
  input: NormalizedInput,
  artifacts: readonly StateOfArtArtifact[],
  identity: WorktreeIdentity,
  platform: PlatformInfo,
  now: string,
  createdAt = now,
): StateOfArtEvidence {
  const evidence: StateOfArtEvidence = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    program: PROGRAM_ID,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    createdAt,
    updatedAt: now,
    platform,
    commands: input.commands,
    artifacts,
    skippedCategories: input.skippedCategories,
  }
  return evidence
}

function makeReadiness(
  input: ReadinessInput,
  evidence: StateOfArtEvidence,
  platform: PlatformInfo,
): StateOfArtReadiness {
  const serializedEvidence = jsonText(evidence)
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: PROGRAM_ID,
    commit: evidence.commit,
    worktreeFingerprint: evidence.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    evidenceSha256: digestText(serializedEvidence),
    createdAt: evidence.createdAt,
    updatedAt: evidence.updatedAt,
    platform,
    classification: input.classification,
    claims: input.claims,
    limitations: input.limitations,
  }
}

function assertOutputFilesAbsent(root: string): void {
  const evidence = join(root, EVIDENCE_FILE)
  const readiness = join(root, READINESS_FILE)
  if (existsSync(evidence) || existsSync(readiness)) throw new Error(`State-of-Art ledger already exists at ${root}; use --force with write or use update`)
}

function readExistingLedger(root: string): { evidence: StateOfArtEvidence; readiness: StateOfArtReadiness } {
  const evidence = validateEvidenceRecord(readJson(join(root, EVIDENCE_FILE), 'evidence'))
  const readiness = validateReadinessRecord(readJson(join(root, READINESS_FILE), 'readiness'))
  const expectedEvidenceSha = digestText(jsonText(evidence))
  if (readiness.evidenceSha256 !== expectedEvidenceSha) throw new Error('readiness.evidenceSha256 does not match evidence.json')
  return { evidence, readiness }
}

function mergeCommands(existing: readonly StateOfArtCommand[], updates: readonly StateOfArtCommand[]): StateOfArtCommand[] {
  const byId = new Map(existing.map(command => [command.id, command]))
  for (const command of updates) byId.set(command.id, command)
  return [...byId.values()].sort((left, right) => compareStrings(left.id, right.id))
}

function mergeSkipped(existing: readonly SkippedCategory[], updates: readonly SkippedCategory[]): SkippedCategory[] {
  const byCategory = new Map(existing.map(item => [item.category, item]))
  for (const item of updates) byCategory.set(item.category, item)
  return [...byCategory.values()].sort((left, right) => compareStrings(left.category, right.category))
}

function mergeArtifacts(existing: readonly string[], updates: readonly string[]): string[] {
  return [...new Set([...existing, ...updates])].sort(compareStrings)
}

/**
 * Write a fresh evidence/readiness pair for the current checkout.
 * @param options - explicit input, repository, output, and optional test clock.
 * @returns The records written to disk.
 */
export async function writeStateOfArtLedger(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly input: StateOfArtWriteInput
  readonly force?: boolean
  readonly now?: string
  readonly platform?: PlatformInfo
  readonly identity?: WorktreeIdentity
}): Promise<{ readonly evidence: StateOfArtEvidence; readonly readiness: StateOfArtReadiness }> {
  const repoRoot = resolve(options.repoRoot)
  const root = artifactRootPath(repoRoot, options.artifactRoot)
  if (!options.force) assertOutputFilesAbsent(root)
  const documents = validateProgramDocuments(repoRoot)
  const normalized = normalizeFullInput(options.input)
  const artifactPaths = mergeArtifacts(documents, [
    ...normalized.artifacts,
    ...normalized.commands.flatMap(command => command.artifactPaths),
  ])
  const artifacts = await hashArtifacts(repoRoot, artifactPaths)
  const complete = { ...normalized, artifacts: artifactPaths }
  validateInput(complete, artifacts)
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const now = timestamp(options.now ?? new Date().toISOString(), 'now')
  const hostPlatform = currentPlatform()
  const platform = options.platform ?? hostPlatform
  checkPlatform(platform, hostPlatform)
  const evidence = makeEvidence(complete, artifacts, identity, platform, now)
  const readiness = makeReadiness(normalized.readiness, evidence, platform)
  validateEvidenceAndReadiness(evidence, readiness)
  writeJsonAtomically(join(root, EVIDENCE_FILE), evidence)
  writeJsonAtomically(join(root, READINESS_FILE), readiness)
  return { evidence, readiness }
}

/**
 * Update a current ledger from explicit command/category/readiness input.
 * A stale ledger is refused; use `write --force` with a complete fresh record
 * after the checkout changes.
 * @param options - explicit partial input and repository/output settings.
 * @returns The records written to disk.
 */
export async function updateStateOfArtLedger(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly input: StateOfArtUpdateInput
  readonly now?: string
  readonly platform?: PlatformInfo
  readonly identity?: WorktreeIdentity
}): Promise<{ readonly evidence: StateOfArtEvidence; readonly readiness: StateOfArtReadiness }> {
  const repoRoot = resolve(options.repoRoot)
  const root = artifactRootPath(repoRoot, options.artifactRoot)
  const documents = validateProgramDocuments(repoRoot)
  const existing = readExistingLedger(root)
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  checkIdentity(existing.evidence, existing.readiness, identity)
  checkPlatform(existing.evidence.platform, currentPlatform())
  await verifyArtifactBytes(repoRoot, existing.evidence.artifacts)
  const commands = mergeCommands(existing.evidence.commands, options.input.commands ?? [])
  const skippedCategories = mergeSkipped(existing.evidence.skippedCategories, options.input.skippedCategories ?? [])
  const artifactPaths = mergeArtifacts(
    existing.evidence.artifacts.map(artifact => artifact.path),
    [
      ...(options.input.artifacts ?? []),
      ...commands.flatMap(command => command.artifactPaths),
      ...documents,
    ],
  )
  const artifacts = await hashArtifacts(repoRoot, artifactPaths)
  const readinessInput = options.input.readiness ?? {
    classification: existing.readiness.classification,
    claims: existing.readiness.claims,
    limitations: existing.readiness.limitations,
  }
  const normalized: NormalizedInput = { commands, artifacts: artifactPaths, skippedCategories, readiness: readinessInput }
  validateInput(normalized, artifacts)
  const now = timestamp(options.now ?? new Date().toISOString(), 'now')
  const hostPlatform = currentPlatform()
  const platform = options.platform ?? hostPlatform
  checkPlatform(platform, hostPlatform)
  const evidence = makeEvidence(normalized, artifacts, identity, platform, now, existing.evidence.createdAt)
  const readiness = makeReadiness(readinessInput, evidence, platform)
  validateEvidenceAndReadiness(evidence, readiness)
  writeJsonAtomically(join(root, EVIDENCE_FILE), evidence)
  writeJsonAtomically(join(root, READINESS_FILE), readiness)
  return { evidence, readiness }
}

/**
 * Validate the program documents and current evidence/readiness pair.
 * @param options - repository and generated artifact directory.
 * @returns A compact, score-free evidence report.
 */
export async function checkStateOfArt(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly identity?: WorktreeIdentity
}): Promise<StateOfArtCheckReport> {
  const repoRoot = resolve(options.repoRoot)
  const root = artifactRootPath(repoRoot, options.artifactRoot)
  const documents = validateProgramDocuments(repoRoot)
  const { evidence, readiness } = readExistingLedger(root)
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  checkIdentity(evidence, readiness, identity)
  checkPlatform(evidence.platform, currentPlatform())
  validateDocumentCoverage(evidence.artifacts, documents)
  await verifyArtifactBytes(repoRoot, evidence.artifacts)
  validateEvidenceAndReadiness(evidence, readiness)
  return {
    status: 'valid',
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    classification: readiness.classification,
    commandCounts: commandCounts(evidence.commands),
    artifactCount: evidence.artifacts.length,
    skippedCategories: evidence.skippedCategories.map(item => item.category),
    platform: evidence.platform,
  }
}

function usage(): never {
  throw new Error(
    'usage: state-of-the-art-check.ts [check|write|update] [--repo-root <checkout>] [--root artifacts/engineering]'
    + ' [--input <json>] [--force] [--json]',
  )
}

function printReport(report: StateOfArtCheckReport, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  const counts = COMMAND_STATUSES.map(status => `${status}=${String(report.commandCounts[status])}`).join(', ')
  console.log(`state-of-the-art: valid (${report.classification})`)
  console.log(`commit: ${report.commit}`)
  console.log(`worktree fingerprint: ${report.worktreeFingerprint}`)
  console.log(`platform: ${report.platform.os}/${report.platform.arch}, Node ${report.platform.node}`)
  console.log(`commands: ${counts}`)
  console.log(`artifacts: ${String(report.artifactCount)}`)
  console.log(`skipped categories: ${report.skippedCategories.length === 0 ? 'none' : report.skippedCategories.join(', ')}`)
}

async function main(): Promise<void> {
  const forwarded = process.argv[2] === '--' ? process.argv.slice(3) : process.argv.slice(2)
  const { positionals, values } = parseArgs({
    options: {
      'repo-root': { type: 'string' },
      root: { type: 'string' },
      input: { type: 'string' },
      force: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
    args: forwarded,
  })
  if (values.help === true) {
    console.log('usage: pnpm run state-of-the-art:check [-- check|write|update] [options]')
    return
  }
  if (positionals.length > 1) usage()
  const command = positionals[0] ?? 'check'
  if (command !== 'check' && command !== 'write' && command !== 'update') usage()
  if (command === 'check' && (values.input !== undefined || values.force === true)) usage()
  if (command !== 'check' && values.input === undefined) throw new Error(`${command} requires --input <json>`)
  const repoRoot = resolve(values['repo-root'] ?? process.cwd())
  const artifactRoot = values.root ?? DEFAULT_ARTIFACT_ROOT
  if (command === 'check') {
    const report = await checkStateOfArt({ repoRoot, artifactRoot })
    printReport(report, values.json === true)
    return
  }
  const inputPath = resolve(values.input as string)
  const raw = readJson(inputPath, 'State-of-Art input')
  if (command === 'write') {
    const result = await writeStateOfArtLedger({
      repoRoot,
      artifactRoot,
      input: parseFullInput(raw),
      force: values.force === true,
    })
    console.log(`state-of-the-art: wrote ${join(artifactRootPath(repoRoot, artifactRoot), EVIDENCE_FILE)} and ${READINESS_FILE} (${result.readiness.classification})`)
    return
  }
  if (values.force === true) usage()
  const result = await updateStateOfArtLedger({
    repoRoot,
    artifactRoot,
    input: parseUpdateInput(raw),
  })
  console.log(`state-of-the-art: updated ${join(artifactRootPath(repoRoot, artifactRoot), EVIDENCE_FILE)} and ${READINESS_FILE} (${result.readiness.classification})`)
}

if (isEntry(import.meta.url)) await main()
