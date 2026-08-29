/** Validate and record the explicit Phase 4 production-candidate evidence pair. */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  lstatSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { parseArgs } from 'node:util'
import { dirname, isAbsolute, relative, resolve, win32 } from 'node:path'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
  type WorktreeIdentity,
} from './state-of-the-art-check.ts'
import {
  assertKeys,
  assertRegularFile,
  commit,
  digestText,
  enumValue,
  jsonText,
  nonEmptyString as validateNonEmptyString,
  nonNegativeSafeInteger,
  objectRecord,
  parseBasicHost,
  readRegularFile,
  sha256,
  stringArray,
  timestamp,
  writeJsonAtomically,
} from './validation-utils.ts'
import { isEntry } from '../release/process.ts'

/** The default Phase 4 baseline record path. */
export const DEFAULT_BASELINE_PATH = 'artifacts/engineering/phase4/baseline.json'

/** The default Phase 4 readiness record path. */
export const DEFAULT_READINESS_PATH = 'artifacts/engineering/phase4/readiness.json'

/** The Phase 4 artifact directory used by the proof policy. */
export const PHASE4_ARTIFACT_ROOT = 'artifacts/engineering/phase4'

/** The current Phase 4 evidence files may be stored below this path. */
export const PHASE4_EVIDENCE_ROOT = `${PHASE4_ARTIFACT_ROOT}/evidence/`

/** Configuration files included in the Phase 4 configuration fingerprint. */
export const CONFIGURATION_PATHS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'tsconfig.base.client.json',
  'tsconfig.host.json',
  'tsconfig.client.json',
  'vitest.config.ts',
  'vitest.shared.ts',
  'vitest.e2e.config.ts',
  'vitest.snapshot.config.ts',
  'vitest.web.config.ts',
  'vitest.web.perf.config.ts',
  'vitest.web-stress.config.ts',
] as const

/** The hash algorithm identifier for the configuration fingerprint. */
export const CONFIGURATION_FINGERPRINT_ALGORITHM = 'phase4-config-files-sha256-v1'

/** The Phase 4 baseline record schema version. */
export const BASELINE_SCHEMA_VERSION = 1

/** The Phase 4 readiness record schema version. */
export const READINESS_SCHEMA_VERSION = 1

/** The machine-readable Phase 4 baseline program identifier. */
export const BASELINE_PROGRAM = 'phase4-production-candidate'

/** The machine-readable Phase 4 readiness program identifier. */
export const READINESS_PROGRAM = 'phase4-production-candidate-readiness'

/** The categories that must be independently accounted for by Phase 4. */
export const REQUIRED_CATEGORIES = [
  'architecture',
  'security',
  'extensionIsolation',
  'provider',
  'linux',
  'windows',
  'macosArm64',
  'macosX64',
  'workflowLifecycle',
  'sessionLifecycle',
  'longRun',
  'memory',
  'performance',
  'dataSecurity',
  'backupRestore',
  'releaseSigning',
  'supplyChain',
  'DX',
] as const

/** Explicit evidence states accepted for a Phase 4 category. */
export const CATEGORY_STATUSES = [
  'PROVEN',
  'PARTIAL',
  'FAILED',
  'UNAVAILABLE',
  'STALE',
  'NOT_RUN',
] as const

/** Promotion classifications carried by the readiness record. */
export const CLASSIFICATIONS = [
  'MVP',
  'Release Candidate',
  'Production Candidate',
  'Production Ready',
] as const

/** Evidence kinds accepted by the Phase 4 input format. */
export const EVIDENCE_KINDS = [
  'executed-check',
  'test-log',
  'report',
  'native-test',
  'provider-test',
  'workflow-test',
  'session-test',
  'long-run',
  'performance-run',
  'backup-restore',
  'signature',
  'attestation',
  'source',
  'phase3',
  'mock-provider',
  'checksum',
  'wine',
  'provenance',
] as const

/** A required Phase 4 evidence category. */
export type Phase4Category = (typeof REQUIRED_CATEGORIES)[number]

/** An explicit Phase 4 evidence status. */
export type Phase4Status = (typeof CATEGORY_STATUSES)[number]

/** A supported readiness classification. */
export type Phase4Classification = (typeof CLASSIFICATIONS)[number]

/** A supported kind of evidence reference. */
export type Phase4EvidenceKind = (typeof EVIDENCE_KINDS)[number]

/** Host and toolchain identity captured by both Phase 4 records. */
export interface Phase4Host {
  readonly os: string
  readonly arch: string
  readonly node: string
  readonly pnpm: string
  readonly cpuCount: number
  readonly memoryBytes: number
}

/** A sanitized checksum-bound evidence file supplied to the writer. */
export interface Phase4EvidenceInput {
  readonly path: string
  readonly sha256: string
  readonly bytes: number
  readonly kind: Phase4EvidenceKind
}

/** One explicit category result supplied to the writer. */
export interface Phase4CategoryInput {
  readonly category: Phase4Category
  readonly status: Phase4Status
  readonly evidence: readonly Phase4EvidenceInput[]
  readonly reason?: string
}

/** The explicit readiness decision supplied to the writer. */
export interface Phase4ReadinessInput {
  readonly classification: Phase4Classification
  readonly limitations: readonly string[]
}

/** Sanitized input from which a fresh Phase 4 record pair is written. */
export interface Phase4CandidateInput {
  readonly capturedAt?: string
  readonly categories: readonly Phase4CategoryInput[]
  readonly readiness: Phase4ReadinessInput
}

/** A normalized evidence file in a Phase 4 record. */
export interface Phase4Evidence extends Phase4EvidenceInput {}

/** A normalized category result in a Phase 4 record. */
export interface Phase4CategoryRecord extends Phase4CategoryInput {}

/** The machine-readable Phase 4 baseline record. */
export interface Phase4Baseline {
  readonly schemaVersion: typeof BASELINE_SCHEMA_VERSION
  readonly program: typeof BASELINE_PROGRAM
  readonly createdAt: string
  readonly updatedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly configurationFingerprint: string
  readonly configurationFingerprintAlgorithm: typeof CONFIGURATION_FINGERPRINT_ALGORITHM
  readonly host: Phase4Host
  readonly categories: readonly Phase4CategoryRecord[]
  readonly readiness: Phase4ReadinessInput
}

/** The machine-readable readiness record paired with the Phase 4 baseline. */
export interface Phase4ReadinessRecord {
  readonly schemaVersion: typeof READINESS_SCHEMA_VERSION
  readonly program: typeof READINESS_PROGRAM
  readonly baselineSha256: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly configurationFingerprint: string
  readonly configurationFingerprintAlgorithm: typeof CONFIGURATION_FINGERPRINT_ALGORITHM
  readonly host: Phase4Host
  readonly categories: readonly Phase4CategoryRecord[]
  readonly readiness: Phase4ReadinessInput
}

/** The score-free report returned after a current pair is validated. */
export interface Phase4CheckReport {
  readonly status: 'valid'
  readonly classification: Phase4Classification
  readonly promotion: {
    readonly classification: Phase4Classification
    readonly blockedCategories: readonly Phase4Category[]
  }
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly configurationFingerprint: string
  readonly host: Phase4Host
  readonly categories: Readonly<Record<Phase4Category, Phase4Status>>
}

/** The pair of records written by one explicit writer operation. */
export interface Phase4WriteResult {
  readonly baseline: Phase4Baseline
  readonly readiness: Phase4ReadinessRecord
  readonly baselinePath: string
  readonly readinessPath: string
}

/** Options for writing a fresh Phase 4 baseline/readiness pair. */
export interface Phase4WriteOptions {
  readonly repoRoot: string
  readonly input: Phase4CandidateInput
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly now?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}

/** Structured CLI failure returned by `--json`. */
export interface Phase4CliErrorReport {
  readonly status: 'invalid'
  readonly error: { readonly message: string }
}

const SECRET_PATTERNS = [
  /DEEPSEEK_API_KEY\s*=/i,
  /(?:Bearer|Basic)\s+\S{20,}/i,
  /\bsk-\w{16,}\b/i,
  /-----BEGIN [^-\n]+ PRIVATE KEY-----/i,
  /\b(?:ghp|github_pat|xoxb|AKIA)\w{12,}\b/i,
  /\b(?:[A-Z0-9]+[_-])*(?:KEY|TOKEN|SECRET|PASSWORD)\s*[:=]\s*\S{8,}/i,
  new RegExp(
    String.raw`\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|private[_-]?key|credential)\s*[:=]\s*(?!["']?(?:redacted|masked|unset|none|null|\*+)["']?\b)\S{8,}`,
    'i',
  ),
] as const
const DISALLOWED_PROOF_KINDS = new Set<Phase4EvidenceKind>([
  'source',
  'phase3',
  'mock-provider',
  'checksum',
  'wine',
  'provenance',
])
const PROOF_KINDS = new Set<Phase4EvidenceKind>([
  'executed-check',
  'test-log',
  'report',
  'native-test',
  'provider-test',
  'workflow-test',
  'session-test',
  'long-run',
  'performance-run',
  'backup-restore',
  'signature',
  'attestation',
])

function containsCredential(value: string): boolean {
  return SECRET_PATTERNS.some(pattern => pattern.test(value))
}

function nonEmptyString(value: unknown, context: string): string {
  return validateNonEmptyString(value, context, {
    isSensitive: containsCredential,
    sensitiveMessage: `${context} looks like it contains a credential; record sanitized metadata only`,
  })
}

function optionalString(value: unknown, context: string): string | undefined {
  return value === undefined ? undefined : nonEmptyString(value, context)
}

function normalizedPath(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (
    isAbsolute(result)
    || win32.isAbsolute(result)
    || /^[A-Za-z]:/.test(result)
    || result.includes('\\')
    || result.split('/').some(part => part === '' || part === '.' || part === '..')
  ) {
    throw new Error(`${context} must be a normalized repository-relative POSIX path`)
  }
  return result
}

function parseHost(value: unknown, context: string): Phase4Host {
  return parseBasicHost(value, context, nonEmptyString, nonNegativeSafeInteger)
}

function parseEvidence(value: unknown, context: string): Phase4Evidence {
  const record = objectRecord(value, context)
  assertKeys(record, ['path', 'sha256', 'bytes', 'kind'], [], context)
  return {
    path: normalizedPath(record.path, `${context}.path`),
    sha256: sha256(record.sha256, `${context}.sha256`),
    bytes: nonNegativeSafeInteger(record.bytes, `${context}.bytes`),
    kind: enumValue(record.kind, EVIDENCE_KINDS, `${context}.kind`),
  }
}

function parseEvidenceList(value: unknown, context: string): Phase4Evidence[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  const paths = new Set<string>()
  return value.map((item, index) => {
    const evidence = parseEvidence(item, `${context}[${String(index)}]`)
    if (paths.has(evidence.path)) throw new Error(`${context} contains duplicate evidence path ${JSON.stringify(evidence.path)}`)
    paths.add(evidence.path)
    return evidence
  })
}

function parseCategory(value: unknown, context: string): Phase4CategoryRecord {
  const record = objectRecord(value, context)
  assertKeys(record, ['category', 'status', 'evidence'], ['reason'], context)
  const status = enumValue(record.status, CATEGORY_STATUSES, `${context}.status`)
  const reason = optionalString(record.reason, `${context}.reason`)
  if (status !== 'PROVEN' && reason === undefined) {
    throw new Error(`${context}.reason is required for ${status} results`)
  }
  return {
    category: enumValue(record.category, REQUIRED_CATEGORIES, `${context}.category`),
    status,
    evidence: parseEvidenceList(record.evidence, `${context}.evidence`),
    ...(reason === undefined ? {} : { reason }),
  }
}

function parseCategories(value: unknown, context: string): Phase4CategoryRecord[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${context} must be a non-empty array`)
  return value.map((item, index) => parseCategory(item, `${context}[${String(index)}]`))
}

function parseReadiness(value: unknown, context: string): Phase4ReadinessInput {
  const record = objectRecord(value, context)
  assertKeys(record, ['classification', 'limitations'], [], context)
  return {
    classification: enumValue(record.classification, CLASSIFICATIONS, `${context}.classification`),
    limitations: stringArray(record.limitations, `${context}.limitations`, true),
  }
}

function parseInput(value: unknown): Phase4CandidateInput {
  const record = objectRecord(value, 'phase4 input')
  assertKeys(record, ['categories', 'readiness'], ['capturedAt'], 'phase4 input')
  const capturedAt = record.capturedAt === undefined ? undefined : timestamp(record.capturedAt, 'phase4 input.capturedAt')
  return {
    ...(capturedAt === undefined ? {} : { capturedAt }),
    categories: parseCategories(record.categories, 'phase4 input.categories'),
    readiness: parseReadiness(record.readiness, 'phase4 input.readiness'),
  }
}

function parseBaseline(value: unknown): Phase4Baseline {
  const record = objectRecord(value, 'phase4 baseline')
  assertKeys(record, [
    'schemaVersion',
    'program',
    'createdAt',
    'updatedAt',
    'commit',
    'worktreeFingerprint',
    'fingerprintAlgorithm',
    'configurationFingerprint',
    'configurationFingerprintAlgorithm',
    'host',
    'categories',
    'readiness',
  ], [], 'phase4 baseline')
  if (record.schemaVersion !== BASELINE_SCHEMA_VERSION) throw new Error(`phase4 baseline.schemaVersion must be ${String(BASELINE_SCHEMA_VERSION)}`)
  if (record.program !== BASELINE_PROGRAM) throw new Error(`phase4 baseline.program must be ${BASELINE_PROGRAM}`)
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`phase4 baseline.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  if (record.configurationFingerprintAlgorithm !== CONFIGURATION_FINGERPRINT_ALGORITHM) {
    throw new Error(`phase4 baseline.configurationFingerprintAlgorithm must be ${CONFIGURATION_FINGERPRINT_ALGORITHM}`)
  }
  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    program: BASELINE_PROGRAM,
    createdAt: timestamp(record.createdAt, 'phase4 baseline.createdAt'),
    updatedAt: timestamp(record.updatedAt, 'phase4 baseline.updatedAt'),
    commit: commit(record.commit, 'phase4 baseline.commit'),
    worktreeFingerprint: sha256(record.worktreeFingerprint, 'phase4 baseline.worktreeFingerprint'),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint: sha256(record.configurationFingerprint, 'phase4 baseline.configurationFingerprint'),
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    host: parseHost(record.host, 'phase4 baseline.host'),
    categories: parseCategories(record.categories, 'phase4 baseline.categories'),
    readiness: parseReadiness(record.readiness, 'phase4 baseline.readiness'),
  }
}

function parseReadinessRecord(value: unknown): Phase4ReadinessRecord {
  const record = objectRecord(value, 'phase4 readiness')
  assertKeys(record, [
    'schemaVersion',
    'program',
    'baselineSha256',
    'createdAt',
    'updatedAt',
    'commit',
    'worktreeFingerprint',
    'fingerprintAlgorithm',
    'configurationFingerprint',
    'configurationFingerprintAlgorithm',
    'host',
    'categories',
    'readiness',
  ], [], 'phase4 readiness')
  if (record.schemaVersion !== READINESS_SCHEMA_VERSION) throw new Error(`phase4 readiness.schemaVersion must be ${String(READINESS_SCHEMA_VERSION)}`)
  if (record.program !== READINESS_PROGRAM) throw new Error(`phase4 readiness.program must be ${READINESS_PROGRAM}`)
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`phase4 readiness.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  if (record.configurationFingerprintAlgorithm !== CONFIGURATION_FINGERPRINT_ALGORITHM) {
    throw new Error(`phase4 readiness.configurationFingerprintAlgorithm must be ${CONFIGURATION_FINGERPRINT_ALGORITHM}`)
  }
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: READINESS_PROGRAM,
    baselineSha256: sha256(record.baselineSha256, 'phase4 readiness.baselineSha256'),
    createdAt: timestamp(record.createdAt, 'phase4 readiness.createdAt'),
    updatedAt: timestamp(record.updatedAt, 'phase4 readiness.updatedAt'),
    commit: commit(record.commit, 'phase4 readiness.commit'),
    worktreeFingerprint: sha256(record.worktreeFingerprint, 'phase4 readiness.worktreeFingerprint'),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint: sha256(record.configurationFingerprint, 'phase4 readiness.configurationFingerprint'),
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    host: parseHost(record.host, 'phase4 readiness.host'),
    categories: parseCategories(record.categories, 'phase4 readiness.categories'),
    readiness: parseReadiness(record.readiness, 'phase4 readiness.readiness'),
  }
}

function validateCategoryCoverage(categories: readonly Phase4CategoryRecord[], context: string): void {
  const seen = new Set<Phase4Category>()
  const duplicates = new Set<Phase4Category>()
  for (const category of categories) {
    if (seen.has(category.category)) duplicates.add(category.category)
    seen.add(category.category)
  }
  if (duplicates.size > 0) throw new Error(`${context} contains duplicate categories: ${[...duplicates].join(', ')}`)
  const missing = REQUIRED_CATEGORIES.filter(category => !seen.has(category))
  if (missing.length > 0) throw new Error(`${context} is missing categories: ${missing.join(', ')}`)
  if (categories.length !== REQUIRED_CATEGORIES.length) {
    throw new Error(`${context} must contain exactly ${String(REQUIRED_CATEGORIES.length)} categories`)
  }
}

function validateCategoryMetadata(categories: readonly Phase4CategoryRecord[], context: string): void {
  validateCategoryCoverage(categories, context)
  for (const [index, category] of categories.entries()) {
    if (category.status === 'PROVEN' && category.evidence.length === 0) {
      throw new Error(`${context}[${String(index)}] marked PROVEN but has no evidence`)
    }
    if (category.status === 'PROVEN') {
      const eligible = category.evidence.some(evidence => isEligibleProofMetadata(category.category, evidence))
      if (!eligible) {
        throw new Error(`${context}[${String(index)}] marked PROVEN but its evidence is not qualifying Phase 4 execution evidence`)
      }
    }
  }
}

function validateReadinessDecision(
  categories: readonly Phase4CategoryRecord[],
  readiness: Phase4ReadinessInput,
  context: string,
): void {
  if (readiness.classification !== 'MVP') {
    throw new Error(`${context} promotion is capped at MVP until a trusted signed release receipt is integrated`)
  }
  const blocked = categories.filter(category => category.status !== 'PROVEN')
  if (blocked.length > 0 && readiness.limitations.length === 0) {
    throw new Error(`${context}.limitations must explain every non-PROVEN category`)
  }
}

function validateTimes(createdAt: string, updatedAt: string, context: string): void {
  if (Date.parse(updatedAt) < Date.parse(createdAt)) throw new Error(`${context}.updatedAt must not precede createdAt`)
}

/** Validate a Phase 4 baseline record without reading its referenced files. */
export function validateProductionCandidateBaseline(value: unknown): Phase4Baseline {
  const record = parseBaseline(value)
  validateTimes(record.createdAt, record.updatedAt, 'phase4 baseline')
  validateCategoryMetadata(record.categories, 'phase4 baseline.categories')
  validateReadinessDecision(record.categories, record.readiness, 'phase4 baseline.readiness')
  return record
}

/** Validate a Phase 4 readiness companion without checking the current checkout. */
export function validateProductionCandidateReadiness(value: unknown): Phase4ReadinessRecord {
  const record = parseReadinessRecord(value)
  validateTimes(record.createdAt, record.updatedAt, 'phase4 readiness')
  validateCategoryMetadata(record.categories, 'phase4 readiness.categories')
  validateReadinessDecision(record.categories, record.readiness, 'phase4 readiness.readiness')
  return record
}

function isPhase4EvidencePath(path: string): boolean {
  if (!path.startsWith(`${PHASE4_ARTIFACT_ROOT}/`)) return false
  return path !== DEFAULT_BASELINE_PATH && path !== DEFAULT_READINESS_PATH
}

function hasDisallowedProofMetadata(evidence: Phase4Evidence): boolean {
  const marker = `${evidence.kind}\n${evidence.path}`.toLowerCase()
  return DISALLOWED_PROOF_KINDS.has(evidence.kind)
    || marker.includes('production-boundary')
    || marker.includes('phase3')
    || marker.includes('mock')
    || marker.includes('fixture')
    || marker.includes('wine')
    || marker.includes('checksum')
    || (marker.includes('provenance') && evidence.kind !== 'attestation' && evidence.kind !== 'signature')
    || marker.includes('unsigned')
}

function requiredProofKinds(category: Phase4Category): ReadonlySet<Phase4EvidenceKind> | null {
  switch (category) {
    case 'provider':
      return new Set(['provider-test'])
    case 'linux':
    case 'windows':
    case 'macosArm64':
    case 'macosX64':
      return new Set(['native-test'])
    case 'extensionIsolation':
      return new Set(['executed-check', 'native-test'])
    case 'workflowLifecycle':
      return new Set(['workflow-test', 'executed-check'])
    case 'sessionLifecycle':
      return new Set(['session-test', 'executed-check'])
    case 'longRun':
      return new Set(['long-run'])
    case 'memory':
    case 'performance':
      return new Set(['performance-run', 'long-run', 'executed-check'])
    case 'backupRestore':
      return new Set(['backup-restore'])
    case 'releaseSigning':
      return new Set(['signature', 'attestation'])
    case 'supplyChain':
      return new Set(['attestation'])
    default:
      return null
  }
}

function evidenceMarkers(category: Phase4Category, evidence: Phase4Evidence, content: string): boolean {
  const required = [
    'phase4-production-candidate-evidence: v1',
    `category=${category}`,
    'status=PROVEN',
  ]
  if (category === 'provider') required.push('provider=real')
  if (category === 'releaseSigning') required.push('signature=verified')
  if (category === 'supplyChain') required.push('attestation=verified')
  if (!isEligibleProofMetadata(category, evidence)) return false
  const lowerContent = content.toLowerCase()
  if (
    lowerContent.includes('wine')
    || lowerContent.includes('mock')
    || lowerContent.includes('unsigned')
    || lowerContent.includes('not-configured')
    || lowerContent.includes('phase3')
    || lowerContent.includes('production-boundary')
  ) return false
  return required.every(marker => content.includes(marker))
}

function isEligibleProofMetadata(category: Phase4Category, evidence: Phase4Evidence): boolean {
  if (hasDisallowedProofMetadata(evidence)) return false
  if (!isPhase4EvidencePath(evidence.path) || !PROOF_KINDS.has(evidence.kind)) return false
  const kinds = requiredProofKinds(category)
  return kinds === null || kinds.has(evidence.kind)
}

function validateEvidenceFiles(repoRoot: string, categories: readonly Phase4CategoryRecord[]): void {
  const root = realpathSync(repoRoot)
  for (const category of categories) {
    let hasQualifyingProof = false
    for (const evidence of category.evidence) {
      const path = resolve(repoRoot, evidence.path)
      const realPath = realpathSync(path)
      const escaped = relative(root, realPath)
      if (escaped === '' || escaped.startsWith('..') || isAbsolute(escaped)) {
        throw new Error(`phase4 evidence file escapes the repository: ${evidence.path}`)
      }
      // The repository is validated as a cooperative local checkout. The
      // final evidence component is nevertheless opened once with no-follow
      // semantics so a planted leaf symlink cannot change what is hashed.
      const content = readRegularFile(path, `phase4 evidence file ${evidence.path}`)
      const actualSha256 = createHash('sha256').update(content).digest('hex')
      if (content.byteLength !== evidence.bytes || actualSha256 !== evidence.sha256) {
        throw new Error(`phase4 evidence file checksum mismatch: ${evidence.path}`)
      }
      const text = content.toString('utf8')
      if (containsCredential(text)) {
        throw new Error(`phase4 evidence file looks like it contains a credential: ${evidence.path}`)
      }
      if (category.status === 'PROVEN' && evidenceMarkers(category.category, evidence, text)) hasQualifyingProof = true
    }
    if (category.status === 'PROVEN' && !hasQualifyingProof) {
      throw new Error(`phase4 category ${category.category} is PROVEN without qualifying Phase 4 execution evidence`)
    }
  }
}

function currentCpuCount(): number {
  try {
    return availableParallelism()
  } catch {
    return 1
  }
}

function currentPnpmVersion(): string {
  try {
    return execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim() || 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** Read the current host and toolchain identity used by Phase 4 evidence. */
export function currentPhase4Host(): Phase4Host {
  return {
    os: process.platform,
    arch: process.arch,
    node: process.versions.node,
    pnpm: currentPnpmVersion(),
    cpuCount: currentCpuCount(),
    memoryBytes: totalmem(),
  }
}

/** Compute the current SHA-256 fingerprint of the Phase 4 configuration files. */
export function currentConfigurationFingerprint(repoRoot: string): string {
  const root = resolve(repoRoot)
  const hash = createHash('sha256')
  hash.update(`${CONFIGURATION_FINGERPRINT_ALGORITHM}\u0000`)
  for (const path of CONFIGURATION_PATHS) {
    const absolute = resolve(root, path)
    assertRegularFile(absolute, 'Phase 4 configuration file')
    hash.update(`${path}\u0000`)
    hash.update(readFileSync(absolute))
  }
  return hash.digest('hex')
}

function repositoryPath(repoRoot: string, value: string, context: string): string {
  if (isAbsolute(value)) {
    if (win32.isAbsolute(value) || value.includes('\\') || resolve(value) !== value) throw new Error(`${context} must be a normalized repository path`)
  } else {
    normalizedPath(value, context)
  }
  const root = resolve(repoRoot)
  const path = resolve(root, value)
  const escaped = relative(root, path)
  if (escaped === '' || escaped.startsWith('..') || isAbsolute(escaped)) throw new Error(`${context} must remain inside the repository`)
  let parent = dirname(path)
  while (true) {
    const stat = lstatSync(parent, { throwIfNoEntry: false })
    if (stat !== undefined) {
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${context} must not traverse a symlink or non-directory parent`)
      const realParent = realpathSync(parent)
      const realEscaped = relative(realpathSync(root), realParent)
      if (realEscaped.startsWith('..') || isAbsolute(realEscaped)) {
        throw new Error(`${context} must remain inside the repository`)
      }
      break
    }
    const next = dirname(parent)
    if (next === parent) throw new Error(`${context} has no existing parent directory`)
    parent = next
  }
  return path
}

function readJson(path: string, context: string): { readonly value: unknown; readonly text: string } {
  assertRegularFile(path, context)
  const text = readFileSync(path, 'utf8')
  try {
    return { value: JSON.parse(text) as unknown, text }
  } catch (error) {
    throw new Error(`${context} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function validateIdentity(identity: WorktreeIdentity, context: string): WorktreeIdentity {
  return {
    commit: commit(identity.commit, `${context}.commit`),
    worktreeFingerprint: sha256(identity.worktreeFingerprint, `${context}.worktreeFingerprint`),
  }
}

function validateConfigurationFingerprint(value: string, context: string): string {
  return sha256(value, context)
}

function identityFor(repoRoot: string, identity: WorktreeIdentity | undefined): WorktreeIdentity {
  return identity === undefined ? currentWorktreeIdentity(repoRoot) : validateIdentity(identity, 'identity')
}

function hostFor(host: Phase4Host | undefined): Phase4Host {
  return host === undefined ? currentPhase4Host() : parseHost(host, 'host')
}

function configurationFor(repoRoot: string, fingerprint: string | undefined): string {
  return fingerprint === undefined
    ? currentConfigurationFingerprint(repoRoot)
    : validateConfigurationFingerprint(fingerprint, 'configurationFingerprint')
}

interface PreparedBaseline {
  readonly repoRoot: string
  readonly baselinePath: string
  readonly baseline: Phase4Baseline
}

function prepareBaseline(options: Phase4WriteOptions): PreparedBaseline {
  const repoRoot = resolve(options.repoRoot)
  const baselinePath = repositoryPath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'phase4 baseline path')
  assertOutputAbsent(baselinePath, 'phase4 baseline')
  const identity = identityFor(repoRoot, options.identity)
  const host = hostFor(options.host)
  const configurationFingerprint = configurationFor(repoRoot, options.configurationFingerprint)
  const now = timestamp(options.now ?? new Date().toISOString(), 'now')
  const baseline = makeBaseline(options.input, identity, host, configurationFingerprint, now)
  validateEvidenceFiles(repoRoot, baseline.categories)
  return { repoRoot, baselinePath, baseline }
}

function makeBaseline(
  input: Phase4CandidateInput,
  identity: WorktreeIdentity,
  host: Phase4Host,
  configurationFingerprint: string,
  now: string,
): Phase4Baseline {
  const parsed = parseInput(input)
  const createdAt = parsed.capturedAt ?? now
  const baseline: Phase4Baseline = {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    program: BASELINE_PROGRAM,
    createdAt,
    updatedAt: now,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint,
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    host,
    categories: parsed.categories,
    readiness: parsed.readiness,
  }
  validateProductionCandidateBaseline(baseline)
  return baseline
}

function makeReadiness(baseline: Phase4Baseline, baselineSha256: string): Phase4ReadinessRecord {
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: READINESS_PROGRAM,
    baselineSha256,
    createdAt: baseline.createdAt,
    updatedAt: baseline.updatedAt,
    commit: baseline.commit,
    worktreeFingerprint: baseline.worktreeFingerprint,
    fingerprintAlgorithm: baseline.fingerprintAlgorithm,
    configurationFingerprint: baseline.configurationFingerprint,
    configurationFingerprintAlgorithm: baseline.configurationFingerprintAlgorithm,
    host: baseline.host,
    categories: baseline.categories,
    readiness: baseline.readiness,
  }
}

function assertOutputAbsent(path: string, context: string): void {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat !== undefined) throw new Error(`${context} already exists at ${path}; existing records are never overwritten`)
}

function assertPair(
  baseline: Phase4Baseline,
  readiness: Phase4ReadinessRecord,
  baselineText: string,
): void {
  const expectedBaselineSha256 = digestText(baselineText)
  if (readiness.baselineSha256 !== expectedBaselineSha256) throw new Error('phase4 readiness is stale: baseline checksum does not match')
  if (baseline.createdAt !== readiness.createdAt || baseline.updatedAt !== readiness.updatedAt) throw new Error('phase4 readiness is stale: timestamps do not match the baseline')
  if (baseline.commit !== readiness.commit || baseline.worktreeFingerprint !== readiness.worktreeFingerprint) throw new Error('phase4 readiness is stale: checkout identity does not match the baseline')
  if (baseline.configurationFingerprint !== readiness.configurationFingerprint) throw new Error('phase4 readiness is stale: configuration fingerprint does not match the baseline')
  if (JSON.stringify(baseline.host) !== JSON.stringify(readiness.host)) throw new Error('phase4 readiness is stale: host identity does not match the baseline')
  if (JSON.stringify(baseline.categories) !== JSON.stringify(readiness.categories)) throw new Error('phase4 readiness does not match the baseline category records')
  if (JSON.stringify(baseline.readiness) !== JSON.stringify(readiness.readiness)) throw new Error('phase4 readiness does not match the baseline decision')
}

function assertCurrentBinding(
  label: string,
  record: Phase4Baseline | Phase4ReadinessRecord,
  identity: WorktreeIdentity,
  host: Phase4Host,
  configurationFingerprint: string,
): void {
  if (record.commit !== identity.commit) throw new Error(`${label} is stale: commit ${record.commit} does not match current HEAD ${identity.commit}`)
  if (record.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error(`${label} is stale: worktree fingerprint does not match the current checkout`)
  if (record.configurationFingerprint !== configurationFingerprint) throw new Error(`${label} is stale: configuration fingerprint does not match the current configuration`)
  const mismatches = (['os', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'] as const).filter(key => record.host[key] !== host[key])
  if (mismatches.length > 0) {
    const details = mismatches.map(key => `${key}=${JSON.stringify(record.host[key])} (current ${JSON.stringify(host[key])})`).join(', ')
    throw new Error(`${label} is stale: host identity does not match (${details})`)
  }
}

interface LoadedPhase4Pair {
  readonly baseline: Phase4Baseline
  readonly readiness: Phase4ReadinessRecord
  readonly baselineText: string
  readonly baselinePath: string
  readonly readinessPath: string
}

interface CurrentBaselineContext {
  readonly repoRoot: string
  readonly baselinePath: string
  readonly baselineText: string
  readonly baseline: Phase4Baseline
  readonly identity: WorktreeIdentity
  readonly host: Phase4Host
  readonly configurationFingerprint: string
}

interface CurrentPairContext {
  readonly pair: LoadedPhase4Pair
  readonly identity: WorktreeIdentity
  readonly configurationFingerprint: string
}

function loadPair(repoRoot: string, baselinePathValue: string | undefined, readinessPathValue: string | undefined): LoadedPhase4Pair {
  const baselinePath = repositoryPath(repoRoot, baselinePathValue ?? DEFAULT_BASELINE_PATH, 'phase4 baseline path')
  const readinessPath = repositoryPath(repoRoot, readinessPathValue ?? DEFAULT_READINESS_PATH, 'phase4 readiness path')
  if (baselinePath === readinessPath) throw new Error('phase4 baseline and readiness paths must differ')
  const baselineLoaded = readJson(baselinePath, 'phase4 baseline')
  const readinessLoaded = readJson(readinessPath, 'phase4 readiness')
  const baseline = validateProductionCandidateBaseline(baselineLoaded.value)
  const readiness = validateProductionCandidateReadiness(readinessLoaded.value)
  assertPair(baseline, readiness, baselineLoaded.text)
  return { baseline, readiness, baselineText: baselineLoaded.text, baselinePath, readinessPath }
}

function currentBaselineContext(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): CurrentBaselineContext {
  const repoRoot = resolve(options.repoRoot)
  const baselinePath = repositoryPath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'phase4 baseline path')
  const loaded = readJson(baselinePath, 'phase4 baseline')
  const baseline = validateProductionCandidateBaseline(loaded.value)
  const identity = identityFor(repoRoot, options.identity)
  const host = hostFor(options.host)
  const configurationFingerprint = configurationFor(repoRoot, options.configurationFingerprint)
  assertCurrentBinding('phase4 baseline', baseline, identity, host, configurationFingerprint)
  validateEvidenceFiles(repoRoot, baseline.categories)
  return { repoRoot, baselinePath, baselineText: loaded.text, baseline, identity, host, configurationFingerprint }
}

function currentPairContext(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): CurrentPairContext {
  const repoRoot = resolve(options.repoRoot)
  const pair = loadPair(repoRoot, options.baselinePath, options.readinessPath)
  const identity = identityFor(repoRoot, options.identity)
  const host = hostFor(options.host)
  const configurationFingerprint = configurationFor(repoRoot, options.configurationFingerprint)
  assertCurrentBinding('phase4 baseline', pair.baseline, identity, host, configurationFingerprint)
  assertCurrentBinding('phase4 readiness', pair.readiness, identity, host, configurationFingerprint)
  validateEvidenceFiles(repoRoot, pair.baseline.categories)
  return { pair, identity, configurationFingerprint }
}

function reportFor(
  baseline: Phase4Baseline,
  identity: WorktreeIdentity,
  configurationFingerprint: string,
): Phase4CheckReport {
  const statuses = Object.fromEntries(REQUIRED_CATEGORIES.map((category) => {
    const item = baseline.categories.find(candidate => candidate.category === category)
    if (item === undefined) throw new Error(`phase4 baseline is missing category ${category}`)
    return [category, item.status] as const
  })) as Record<Phase4Category, Phase4Status>
  const blockedCategories = REQUIRED_CATEGORIES.filter(category => statuses[category] !== 'PROVEN')
  const classification = blockedCategories.length > 0 ? 'MVP' : baseline.readiness.classification
  return {
    status: 'valid',
    classification,
    promotion: { classification, blockedCategories },
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    configurationFingerprint,
    host: baseline.host,
    categories: statuses,
  }
}

/** Write a fresh Phase 4 baseline and readiness pair without running evidence commands. */
export function writeProductionCandidateRecords(options: Phase4WriteOptions): Phase4WriteResult {
  const prepared = prepareBaseline(options)
  const { repoRoot, baselinePath, baseline } = prepared
  const readinessPath = repositoryPath(repoRoot, options.readinessPath ?? DEFAULT_READINESS_PATH, 'phase4 readiness path')
  if (baselinePath === readinessPath) throw new Error('phase4 baseline and readiness paths must differ')
  assertOutputAbsent(readinessPath, 'phase4 readiness')
  const baselineText = jsonText(baseline)
  const readiness = makeReadiness(baseline, digestText(baselineText))
  validateProductionCandidateReadiness(readiness)
  writeJsonAtomically(baselinePath, baseline)
  writeJsonAtomically(readinessPath, readiness)
  return { baseline, readiness, baselinePath, readinessPath }
}

/** Write only a fresh Phase 4 baseline; use the pair writer for a promotable record set. */
export function writeProductionCandidateBaseline(options: Phase4WriteOptions): Phase4Baseline {
  const { baselinePath, baseline } = prepareBaseline(options)
  writeJsonAtomically(baselinePath, baseline)
  return baseline
}

/** Write a readiness companion for an already-written current Phase 4 baseline. */
export function writeProductionCandidateReadiness(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): Phase4ReadinessRecord {
  const repoRoot = resolve(options.repoRoot)
  const readinessPath = repositoryPath(repoRoot, options.readinessPath ?? DEFAULT_READINESS_PATH, 'phase4 readiness path')
  assertOutputAbsent(readinessPath, 'phase4 readiness')
  const current = currentBaselineContext(options)
  if (current.baselinePath === readinessPath) throw new Error('phase4 baseline and readiness paths must differ')
  const readiness = makeReadiness(current.baseline, digestText(current.baselineText))
  validateProductionCandidateReadiness(readiness)
  writeJsonAtomically(readinessPath, readiness)
  return readiness
}

/** Validate the Phase 4 pair against the current checkout without running tests or commands. */
export function checkProductionCandidate(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): Phase4CheckReport {
  const current = currentPairContext(options)
  return reportFor(current.pair.baseline, current.identity, current.configurationFingerprint)
}

/** Validate only the Phase 4 baseline and its referenced evidence against the current checkout. */
export function checkProductionCandidateBaseline(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): Phase4CheckReport {
  const current = currentBaselineContext(options)
  return reportFor(current.baseline, current.identity, current.configurationFingerprint)
}

/** Validate the Phase 4 readiness companion and its paired baseline. */
export function checkProductionCandidateReadiness(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: Phase4Host
  readonly configurationFingerprint?: string
}): Phase4ReadinessRecord {
  return currentPairContext(options).pair.readiness
}

function main(): void {
  const { positionals, values } = parseArgs({
    args: process.argv[2] === '--' ? process.argv.slice(3) : process.argv.slice(2),
    options: {
      'repo-root': { type: 'string' },
      path: { type: 'string' },
      'baseline-path': { type: 'string' },
      'readiness-path': { type: 'string' },
      input: { type: 'string' },
      check: { type: 'boolean' },
      write: { type: 'boolean' },
      force: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  })
  if (values.help === true) {
    console.log('usage: pnpm run production-candidate:check -- [check|--check] [--repo-root <checkout>] [--path <baseline.json>] [--readiness-path <readiness.json>] [--json]')
    console.log('usage: pnpm run production-candidate:check -- write [--repo-root <checkout>] [--input <sanitized.json>] [--json]')
    return
  }
  if (positionals.length > 1) usage()
  const positional = positionals[0]
  if (positional !== undefined && positional !== 'check' && positional !== 'write') usage()
  if (values.check === true && values.write === true) usage()
  if (values.check === true && positional !== undefined && positional !== 'check') usage()
  if (values.write === true && positional !== undefined && positional !== 'write') usage()
  const command = values.write === true || positional === 'write' ? 'write' : 'check'
  if (command === 'check' && (values.input !== undefined || values.force === true)) usage()
  if (command === 'write' && values.input === undefined) throw new Error('write requires --input <sanitized.json>')
  if (values.force === true) throw new Error('production-candidate write never overwrites existing records; --force is unsupported')
  if (values.path !== undefined && values['baseline-path'] !== undefined) usage()
  const repoRoot = resolve(values['repo-root'] ?? process.cwd())
  const baselinePath = values['baseline-path'] ?? values.path
  if (command === 'check') {
    const report = checkProductionCandidate({
      repoRoot,
      ...(baselinePath === undefined ? {} : { baselinePath }),
      ...(values['readiness-path'] === undefined ? {} : { readinessPath: values['readiness-path'] }),
    })
    if (values.json === true) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log(`production-candidate: ${report.classification}`)
      console.log(`commit: ${report.commit}`)
      console.log(`worktree fingerprint: ${report.worktreeFingerprint}`)
      console.log(`configuration fingerprint: ${report.configurationFingerprint}`)
      console.log(`blocked categories: ${report.promotion.blockedCategories.length === 0 ? 'none' : report.promotion.blockedCategories.join(', ')}`)
    }
    return
  }
  const inputPath = resolve(repoRoot, values.input as string)
  const input = readJson(inputPath, 'phase4 input').value
  const written = writeProductionCandidateRecords({
    repoRoot,
    input: input as Phase4CandidateInput,
    ...(baselinePath === undefined ? {} : { baselinePath }),
    ...(values['readiness-path'] === undefined ? {} : { readinessPath: values['readiness-path'] }),
  })
  if (values.json === true) {
    console.log(JSON.stringify({
      ...Object.fromEntries([
        ['status', 'written'],
        ['baselinePath', written.baselinePath],
        ['readinessPath', written.readinessPath],
        ['classification', written.readiness.readiness.classification],
        ['commit', written.baseline.commit],
        ['worktreeFingerprint', written.baseline.worktreeFingerprint],
        ['configurationFingerprint', written.baseline.configurationFingerprint],
      ]),
    }, null, 2))
  } else {
    console.log(`production-candidate: wrote ${written.baselinePath} and ${written.readinessPath} (${written.readiness.readiness.classification})`)
  }
}

function usage(): never {
  throw new Error('usage: pnpm run production-candidate:check -- [check|write] [--repo-root <checkout>] [--path <baseline.json>] [--readiness-path <readiness.json>] [--input <sanitized.json>] [--json]')
}

if (isEntry(import.meta.url)) {
  try {
    main()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (process.argv.includes('--json')) console.error(JSON.stringify({ status: 'invalid', error: { message } } satisfies Phase4CliErrorReport))
    else console.error(`production-candidate: ${message}`)
    process.exitCode = 1
  }
}
