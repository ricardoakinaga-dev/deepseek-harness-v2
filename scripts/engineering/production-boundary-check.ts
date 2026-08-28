/** Validate the versioned local evidence baseline for the Phase 3 program. */

import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { parseArgs } from 'node:util'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
  type WorktreeIdentity,
} from './state-of-the-art-check.ts'
import { isEntry } from '../release/process.ts'

/** The directory used for generated Phase 3 evidence. */
export const DEFAULT_BASELINE_PATH = 'artifacts/engineering/production-boundary/baseline.json'

/** The directory in which passed-command proof files must be generated. */
export const GENERATED_EVIDENCE_ROOT = 'artifacts/engineering/production-boundary/'

/** The readiness companion bound to the Phase 3 baseline. */
export const DEFAULT_READINESS_PATH = 'artifacts/engineering/production-boundary/production-readiness.json'

/** The machine-readable baseline schema version. */
export const BASELINE_SCHEMA_VERSION = 2

/** The machine-readable readiness companion schema version. */
export const READINESS_SCHEMA_VERSION = 1

/** The machine-readable Phase 3 program identifier. */
export const BASELINE_PROGRAM = 'production-boundary'

/** The machine-readable Phase 3 readiness companion identifier. */
export const READINESS_PROGRAM = 'production-boundary-readiness'

/** The six workstreams that every baseline must account for. */
export const WORKSTREAMS = ['P3.1', 'P3.2', 'P3.3', 'P3.4', 'P3.5', 'P3.6'] as const

/** Results that can be recorded for a command lane. */
export const BASELINE_STATUSES = ['passed', 'failed', 'skipped', 'unavailable', 'not-run', 'stale'] as const

/** Readiness labels accepted by the local baseline. */
export const BASELINE_CLASSIFICATIONS = ['MVP', 'Release Candidate', 'Production Candidate', 'Production Ready'] as const

type Workstream = (typeof WORKSTREAMS)[number]
type BaselineStatus = (typeof BASELINE_STATUSES)[number]
type BaselineClassification = (typeof BASELINE_CLASSIFICATIONS)[number]

/** Kinds of repository file that may substantiate one command result. */
export const EVIDENCE_FILE_KINDS = ['test-log', 'report', 'artifact', 'source', 'documentation'] as const
type EvidenceFileKind = (typeof EVIDENCE_FILE_KINDS)[number]

/** Host identity captured with the baseline. */
export interface ProductionBoundaryHost {
  readonly os: string
  readonly arch: string
  readonly node: string
  readonly pnpm: string
  readonly cpuCount: number
  readonly memoryBytes: number
}

/** Test or gate-assertion counters captured for one command. */
export interface ProductionBoundaryTests {
  readonly passed: number
  readonly failed: number
  readonly skipped: number
}

/** A checksum-bound repository file referenced by one command result. */
export interface ProductionBoundaryEvidenceFile {
  readonly path: string
  readonly sha256: string
  readonly bytes: number
  readonly kind: EvidenceFileKind
}

/** One command result supplied to the baseline writer. */
export interface ProductionBoundaryCommandInput {
  readonly id: string
  readonly workstream: Workstream
  readonly command: string
  readonly status: BaselineStatus
  readonly startedAt: string
  readonly finishedAt: string
  readonly durationMs: number
  readonly exitCode: number | null
  readonly peakRssBytes: number
  readonly tests: ProductionBoundaryTests
  readonly skips: readonly string[]
  readonly warnings: readonly string[]
  readonly evidence: readonly string[]
  readonly evidenceFiles: readonly ProductionBoundaryEvidenceFile[]
  readonly environment: Readonly<Record<string, string>>
  readonly reason?: string
}

/** Readiness summary supplied to the baseline writer. */
export interface ProductionBoundaryReadinessInput {
  readonly classification: BaselineClassification
  readonly limitations: readonly string[]
}

/** Complete input accepted by the baseline writer. */
export interface ProductionBoundaryBaselineInput {
  readonly capturedAt: string
  readonly commands: readonly ProductionBoundaryCommandInput[]
  readonly readiness: ProductionBoundaryReadinessInput
}

/** A normalized command stored in the baseline. */
export interface ProductionBoundaryCommand extends ProductionBoundaryCommandInput {}

/** The machine-readable Phase 3 evidence baseline. */
export interface ProductionBoundaryBaseline {
  readonly schemaVersion: typeof BASELINE_SCHEMA_VERSION
  readonly program: typeof BASELINE_PROGRAM
  readonly capturedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly host: ProductionBoundaryHost
  readonly commands: readonly ProductionBoundaryCommand[]
  readonly readiness: ProductionBoundaryReadinessInput
}

/** One workstream's counts in the machine-readable readiness companion. */
export interface ProductionBoundaryWorkstreamReadiness {
  readonly status: 'passed' | 'incomplete'
  readonly counts: Readonly<Record<BaselineStatus, number>>
}

/** The machine-readable readiness companion bound to one baseline file. */
export interface ProductionBoundaryReadinessRecord {
  readonly schemaVersion: typeof READINESS_SCHEMA_VERSION
  readonly program: typeof READINESS_PROGRAM
  readonly baselineSha256: string
  readonly capturedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly host: ProductionBoundaryHost
  readonly readiness: ProductionBoundaryReadinessInput
  readonly workstreams: Readonly<Record<Workstream, ProductionBoundaryWorkstreamReadiness>>
}

/** Compact result printed by a successful baseline check. */
export interface ProductionBoundaryCheckReport {
  readonly status: 'valid'
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly host: ProductionBoundaryHost
  readonly workstreams: Readonly<Record<Workstream, Readonly<Record<BaselineStatus, number>>>>
  readonly classification: BaselineClassification
}

/** The two records produced by one paired baseline write. */
export interface ProductionBoundaryWriteResult {
  readonly baseline: ProductionBoundaryBaseline
  readonly readiness: ProductionBoundaryReadinessRecord
  readonly baselinePath: string
  readonly readinessPath: string
}

/** Stable machine-readable CLI failure. */
export interface ProductionBoundaryCliErrorReport {
  readonly status: 'invalid'
  readonly error: { readonly message: string }
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const COMMIT_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SECRET_PATTERN = new RegExp([
  'DEEPSEEK_API_KEY\\s*=',
  '(?:Bearer|Basic)\\s+[-A-Za-z0-9._~+/=]{20,}',
  'sk-[A-Za-z0-9]{20,}',
  '-----BEGIN [^-\\n]+ PRIVATE KEY-----',
].join('|'), 'i')

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be a JSON object`)
  return value as Record<string, unknown>
}

function assertKeys(record: Record<string, unknown>, required: readonly string[], optional: readonly string[], context: string): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in record))
  const unexpected = Object.keys(record).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(`${context} has invalid fields: ${[...missing.map(key => `missing ${key}`), ...unexpected.map(key => `unexpected ${key}`)].join(', ')}`)
  }
}

function nonEmptyString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${context} must be a non-empty string`)
  if (value.includes('\u0000')) throw new Error(`${context} must not contain NUL`)
  if (SECRET_PATTERN.test(value)) throw new Error(`${context} looks like it contains a credential; record sanitized metadata only`)
  return value
}

function optionalString(value: unknown, context: string): string | undefined {
  return value === undefined ? undefined : nonEmptyString(value, context)
}

function stringArray(value: unknown, context: string, allowEmpty: boolean): string[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) throw new Error(`${context} must be an${allowEmpty ? '' : ' non-empty'} array of strings`)
  return value.map((item, index) => nonEmptyString(item, `${context}[${String(index)}]`))
}

function enumValue<T extends string>(value: unknown, values: readonly T[], context: string): T {
  if (typeof value !== 'string' || !values.includes(value as T)) throw new Error(`${context} must be one of ${values.join(', ')}`)
  return value as T
}

function timestamp(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!ISO_TIMESTAMP_PATTERN.test(result) || Number.isNaN(Date.parse(result))) throw new Error(`${context} must be an ISO-8601 UTC timestamp with milliseconds`)
  return result
}

function nonNegativeInteger(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${context} must be a non-negative safe integer`)
  return value as number
}

function nonNegativeNumber(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${context} must be a non-negative finite number`)
  return value
}

function digest(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!SHA256_PATTERN.test(result)) throw new Error(`${context} must be a lowercase SHA-256 digest`)
  return result
}

function commit(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!COMMIT_PATTERN.test(result)) throw new Error(`${context} must be a full Git commit SHA`)
  return result
}

function stringRecord(value: unknown, context: string): Record<string, string> {
  const record = objectRecord(value, context)
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(record)) {
    if (!/^[A-Za-z0-9_.-]+$/.test(key)) throw new Error(`${context} contains an invalid key ${JSON.stringify(key)}`)
    if (/(?:API_KEY|TOKEN|PASSWORD|SECRET|PRIVATE_KEY|CREDENTIAL)/i.test(key)) {
      throw new Error(`${context}.${key} is sensitive; record sanitized environment metadata only`)
    }
    result[key] = nonEmptyString(item, `${context}.${key}`)
  }
  return result
}

function parseTests(value: unknown, context: string): ProductionBoundaryTests {
  const record = objectRecord(value, context)
  assertKeys(record, ['passed', 'failed', 'skipped'], [], context)
  return {
    passed: nonNegativeInteger(record.passed, `${context}.passed`),
    failed: nonNegativeInteger(record.failed, `${context}.failed`),
    skipped: nonNegativeInteger(record.skipped, `${context}.skipped`),
  }
}

function parseHost(value: unknown, context: string): ProductionBoundaryHost {
  const record = objectRecord(value, context)
  assertKeys(record, ['os', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'], [], context)
  return {
    os: nonEmptyString(record.os, `${context}.os`),
    arch: nonEmptyString(record.arch, `${context}.arch`),
    node: nonEmptyString(record.node, `${context}.node`),
    pnpm: nonEmptyString(record.pnpm, `${context}.pnpm`),
    cpuCount: nonNegativeInteger(record.cpuCount, `${context}.cpuCount`),
    memoryBytes: nonNegativeInteger(record.memoryBytes, `${context}.memoryBytes`),
  }
}

function parseEvidenceFile(value: unknown, context: string): ProductionBoundaryEvidenceFile {
  const record = objectRecord(value, context)
  assertKeys(record, ['path', 'sha256', 'bytes', 'kind'], [], context)
  const path = nonEmptyString(record.path, `${context}.path`)
  if (isAbsolute(path) || path.includes('\\') || path.split('/').some(segment => segment === '..' || segment === '.' || segment === '')) {
    throw new Error(`${context}.path must be a normalized repository-relative path`)
  }
  return {
    path,
    sha256: digest(record.sha256, `${context}.sha256`),
    bytes: nonNegativeInteger(record.bytes, `${context}.bytes`),
    kind: enumValue(record.kind, EVIDENCE_FILE_KINDS, `${context}.kind`),
  }
}

function parseEvidenceFiles(value: unknown, context: string): ProductionBoundaryEvidenceFile[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${context} must be a non-empty array`)
  return value.map((item, index) => parseEvidenceFile(item, `${context}[${String(index)}]`))
}

function validateCommandStatus(command: ProductionBoundaryCommand, context: string): void {
  if (Date.parse(command.finishedAt) < Date.parse(command.startedAt)) throw new Error(`${context}.finishedAt must not precede startedAt`)
  if (command.status === 'passed' && command.exitCode !== 0) throw new Error(`${context} marked passed but exitCode is not 0`)
  if (command.status === 'passed' && command.tests.passed < 1) throw new Error(`${context} marked passed but tests.passed is 0; record the successful gate assertion`)
  if (command.status === 'passed' && command.tests.failed !== 0) throw new Error(`${context} marked passed but tests.failed is not 0`)
  if (command.status === 'passed' && command.tests.skipped !== 0) throw new Error(`${context} marked passed but tests.skipped is not 0`)
  if (command.status === 'passed' && command.skips.length !== 0) throw new Error(`${context} marked passed but skips is not empty`)
  const proofFiles = command.evidenceFiles.filter(file => file.kind === 'test-log' || file.kind === 'report')
  if (command.status === 'passed' && proofFiles.length === 0) {
    throw new Error(`${context} marked passed but has no test-log or report evidence file`)
  }
  if (command.status === 'passed' && proofFiles.every(file => !file.path.startsWith(GENERATED_EVIDENCE_ROOT))) {
    throw new Error(`${context} marked passed but its test-log or report is not generated under ${GENERATED_EVIDENCE_ROOT}`)
  }
  if (command.status === 'failed' && (command.exitCode === 0 || command.exitCode === null)) throw new Error(`${context} marked failed but exitCode is ${String(command.exitCode)}`)
  if (command.status !== 'passed' && command.status !== 'failed' && command.exitCode !== null) {
    throw new Error(`${context} marked ${command.status} but exitCode must be null`)
  }
  if (command.status !== 'passed' && command.reason === undefined) throw new Error(`${context}.reason is required for ${command.status} results`)
}

function parseCommand(value: unknown, context: string): ProductionBoundaryCommand {
  const record = objectRecord(value, context)
  assertKeys(record, ['id', 'workstream', 'command', 'status', 'startedAt', 'finishedAt', 'durationMs', 'exitCode', 'peakRssBytes', 'tests', 'skips', 'warnings', 'evidence', 'evidenceFiles', 'environment'], ['reason'], context)
  const id = nonEmptyString(record.id, `${context}.id`)
  if (!ID_PATTERN.test(id)) throw new Error(`${context}.id contains unsupported characters`)
  const status = enumValue(record.status, BASELINE_STATUSES, `${context}.status`)
  const exitCode = record.exitCode === null ? null : nonNegativeInteger(record.exitCode, `${context}.exitCode`)
  const reason = optionalString(record.reason, `${context}.reason`)
  const command: ProductionBoundaryCommand = {
    id,
    workstream: enumValue(record.workstream, WORKSTREAMS, `${context}.workstream`),
    command: nonEmptyString(record.command, `${context}.command`),
    status,
    startedAt: timestamp(record.startedAt, `${context}.startedAt`),
    finishedAt: timestamp(record.finishedAt, `${context}.finishedAt`),
    durationMs: nonNegativeNumber(record.durationMs, `${context}.durationMs`),
    exitCode,
    peakRssBytes: nonNegativeInteger(record.peakRssBytes, `${context}.peakRssBytes`),
    tests: parseTests(record.tests, `${context}.tests`),
    skips: stringArray(record.skips, `${context}.skips`, true),
    warnings: stringArray(record.warnings, `${context}.warnings`, true),
    evidence: stringArray(record.evidence, `${context}.evidence`, false),
    evidenceFiles: parseEvidenceFiles(record.evidenceFiles, `${context}.evidenceFiles`),
    environment: stringRecord(record.environment, `${context}.environment`),
    ...(reason === undefined ? {} : { reason }),
  }
  validateCommandStatus(command, context)
  return command
}

function parseReadiness(value: unknown, context: string): ProductionBoundaryReadinessInput {
  const record = objectRecord(value, context)
  assertKeys(record, ['classification', 'limitations'], [], context)
  return {
    classification: enumValue(record.classification, BASELINE_CLASSIFICATIONS, `${context}.classification`),
    limitations: stringArray(record.limitations, `${context}.limitations`, false),
  }
}

function parseInput(value: unknown): ProductionBoundaryBaselineInput {
  const record = objectRecord(value, 'production-boundary input')
  assertKeys(record, ['capturedAt', 'commands', 'readiness'], [], 'production-boundary input')
  if (!Array.isArray(record.commands) || record.commands.length === 0) throw new Error('production-boundary input.commands must be a non-empty array')
  return {
    capturedAt: timestamp(record.capturedAt, 'production-boundary input.capturedAt'),
    commands: record.commands.map((item, index) => parseCommand(item, `production-boundary input.commands[${String(index)}]`)),
    readiness: parseReadiness(record.readiness, 'production-boundary input.readiness'),
  }
}

function parseRecord(value: unknown): ProductionBoundaryBaseline {
  const record = objectRecord(value, 'production-boundary baseline')
  assertKeys(record, ['schemaVersion', 'program', 'capturedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'host', 'commands', 'readiness'], [], 'production-boundary baseline')
  if (record.schemaVersion !== BASELINE_SCHEMA_VERSION) throw new Error(`production-boundary baseline.schemaVersion must be ${String(BASELINE_SCHEMA_VERSION)}`)
  if (record.program !== BASELINE_PROGRAM) throw new Error(`production-boundary baseline.program must be ${BASELINE_PROGRAM}`)
  const commandsValue = record.commands
  if (!Array.isArray(commandsValue) || commandsValue.length === 0) throw new Error('production-boundary baseline.commands must be a non-empty array')
  const commands = commandsValue.map((item, index) => parseCommand(item, `production-boundary baseline.commands[${String(index)}]`))
  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    program: BASELINE_PROGRAM,
    capturedAt: timestamp(record.capturedAt, 'production-boundary baseline.capturedAt'),
    commit: commit(record.commit, 'production-boundary baseline.commit'),
    worktreeFingerprint: digest(record.worktreeFingerprint, 'production-boundary baseline.worktreeFingerprint'),
    fingerprintAlgorithm: enumValue(record.fingerprintAlgorithm, [FINGERPRINT_ALGORITHM], 'production-boundary baseline.fingerprintAlgorithm'),
    host: parseHost(record.host, 'production-boundary baseline.host'),
    commands,
    readiness: parseReadiness(record.readiness, 'production-boundary baseline.readiness'),
  }
}

function parseWorkstreamReadiness(value: unknown, context: string): ProductionBoundaryWorkstreamReadiness {
  const record = objectRecord(value, context)
  assertKeys(record, ['status', 'counts'], [], context)
  const countsRecord = objectRecord(record.counts, `${context}.counts`)
  assertKeys(countsRecord, BASELINE_STATUSES, [], `${context}.counts`)
  const parsedCounts = Object.fromEntries(BASELINE_STATUSES.map(status => [
    status,
    nonNegativeInteger(countsRecord[status], `${context}.counts.${status}`),
  ])) as Record<BaselineStatus, number>
  return {
    status: enumValue(record.status, ['passed', 'incomplete'], `${context}.status`),
    counts: parsedCounts,
  }
}

function parseReadinessRecord(value: unknown): ProductionBoundaryReadinessRecord {
  const record = objectRecord(value, 'production-boundary readiness')
  assertKeys(record, ['schemaVersion', 'program', 'baselineSha256', 'capturedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'host', 'readiness', 'workstreams'], [], 'production-boundary readiness')
  if (record.schemaVersion !== READINESS_SCHEMA_VERSION) throw new Error(`production-boundary readiness.schemaVersion must be ${String(READINESS_SCHEMA_VERSION)}`)
  if (record.program !== READINESS_PROGRAM) throw new Error(`production-boundary readiness.program must be ${READINESS_PROGRAM}`)
  const workstreamsRecord = objectRecord(record.workstreams, 'production-boundary readiness.workstreams')
  assertKeys(workstreamsRecord, WORKSTREAMS, [], 'production-boundary readiness.workstreams')
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: READINESS_PROGRAM,
    baselineSha256: digest(record.baselineSha256, 'production-boundary readiness.baselineSha256'),
    capturedAt: timestamp(record.capturedAt, 'production-boundary readiness.capturedAt'),
    commit: commit(record.commit, 'production-boundary readiness.commit'),
    worktreeFingerprint: digest(record.worktreeFingerprint, 'production-boundary readiness.worktreeFingerprint'),
    fingerprintAlgorithm: enumValue(record.fingerprintAlgorithm, [FINGERPRINT_ALGORITHM], 'production-boundary readiness.fingerprintAlgorithm'),
    host: parseHost(record.host, 'production-boundary readiness.host'),
    readiness: parseReadiness(record.readiness, 'production-boundary readiness.readiness'),
    workstreams: Object.fromEntries(WORKSTREAMS.map(workstream => [
      workstream,
      parseWorkstreamReadiness(workstreamsRecord[workstream], `production-boundary readiness.workstreams.${workstream}`),
    ])) as Record<Workstream, ProductionBoundaryWorkstreamReadiness>,
  }
}

function currentHost(): ProductionBoundaryHost {
  return {
    os: process.platform,
    arch: process.arch,
    node: process.versions.node,
    pnpm: pnpmVersion(),
    cpuCount: cpuCount(),
    memoryBytes: totalmem(),
  }
}

function cpuCount(): number {
  try {
    return availableParallelism()
  } catch {
    return 1
  }
}

function pnpmVersion(): string {
  try {
    return execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unavailable'
  }
}

function assertIdentity(record: ProductionBoundaryBaseline, identity: WorktreeIdentity, host: ProductionBoundaryHost): void {
  if (record.commit !== identity.commit) throw new Error(`production-boundary baseline is stale: commit ${record.commit} does not match current HEAD ${identity.commit}`)
  if (record.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error('production-boundary baseline is stale: worktree fingerprint does not match the current checkout')
  const mismatches = (['os', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'] as const)
    .filter(key => record.host[key] !== host[key])
  if (mismatches.length === 0) return
  const details = mismatches
    .map(key => `${key}=${JSON.stringify(record.host[key])} (current ${JSON.stringify(host[key])})`)
    .join(', ')
  throw new Error(`production-boundary baseline is stale: host identity does not match (${details})`)
}

function validateEvidenceFiles(repoRoot: string, commands: readonly ProductionBoundaryCommand[]): void {
  const realRoot = realpathSync(repoRoot)
  for (const command of commands) {
    let hasCommandProof = false
    for (const evidence of command.evidenceFiles) {
      const path = resolve(repoRoot, evidence.path)
      let stat: ReturnType<typeof lstatSync>
      try {
        stat = lstatSync(path)
      } catch {
        throw new Error(`production-boundary evidence file is missing: ${evidence.path}`)
      }
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`production-boundary evidence file is not a regular file: ${evidence.path}`)
      const realPath = realpathSync(path)
      const escaped = relative(realRoot, realPath)
      if (escaped === '' || escaped.startsWith('..') || isAbsolute(escaped)) {
        throw new Error(`production-boundary evidence file escapes the repository: ${evidence.path}`)
      }
      const content = readFileSync(path)
      const actualBytes = content.byteLength
      const actualSha256 = createHash('sha256').update(content).digest('hex')
      if (actualBytes !== evidence.bytes || actualSha256 !== evidence.sha256) {
        throw new Error(`production-boundary evidence file checksum mismatch: ${evidence.path}`)
      }
      if (command.status === 'passed' && (evidence.kind === 'test-log' || evidence.kind === 'report')) {
        if (!evidence.path.startsWith(GENERATED_EVIDENCE_ROOT)) {
          throw new Error(`production-boundary passed-command evidence must be generated under ${GENERATED_EVIDENCE_ROOT}: ${evidence.path}`)
        }
        const text = content.toString('utf8')
        const markers = [
          'production-boundary-evidence: v1',
          `commandId=${command.id}`,
          'status=passed',
          `testsPassed=${String(command.tests.passed)}`,
        ]
        if (markers.every(marker => text.includes(marker))) hasCommandProof = true
      }
    }
    if (command.status === 'passed' && !hasCommandProof) {
      throw new Error(`production-boundary command ${command.id} has no generated evidence file proving its passed result`)
    }
  }
}

function validateCoverage(commands: readonly ProductionBoundaryCommand[]): void {
  const ids = new Set<string>()
  const covered = new Set<Workstream>()
  for (const command of commands) {
    if (ids.has(command.id)) throw new Error(`production-boundary baseline contains duplicate command id ${JSON.stringify(command.id)}`)
    ids.add(command.id)
    covered.add(command.workstream)
  }
  const missing = WORKSTREAMS.filter(workstream => !covered.has(workstream))
  if (missing.length > 0) throw new Error(`production-boundary baseline is missing workstreams: ${missing.join(', ')}`)
}

function validateReadinessClassification(
  commands: readonly ProductionBoundaryCommand[],
  readiness: ProductionBoundaryReadinessInput,
): void {
  if (readiness.classification === 'MVP') return
  const incomplete = commands.filter(command => command.status !== 'passed')
  if (incomplete.length > 0) {
    throw new Error(`production-boundary readiness ${readiness.classification} requires every command result to be passed; incomplete: ${incomplete.map(command => `${command.id}=${command.status}`).join(', ')}`)
  }
}

function counts(commands: readonly ProductionBoundaryCommand[]): Readonly<Record<Workstream, Readonly<Record<BaselineStatus, number>>>> {
  const result = Object.fromEntries(WORKSTREAMS.map(workstream => [
    workstream,
    Object.fromEntries(BASELINE_STATUSES.map(status => [status, 0])) as Record<BaselineStatus, number>,
  ])) as Record<Workstream, Record<BaselineStatus, number>>
  for (const command of commands) result[command.workstream][command.status] += 1
  return result
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

function writeJsonAtomically(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${String(process.pid)}`
  writeFileSync(temporary, jsonText(value), { encoding: 'utf8' })
  renameSync(temporary, path)
}

type BoundaryWritePhase = 'prepared' | 'committed'

interface BoundaryWriteTransaction {
  readonly schemaVersion: 1
  readonly phase: BoundaryWritePhase
  readonly baselinePath: string
  readonly readinessPath: string
  readonly baselineTemporary: string
  readonly readinessTemporary: string
  readonly baselineBackup: string | null
  readonly readinessBackup: string | null
}

function transactionPath(baselinePath: string): string {
  return `${baselinePath}.transaction.json`
}

function transactionAbsolutePath(value: unknown, context: string): string {
  const path = nonEmptyString(value, context)
  if (!isAbsolute(path) || resolve(path) !== path) throw new Error(`${context} must be an absolute normalized path`)
  return path
}

function parseTransaction(value: unknown): BoundaryWriteTransaction {
  const record = objectRecord(value, 'production-boundary write transaction')
  assertKeys(record, ['schemaVersion', 'phase', 'baselinePath', 'readinessPath', 'baselineTemporary', 'readinessTemporary', 'baselineBackup', 'readinessBackup'], [], 'production-boundary write transaction')
  if (record.schemaVersion !== 1) throw new Error('production-boundary write transaction.schemaVersion must be 1')
  const baselineBackup = record.baselineBackup === null ? null : transactionAbsolutePath(record.baselineBackup, 'production-boundary write transaction.baselineBackup')
  const readinessBackup = record.readinessBackup === null ? null : transactionAbsolutePath(record.readinessBackup, 'production-boundary write transaction.readinessBackup')
  return {
    schemaVersion: 1,
    phase: enumValue(record.phase, ['prepared', 'committed'], 'production-boundary write transaction.phase'),
    baselinePath: transactionAbsolutePath(record.baselinePath, 'production-boundary write transaction.baselinePath'),
    readinessPath: transactionAbsolutePath(record.readinessPath, 'production-boundary write transaction.readinessPath'),
    baselineTemporary: transactionAbsolutePath(record.baselineTemporary, 'production-boundary write transaction.baselineTemporary'),
    readinessTemporary: transactionAbsolutePath(record.readinessTemporary, 'production-boundary write transaction.readinessTemporary'),
    baselineBackup,
    readinessBackup,
  }
}

function assertTransactionPaths(transaction: BoundaryWriteTransaction, baselinePath: string): void {
  if (transaction.baselinePath !== baselinePath) throw new Error('production-boundary write transaction targets a different baseline path')
  if (transaction.baselinePath === transaction.readinessPath) throw new Error('production-boundary write transaction has identical record paths')
  if (dirname(transaction.baselinePath) !== dirname(transaction.readinessPath)) {
    throw new Error('production-boundary write transaction must keep both records in one directory')
  }
  for (const [target, temporary, backup] of [
    [transaction.baselinePath, transaction.baselineTemporary, transaction.baselineBackup],
    [transaction.readinessPath, transaction.readinessTemporary, transaction.readinessBackup],
  ] as const) {
    if (dirname(target) !== dirname(temporary) || (backup !== null && dirname(target) !== dirname(backup))) {
      throw new Error('production-boundary write transaction uses a temporary path in another directory')
    }
    if (!basename(temporary).startsWith(`${basename(target)}.tmp-`)) throw new Error('production-boundary write transaction has an invalid temporary path')
    if (backup !== null && !basename(backup).startsWith(`${basename(target)}.bak-`)) throw new Error('production-boundary write transaction has an invalid backup path')
  }
  const paths = [
    transaction.baselinePath,
    transaction.readinessPath,
    transaction.baselineTemporary,
    transaction.readinessTemporary,
    transaction.baselineBackup,
    transaction.readinessBackup,
  ].filter((path): path is string => path !== null)
  if (new Set(paths).size !== paths.length) throw new Error('production-boundary write transaction reuses a record path')
}

function removeInternalFile(path: string): void {
  if (existsSync(path)) unlinkSync(path)
}

function rollbackTransaction(transaction: BoundaryWriteTransaction, markerPath: string): void {
  for (const [target, temporary, backup] of [
    [transaction.baselinePath, transaction.baselineTemporary, transaction.baselineBackup],
    [transaction.readinessPath, transaction.readinessTemporary, transaction.readinessBackup],
  ] as const) {
    if (backup !== null && existsSync(backup)) {
      removeInternalFile(target)
      renameSync(backup, target)
    } else if (backup === null) {
      removeInternalFile(target)
    }
    removeInternalFile(temporary)
  }
  removeInternalFile(markerPath)
}

function finishCommittedTransaction(transaction: BoundaryWriteTransaction, markerPath: string): void {
  if (!existsSync(transaction.baselinePath) || !existsSync(transaction.readinessPath)) {
    rollbackTransaction(transaction, markerPath)
    return
  }
  if (transaction.baselineBackup !== null) removeInternalFile(transaction.baselineBackup)
  if (transaction.readinessBackup !== null) removeInternalFile(transaction.readinessBackup)
  removeInternalFile(transaction.baselineTemporary)
  removeInternalFile(transaction.readinessTemporary)
  removeInternalFile(markerPath)
}

/** Recover or roll back an interrupted paired baseline write before reading it. */
function recoverBoundaryWrite(baselinePath: string): void {
  const markerPath = transactionPath(baselinePath)
  if (!existsSync(markerPath)) return
  const transaction = parseTransaction(readJson(markerPath, 'write transaction'))
  assertTransactionPaths(transaction, baselinePath)
  if (transaction.phase === 'committed') finishCommittedTransaction(transaction, markerPath)
  else rollbackTransaction(transaction, markerPath)
}

function repositoryFilePath(repoRoot: string, value: string, context: string): string {
  const path = resolve(repoRoot, value)
  const escaped = relative(repoRoot, path)
  if (escaped === '' || escaped.startsWith('..') || isAbsolute(escaped)) {
    throw new Error(`${context} must remain inside the repository`)
  }
  return path
}

function readJson(path: string, label = 'baseline'): unknown {
  if (!existsSync(path)) throw new Error(`production-boundary ${label} is missing: ${path}`)
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch (error) {
    throw new Error(`production-boundary ${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function baselineSha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function readinessWorkstreams(commands: readonly ProductionBoundaryCommand[]): Record<Workstream, ProductionBoundaryWorkstreamReadiness> {
  const commandCounts = counts(commands)
  return Object.fromEntries(WORKSTREAMS.map((workstream) => {
    const workstreamCounts = commandCounts[workstream]
    const incomplete = BASELINE_STATUSES.some(status => status !== 'passed' && workstreamCounts[status] > 0)
    return [workstream, { status: incomplete ? 'incomplete' : 'passed', counts: workstreamCounts }]
  })) as Record<Workstream, ProductionBoundaryWorkstreamReadiness>
}

function makeReadinessRecord(
  baseline: ProductionBoundaryBaseline,
  baselineDigest: string,
): ProductionBoundaryReadinessRecord {
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    program: READINESS_PROGRAM,
    baselineSha256: baselineDigest,
    capturedAt: baseline.capturedAt,
    commit: baseline.commit,
    worktreeFingerprint: baseline.worktreeFingerprint,
    fingerprintAlgorithm: baseline.fingerprintAlgorithm,
    host: baseline.host,
    readiness: baseline.readiness,
    workstreams: readinessWorkstreams(baseline.commands),
  }
}

/** Validate a baseline record without checking the current checkout. */
export function validateProductionBoundaryBaseline(value: unknown): ProductionBoundaryBaseline {
  const record = parseRecord(value)
  validateCoverage(record.commands)
  validateReadinessClassification(record.commands, record.readiness)
  return record
}

/** Validate the baseline against the current Git checkout and host. */
export function checkProductionBoundaryBaseline(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: ProductionBoundaryHost
}): ProductionBoundaryCheckReport {
  const repoRoot = resolve(options.repoRoot)
  const path = repositoryFilePath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'production-boundary baseline path')
  recoverBoundaryWrite(path)
  const record = validateProductionBoundaryBaseline(readJson(path))
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const host = options.host ?? currentHost()
  assertIdentity(record, identity, host)
  validateEvidenceFiles(repoRoot, record.commands)
  return {
    status: 'valid',
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    host,
    workstreams: counts(record.commands),
    classification: record.readiness.classification,
  }
}

/** Validate the readiness companion against its current baseline and host. */
export function checkProductionBoundaryReadiness(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly identity?: WorktreeIdentity
  readonly host?: ProductionBoundaryHost
}): ProductionBoundaryReadinessRecord {
  const repoRoot = resolve(options.repoRoot)
  const baselinePath = repositoryFilePath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'production-boundary baseline path')
  const readinessPath = repositoryFilePath(repoRoot, options.readinessPath ?? DEFAULT_READINESS_PATH, 'production-boundary readiness path')
  recoverBoundaryWrite(baselinePath)
  const baseline = validateProductionBoundaryBaseline(readJson(baselinePath))
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const host = options.host ?? currentHost()
  assertIdentity(baseline, identity, host)
  validateEvidenceFiles(repoRoot, baseline.commands)
  const readiness = parseReadinessRecord(readJson(readinessPath, 'readiness'))
  const expected = makeReadinessRecord(baseline, baselineSha256(baselinePath))
  if (readiness.baselineSha256 !== expected.baselineSha256) throw new Error('production-boundary readiness is stale: baseline checksum does not match')
  if (readiness.capturedAt !== expected.capturedAt) throw new Error('production-boundary readiness is stale: capturedAt does not match the baseline')
  if (readiness.commit !== identity.commit || readiness.worktreeFingerprint !== identity.worktreeFingerprint) {
    throw new Error('production-boundary readiness is stale: checkout identity does not match the current checkout')
  }
  if (JSON.stringify(readiness.host) !== JSON.stringify(host)) throw new Error('production-boundary readiness is stale: host identity does not match the current host')
  if (JSON.stringify(readiness.readiness) !== JSON.stringify(expected.readiness)) throw new Error('production-boundary readiness does not match the baseline decision')
  if (JSON.stringify(readiness.workstreams) !== JSON.stringify(expected.workstreams)) throw new Error('production-boundary readiness does not match baseline workstream counts')
  return readiness
}

/** Write a baseline bound to the current checkout and host. */
function makeBaselineRecord(
  input: ProductionBoundaryBaselineInput,
  identity: WorktreeIdentity,
  host: ProductionBoundaryHost,
): ProductionBoundaryBaseline {
  const parsed = parseInput(input)
  return {
    schemaVersion: BASELINE_SCHEMA_VERSION,
    program: BASELINE_PROGRAM,
    capturedAt: parsed.capturedAt,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    host,
    commands: parsed.commands,
    readiness: parsed.readiness,
  }
}

/** Write a baseline bound to the current checkout and host. */
export function writeProductionBoundaryBaseline(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly input: ProductionBoundaryBaselineInput
  readonly force?: boolean
  readonly identity?: WorktreeIdentity
  readonly host?: ProductionBoundaryHost
}): ProductionBoundaryBaseline {
  const repoRoot = resolve(options.repoRoot)
  const path = repositoryFilePath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'production-boundary baseline path')
  recoverBoundaryWrite(path)
  if (!options.force && existsSync(path)) throw new Error(`production-boundary baseline already exists at ${path}; use --force after collecting a fresh run`)
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const host = options.host ?? currentHost()
  const record = makeBaselineRecord(options.input, identity, host)
  validateProductionBoundaryBaseline(record)
  validateEvidenceFiles(repoRoot, record.commands)
  writeJsonAtomically(path, record)
  return record
}

/** Write the baseline and readiness companion as one recoverable local transaction. */
export function writeProductionBoundaryRecords(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly input: ProductionBoundaryBaselineInput
  readonly force?: boolean
  readonly identity?: WorktreeIdentity
  readonly host?: ProductionBoundaryHost
}): ProductionBoundaryWriteResult {
  const repoRoot = resolve(options.repoRoot)
  const baselinePath = repositoryFilePath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'production-boundary baseline path')
  const readinessPath = repositoryFilePath(repoRoot, options.readinessPath ?? DEFAULT_READINESS_PATH, 'production-boundary readiness path')
  if (baselinePath === readinessPath) throw new Error('production-boundary baseline and readiness paths must differ')
  recoverBoundaryWrite(baselinePath)
  if (!options.force && (existsSync(baselinePath) || existsSync(readinessPath))) {
    throw new Error('production-boundary baseline or readiness already exists; use --force after collecting a fresh run')
  }
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const host = options.host ?? currentHost()
  const baseline = makeBaselineRecord(options.input, identity, host)
  validateProductionBoundaryBaseline(baseline)
  validateEvidenceFiles(repoRoot, baseline.commands)
  const baselineText = jsonText(baseline)
  const baselineDigest = createHash('sha256').update(baselineText).digest('hex')
  const readiness = makeReadinessRecord(baseline, baselineDigest)
  const token = `${String(process.pid)}-${randomUUID()}`
  const transaction: BoundaryWriteTransaction = {
    schemaVersion: 1,
    phase: 'prepared',
    baselinePath,
    readinessPath,
    baselineTemporary: `${baselinePath}.tmp-${token}`,
    readinessTemporary: `${readinessPath}.tmp-${token}`,
    baselineBackup: existsSync(baselinePath) ? `${baselinePath}.bak-${token}` : null,
    readinessBackup: existsSync(readinessPath) ? `${readinessPath}.bak-${token}` : null,
  }
  assertTransactionPaths(transaction, baselinePath)
  const markerPath = transactionPath(baselinePath)
  mkdirSync(dirname(baselinePath), { recursive: true })
  mkdirSync(dirname(readinessPath), { recursive: true })
  try {
    writeFileSync(transaction.baselineTemporary, baselineText, { encoding: 'utf8', flag: 'wx' })
    writeFileSync(transaction.readinessTemporary, jsonText(readiness), { encoding: 'utf8', flag: 'wx' })
    writeJsonAtomically(markerPath, transaction)
    if (transaction.baselineBackup !== null) renameSync(baselinePath, transaction.baselineBackup)
    if (transaction.readinessBackup !== null) renameSync(readinessPath, transaction.readinessBackup)
    renameSync(transaction.baselineTemporary, baselinePath)
    renameSync(transaction.readinessTemporary, readinessPath)
    writeJsonAtomically(markerPath, { ...transaction, phase: 'committed' })
  } catch (error) {
    if (existsSync(markerPath)) rollbackTransaction(transaction, markerPath)
    else {
      removeInternalFile(transaction.baselineTemporary)
      removeInternalFile(transaction.readinessTemporary)
    }
    throw error
  }
  finishCommittedTransaction({ ...transaction, phase: 'committed' }, markerPath)
  return { baseline, readiness, baselinePath, readinessPath }
}

/** Write the readiness companion bound to an already-written baseline. */
export function writeProductionBoundaryReadiness(options: {
  readonly repoRoot: string
  readonly baselinePath?: string
  readonly readinessPath?: string
  readonly force?: boolean
  readonly identity?: WorktreeIdentity
  readonly host?: ProductionBoundaryHost
}): ProductionBoundaryReadinessRecord {
  const repoRoot = resolve(options.repoRoot)
  const baselinePath = repositoryFilePath(repoRoot, options.baselinePath ?? DEFAULT_BASELINE_PATH, 'production-boundary baseline path')
  const readinessPath = repositoryFilePath(repoRoot, options.readinessPath ?? DEFAULT_READINESS_PATH, 'production-boundary readiness path')
  recoverBoundaryWrite(baselinePath)
  if (baselinePath === readinessPath) throw new Error('production-boundary baseline and readiness paths must differ')
  if (!options.force && existsSync(readinessPath)) throw new Error(`production-boundary readiness already exists at ${readinessPath}; use --force after collecting a fresh run`)
  const baseline = validateProductionBoundaryBaseline(readJson(baselinePath))
  const identity = options.identity ?? currentWorktreeIdentity(repoRoot)
  const host = options.host ?? currentHost()
  assertIdentity(baseline, identity, host)
  validateEvidenceFiles(repoRoot, baseline.commands)
  const record = makeReadinessRecord(baseline, baselineSha256(baselinePath))
  writeJsonAtomically(readinessPath, record)
  return record
}

function usage(): never {
  throw new Error('usage: pnpm run production-boundary:check -- [check|write] [--repo-root <checkout>] [--path <baseline.json>] [--readiness-path <production-readiness.json>] [--input <json>] [--force] [--json]')
}

function main(): void {
  const forwarded = process.argv[2] === '--' ? process.argv.slice(3) : process.argv.slice(2)
  const { positionals, values } = parseArgs({
    options: {
      'repo-root': { type: 'string' },
      path: { type: 'string' },
      'readiness-path': { type: 'string' },
      input: { type: 'string' },
      force: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
    args: forwarded,
  })
  if (values.help === true) {
    console.log('usage: pnpm run production-boundary:check -- check [--repo-root <checkout>] [--path <baseline.json>] [--readiness-path <production-readiness.json>] [--json]')
    console.log('usage: pnpm run production-boundary:check -- write --input <results.json> [--repo-root <checkout>] [--path <baseline.json>] [--readiness-path <production-readiness.json>] [--force] [--json]')
    console.log('relative --input, --path, and --readiness-path values are resolved from --repo-root (or the current directory)')
    return
  }
  if (positionals.length > 1) usage()
  const command = positionals[0] ?? 'check'
  if (command !== 'check' && command !== 'write') usage()
  if (command === 'check' && (values.input !== undefined || values.force === true)) usage()
  if (command === 'write' && values.input === undefined) throw new Error('write requires --input <json>')
  const repoRoot = resolve(values['repo-root'] ?? process.cwd())
  const baselinePath = values.path
  const readinessPath = values['readiness-path']
  if (command === 'check') {
    const report = checkProductionBoundaryBaseline({ repoRoot, ...(baselinePath === undefined ? {} : { baselinePath }) })
    const readiness = checkProductionBoundaryReadiness({
      repoRoot,
      ...(baselinePath === undefined ? {} : { baselinePath }),
      ...(readinessPath === undefined ? {} : { readinessPath }),
    })
    if (values.json === true) console.log(JSON.stringify(report, null, 2))
    else console.log(`production-boundary: valid (${readiness.readiness.classification}); ${String(Object.values(report.workstreams).flatMap(value => Object.values(value)).reduce((sum, value) => sum + value, 0))} command result(s); readiness companion valid`)
    return
  }
  const raw = readJson(resolve(repoRoot, values.input as string), 'input')
  const input = parseInput(raw)
  const written = writeProductionBoundaryRecords({
    repoRoot,
    input,
    force: values.force === true,
    ...(baselinePath === undefined ? {} : { baselinePath }),
    ...(readinessPath === undefined ? {} : { readinessPath }),
  })
  if (values.json === true) {
    console.log(JSON.stringify({
      status: 'written',
      baselinePath: written.baselinePath,
      readinessPath: written.readinessPath,
      classification: written.readiness.readiness.classification,
      commit: written.baseline.commit,
      worktreeFingerprint: written.baseline.worktreeFingerprint,
    }, null, 2))
  } else {
    console.log(`production-boundary: wrote ${written.baselinePath} and ${written.readinessPath} (${written.readiness.readiness.classification})`)
  }
}

if (isEntry(import.meta.url)) {
  try {
    main()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const json = process.argv.includes('--json')
    if (json) console.error(JSON.stringify({ status: 'invalid', error: { message } } satisfies ProductionBoundaryCliErrorReport))
    else console.error(`production-boundary: ${message}`)
    process.exitCode = 1
  }
}
