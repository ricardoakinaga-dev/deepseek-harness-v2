/** Shared validation and JSON-file primitives used by engineering ledgers. */

import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  createReadStream,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

/** A validation failure that does not return to the caller. */
export type ValidationFailure = (message: string) => never

const defaultFailure: ValidationFailure = (message) => {
  throw new Error(message)
}

/** Parse a JSON object and route invalid input through the caller's error type.
 * @param value - Parsed JSON value.
 * @param context - Human-readable record name.
 * @param fail - Failure function owned by the caller.
 * @returns The value narrowed to a JSON object.
 */
export function objectRecord(
  value: unknown,
  context: string,
  fail: ValidationFailure = defaultFailure,
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${context} must be a JSON object`)
  }
  return value as Record<string, unknown>
}

/** Require exactly the declared fields on a JSON object.
 * @param value - Object to inspect.
 * @param required - Fields that must be present.
 * @param optional - Additional fields that may be present.
 * @param context - Human-readable record name.
 * @param fail - Failure function owned by the caller.
 * @returns Nothing when the field set is valid.
 */
export function assertKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  context: string,
  fail: ValidationFailure = defaultFailure,
): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in value))
  const unexpected = Object.keys(value).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) {
    fail(`${context} has invalid fields: ${[
      ...missing.map(key => `missing ${key}`),
      ...unexpected.map(key => `unexpected ${key}`),
    ].join(', ')}`)
  }
}

/** Options for a credential-aware non-empty string check. */
export interface NonEmptyStringOptions {
  /** Error constructor used by a format with a typed failure code. */
  readonly fail?: ValidationFailure
  /** Optional predicate for rejecting credential-looking metadata. */
  readonly isSensitive?: (value: string) => boolean
  /** Optional message used when the sensitivity predicate matches. */
  readonly sensitiveMessage?: string
}

/** Validate a non-empty string while allowing each ledger to own its secret policy.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param options - Failure and sensitivity policy.
 * @returns The validated string.
 */
export function nonEmptyString(
  value: unknown,
  context: string,
  options: NonEmptyStringOptions = {},
): string {
  const fail = options.fail ?? defaultFailure
  if (typeof value !== 'string' || value.trim() === '') fail(`${context} must be a non-empty string`)
  const text = value as string
  if (text.includes('\u0000')) fail(`${context} must not contain NUL`)
  if (options.isSensitive?.(text) === true) {
    fail(options.sensitiveMessage ?? `${context} looks like it contains a credential; record sanitized metadata only`)
  }
  return text
}

/** Validate an array of non-empty strings.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param allowEmpty - Whether an empty array is valid.
 * @param options - Failure and sensitivity policy.
 * @returns The validated strings.
 */
export function stringArray(
  value: unknown,
  context: string,
  allowEmpty: boolean,
  options: NonEmptyStringOptions = {},
): string[] {
  const fail = options.fail ?? defaultFailure
  if (!Array.isArray(value)) {
    fail(`${context} must be an${allowEmpty ? '' : ' non-empty'} array of strings`)
  }
  const items = value as unknown[]
  if (!allowEmpty && items.length === 0) {
    fail(`${context} must be a non-empty array of strings`)
  }
  return items.map((item: unknown, index: number) => nonEmptyString(item, `${context}[${String(index)}]`, options))
}

/** Select one value from a closed string list.
 * @param value - Value to validate.
 * @param values - Accepted string values.
 * @param context - Human-readable field name.
 * @returns The selected value with its literal union type.
 */
export function enumValue<T extends string>(value: unknown, values: readonly T[], context: string): T {
  if (typeof value !== 'string' || !values.includes(value as T)) {
    throw new Error(`${context} must be one of ${values.join(', ')}`)
  }
  return value as T
}

/** Validate an ISO-8601 UTC timestamp with millisecond precision.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param options - Failure and sensitivity policy.
 * @returns The validated timestamp.
 */
export function timestamp(value: unknown, context: string, options: NonEmptyStringOptions = {}): string {
  const result = nonEmptyString(value, context, options)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(result) || Number.isNaN(Date.parse(result))) {
    const fail = options.fail ?? defaultFailure
    fail(`${context} must be an ISO-8601 UTC timestamp with milliseconds`)
  }
  return result
}

/** Validate a lowercase SHA-256 digest.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param options - Failure and sensitivity policy.
 * @returns The validated digest.
 */
export function sha256(value: unknown, context: string, options: NonEmptyStringOptions = {}): string {
  const result = nonEmptyString(value, context, options)
  if (!/^[0-9a-f]{64}$/.test(result)) {
    const fail = options.fail ?? defaultFailure
    fail(`${context} must be a lowercase SHA-256 digest`)
  }
  return result
}

/** Validate a full Git commit digest.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param options - Failure and sensitivity policy.
 * @returns The validated commit digest.
 */
export function commit(value: unknown, context: string, options: NonEmptyStringOptions = {}): string {
  const result = nonEmptyString(value, context, options)
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(result)) {
    const fail = options.fail ?? defaultFailure
    fail(`${context} must be a full Git commit SHA`)
  }
  return result
}

/** Validate a non-negative safe integer.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @param fail - Failure function owned by the caller.
 * @returns The validated integer.
 */
export function nonNegativeSafeInteger(value: unknown, context: string, fail: ValidationFailure = defaultFailure): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    fail(`${context} must be a non-negative safe integer`)
  }
  return value as number
}

/** The host fields shared by engineering evidence records. */
export interface BasicHostFields {
  readonly os: string
  readonly arch: string
  readonly node: string
  readonly pnpm: string
  readonly cpuCount: number
  readonly memoryBytes: number
}

/** Parse the common six-field host identity used by local evidence ledgers.
 * @param value - Parsed host value.
 * @param context - Human-readable record name.
 * @param text - String validator owned by the ledger.
 * @param integer - Integer validator owned by the ledger.
 * @returns The validated host identity.
 */
export function parseBasicHost(
  value: unknown,
  context: string,
  text: (value: unknown, context: string) => string,
  integer: (value: unknown, context: string) => number,
): BasicHostFields {
  const record = objectRecord(value, context)
  assertKeys(record, ['os', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'], [], context)
  return {
    os: text(record.os, `${context}.os`),
    arch: text(record.arch, `${context}.arch`),
    node: text(record.node, `${context}.node`),
    pnpm: text(record.pnpm, `${context}.pnpm`),
    cpuCount: integer(record.cpuCount, `${context}.cpuCount`),
    memoryBytes: integer(record.memoryBytes, `${context}.memoryBytes`),
  }
}

/** Require a path to name a regular, non-symlink file.
 * @param path - File path to inspect.
 * @param context - Human-readable file name.
 * @returns Nothing when the path is an acceptable file.
 */
export function assertRegularFile(path: string, context: string): void {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat === undefined) throw new Error(`${context} is missing: ${path}`)
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${context} must be a regular file: ${path}`)
}

/** Read one regular file through an opened descriptor without following its final symlink.
 * @param path - File path to open.
 * @param context - Human-readable file name.
 * @returns The bytes observed through the checked descriptor.
 */
export function readRegularFile(path: string, context: string): Buffer {
  let descriptor: number | undefined
  try {
    const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0
    const noBlock = typeof constants.O_NONBLOCK === 'number' ? constants.O_NONBLOCK : 0
    // Windows does not expose O_NOFOLLOW. The lstat is a pre-open check there;
    // POSIX hosts retain the atomic descriptor flag.
    if (noFollow === 0 && lstatSync(path).isSymbolicLink()) {
      throw new Error(`${context} must be a regular file: ${path}`)
    }
    descriptor = openSync(path, constants.O_RDONLY | noFollow | noBlock)
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT') throw new Error(`${context} is missing: ${path}`)
    if (code === 'ELOOP') throw new Error(`${context} must be a regular file: ${path}`)
    throw error
  }
  try {
    const metadata = fstatSync(descriptor)
    if (!metadata.isFile()) throw new Error(`${context} must be a regular file: ${path}`)
    return readFileSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}

/** A SHA-256 digest and byte count for one regular file. */
export interface FileDigest {
  /** Lowercase SHA-256 digest of the file bytes. */
  readonly sha256: string
  /** Number of bytes read. */
  readonly bytes: number
}

/** Hash a file as a stream after the caller has checked its file policy.
 * @param path - Regular file to hash.
 * @returns The digest and byte count.
 */
export async function digestFile(path: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0
  const stream = createReadStream(path)
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    bytes += chunk.byteLength
    hash.update(chunk)
  }
  return { sha256: hash.digest('hex'), bytes }
}

/** Serialize a JSON value with one trailing newline.
 * @param value - JSON-compatible value to serialize.
 * @returns Pretty-printed JSON text.
 */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

/** Hash UTF-8 text with SHA-256.
 * @param value - Text to hash.
 * @returns The lowercase SHA-256 digest.
 */
export function digestText(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/** Write a JSON value through a unique temporary file and atomic rename.
 * @param path - Destination JSON path.
 * @param value - JSON-compatible value to write.
 * @returns Nothing after the rename completes.
 */
export function writeJsonAtomically(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${String(process.pid)}-${randomUUID()}`
  try {
    writeFileSync(temporary, jsonText(value), { encoding: 'utf8', flag: 'wx' })
    renameSync(temporary, path)
  } catch (error) {
    if (existsSync(temporary)) unlinkSync(temporary)
    throw error
  }
}
