/** Provide non-destructive encrypted backup and restore over the Phase 4 archive contract. */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { basename, dirname, join, relative, resolve } from 'node:path'
import {
  checkDataEvidenceArchive,
  writeDataEvidenceArchive,
  type DataEvidenceCheckReport,
} from './phase4-data-evidence.ts'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from './state-of-the-art-check.ts'
import { jsonText, writeJsonAtomically } from './validation-utils.ts'

/** The encrypted archive format identifier. */
export const PHASE5_ENCRYPTED_ARCHIVE_FORMAT = 'dsh-phase5-encrypted-data-evidence' as const

/** The current encrypted archive format version. */
export const PHASE5_ENCRYPTED_ARCHIVE_VERSION = 1 as const

/** The authenticated encryption algorithm used by the envelope. */
export const PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM = 'aes-256-gcm' as const

/** A key lookup supplied by the caller; key bytes are never persisted by this module. */
export type Phase5KeyResolver = (keyId: string) => Uint8Array | undefined

/** Stable failures emitted by encrypted archive operations. */
export type Phase5DataSecurityErrorCode =
  | 'PHASE5_ARCHIVE_EXISTS'
  | 'PHASE5_FORMAT_INVALID'
  | 'PHASE5_INTEGRITY_FAILURE'
  | 'PHASE5_IO_FAILURE'
  | 'PHASE5_KEY_INVALID'
  | 'PHASE5_KEY_UNAVAILABLE'
  | 'PHASE5_PATH_INVALID'
  | 'PHASE5_TARGET_ACTIVE'
  | 'PHASE5_TARGET_NOT_EMPTY'

/** A typed failure that does not expose key bytes or archive contents. */
export class Phase5DataSecurityError extends Error {
  /** The stable machine-readable error code. */
  readonly code: Phase5DataSecurityErrorCode

  /** The safe path associated with the failure, when one exists. */
  readonly path: string | undefined

  /**
   * Create a Phase 5 data-security failure.
   * @param code - Stable machine-readable error code.
   * @param message - Sanitized diagnostic message.
   * @param path - Optional safe path.
   */
  constructor(code: Phase5DataSecurityErrorCode, message: string, path?: string) {
    super(`${code}: ${message}`)
    this.name = 'Phase5DataSecurityError'
    this.code = code
    this.path = path
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

/** Options for creating an encrypted archive from a Phase 4-compatible source tree. */
export interface Phase5EncryptedArchiveWriteOptions {
  /** Repository or test root that scopes relative paths. */
  readonly repoRoot?: string
  /** Source directory containing canonical regular-file data. */
  readonly sourcePath: string
  /** New encrypted archive directory. */
  readonly archivePath: string
  /** Stable source identity recorded in the plaintext manifest. */
  readonly sourceIdentity: string
  /** Canonical source schema version. */
  readonly schemaVersion: number
  /** Identifier resolved by the caller's key provider. */
  readonly keyId: string
  /** Explicit key provider; no environment or filesystem fallback is used. */
  readonly resolveKey: Phase5KeyResolver
  /** Optional fixed UTC timestamp for deterministic evidence. */
  readonly createdAt?: string
}

/** Options for checking an encrypted archive. */
export interface Phase5EncryptedArchiveCheckOptions {
  /** Repository or test root that scopes relative paths. */
  readonly repoRoot?: string
  /** Existing encrypted archive directory. */
  readonly archivePath: string
  /** Optional expected source identity. */
  readonly sourceIdentity?: string
  /** Optional expected source schema version. */
  readonly schemaVersion?: number
  /** Optional expected key identifier. */
  readonly keyId?: string
  /** Explicit key provider. */
  readonly resolveKey: Phase5KeyResolver
}

/** Options for a staged encrypted restore. */
export interface Phase5EncryptedArchiveRestoreOptions extends Phase5EncryptedArchiveCheckOptions {
  /** New or empty restore target. */
  readonly targetPath: string
  /** Validate without creating or changing the target. */
  readonly dryRun?: boolean
  /** Refuse a target known to be active. */
  readonly active?: boolean
}

/** The safe metadata returned after validating an encrypted archive. */
export interface Phase5EncryptedArchiveCheckReport {
  /** Successful validation marker. */
  readonly status: 'valid'
  /** Resolved archive path. */
  readonly archivePath: string
  /** Source identity from the authenticated canonical manifest. */
  readonly sourceIdentity: string
  /** Source schema version from the authenticated canonical manifest. */
  readonly schemaVersion: number
  /** Key identifier, never key bytes. */
  readonly keyId: string
  /** Number of canonical files. */
  readonly fileCount: number
  /** Total plaintext bytes. */
  readonly totalBytes: number
  /** Authenticated encryption algorithm. */
  readonly algorithm: typeof PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM
}

/** The result of an encrypted archive write. */
export interface Phase5EncryptedArchiveWriteReport extends Omit<Phase5EncryptedArchiveCheckReport, 'status'> {
  /** The archive was published atomically. */
  readonly status: 'written'
  /** Canonical source archive manifest version. */
  readonly manifestVersion: number
}

/** The result of a dry-run or published encrypted restore. */
export interface Phase5EncryptedArchiveRestoreReport extends Omit<Phase5EncryptedArchiveCheckReport, 'status'> {
  /** The operation validated or published the target. */
  readonly status: 'validated' | 'restored'
  /** Whether no target mutation was requested. */
  readonly dryRun: boolean
  /** Whether the target was published. */
  readonly published: boolean
  /** Resolved target path. */
  readonly targetPath: string
}

/** Machine-readable result of the local Phase 5 data-security exercise. */
export interface Phase5DataSecurityEvidence {
  /** Evidence schema version. */
  readonly schemaVersion: 1
  /** Evidence program identifier. */
  readonly program: 'phase5-data-security'
  /** Local evidence classification. */
  readonly status: 'PARTIAL'
  /** Current checkout commit. */
  readonly commit: string
  /** Current non-ignored worktree fingerprint. */
  readonly worktreeFingerprint: string
  /** Fingerprint algorithm. */
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  /** UTC start timestamp. */
  readonly startedAt: string
  /** UTC finish timestamp. */
  readonly finishedAt: string
  /** Monotonic exercise duration. */
  readonly durationMs: number
  /** Number of successful local operations. */
  readonly operations: {
    readonly archiveWritten: boolean
    readonly archiveValidated: boolean
    readonly dryRunValidated: boolean
    readonly restored: boolean
  }
  /** Explicit limitations that prevent a complete production claim. */
  readonly limitations: readonly string[]
}

interface CanonicalFile {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
  readonly contentBase64: string
}

interface PlaintextPayload {
  readonly format: 'dsh-phase5-encrypted-payload'
  readonly version: typeof PHASE5_ENCRYPTED_ARCHIVE_VERSION
  readonly manifest: DataEvidenceCheckReport['manifest']
  readonly files: readonly CanonicalFile[]
}

interface EnvelopeHeader {
  readonly format: typeof PHASE5_ENCRYPTED_ARCHIVE_FORMAT
  readonly version: typeof PHASE5_ENCRYPTED_ARCHIVE_VERSION
  readonly algorithm: typeof PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM
  readonly keyId: string
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly createdAt: string
  readonly nonceBase64: string
  readonly ciphertextBytes: number
  readonly plaintextSha256: string
  readonly fileCount: number
  readonly totalBytes: number
  readonly retention: 'report-only'
}

interface EnvelopeManifest extends EnvelopeHeader {
  readonly authTagBase64: string
}

interface DecodedArchive {
  readonly archivePath: string
  readonly header: EnvelopeManifest
  readonly payload: PlaintextPayload
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const SHA256 = /^[0-9a-f]{64}$/
const CONTROL = /[\u0000-\u001f\u007f]/

function fail(code: Phase5DataSecurityErrorCode, message: string, path?: string): never {
  throw new Phase5DataSecurityError(code, message, path)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('PHASE5_FORMAT_INVALID', `${context} must be an object`)
  return value as Record<string, unknown>
}

function assertKeys(record: Record<string, unknown>, required: readonly string[], optional: readonly string[], context: string): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in record))
  const unexpected = Object.keys(record).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) fail('PHASE5_FORMAT_INVALID', `${context} has invalid fields`)
}

function text(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length === 0 || CONTROL.test(value)) fail('PHASE5_FORMAT_INVALID', `${context} must be safe text`)
  return value
}

function safeKeyId(value: unknown, context: string): string {
  const result = text(value, context)
  if (!KEY_ID.test(result) || /(?:secret|token|password|credential|private)/i.test(result)) fail('PHASE5_KEY_INVALID', `${context} is not a non-sensitive key identifier`)
  return result
}

function safeInteger(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail('PHASE5_FORMAT_INVALID', `${context} must be a non-negative integer`)
  return value as number
}

function timestamp(value: unknown, context: string): string {
  const result = text(value, context)
  if (!ISO_TIMESTAMP.test(result) || Number.isNaN(Date.parse(result))) fail('PHASE5_FORMAT_INVALID', `${context} must be an ISO-8601 UTC timestamp`)
  return result
}

function digest(value: unknown, context: string): string {
  const result = text(value, context)
  if (!SHA256.test(result)) fail('PHASE5_FORMAT_INVALID', `${context} must be a SHA-256 digest`)
  return result
}

function scopedPath(root: string, value: string, context: string): string {
  if (value.length === 0 || CONTROL.test(value)) fail('PHASE5_PATH_INVALID', `${context} is not a safe path`)
  const result = resolve(root, value)
  const outside = relative(root, result)
  if (outside === '..' || outside.startsWith('../') || outside.startsWith('..\\')) fail('PHASE5_PATH_INVALID', `${context} escapes its root`, result)
  return result
}

function rootAndPath(repoRoot: string | undefined, value: string, context: string): { readonly root: string; readonly path: string } {
  const root = resolve(repoRoot ?? process.cwd())
  return { root, path: scopedPath(root, value, context) }
}

function assertNewArchive(path: string): void {
  if (existsSync(path)) fail('PHASE5_ARCHIVE_EXISTS', 'archive path already exists', path)
  const parent = dirname(path)
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true, mode: 0o700 })
  const parentStat = lstatSync(parent)
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) fail('PHASE5_PATH_INVALID', 'archive parent must be a real directory', parent)
}

function keyBytes(resolveKey: Phase5KeyResolver, keyId: string): Buffer {
  let value: Uint8Array | undefined
  try {
    value = resolveKey(keyId)
  } catch {
    fail('PHASE5_KEY_UNAVAILABLE', 'key resolver failed without exposing its diagnostic')
  }
  if (value === undefined) fail('PHASE5_KEY_UNAVAILABLE', 'key resolver returned no key')
  const key = Buffer.from(value)
  if (key.byteLength !== 32) fail('PHASE5_KEY_INVALID', 'AES-256-GCM requires a 32-byte key')
  return key
}

function headerForAad(header: EnvelopeHeader): string {
  return JSON.stringify(header)
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
}

function createStage(parent: string, name: string): string {
  return mkdtempSync(join(parent, `.${name}.phase5-stage-`), { encoding: 'utf8' })
}

function canonicalFiles(archivePath: string, report: DataEvidenceCheckReport): CanonicalFile[] {
  return report.manifest.files.map((file) => {
    const path = join(archivePath, 'files', file.path)
    const content = readFileSync(path)
    if (content.byteLength !== file.bytes || createHash('sha256').update(content).digest('hex') !== file.sha256) {
      fail('PHASE5_INTEGRITY_FAILURE', 'canonical archive payload failed validation', file.path)
    }
    return { path: file.path, bytes: file.bytes, sha256: file.sha256, contentBase64: content.toString('base64') }
  })
}

function parseHeader(value: unknown, context: string): EnvelopeManifest {
  const record = objectRecord(value, context)
  assertKeys(record, [
    'format', 'version', 'algorithm', 'keyId', 'sourceIdentity', 'schemaVersion', 'createdAt', 'nonceBase64',
    'ciphertextBytes', 'plaintextSha256', 'fileCount', 'totalBytes', 'retention', 'authTagBase64',
  ], [], context)
  if (record.format !== PHASE5_ENCRYPTED_ARCHIVE_FORMAT) fail('PHASE5_FORMAT_INVALID', `${context}.format is unsupported`)
  if (record.version !== PHASE5_ENCRYPTED_ARCHIVE_VERSION) fail('PHASE5_FORMAT_INVALID', `${context}.version is unsupported`)
  if (record.algorithm !== PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM) fail('PHASE5_FORMAT_INVALID', `${context}.algorithm is unsupported`)
  if (record.retention !== 'report-only') fail('PHASE5_FORMAT_INVALID', `${context}.retention is unsupported`)
  const nonce = text(record.nonceBase64, `${context}.nonceBase64`)
  const authTag = text(record.authTagBase64, `${context}.authTagBase64`)
  if (Buffer.from(nonce, 'base64').byteLength !== 12 || Buffer.from(authTag, 'base64').byteLength !== 16) fail('PHASE5_FORMAT_INVALID', `${context} contains invalid GCM metadata`)
  return {
    format: PHASE5_ENCRYPTED_ARCHIVE_FORMAT,
    version: PHASE5_ENCRYPTED_ARCHIVE_VERSION,
    algorithm: PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM,
    keyId: safeKeyId(record.keyId, `${context}.keyId`),
    sourceIdentity: text(record.sourceIdentity, `${context}.sourceIdentity`),
    schemaVersion: safeInteger(record.schemaVersion, `${context}.schemaVersion`),
    createdAt: timestamp(record.createdAt, `${context}.createdAt`),
    nonceBase64: nonce,
    ciphertextBytes: safeInteger(record.ciphertextBytes, `${context}.ciphertextBytes`),
    plaintextSha256: digest(record.plaintextSha256, `${context}.plaintextSha256`),
    fileCount: safeInteger(record.fileCount, `${context}.fileCount`),
    totalBytes: safeInteger(record.totalBytes, `${context}.totalBytes`),
    retention: 'report-only',
    authTagBase64: authTag,
  }
}

function parsePayload(value: unknown, context: string): PlaintextPayload {
  const record = objectRecord(value, context)
  assertKeys(record, ['format', 'version', 'manifest', 'files'], [], context)
  if (record.format !== 'dsh-phase5-encrypted-payload' || record.version !== PHASE5_ENCRYPTED_ARCHIVE_VERSION) fail('PHASE5_FORMAT_INVALID', `${context} format is unsupported`)
  const manifest = objectRecord(record.manifest, `${context}.manifest`) as unknown as DataEvidenceCheckReport['manifest']
  if (!Array.isArray(record.files)) fail('PHASE5_FORMAT_INVALID', `${context}.files must be an array`)
  const paths = new Set<string>()
  const files = (record.files as unknown[]).map((item, index): CanonicalFile => {
    const file = objectRecord(item, `${context}.files[${String(index)}]`)
    assertKeys(file, ['path', 'bytes', 'sha256', 'contentBase64'], [], `${context}.files[${String(index)}]`)
    const path = text(file.path, `${context}.files[${String(index)}].path`)
    if (path.startsWith('/') || path.includes('\\') || path.split('/').some(part => part === '' || part === '.' || part === '..') || paths.has(path)) fail('PHASE5_FORMAT_INVALID', `${context}.files contains an invalid or duplicate path`)
    paths.add(path)
    const bytes = safeInteger(file.bytes, `${context}.files[${String(index)}].bytes`)
    const sha256 = digest(file.sha256, `${context}.files[${String(index)}].sha256`)
    const contentBase64 = text(file.contentBase64, `${context}.files[${String(index)}].contentBase64`)
    const content = Buffer.from(contentBase64, 'base64')
    if (content.byteLength !== bytes || createHash('sha256').update(content).digest('hex') !== sha256) fail('PHASE5_INTEGRITY_FAILURE', `${context}.files contains a checksum mismatch`, path)
    return { path, bytes, sha256, contentBase64 }
  })
  return { format: 'dsh-phase5-encrypted-payload', version: PHASE5_ENCRYPTED_ARCHIVE_VERSION, manifest, files }
}

function decodeArchive(options: Phase5EncryptedArchiveCheckOptions): DecodedArchive {
  const { path: archivePath } = rootAndPath(options.repoRoot, options.archivePath, 'archive path')
  const stat = lstatSync(archivePath, { throwIfNoEntry: false })
  if (stat === undefined || !stat.isDirectory() || stat.isSymbolicLink()) fail('PHASE5_PATH_INVALID', 'archive must be a real directory', archivePath)
  const manifestPath = join(archivePath, 'manifest.json')
  const payloadPath = join(archivePath, 'payload.bin')
  let header: EnvelopeManifest
  let ciphertext: Buffer
  try {
    header = parseHeader(JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown, 'manifest')
    ciphertext = readFileSync(payloadPath)
  } catch (error) {
    if (error instanceof Phase5DataSecurityError) throw error
    fail('PHASE5_FORMAT_INVALID', `encrypted archive could not be read: ${errorText(error)}`, archivePath)
  }
  if (ciphertext.byteLength !== header.ciphertextBytes) fail('PHASE5_INTEGRITY_FAILURE', 'ciphertext length does not match its manifest', archivePath)
  if (options.keyId !== undefined && options.keyId !== header.keyId) fail('PHASE5_KEY_INVALID', 'requested key identifier does not match the archive', archivePath)
  const key = keyBytes(options.resolveKey, header.keyId)
  let plaintext: Buffer
  try {
    const decipher = createDecipheriv(PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM, key, Buffer.from(header.nonceBase64, 'base64'))
    const aad: EnvelopeHeader = { ...header }
    delete (aad as { authTagBase64?: string }).authTagBase64
    decipher.setAAD(Buffer.from(headerForAad(aad), 'utf8'))
    decipher.setAuthTag(Buffer.from(header.authTagBase64, 'base64'))
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch {
    fail('PHASE5_INTEGRITY_FAILURE', 'encrypted archive authentication failed', archivePath)
  }
  if (createHash('sha256').update(plaintext).digest('hex') !== header.plaintextSha256) fail('PHASE5_INTEGRITY_FAILURE', 'plaintext checksum does not match its manifest', archivePath)
  let payload: PlaintextPayload
  try {
    payload = parsePayload(JSON.parse(plaintext.toString('utf8')) as unknown, 'payload')
  } catch (error) {
    if (error instanceof Phase5DataSecurityError) throw error
    fail('PHASE5_FORMAT_INVALID', `encrypted payload is not valid JSON: ${errorText(error)}`, archivePath)
  }
  const manifest = payload.manifest
  if (manifest.sourceIdentity !== header.sourceIdentity || manifest.schemaVersion !== header.schemaVersion || payload.files.length !== header.fileCount || manifest.totalBytes !== header.totalBytes) fail('PHASE5_INTEGRITY_FAILURE', 'authenticated archive metadata does not match its payload', archivePath)
  if (options.sourceIdentity !== undefined && options.sourceIdentity !== manifest.sourceIdentity) fail('PHASE5_INTEGRITY_FAILURE', 'source identity does not match the archive', archivePath)
  if (options.schemaVersion !== undefined && options.schemaVersion !== manifest.schemaVersion) fail('PHASE5_INTEGRITY_FAILURE', 'schema version does not match the archive', archivePath)
  return { archivePath, header, payload }
}

function report(decoded: DecodedArchive): Phase5EncryptedArchiveCheckReport {
  return {
    status: 'valid',
    archivePath: decoded.archivePath,
    sourceIdentity: decoded.header.sourceIdentity,
    schemaVersion: decoded.header.schemaVersion,
    keyId: decoded.header.keyId,
    fileCount: decoded.header.fileCount,
    totalBytes: decoded.header.totalBytes,
    algorithm: decoded.header.algorithm,
  }
}

function assertTarget(targetPath: string, active: boolean): void {
  if (active) fail('PHASE5_TARGET_ACTIVE', 'refusing to restore into an active target', targetPath)
  const stat = lstatSync(targetPath, { throwIfNoEntry: false })
  if (stat === undefined) return
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail('PHASE5_TARGET_NOT_EMPTY', 'restore target must be a real directory', targetPath)
  if (readdirSync(targetPath).length > 0) fail('PHASE5_TARGET_NOT_EMPTY', 'restore target must be new or empty', targetPath)
}

function publishStage(stage: string, targetPath: string): void {
  const current = lstatSync(targetPath, { throwIfNoEntry: false })
  if (current === undefined) {
    renameSync(stage, targetPath)
    return
  }
  rmdirSync(targetPath)
  try {
    renameSync(stage, targetPath)
  } catch (error) {
    fail('PHASE5_IO_FAILURE', `restore publication failed: ${errorText(error)}`, targetPath)
  }
}

/** Create an authenticated encrypted archive without persisting key material. */
export function writeEncryptedDataEvidenceArchive(options: Phase5EncryptedArchiveWriteOptions): Phase5EncryptedArchiveWriteReport {
  const { root, path: archivePath } = rootAndPath(options.repoRoot, options.archivePath, 'archive path')
  const sourcePath = rootAndPath(root, options.sourcePath, 'source path').path
  const keyId = safeKeyId(options.keyId, 'keyId')
  const key = keyBytes(options.resolveKey, keyId)
  assertNewArchive(archivePath)
  if (
    sourcePath === archivePath
    || archivePath.startsWith(`${sourcePath}/`)
    || sourcePath.startsWith(`${archivePath}/`)
  ) fail('PHASE5_PATH_INVALID', 'archive and source must be disjoint', archivePath)
  const temporaryRoot = createStage(dirname(archivePath), basename(archivePath))
  const plaintextArchive = join(temporaryRoot, 'canonical')
  try {
    const canonical = writeDataEvidenceArchive({
      repoRoot: root,
      sourcePath,
      archivePath: plaintextArchive,
      sourceIdentity: options.sourceIdentity,
      schemaVersion: options.schemaVersion,
      ...(options.createdAt === undefined ? {} : { createdAt: options.createdAt }),
    })
    const checked = checkDataEvidenceArchive({
      repoRoot: root,
      archivePath: plaintextArchive,
      sourceIdentity: options.sourceIdentity,
      schemaVersion: options.schemaVersion,
    })
    const payload: PlaintextPayload = {
      format: 'dsh-phase5-encrypted-payload',
      version: PHASE5_ENCRYPTED_ARCHIVE_VERSION,
      manifest: checked.manifest,
      files: canonicalFiles(plaintextArchive, checked),
    }
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8')
    const nonce = randomBytes(12)
    const header: EnvelopeHeader = {
      format: PHASE5_ENCRYPTED_ARCHIVE_FORMAT,
      version: PHASE5_ENCRYPTED_ARCHIVE_VERSION,
      algorithm: PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM,
      keyId,
      sourceIdentity: canonical.manifest.sourceIdentity,
      schemaVersion: canonical.manifest.schemaVersion,
      createdAt: canonical.manifest.createdAt,
      nonceBase64: nonce.toString('base64'),
      ciphertextBytes: plaintext.byteLength,
      plaintextSha256: createHash('sha256').update(plaintext).digest('hex'),
      fileCount: canonical.fileCount,
      totalBytes: canonical.totalBytes,
      retention: 'report-only',
    }
    const cipher = createCipheriv(PHASE5_ENCRYPTED_ARCHIVE_ALGORITHM, key, nonce)
    cipher.setAAD(Buffer.from(headerForAad(header), 'utf8'))
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    const manifest: EnvelopeManifest = { ...header, ciphertextBytes: ciphertext.byteLength, authTagBase64: cipher.getAuthTag().toString('base64') }
    const stage = join(temporaryRoot, 'published')
    mkdirSync(stage, { mode: 0o700 })
    writeJson(join(stage, 'manifest.json'), manifest)
    writeFileSync(join(stage, 'payload.bin'), ciphertext, { mode: 0o600, flag: 'wx' })
    renameSync(stage, archivePath)
    return { ...report({ archivePath, header: manifest, payload }), status: 'written', manifestVersion: canonical.manifest.manifestVersion }
  } catch (error) {
    if (error instanceof Phase5DataSecurityError) throw error
    throw error
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true })
  }
}

/** Validate authenticated metadata and payload without writing a restore target. */
export function checkEncryptedDataEvidenceArchive(options: Phase5EncryptedArchiveCheckOptions): Phase5EncryptedArchiveCheckReport {
  return report(decodeArchive(options))
}

/** Restore an encrypted archive through a validated sibling staging directory. */
export function restoreEncryptedDataEvidenceArchive(options: Phase5EncryptedArchiveRestoreOptions): Phase5EncryptedArchiveRestoreReport {
  const decoded = decodeArchive(options)
  const { path: targetPath } = rootAndPath(options.repoRoot, options.targetPath, 'restore target path')
  assertTarget(targetPath, options.active === true)
  const base = report(decoded)
  if (options.dryRun === true) return { ...base, status: 'validated', dryRun: true, published: false, targetPath }
  const stage = createStage(dirname(targetPath), basename(targetPath))
  let published = false
  try {
    for (const file of decoded.payload.files) {
      const destination = join(stage, file.path)
      mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
      writeFileSync(destination, Buffer.from(file.contentBase64, 'base64'), { mode: 0o600, flag: 'wx' })
    }
    publishStage(stage, targetPath)
    published = true
    return { ...base, status: 'restored', dryRun: false, published: true, targetPath }
  } catch (error) {
    if (error instanceof Phase5DataSecurityError) throw error
    return fail('PHASE5_IO_FAILURE', `restore failed: ${errorText(error)}`, targetPath)
  } finally {
    if (!published) rmSync(stage, { recursive: true, force: true })
  }
}

/** Run and record the non-destructive local encryption and restore exercise. */
export function writePhase5DataSecurityEvidence(repoRoot: string, outputPath = 'artifacts/engineering/phase5/data-security.json'): Phase5DataSecurityEvidence {
  const identity = currentWorktreeIdentity(repoRoot)
  const startedAt = new Date().toISOString()
  const started = performance.now()
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'dsh-phase5-data-security-evidence-'))
  const key = randomBytes(32)
  try {
    const sourcePath = join(fixtureRoot, 'source')
    mkdirSync(join(sourcePath, 'nested'), { recursive: true, mode: 0o700 })
    writeFileSync(join(sourcePath, 'state.json'), '{"kind":"phase5-evidence","id":"fixture-1"}\n', { mode: 0o600 })
    writeFileSync(join(sourcePath, 'nested', 'value.txt'), 'local encrypted evidence\n', { mode: 0o600 })
    const archivePath = join(fixtureRoot, 'archive')
    const resolveKey: Phase5KeyResolver = keyId => keyId === 'local-fixture-v1' ? key : undefined
    writeEncryptedDataEvidenceArchive({
      repoRoot: fixtureRoot,
      sourcePath,
      archivePath,
      sourceIdentity: 'phase5-local-evidence',
      schemaVersion: 1,
      keyId: 'local-fixture-v1',
      resolveKey,
    })
    checkEncryptedDataEvidenceArchive({ repoRoot: fixtureRoot, archivePath, resolveKey })
    const targetPath = join(fixtureRoot, 'restored')
    const dryRun = restoreEncryptedDataEvidenceArchive({ repoRoot: fixtureRoot, archivePath, targetPath, dryRun: true, resolveKey })
    const restored = restoreEncryptedDataEvidenceArchive({ repoRoot: fixtureRoot, archivePath, targetPath, resolveKey })
    const evidence: Phase5DataSecurityEvidence = {
      schemaVersion: 1,
      program: 'phase5-data-security',
      status: 'PARTIAL',
      commit: identity.commit,
      worktreeFingerprint: identity.worktreeFingerprint,
      fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - started) * 1000) / 1000,
      operations: {
        archiveWritten: true,
        archiveValidated: true,
        dryRunValidated: dryRun.status === 'validated' && !dryRun.published,
        restored: restored.status === 'restored' && restored.published,
      },
      limitations: [
        'The key is supplied in memory by a test resolver; no key store, rotation, revocation, recovery, or custody policy is established.',
        'The exercise is local and non-destructive; off-host restore and retention deletion are not executed.',
        'The supplied Phase 5 brief is truncated after section 52 leak criteria begins.',
      ],
    }
    writeJsonAtomically(resolve(repoRoot, outputPath), evidence)
    return evidence
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true })
  }
}

function main(): void {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const parsed = parseArgs({ args, options: { output: { type: 'string', default: 'artifacts/engineering/phase5/data-security.json' } }, allowPositionals: true })
  const evidence = writePhase5DataSecurityEvidence(process.cwd(), parsed.values.output)
  process.stdout.write(jsonText({ status: 'written', path: parsed.values.output, evidence }))
}

if (import.meta.main) main()
