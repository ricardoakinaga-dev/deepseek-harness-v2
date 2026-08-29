/** Repository-local backup, restore, integrity, and report-only retention evidence. */

import { createHash, randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, win32 } from 'node:path'
import {
  assertKeys as sharedAssertKeys,
  jsonText as serializeJson,
  objectRecord as sharedObjectRecord,
} from './validation-utils.ts'

/** The on-disk format identifier for a data-evidence archive. */
const DATA_EVIDENCE_FORMAT = 'dsh-data-evidence' as const

/** The version of the archive manifest format. */
export const DATA_EVIDENCE_MANIFEST_VERSION = 1 as const

/** The required manifest filename at the archive root. */
const DATA_EVIDENCE_MANIFEST_FILENAME = 'manifest.json'

/** The required payload directory at the archive root. */
const DATA_EVIDENCE_FILES_DIRECTORY = 'files'

/** The default report-only retention window in days. */
const DEFAULT_RETENTION_DAYS = 30

/** Retention is intentionally descriptive and never authorizes deletion. */
const DATA_EVIDENCE_RETENTION_POLICY = 'report-only' as const

/** Stable error codes emitted by the data-evidence utility. */
export type DataEvidenceErrorCode =
  | 'DATA_ARCHIVE_EXISTS'
  | 'DATA_FORMAT_INVALID'
  | 'DATA_INTEGRITY_FAILURE'
  | 'DATA_IO_FAILURE'
  | 'DATA_PATH_INVALID'
  | 'DATA_PUBLICATION_FAILURE'
  | 'DATA_SCHEMA_MISMATCH'
  | 'DATA_SECRET_REJECTED'
  | 'DATA_SOURCE_MISMATCH'
  | 'DATA_SPECIAL_FILE_REJECTED'
  | 'DATA_SYMLINK_REJECTED'
  | 'DATA_TARGET_ACTIVE'
  | 'DATA_TARGET_NOT_EMPTY'

/** A typed failure raised by backup, archive validation, restore, or retention reporting. */
export class DataEvidenceError extends Error {
  /** The stable machine-readable failure code. */
  readonly code: DataEvidenceErrorCode

  /** The path associated with the failure, when one is safe to expose. */
  readonly path: string | undefined

  /**
   * Create a typed data-evidence failure.
   * @param code - Stable machine-readable failure code.
   * @param message - Sanitized diagnostic without file contents or credentials.
   * @param path - Optional path associated with the failure.
   */
  constructor(code: DataEvidenceErrorCode, message: string, path?: string) {
    super(`${code}: ${message}`)
    this.name = 'DataEvidenceError'
    this.code = code
    this.path = path
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

/** One regular file recorded in a data-evidence manifest. */
interface DataEvidenceFile {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
}

/** The versioned, integrity-bound manifest stored at an archive root. */
interface DataEvidenceManifest {
  readonly format: typeof DATA_EVIDENCE_FORMAT
  readonly manifestVersion: typeof DATA_EVIDENCE_MANIFEST_VERSION
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly createdAt: string
  readonly totalBytes: number
  readonly files: readonly DataEvidenceFile[]
  readonly retention: typeof DATA_EVIDENCE_RETENTION_POLICY
}

/** Inputs for creating a new repository-local archive. */
export interface DataEvidenceWriteOptions {
  readonly repoRoot?: string
  readonly sourcePath: string
  readonly archivePath: string
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly createdAt?: string
}

/** Inputs for checking an archive and optionally matching its source metadata. */
export interface DataEvidenceCheckOptions {
  readonly repoRoot?: string
  readonly archivePath: string
  readonly sourceIdentity?: string
  readonly schemaVersion?: number
}

/** A successful archive write result. */
export interface DataEvidenceWriteResult {
  readonly status: 'written'
  readonly archivePath: string
  readonly manifest: DataEvidenceManifest
  readonly fileCount: number
  readonly totalBytes: number
}

/** A successful archive validation result. */
export interface DataEvidenceCheckReport {
  readonly status: 'valid'
  readonly archivePath: string
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly fileCount: number
  readonly totalBytes: number
  readonly manifest: DataEvidenceManifest
}

/** Inputs for a staged restore into a new or empty directory. */
export interface DataEvidenceRestoreOptions extends DataEvidenceCheckOptions {
  readonly targetPath: string
  readonly dryRun?: boolean
  readonly active?: boolean
  readonly activeTarget?: boolean
  readonly targetActive?: boolean
  readonly isActive?: (targetPath: string) => boolean
  readonly isTargetActive?: (targetPath: string) => boolean
}

/** The result of a dry-run validation or published restore. */
export interface DataEvidenceRestoreReport {
  readonly status: 'validated' | 'restored'
  readonly dryRun: boolean
  readonly published: boolean
  readonly targetPath: string
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly fileCount: number
  readonly totalBytes: number
  readonly manifest: DataEvidenceManifest
}

/** Inputs for a report-only retention scan over one archive or its child archives. */
export interface DataEvidenceRetentionOptions {
  readonly repoRoot?: string
  readonly archiveRoot: string
  readonly now?: string
  readonly retentionDays?: number
  readonly sourceIdentity?: string
}

/** One archive's retention assessment. */
interface DataEvidenceRetentionItem {
  readonly archivePath: string
  readonly sourceIdentity: string
  readonly schemaVersion: number
  readonly createdAt: string
  readonly totalBytes: number
  readonly eligibleForDeletion: boolean
  readonly reason: 'future' | 'older-than-retention' | 'within-retention'
}

/** A retention report that explicitly records that no deletion was attempted. */
export interface DataEvidenceRetentionReport {
  readonly status: 'report-only'
  readonly dryRun: true
  readonly deletionAttempted: false
  readonly deleted: readonly []
  readonly retentionDays: number
  readonly items: readonly DataEvidenceRetentionItem[]
  readonly eligible: readonly DataEvidenceRetentionItem[]
  readonly retained: readonly DataEvidenceRetentionItem[]
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/
const SECRET_PATTERNS = [
  /-----BEGIN [^-\r\n]+ PRIVATE KEY-----/i,
  new RegExp(
    String.raw`\b(?:DEEPSEEK|OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE|GITHUB)[_-]?`
      + String.raw`(?:API[_-]?KEY|ACCESS[_-]?KEY|SECRET|TOKEN)\s*[:=]\s*\S{8,}`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:API[_-]?KEY|ACCESS[_-]?TOKEN|AUTH(?:ORIZATION)?|PASSWORD|CLIENT[_-]?SECRET|PRIVATE[_-]?KEY)`
      + String.raw`\s*[:=]\s*(?:Bearer\s+)?\S{8,}`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:[A-Z0-9]+[_-])*`
      + String.raw`(?:API[_-]?KEY|ACCESS[_-]?KEY|KEY|TOKEN|SECRET|PASSWORD|PRIVATE[_-]?KEY)`
      + String.raw`\s*[:=]\s*\S{8,}`,
    'i',
  ),
  /\b(?:Bearer|Basic)\s+\S{20,}/i,
  /\bsk-\w{16,}\b/i,
]

interface ResolvedPaths {
  readonly path: string
  readonly repoRoot: string
}

interface ValidatedArchive {
  readonly archivePath: string
  readonly manifest: DataEvidenceManifest
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const value = error.code
  return typeof value === 'string' ? value : undefined
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function fail(code: DataEvidenceErrorCode, message: string, path?: string): never {
  throw new DataEvidenceError(code, message, path)
}

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  return sharedObjectRecord(value, context, message => fail('DATA_FORMAT_INVALID', message))
}

function assertKeys(record: Record<string, unknown>, required: readonly string[], optional: readonly string[], context: string): void {
  sharedAssertKeys(record, required, optional, context, message => fail('DATA_FORMAT_INVALID', message))
}

function looksLikeSecret(value: string): boolean {
  return SECRET_PATTERNS.some(pattern => pattern.test(value))
}

function safeText(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail('DATA_FORMAT_INVALID', `${context} must be a non-empty string`)
  if (CONTROL_CHARACTER_PATTERN.test(value) || value.includes('\u0000')) fail('DATA_FORMAT_INVALID', `${context} contains a control character`)
  if (looksLikeSecret(value)) fail('DATA_SECRET_REJECTED', `${context} looks like credential material`)
  return value
}

function assertSecretFree(content: Buffer, context: string, path?: string): void {
  if (looksLikeSecret(content.toString('utf8'))) fail('DATA_SECRET_REJECTED', `${context} contains credential-like material`, path)
}

function safeInteger(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) fail('DATA_FORMAT_INVALID', `${context} must be a non-negative safe integer`)
  return value as number
}

function timestamp(value: unknown, context: string): string {
  const result = safeText(value, context)
  if (!ISO_TIMESTAMP_PATTERN.test(result) || Number.isNaN(Date.parse(result))) {
    fail('DATA_FORMAT_INVALID', `${context} must be an ISO-8601 UTC timestamp with milliseconds`)
  }
  return result
}

function digest(value: unknown, context: string): string {
  const result = safeText(value, context)
  if (!SHA256_PATTERN.test(result)) fail('DATA_FORMAT_INVALID', `${context} must be a lowercase SHA-256 digest`)
  return result
}

function normalizedRelativePath(value: unknown, context: string): string {
  const result = safeText(value, context)
  const segments = result.split('/')
  if (
    isAbsolute(result)
    || win32.isAbsolute(result)
    || /^[A-Za-z]:/.test(result)
    || result.includes('\\')
    || segments.some(segment => segment === '' || segment === '.' || segment === '..')
  ) {
    fail('DATA_PATH_INVALID', `${context} must be a normalized relative path`)
  }
  return result
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function addBytes(left: number, right: number, context: string): number {
  const result = left + right
  if (!Number.isSafeInteger(result)) fail('DATA_INTEGRITY_FAILURE', `${context} exceeds the safe byte-count range`)
  return result
}

function hashBytes(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

function isInside(parent: string, candidate: string, includeParent = false): boolean {
  const escaped = relative(parent, candidate)
  if (escaped === '') return includeParent
  return !escaped.startsWith('..') && !isAbsolute(escaped)
}

function firstExistingPath(path: string): string {
  let current = resolve(path)
  while (true) {
    try {
      lstatSync(current)
      return current
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
      const parent = dirname(current)
      if (parent === current) return current
      current = parent
    }
  }
}

function assertNoSymlinkAncestors(path: string, context: string): void {
  const existing = firstExistingPath(path)
  let stat: Stats
  try {
    stat = lstatSync(existing)
  } catch (error) {
    fail('DATA_IO_FAILURE', `${context} could not be inspected: ${errorText(error)}`, path)
  }
  if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', `${context} uses a symbolic-link path component`, path)
  try {
    if (resolve(realpathSync(existing)) !== resolve(existing)) {
      fail('DATA_SYMLINK_REJECTED', `${context} uses a symbolic-link path component`, path)
    }
  } catch (error) {
    if (error instanceof DataEvidenceError) throw error
    fail('DATA_IO_FAILURE', `${context} could not resolve its parent path: ${errorText(error)}`, path)
  }
}

function resolveScopedPath(repoRootValue: string | undefined, value: string, context: string): ResolvedPaths {
  const repoRoot = resolve(repoRootValue ?? process.cwd())
  assertNoSymlinkAncestors(repoRoot, 'repository root')
  const path = isAbsolute(value) ? resolve(value) : resolve(repoRoot, value)
  if (!isInside(repoRoot, path, true)) {
    fail('DATA_PATH_INVALID', `${context} must remain inside repoRoot`, path)
  }
  assertNoSymlinkAncestors(path, context)
  return { path, repoRoot }
}

function lstatIfExists(path: string, context: string): Stats | undefined {
  try {
    return lstatSync(path)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined
    fail('DATA_IO_FAILURE', `${context} could not be inspected: ${errorText(error)}`, path)
  }
}

function assertExistingDirectory(path: string, context: string): void {
  const stat = lstatIfExists(path, context)
  if (stat === undefined) fail('DATA_FORMAT_INVALID', `${context} does not exist`, path)
  if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', `${context} must not be a symbolic link`, path)
  if (!stat.isDirectory()) fail('DATA_SPECIAL_FILE_REJECTED', `${context} must be a directory`, path)
}

function ensureDirectory(path: string, context: string): void {
  assertNoSymlinkAncestors(path, context)
  try {
    mkdirSync(path, { recursive: true, mode: 0o700 })
  } catch (error) {
    fail('DATA_IO_FAILURE', `${context} could not be created: ${errorText(error)}`, path)
  }
  assertExistingDirectory(path, context)
}

function ensureParentDirectory(path: string, context: string): void {
  ensureDirectory(dirname(path), `${context} parent`)
}

function assertRegularFile(path: string, context: string): void {
  const stat = lstatIfExists(path, context)
  if (stat === undefined) fail('DATA_INTEGRITY_FAILURE', `${context} is missing`, path)
  if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', `${context} must not be a symbolic link`, path)
  if (!stat.isFile()) fail('DATA_SPECIAL_FILE_REJECTED', `${context} must be a regular file`, path)
}

function readRegularFile(path: string, context: string): Buffer {
  assertRegularFile(path, context)
  let before: Stats
  try {
    before = lstatSync(path)
  } catch (_error) {
    fail('DATA_INTEGRITY_FAILURE', `${context} changed before it could be read`, path)
  }
  let content: Buffer
  try {
    content = readFileSync(path)
  } catch (error) {
    fail('DATA_INTEGRITY_FAILURE', `${context} could not be read: ${errorText(error)}`, path)
  }
  let after: Stats
  try {
    after = lstatSync(path)
  } catch (_error) {
    fail('DATA_INTEGRITY_FAILURE', `${context} changed while it was read`, path)
  }
  if (
    before.isSymbolicLink()
    || after.isSymbolicLink()
    || !after.isFile()
    || before.size !== after.size
    || after.size !== content.byteLength
  ) {
    fail('DATA_INTEGRITY_FAILURE', `${context} changed while it was read`, path)
  }
  assertSecretFree(content, context, path)
  return content
}

function payloadPath(root: string, path: string, context: string): string {
  const normalized = normalizedRelativePath(path, context)
  const result = resolve(root, ...normalized.split('/'))
  if (!isInside(root, result)) fail('DATA_PATH_INVALID', `${context} escapes its root`, path)
  return result
}

function parseFile(value: unknown, context: string): DataEvidenceFile {
  const record = objectRecord(value, context)
  assertKeys(record, ['path', 'bytes', 'sha256'], [], context)
  return {
    path: normalizedRelativePath(record.path, `${context}.path`),
    bytes: safeInteger(record.bytes, `${context}.bytes`),
    sha256: digest(record.sha256, `${context}.sha256`),
  }
}

function parseManifest(value: unknown): DataEvidenceManifest {
  const record = objectRecord(value, 'data-evidence manifest')
  assertKeys(record, ['format', 'manifestVersion', 'sourceIdentity', 'schemaVersion', 'createdAt', 'totalBytes', 'files', 'retention'], [], 'data-evidence manifest')
  if (record.format !== DATA_EVIDENCE_FORMAT) fail('DATA_FORMAT_INVALID', 'manifest format is not supported')
  if (record.manifestVersion !== DATA_EVIDENCE_MANIFEST_VERSION) {
    fail('DATA_SCHEMA_MISMATCH', `manifest version ${String(record.manifestVersion)} is incompatible`)
  }
  const filesValue = record.files
  if (!Array.isArray(filesValue)) fail('DATA_FORMAT_INVALID', 'manifest.files must be an array')
  const files = filesValue.map((item, index) => parseFile(item, `manifest.files[${String(index)}]`))
  const paths = new Set<string>()
  for (const file of files) {
    if (paths.has(file.path)) fail('DATA_FORMAT_INVALID', `manifest.files contains duplicate path ${file.path}`)
    paths.add(file.path)
  }
  const totalBytes = safeInteger(record.totalBytes, 'manifest.totalBytes')
  const calculatedBytes = files.reduce((sum, file) => addBytes(sum, file.bytes, 'manifest.totalBytes'), 0)
  if (calculatedBytes !== totalBytes) fail('DATA_INTEGRITY_FAILURE', 'manifest.totalBytes does not match its file list')
  if (record.retention !== DATA_EVIDENCE_RETENTION_POLICY) fail('DATA_FORMAT_INVALID', 'manifest.retention must be report-only')
  return {
    format: DATA_EVIDENCE_FORMAT,
    manifestVersion: DATA_EVIDENCE_MANIFEST_VERSION,
    sourceIdentity: safeText(record.sourceIdentity, 'manifest.sourceIdentity'),
    schemaVersion: safeInteger(record.schemaVersion, 'manifest.schemaVersion'),
    createdAt: timestamp(record.createdAt, 'manifest.createdAt'),
    totalBytes,
    files: files.sort((left, right) => compareStrings(left.path, right.path)),
    retention: DATA_EVIDENCE_RETENTION_POLICY,
  }
}

function makeManifest(options: DataEvidenceWriteOptions, files: readonly DataEvidenceFile[]): DataEvidenceManifest {
  const sourceIdentity = safeText(options.sourceIdentity, 'sourceIdentity')
  const schemaVersion = safeInteger(options.schemaVersion, 'schemaVersion')
  const createdAt = timestamp(options.createdAt ?? new Date().toISOString(), 'createdAt')
  const totalBytes = files.reduce((sum, file) => addBytes(sum, file.bytes, 'manifest.totalBytes'), 0)
  return {
    format: DATA_EVIDENCE_FORMAT,
    manifestVersion: DATA_EVIDENCE_MANIFEST_VERSION,
    sourceIdentity,
    schemaVersion,
    createdAt,
    totalBytes,
    files: [...files].sort((left, right) => compareStrings(left.path, right.path)),
    retention: DATA_EVIDENCE_RETENTION_POLICY,
  }
}

interface SourceFile {
  readonly path: string
  readonly content: Buffer
}

function collectSourceFiles(sourceRoot: string): SourceFile[] {
  const files: SourceFile[] = []
  const visit = (current: string, prefix: string): void => {
    let names: string[]
    try {
      names = readdirSync(current).sort(compareStrings)
    } catch (error) {
      fail('DATA_IO_FAILURE', `source directory could not be read: ${errorText(error)}`, current)
    }
    for (const name of names) {
      const child = join(current, name)
      const stat = lstatIfExists(child, 'source entry')
      if (stat === undefined) fail('DATA_INTEGRITY_FAILURE', 'source entry disappeared during backup', child)
      if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'source contains a symbolic link', child)
      const childPath = prefix === '' ? name : `${prefix}/${name}`
      if (stat.isDirectory()) {
        visit(child, normalizedRelativePath(childPath, 'source path'))
      } else if (stat.isFile()) {
        const content = readRegularFile(child, 'source file')
        files.push({ path: normalizedRelativePath(childPath, 'source path'), content })
      } else {
        fail('DATA_SPECIAL_FILE_REJECTED', 'source contains a special file', child)
      }
    }
  }
  visit(sourceRoot, '')
  return files.sort((left, right) => compareStrings(left.path, right.path))
}

function createStagingDirectory(parent: string, label: string): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = join(parent, `.${basename(label)}-${process.pid}-${randomUUID()}.tmp`)
    try {
      mkdirSync(candidate, { mode: 0o700 })
      return candidate
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') fail('DATA_IO_FAILURE', `staging directory could not be created: ${errorText(error)}`, candidate)
    }
  }
  fail('DATA_IO_FAILURE', 'could not allocate a unique staging directory', parent)
}

function removeStagingDirectory(path: string): void {
  try {
    const stat = lstatIfExists(path, 'staging directory cleanup')
    if (stat === undefined) return
    if (stat.isDirectory() && !stat.isSymbolicLink()) rmSync(path, { recursive: true, force: true })
    else unlinkSync(path)
  } catch (cleanupError) {
    // Staging cleanup is best effort after the original failure; do not replace it with cleanup noise.
    void cleanupError
  }
}

function writeArchivePayload(stage: string, sourceFiles: readonly SourceFile[]): DataEvidenceFile[] {
  const entries: DataEvidenceFile[] = []
  const filesRoot = join(stage, DATA_EVIDENCE_FILES_DIRECTORY)
  mkdirSync(filesRoot, { mode: 0o700 })
  for (const sourceFile of sourceFiles) {
    const destination = payloadPath(filesRoot, sourceFile.path, 'archive payload path')
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
    try {
      writeFileSync(destination, sourceFile.content, { encoding: undefined, flag: 'wx', mode: 0o600 })
    } catch (error) {
      fail('DATA_IO_FAILURE', `archive payload could not be written: ${errorText(error)}`, destination)
    }
    entries.push({ path: sourceFile.path, bytes: sourceFile.content.byteLength, sha256: hashBytes(sourceFile.content) })
  }
  return entries.sort((left, right) => compareStrings(left.path, right.path))
}

function writeManifest(stage: string, manifest: DataEvidenceManifest): void {
  const path = join(stage, DATA_EVIDENCE_MANIFEST_FILENAME)
  const text = serializeJson(manifest)
  assertSecretFree(Buffer.from(text, 'utf8'), 'archive manifest', path)
  try {
    writeFileSync(path, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  } catch (error) {
    fail('DATA_IO_FAILURE', `archive manifest could not be written: ${errorText(error)}`, path)
  }
}

function assertNewArchivePath(path: string): void {
  const stat = lstatIfExists(path, 'archive destination')
  if (stat === undefined) return
  if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'archive destination must not be a symbolic link', path)
  fail('DATA_ARCHIVE_EXISTS', 'archive destination already exists; refusing to overwrite it', path)
}

function assertDisjointPaths(left: string, right: string, context: string): void {
  if (isInside(left, right, true) || isInside(right, left, true)) {
    fail('DATA_PATH_INVALID', `${context} paths must not overlap`)
  }
}

function readJson(path: string, context: string): unknown {
  const content = readRegularFile(path, context)
  try {
    return JSON.parse(content.toString('utf8')) as unknown
  } catch (error) {
    fail('DATA_FORMAT_INVALID', `${context} is not valid JSON: ${errorText(error)}`, path)
  }
}

function archiveFiles(archivePath: string): string[] {
  const root = join(archivePath, DATA_EVIDENCE_FILES_DIRECTORY)
  assertExistingDirectory(root, 'archive files directory')
  const paths: string[] = []
  const visit = (current: string, prefix: string): void => {
    let names: string[]
    try {
      names = readdirSync(current).sort(compareStrings)
    } catch (error) {
      fail('DATA_IO_FAILURE', `archive files directory could not be read: ${errorText(error)}`, current)
    }
    for (const name of names) {
      const child = join(current, name)
      const stat = lstatIfExists(child, 'archive entry')
      if (stat === undefined) fail('DATA_INTEGRITY_FAILURE', 'archive entry disappeared during validation', child)
      if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'archive contains a symbolic link', child)
      const childPath = prefix === '' ? name : `${prefix}/${name}`
      if (stat.isDirectory()) visit(child, normalizedRelativePath(childPath, 'archive path'))
      else if (stat.isFile()) paths.push(normalizedRelativePath(childPath, 'archive path'))
      else fail('DATA_SPECIAL_FILE_REJECTED', 'archive contains a special file', child)
    }
  }
  visit(root, '')
  return paths.sort(compareStrings)
}

function validateArchive(options: DataEvidenceCheckOptions, archivePath: string): ValidatedArchive {
  assertExistingDirectory(archivePath, 'archive')
  const rootEntries = readdirSync(archivePath).sort(compareStrings)
  for (const name of rootEntries) {
    const path = join(archivePath, name)
    const stat = lstatIfExists(path, 'archive root entry')
    if (stat === undefined) fail('DATA_INTEGRITY_FAILURE', 'archive root entry disappeared during validation', path)
    if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'archive contains a symbolic link', path)
    if (name !== DATA_EVIDENCE_MANIFEST_FILENAME && name !== DATA_EVIDENCE_FILES_DIRECTORY) {
      fail('DATA_FORMAT_INVALID', `archive contains an unexpected root entry ${name}`, path)
    }
    if (name === DATA_EVIDENCE_FILES_DIRECTORY && !stat.isDirectory()) {
      fail('DATA_FORMAT_INVALID', 'archive files entry must be a directory', path)
    }
    if (name === DATA_EVIDENCE_MANIFEST_FILENAME && !stat.isFile()) {
      fail('DATA_FORMAT_INVALID', 'archive manifest entry must be a regular file', path)
    }
  }
  const manifestPath = join(archivePath, DATA_EVIDENCE_MANIFEST_FILENAME)
  const manifest = parseManifest(readJson(manifestPath, 'archive manifest'))
  if (options.sourceIdentity !== undefined && safeText(options.sourceIdentity, 'expected sourceIdentity') !== manifest.sourceIdentity) {
    fail('DATA_SOURCE_MISMATCH', 'archive source identity does not match the expected source', archivePath)
  }
  if (options.schemaVersion !== undefined && safeInteger(options.schemaVersion, 'expected schemaVersion') !== manifest.schemaVersion) {
    fail('DATA_SCHEMA_MISMATCH', 'archive schema version does not match the expected schema', archivePath)
  }
  const actualPaths = archiveFiles(archivePath)
  const actualSet = new Set(actualPaths)
  const expectedSet = new Set(manifest.files.map(file => file.path))
  for (const path of manifest.files.map(file => file.path)) {
    if (!actualSet.has(path)) fail('DATA_INTEGRITY_FAILURE', `manifest file is missing from the archive: ${path}`, archivePath)
  }
  for (const path of actualPaths) {
    if (!expectedSet.has(path)) fail('DATA_INTEGRITY_FAILURE', `archive contains an unlisted file: ${path}`, archivePath)
  }
  for (const file of manifest.files) {
    const path = payloadPath(join(archivePath, DATA_EVIDENCE_FILES_DIRECTORY), file.path, 'archive payload path')
    const content = readRegularFile(path, 'archive payload')
    const actualBytes = content.byteLength
    const actualSha256 = hashBytes(content)
    if (actualBytes !== file.bytes || actualSha256 !== file.sha256) {
      fail('DATA_INTEGRITY_FAILURE', `archive payload checksum mismatch: ${file.path}`, path)
    }
  }
  return { archivePath, manifest }
}

function reportForArchive(archive: ValidatedArchive): DataEvidenceCheckReport {
  return {
    status: 'valid',
    archivePath: archive.archivePath,
    sourceIdentity: archive.manifest.sourceIdentity,
    schemaVersion: archive.manifest.schemaVersion,
    fileCount: archive.manifest.files.length,
    totalBytes: archive.manifest.totalBytes,
    manifest: archive.manifest,
  }
}

function targetHasActiveMarker(targetPath: string): boolean {
  for (const marker of ['.dsh-active', '.active', 'ACTIVE']) {
    if (lstatIfExists(join(targetPath, marker), 'target activity marker') !== undefined) return true
  }
  return false
}

function assertRestoreTarget(options: DataEvidenceRestoreOptions, targetPath: string): void {
  const activeByOption = options.active === true || options.activeTarget === true || options.targetActive === true
  const activeByCallback = options.isActive?.(targetPath) === true || options.isTargetActive?.(targetPath) === true
  if (activeByOption || activeByCallback || targetHasActiveMarker(targetPath)) {
    fail('DATA_TARGET_ACTIVE', 'refusing to restore into an active target', targetPath)
  }
  const stat = lstatIfExists(targetPath, 'restore target')
  if (stat === undefined) return
  if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'restore target must not be a symbolic link', targetPath)
  if (!stat.isDirectory()) fail('DATA_TARGET_NOT_EMPTY', 'restore target is not a directory', targetPath)
  const entries = readdirSync(targetPath)
  if (entries.length > 0) fail('DATA_TARGET_NOT_EMPTY', 'restore target must be new or empty', targetPath)
}

function copyArchiveToStage(archive: ValidatedArchive, stage: string): void {
  const filesRoot = join(archive.archivePath, DATA_EVIDENCE_FILES_DIRECTORY)
  for (const file of archive.manifest.files) {
    const source = payloadPath(filesRoot, file.path, 'archive payload path')
    const content = readRegularFile(source, 'archive payload')
    if (content.byteLength !== file.bytes || hashBytes(content) !== file.sha256) {
      fail('DATA_INTEGRITY_FAILURE', `archive payload checksum mismatch: ${file.path}`, source)
    }
    const destination = payloadPath(stage, file.path, 'restore target path')
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
    try {
      writeFileSync(destination, content, { flag: 'wx', mode: 0o600 })
    } catch (error) {
      fail('DATA_IO_FAILURE', `staged restore file could not be written: ${errorText(error)}`, destination)
    }
  }
}

function publishStage(stage: string, targetPath: string, options: DataEvidenceRestoreOptions): void {
  assertRestoreTarget(options, targetPath)
  const current = lstatIfExists(targetPath, 'restore target')
  if (current === undefined) {
    try {
      renameSync(stage, targetPath)
      return
    } catch (error) {
      fail('DATA_PUBLICATION_FAILURE', `staged restore could not be published: ${errorText(error)}`, targetPath)
    }
  }
  const displaced = join(dirname(targetPath), `.${basename(targetPath)}-${process.pid}-${randomUUID()}.empty`)
  try {
    renameSync(targetPath, displaced)
  } catch (error) {
    fail('DATA_PUBLICATION_FAILURE', `empty restore target could not be displaced: ${errorText(error)}`, targetPath)
  }
  try {
    renameSync(stage, targetPath)
  } catch (error) {
    try {
      renameSync(displaced, targetPath)
    } catch (rollbackError) {
      fail('DATA_PUBLICATION_FAILURE', `restore publication failed and target rollback failed: ${errorText(rollbackError)}`, targetPath)
    }
    fail('DATA_PUBLICATION_FAILURE', `staged restore could not be published: ${errorText(error)}`, targetPath)
  }
  try {
    rmdirSync(displaced)
  } catch (error) {
    fail('DATA_PUBLICATION_FAILURE', `empty restore target could not be retired: ${errorText(error)}`, displaced)
  }
}

/**
 * Create a new integrity-bound archive from a local regular-file tree.
 * @param options - Source, destination, identity, schema, and optional clock.
 * @returns The manifest and summary published at the new archive path.
 */
export function writeDataEvidenceArchive(options: DataEvidenceWriteOptions): DataEvidenceWriteResult {
  const source = resolveScopedPath(options.repoRoot, options.sourcePath, 'source path')
  const archive = resolveScopedPath(options.repoRoot, options.archivePath, 'archive path')
  assertExistingDirectory(source.path, 'source')
  assertNewArchivePath(archive.path)
  assertDisjointPaths(source.path, archive.path, 'source and archive')
  ensureParentDirectory(archive.path, 'archive')
  const sourceFiles = collectSourceFiles(source.path)
  const stage = createStagingDirectory(dirname(archive.path), basename(archive.path))
  try {
    const entries = writeArchivePayload(stage, sourceFiles)
    const manifest = makeManifest(options, entries)
    writeManifest(stage, manifest)
    try {
      renameSync(stage, archive.path)
    } catch (error) {
      fail('DATA_PUBLICATION_FAILURE', `archive could not be published: ${errorText(error)}`, archive.path)
    }
    return {
      status: 'written',
      archivePath: archive.path,
      manifest,
      fileCount: manifest.files.length,
      totalBytes: manifest.totalBytes,
    }
  } catch (error) {
    removeStagingDirectory(stage)
    if (error instanceof DataEvidenceError) throw error
    fail('DATA_IO_FAILURE', `archive write failed: ${errorText(error)}`, archive.path)
  }
}

/**
 * Validate an archive manifest, payload tree, source identity, and schema version.
 * @param options - Archive path and optional expected source metadata.
 * @returns A compact integrity report with the validated manifest.
 */
export function checkDataEvidenceArchive(options: DataEvidenceCheckOptions): DataEvidenceCheckReport {
  const resolved = resolveScopedPath(options.repoRoot, options.archivePath, 'archive path')
  return reportForArchive(validateArchive(options, resolved.path))
}

/**
 * Restore an archive through a fully validated sibling staging directory.
 * @param options - Archive, target, expected metadata, activity policy, and dry-run flag.
 * @returns A validation-only or published restore report.
 */
export function restoreDataEvidenceArchive(options: DataEvidenceRestoreOptions): DataEvidenceRestoreReport {
  const archive = resolveScopedPath(options.repoRoot, options.archivePath, 'archive path')
  const target = resolveScopedPath(options.repoRoot, options.targetPath, 'restore target path')
  assertDisjointPaths(archive.path, target.path, 'archive and restore target')
  const validated = validateArchive(options, archive.path)
  assertRestoreTarget(options, target.path)
  if (options.dryRun === true) {
    return {
      status: 'validated',
      dryRun: true,
      published: false,
      targetPath: target.path,
      sourceIdentity: validated.manifest.sourceIdentity,
      schemaVersion: validated.manifest.schemaVersion,
      fileCount: validated.manifest.files.length,
      totalBytes: validated.manifest.totalBytes,
      manifest: validated.manifest,
    }
  }
  ensureParentDirectory(target.path, 'restore target')
  const stage = createStagingDirectory(dirname(target.path), basename(target.path))
  let published = false
  try {
    copyArchiveToStage(validated, stage)
    publishStage(stage, target.path, options)
    published = true
    return {
      status: 'restored',
      dryRun: false,
      published: true,
      targetPath: target.path,
      sourceIdentity: validated.manifest.sourceIdentity,
      schemaVersion: validated.manifest.schemaVersion,
      fileCount: validated.manifest.files.length,
      totalBytes: validated.manifest.totalBytes,
      manifest: validated.manifest,
    }
  } catch (error) {
    if (!published) removeStagingDirectory(stage)
    if (error instanceof DataEvidenceError) throw error
    fail('DATA_PUBLICATION_FAILURE', `restore failed: ${errorText(error)}`, target.path)
  }
}

function archivePathsForRetention(root: string): string[] {
  const rootManifest = lstatIfExists(join(root, DATA_EVIDENCE_MANIFEST_FILENAME), 'retention root manifest')
  if (rootManifest !== undefined) return [root]
  let names: string[]
  try {
    names = readdirSync(root).sort(compareStrings)
  } catch (error) {
    fail('DATA_IO_FAILURE', `retention root could not be read: ${errorText(error)}`, root)
  }
  const archives: string[] = []
  for (const name of names) {
    const path = join(root, name)
    const stat = lstatIfExists(path, 'retention entry')
    if (stat === undefined) fail('DATA_INTEGRITY_FAILURE', 'retention entry disappeared during scanning', path)
    if (stat.isSymbolicLink()) fail('DATA_SYMLINK_REJECTED', 'retention root contains a symbolic link', path)
    if (stat.isDirectory()) {
      if (lstatIfExists(join(path, DATA_EVIDENCE_MANIFEST_FILENAME), 'retention archive manifest') !== undefined) archives.push(path)
    } else if (!stat.isFile()) {
      fail('DATA_SPECIAL_FILE_REJECTED', 'retention root contains a special file', path)
    }
  }
  return archives.sort(compareStrings)
}

/**
 * Produce a retention assessment without deleting or mutating any archive.
 * @param options - Archive root, clock, retention window, and optional source filter.
 * @returns A dry-run report whose deletion list is always empty.
 */
export function reportDataEvidenceRetention(options: DataEvidenceRetentionOptions): DataEvidenceRetentionReport {
  const root = resolveScopedPath(options.repoRoot, options.archiveRoot, 'retention root')
  assertExistingDirectory(root.path, 'retention root')
  const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS
  const checkedRetentionDays = safeInteger(retentionDays, 'retentionDays')
  const now = timestamp(options.now ?? new Date().toISOString(), 'now')
  const nowMs = Date.parse(now)
  const expectedIdentity = options.sourceIdentity === undefined ? undefined : safeText(options.sourceIdentity, 'sourceIdentity')
  const retentionWindowMs = checkedRetentionDays * 24 * 60 * 60 * 1000
  if (!Number.isSafeInteger(retentionWindowMs)) fail('DATA_FORMAT_INVALID', 'retentionDays produces an unsafe retention window')
  const cutoffMs = nowMs - retentionWindowMs
  const items: DataEvidenceRetentionItem[] = []
  for (const archivePath of archivePathsForRetention(root.path)) {
    const validated = validateArchive({
      archivePath,
      ...(expectedIdentity === undefined ? {} : { sourceIdentity: expectedIdentity }),
    }, archivePath)
    const createdMs = Date.parse(validated.manifest.createdAt)
    const eligibleForDeletion = createdMs <= cutoffMs
    const reason: DataEvidenceRetentionItem['reason'] = createdMs > nowMs
      ? 'future'
      : eligibleForDeletion
        ? 'older-than-retention'
        : 'within-retention'
    items.push({
      archivePath,
      sourceIdentity: validated.manifest.sourceIdentity,
      schemaVersion: validated.manifest.schemaVersion,
      createdAt: validated.manifest.createdAt,
      totalBytes: validated.manifest.totalBytes,
      eligibleForDeletion,
      reason,
    })
  }
  const sorted = items.sort((left, right) => compareStrings(left.archivePath, right.archivePath))
  return {
    status: 'report-only',
    dryRun: true,
    deletionAttempted: false,
    deleted: [],
    retentionDays: checkedRetentionDays,
    items: sorted,
    eligible: sorted.filter(item => item.eligibleForDeletion),
    retained: sorted.filter(item => !item.eligibleForDeletion),
  }
}
