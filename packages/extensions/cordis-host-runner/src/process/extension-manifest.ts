/**
 * Strict process-consumer view of the v1 extension security envelope. The
 * shape matches the existing extension-security metadata without importing a
 * package dependency into the host runner; this module only admits an
 * executable extension after rebuilding the value into host-owned data.
 *
 * @module @deepseek-ai/dsh-cordis-host-runner/process/extension-manifest
 */

/** Current extension security envelope schema. */
export const EXTENSION_SECURITY_SCHEMA = 1 as const

/** Trust class declared by an extension. */
export type ExtensionTrust = 'system' | 'user' | 'untrusted'

/** Execution mode declared by an extension. */
export type ExtensionIsolation = 'in-process' | 'process' | 'data-only'

/** Static capability names accepted by the extension envelope. */
export type ExtensionCapability =
  | 'tool'
  | 'llm'
  | 'fs'
  | 'shell'
  | 'subprocess'
  | 'web'
  | 'credentials'
  | 'session'
  | 'skill'
  | 'instructions'

/** Permission names accepted by the extension envelope. */
export type ExtensionPermission =
  | 'fs.read'
  | 'fs.write'
  | 'shell.exec'
  | 'process.spawn'
  | 'network.connect'
  | 'credentials.read'
  | 'session.write'

/** Integrity scope declared by an extension. */
export type ExtensionIntegrityScope = 'package-tree' | 'skill-directory'

/** Integrity metadata carried by the extension envelope. */
export interface ExtensionIntegrity {
  /** Digest algorithm used by the extension admission layer. */
  readonly algorithm: 'sha256'
  /** Files included by the digest owner. */
  readonly scope: ExtensionIntegrityScope
}

/** Strict v1 security metadata for one extension. */
export interface ExtensionSecurityManifest {
  /** Envelope schema version. */
  readonly schema: typeof EXTENSION_SECURITY_SCHEMA
  /** Integrity scope checked by the extension admission layer. */
  readonly integrity: ExtensionIntegrity
  /** Source trust class. */
  readonly trust: ExtensionTrust
  /** Requested execution mode. */
  readonly isolation: ExtensionIsolation
  /** Static capabilities declared by the extension. */
  readonly capabilities: readonly ExtensionCapability[]
  /** Static permissions declared by the extension. */
  readonly permissions: readonly ExtensionPermission[]
  /** Namespaced identifiers that conflict with this extension. */
  readonly conflicts: readonly string[]
}

/** Local manifest-validation failure with a stable error code. */
export class ExtensionManifestError extends Error {
  override readonly name = 'ExtensionManifestError'
  /** Stable validation failure code. */
  readonly code = 'invalid-manifest' as const
}

const TRUST_VALUES = ['system', 'user', 'untrusted'] as const
const ISOLATION_VALUES = ['in-process', 'process', 'data-only'] as const
const CAPABILITY_VALUES = [
  'tool', 'llm', 'fs', 'shell', 'subprocess', 'web', 'credentials', 'session', 'skill', 'instructions',
] as const
const PERMISSION_VALUES = [
  'fs.read', 'fs.write', 'shell.exec', 'process.spawn', 'network.connect', 'credentials.read', 'session.write',
] as const

type RecordValue = Record<string, unknown>

function fail(message: string): never {
  throw new ExtensionManifestError(message)
}

function record(value: unknown, field: string): RecordValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail(`${field} must be an object`)
  }
  const prototype = Reflect.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return fail(`${field} must be a plain object`)
  return value as RecordValue
}

function ownKeys(value: RecordValue, field: string): string[] {
  const keys: string[] = []
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return fail(`${field} must contain only string keys`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
      return fail(`${field}.${key} must be an enumerable data property`)
    }
    keys.push(key)
  }
  return keys
}

function assertKnownKeys(value: RecordValue, expected: readonly string[], field: string): void {
  const allowed = new Set(expected)
  for (const key of ownKeys(value, field)) {
    if (!allowed.has(key)) fail(`${field} contains unknown field ${JSON.stringify(key)}`)
  }
}

function requiredInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value)) return fail(`${field} must be an integer`)
  return value as number
}

function literal<const T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== 'string' || !values.includes(value)) {
    return fail(`${field} must be one of ${values.map(item => JSON.stringify(item)).join(', ')}`)
  }
  return value
}

function stringList(value: unknown, field: string, values?: readonly string[]): string[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype
    || Reflect.ownKeys(value).length !== value.length + 1) {
    return fail(`${field} must be a dense array`)
  }
  const output: string[] = []
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
      fail(`${field} must contain only enumerable data elements`)
    }
    const item = descriptor.value as unknown
    if (typeof item !== 'string' || item.length === 0) fail(`${field} must contain non-empty strings`)
    if (values !== undefined && !values.includes(item)) fail(`${field} contains unsupported value ${JSON.stringify(item)}`)
    if (output.includes(item)) fail(`${field} must not contain duplicates`)
    output.push(item)
  }
  return output
}

function immutable<T>(value: T): T {
  return Object.freeze(value)
}

/**
 * Parse the existing v1 security envelope for an executable extension.
 * Unknown fields, accessors, sparse arrays, duplicate values, and unsupported
 * literals are rejected before any process is started.
 *
 * @param value - untrusted manifest value to validate.
 * @param expectedScope - optional integrity scope required by the caller.
 * @returns a detached, frozen security manifest.
 * @throws ExtensionManifestError when the envelope is not valid.
 */
export function parseExtensionSecurityManifest(
  value: unknown,
  expectedScope?: ExtensionIntegrityScope,
): ExtensionSecurityManifest {
  const object = record(value, 'security')
  assertKnownKeys(object, ['schema', 'integrity', 'trust', 'isolation', 'capabilities', 'permissions', 'conflicts'], 'security')

  const schema = requiredInteger(object.schema, 'security.schema')
  if (schema !== EXTENSION_SECURITY_SCHEMA) fail(`security.schema must be ${EXTENSION_SECURITY_SCHEMA}`)

  const integrityObject = record(object.integrity, 'security.integrity')
  assertKnownKeys(integrityObject, ['algorithm', 'scope'], 'security.integrity')
  const algorithm = literal(integrityObject.algorithm, ['sha256'], 'security.integrity.algorithm')
  const scope = literal(integrityObject.scope, ['package-tree', 'skill-directory'], 'security.integrity.scope')
  if (expectedScope !== undefined && scope !== expectedScope) {
    fail(`security.integrity.scope must be ${JSON.stringify(expectedScope)}`)
  }

  const trust = literal(object.trust, TRUST_VALUES, 'security.trust')
  const isolation = literal(object.isolation, ISOLATION_VALUES, 'security.isolation')
  if (trust === 'untrusted' && isolation === 'in-process') {
    fail('security.untrusted executable extensions require process or data-only isolation')
  }

  const conflicts = object.conflicts === undefined ? [] : stringList(object.conflicts, 'security.conflicts')
  const result: ExtensionSecurityManifest = {
    schema: EXTENSION_SECURITY_SCHEMA,
    integrity: immutable({ algorithm, scope }),
    trust,
    isolation,
    capabilities: immutable(stringList(object.capabilities, 'security.capabilities', CAPABILITY_VALUES) as ExtensionCapability[]),
    permissions: immutable(stringList(object.permissions, 'security.permissions', PERMISSION_VALUES) as ExtensionPermission[]),
    conflicts: immutable(conflicts),
  }
  return immutable(result)
}

/**
 * Compatibility name for callers that already use the extension-security
 * parser vocabulary.
 *
 * @param value - untrusted v1 security envelope.
 * @param expectedScope - optional integrity scope required by the caller.
 * @returns the validated security manifest.
 */
export function parseExtensionSecurity(
  value: unknown,
  expectedScope?: ExtensionIntegrityScope,
): ExtensionSecurityManifest {
  return parseExtensionSecurityManifest(value, expectedScope)
}
