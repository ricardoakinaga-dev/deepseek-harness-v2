/** Validate sanitized Phase 4 provider and native-platform qualification records. */

import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import {
  currentWorktreeIdentity,
  FINGERPRINT_ALGORITHM,
  type WorktreeIdentity,
} from './state-of-the-art-check.ts'
import {
  assertKeys as exactKeys,
  assertRegularFile,
  commit as validateCommit,
  enumValue as validateEnumValue,
  jsonText,
  nonEmptyString as validateNonEmptyString,
  nonNegativeSafeInteger,
  objectRecord as record,
  readRegularFile,
  sha256 as validateSha256,
  stringArray as validateStringArray,
  timestamp as validateTimestamp,
} from './validation-utils.ts'

/** The directory for generated Phase 4 qualification evidence. */
export const QUALIFICATION_ROOT = 'artifacts/engineering/phase4/qualifications/'

/** The current qualification-record schema. */
const QUALIFICATION_SCHEMA_VERSION = 1

/** The shared machine-readable program identifier. */
const QUALIFICATION_PROGRAM = 'phase4-qualification'

/** States accepted for one qualification target. */
const QUALIFICATION_STATUSES = ['PROVEN', 'PARTIAL', 'FAILED', 'UNAVAILABLE', 'STALE', 'NOT_RUN'] as const

/** Qualification lanes represented by this record. */
const QUALIFICATION_KINDS = ['provider', 'platform'] as const

type QualificationStatus = (typeof QUALIFICATION_STATUSES)[number]
type QualificationKind = (typeof QUALIFICATION_KINDS)[number]

/** Host and toolchain facts needed to interpret a qualification record. */
export interface QualificationHost {
  readonly os: string
  readonly version: string
  readonly arch: string
  readonly runner: string
  readonly node: string
  readonly pnpm: string
  readonly cpuCount: number
  readonly memoryBytes: number
}

/** One command observation in a qualification record. */
interface QualificationCommand {
  readonly id: string
  readonly command: string
  readonly status: 'passed' | 'failed' | 'skipped' | 'unavailable'
  readonly startedAt: string
  readonly finishedAt: string
  readonly durationMs: number
  readonly exitCode: number | null
  readonly evidence: readonly string[]
}

/** One regular artifact bound to a qualification record. */
interface QualificationArtifact {
  readonly path: string
  readonly sha256: string
  readonly bytes: number
}

/** Input fields accepted by the record writer. */
export interface Phase4QualificationInput {
  readonly kind: QualificationKind
  readonly target: string
  readonly status: QualificationStatus
  readonly capturedAt: string
  readonly host: QualificationHost
  readonly commands: readonly QualificationCommand[]
  readonly artifacts: readonly QualificationArtifact[]
  readonly limitations: readonly string[]
  readonly cases: readonly string[]
  readonly reason?: string
}

/** Complete, commit-bound Phase 4 qualification record. */
export interface Phase4QualificationRecord extends Phase4QualificationInput {
  readonly schemaVersion: typeof QUALIFICATION_SCHEMA_VERSION
  readonly program: typeof QUALIFICATION_PROGRAM
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
}

/** Compact successful check result. */
export interface Phase4QualificationCheckReport {
  readonly status: 'valid'
  readonly kind: QualificationKind
  readonly target: string
  readonly qualificationStatus: QualificationStatus
  readonly commit: string
  readonly worktreeFingerprint: string
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u
const RELATIVE_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/u
const SECRET = new RegExp([
  'DEEPSEEK_API_KEY\\s*=',
  '(?:Bearer|Basic)\\s+[-A-Za-z0-9._~+/=]{20,}',
  'sk-[A-Za-z0-9]{20,}',
  '\\b(?:[A-Z0-9]+[_-])*(?:KEY|TOKEN|SECRET|PASSWORD)\\s*[:=]\\s*\\S{8,}',
  '-----BEGIN [^-\\n]+ PRIVATE KEY-----',
].join('|'), 'iu')

function safeString(value: unknown, context: string): string {
  return validateNonEmptyString(value, context, {
    isSensitive: value => SECRET.test(value),
    sensitiveMessage: `${context} contains credential-looking data; record sanitized metadata only`,
  })
}

function optionalSafeString(value: unknown, context: string): string | undefined {
  return value === undefined ? undefined : safeString(value, context)
}

function enumValue<T extends string>(value: unknown, values: readonly T[], context: string): T {
  return validateEnumValue(value, values, context)
}

function timestamp(value: unknown, context: string): string {
  return validateTimestamp(value, context, {
    isSensitive: value => SECRET.test(value),
    sensitiveMessage: `${context} contains credential-looking data; record sanitized metadata only`,
  })
}

function nonNegativeInteger(value: unknown, context: string): number {
  return nonNegativeSafeInteger(value, context)
}

function nullableExitCode(value: unknown, context: string): number | null {
  if (value === null) return null
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${context} must be null or a non-negative safe integer`)
  return value as number
}

function sha256(value: unknown, context: string): string {
  return validateSha256(value, context, {
    isSensitive: value => SECRET.test(value),
    sensitiveMessage: `${context} contains credential-looking data; record sanitized metadata only`,
  })
}

function commit(value: unknown, context: string): string {
  return validateCommit(value, context, {
    isSensitive: value => SECRET.test(value),
    sensitiveMessage: `${context} contains credential-looking data; record sanitized metadata only`,
  })
}

function stringArray(value: unknown, context: string, allowEmpty: boolean): string[] {
  return validateStringArray(value, context, allowEmpty, {
    isSensitive: value => SECRET.test(value),
    sensitiveMessage: `${context} contains credential-looking data; record sanitized metadata only`,
  })
}

function relativeArtifactPath(value: unknown, context: string): string {
  const text = safeString(value, context).replaceAll('\\', '/')
  if (isAbsolute(text) || !RELATIVE_PATH.test(text) || text.startsWith('../') || text.includes('/../') || text.endsWith('/..') || text.includes('//')) {
    throw new Error(`${context} must be a normalized repository-relative path`)
  }
  if (!text.startsWith(QUALIFICATION_ROOT)) throw new Error(`${context} must be under ${QUALIFICATION_ROOT}`)
  return text
}

function parseHost(value: unknown, context: string): QualificationHost {
  const item = record(value, context)
  exactKeys(item, ['os', 'version', 'arch', 'runner', 'node', 'pnpm', 'cpuCount', 'memoryBytes'], [], context)
  return {
    os: safeString(item.os, `${context}.os`),
    version: safeString(item.version, `${context}.version`),
    arch: safeString(item.arch, `${context}.arch`),
    runner: safeString(item.runner, `${context}.runner`),
    node: safeString(item.node, `${context}.node`),
    pnpm: safeString(item.pnpm, `${context}.pnpm`),
    cpuCount: nonNegativeInteger(item.cpuCount, `${context}.cpuCount`),
    memoryBytes: nonNegativeInteger(item.memoryBytes, `${context}.memoryBytes`),
  }
}

function parseCommand(value: unknown, context: string): QualificationCommand {
  const item = record(value, context)
  exactKeys(item, ['id', 'command', 'status', 'startedAt', 'finishedAt', 'durationMs', 'exitCode', 'evidence'], [], context)
  const id = safeString(item.id, `${context}.id`)
  if (!IDENTIFIER.test(id)) throw new Error(`${context}.id must be a stable identifier`)
  return {
    id,
    command: safeString(item.command, `${context}.command`),
    status: enumValue(item.status, ['passed', 'failed', 'skipped', 'unavailable'], `${context}.status`),
    startedAt: timestamp(item.startedAt, `${context}.startedAt`),
    finishedAt: timestamp(item.finishedAt, `${context}.finishedAt`),
    durationMs: nonNegativeInteger(item.durationMs, `${context}.durationMs`),
    exitCode: nullableExitCode(item.exitCode, `${context}.exitCode`),
    evidence: stringArray(item.evidence, `${context}.evidence`, true),
  }
}

function parseArtifact(value: unknown, context: string): QualificationArtifact {
  const item = record(value, context)
  exactKeys(item, ['path', 'sha256', 'bytes'], [], context)
  return {
    path: relativeArtifactPath(item.path, `${context}.path`),
    sha256: sha256(item.sha256, `${context}.sha256`),
    bytes: nonNegativeInteger(item.bytes, `${context}.bytes`),
  }
}

/** Validate and normalize a Phase 4 qualification record. */
export function validatePhase4QualificationRecord(value: unknown): Phase4QualificationRecord {
  const item = record(value, 'Phase 4 qualification record')
  exactKeys(item, [
    'schemaVersion', 'program', 'kind', 'target', 'status', 'capturedAt', 'commit', 'worktreeFingerprint',
    'fingerprintAlgorithm', 'host', 'commands', 'artifacts', 'limitations', 'cases',
  ], ['reason'], 'Phase 4 qualification record')
  if (item.schemaVersion !== QUALIFICATION_SCHEMA_VERSION) throw new Error(`qualification.schemaVersion must be ${String(QUALIFICATION_SCHEMA_VERSION)}`)
  if (item.program !== QUALIFICATION_PROGRAM) throw new Error(`qualification.program must be ${QUALIFICATION_PROGRAM}`)
  if (item.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`qualification.fingerprintAlgorithm must be ${FINGERPRINT_ALGORITHM}`)
  const kind = enumValue(item.kind, QUALIFICATION_KINDS, 'qualification.kind')
  const target = safeString(item.target, 'qualification.target')
  if (!IDENTIFIER.test(target)) throw new Error('qualification.target must be a stable identifier')
  const status = enumValue(item.status, QUALIFICATION_STATUSES, 'qualification.status')
  const commands = Array.isArray(item.commands) ? item.commands.map((entry, index) => parseCommand(entry, `qualification.commands[${String(index)}]`)) : (() => { throw new Error('qualification.commands must be an array') })()
  const artifacts = Array.isArray(item.artifacts) ? item.artifacts.map((entry, index) => parseArtifact(entry, `qualification.artifacts[${String(index)}]`)) : (() => { throw new Error('qualification.artifacts must be an array') })()
  const paths = new Set<string>()
  for (const artifact of artifacts) {
    if (paths.has(artifact.path)) throw new Error(`qualification.artifacts contains duplicate path ${JSON.stringify(artifact.path)}`)
    paths.add(artifact.path)
  }
  if (status === 'PROVEN' && (commands.length === 0 || commands.some(command => command.status !== 'passed' || command.exitCode !== 0) || artifacts.length === 0)) {
    throw new Error('qualification marked PROVEN requires passed commands and at least one artifact')
  }
  if (status !== 'PROVEN' && stringArray(item.limitations, 'qualification.limitations', true).length === 0 && item.reason === undefined) {
    throw new Error('non-PROVEN qualification requires a limitation or reason')
  }
  const reason = optionalSafeString(item.reason, 'qualification.reason')
  return {
    schemaVersion: QUALIFICATION_SCHEMA_VERSION,
    program: QUALIFICATION_PROGRAM,
    kind,
    target,
    status,
    capturedAt: timestamp(item.capturedAt, 'qualification.capturedAt'),
    commit: commit(item.commit, 'qualification.commit'),
    worktreeFingerprint: sha256(item.worktreeFingerprint, 'qualification.worktreeFingerprint'),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    host: parseHost(item.host, 'qualification.host'),
    commands,
    artifacts,
    limitations: stringArray(item.limitations, 'qualification.limitations', true),
    cases: stringArray(item.cases, 'qualification.cases', true),
    ...(reason === undefined ? {} : { reason }),
  }
}

function digestFile(repoRoot: string, artifact: QualificationArtifact): void {
  const absolute = qualificationPath(repoRoot, artifact.path, 'qualification artifact')
  const bytes = readRegularFile(absolute, 'qualification artifact')
  if (bytes.byteLength !== artifact.bytes) throw new Error(`qualification artifact byte count mismatch: ${artifact.path}`)
  const observed = createHash('sha256').update(bytes).digest('hex')
  if (observed !== artifact.sha256) throw new Error(`qualification artifact checksum mismatch: ${artifact.path}`)
}

function assertRepositoryPath(repoRoot: string, path: string): string {
  const absolute = resolve(repoRoot, path)
  const root = resolve(repoRoot)
  const rel = relative(root, absolute)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`qualification output must be inside the repository: ${path}`)
  let parent = dirname(absolute)
  while (true) {
    const stat = lstatSync(parent, { throwIfNoEntry: false })
    if (stat !== undefined) {
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`qualification output parent must be a real directory: ${parent}`)
      const realParent = realpathSync(parent)
      const realRelative = relative(root, realParent)
      if (realRelative.startsWith('..') || isAbsolute(realRelative)) {
        throw new Error(`qualification output parent must remain inside the repository: ${path}`)
      }
      break
    }
    const next = dirname(parent)
    if (next === parent) throw new Error(`qualification output has no existing parent: ${path}`)
    parent = next
  }
  return absolute
}

function qualificationPath(repoRoot: string, path: string, context: string): string {
  const absolute = assertRepositoryPath(repoRoot, path)
  const qualificationRoot = resolve(repoRoot, QUALIFICATION_ROOT)
  const relativePath = relative(qualificationRoot, absolute)
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`${context} must be under ${QUALIFICATION_ROOT}`)
  }
  const target = lstatSync(absolute, { throwIfNoEntry: false })
  if (target?.isSymbolicLink()) throw new Error(`${context} must not be a symbolic link: ${path}`)
  return absolute
}

function writeAtomically(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(temporary, jsonText(value), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  renameSync(temporary, path)
}

/** Write a commit-bound qualification record after validating its artifacts. */
export function writePhase4QualificationRecord(options: {
  readonly repoRoot: string
  readonly path: string
  readonly input: Phase4QualificationInput
  readonly identity?: WorktreeIdentity
}): Phase4QualificationRecord {
  const identity = options.identity ?? currentWorktreeIdentity(options.repoRoot)
  const record = validatePhase4QualificationRecord({
    ...options.input,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    schemaVersion: QUALIFICATION_SCHEMA_VERSION,
    program: QUALIFICATION_PROGRAM,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
  })
  const path = qualificationPath(options.repoRoot, options.path, 'qualification output')
  if (lstatSync(path, { throwIfNoEntry: false }) !== undefined) {
    throw new Error(`qualification output already exists at ${path}; existing records are never overwritten`)
  }
  for (const artifact of record.artifacts) digestFile(options.repoRoot, artifact)
  writeAtomically(path, record)
  return record
}

/** Validate one stored qualification record against the current checkout. */
export function checkPhase4Qualification(options: {
  readonly repoRoot: string
  readonly path: string
  readonly identity?: WorktreeIdentity
}): Phase4QualificationCheckReport {
  const path = assertRepositoryPath(options.repoRoot, options.path)
  assertRegularFile(path, 'qualification record')
  const parsed = validatePhase4QualificationRecord(JSON.parse(readFileSync(path, 'utf8')) as unknown)
  const identity = options.identity ?? currentWorktreeIdentity(options.repoRoot)
  if (parsed.commit !== identity.commit || parsed.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error('qualification record is stale for the current checkout')
  for (const artifact of parsed.artifacts) digestFile(options.repoRoot, artifact)
  return {
    status: 'valid',
    kind: parsed.kind,
    target: parsed.target,
    qualificationStatus: parsed.status,
    commit: parsed.commit,
    worktreeFingerprint: parsed.worktreeFingerprint,
  }
}

/** Return whether a real provider lane is authorized to run, without reading the key. */
export function realProviderLaneAvailable(environment: NodeJS.ProcessEnv = process.env): boolean {
  const key = environment.DEEPSEEK_API_KEY
  return environment.DSH_REAL_PROVIDER_TESTS === '1' && key !== undefined && key.trim() !== '' && !/\s/u.test(key)
}

function parseCli(argv: readonly string[]): { readonly check?: string; readonly json: boolean } {
  const parsed = parseArgs({
    args: argv,
    options: { check: { type: 'string' }, json: { type: 'boolean', default: false } },
    allowPositionals: false,
    strict: true,
  })
  return { ...(parsed.values.check === undefined ? {} : { check: parsed.values.check }), json: parsed.values.json }
}

function main(): void {
  const options = parseCli(process.argv.slice(2))
  if (options.check === undefined) throw new Error('usage: phase4-qualification-evidence.ts --check=PATH [--json]')
  const report = checkPhase4Qualification({ repoRoot: resolve(import.meta.dirname, '../..'), path: options.check })
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else console.log(`qualification: ${report.kind}/${report.target} ${report.qualificationStatus}`)
}

if (import.meta.main) {
  try {
    main()
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
