/**
 * Closed security metadata and deterministic integrity helpers for code and
 * data extensions. This module validates declarations; it does not turn
 * arbitrary in-process JavaScript into a sandbox.
 *
 * @module @deepseek-ai/dsh-extension-security
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'

/** Current extension security metadata schema. */
export const EXTENSION_SECURITY_SCHEMA = 1

/** Trust class declared by an extension and checked against its source. */
export type ExtensionTrust = 'system' | 'user' | 'untrusted'

/** Execution mode declared by an extension. */
export type ExtensionIsolation = 'in-process' | 'process' | 'data-only'

/** Capability names accepted by the manifest validator. */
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

/** Permission names accepted by the manifest validator. */
export type ExtensionPermission =
  | 'fs.read'
  | 'fs.write'
  | 'shell.exec'
  | 'process.spawn'
  | 'network.connect'
  | 'credentials.read'
  | 'session.write'

/** Integrity scope supported by one extension declaration. */
export type ExtensionIntegrityScope = 'package-tree' | 'skill-directory'

/** Integrity declaration included in a package or skill security envelope. */
export interface ExtensionIntegrity {
  /** Hash algorithm used by the canonical digest. */
  readonly algorithm: 'sha256'
  /** Files included in the digest. */
  readonly scope: ExtensionIntegrityScope
}

/** Validated security envelope carried by a bundle or skill. */
export interface ExtensionSecurityManifest {
  /** Schema version for this envelope. */
  readonly schema: 1
  /** Integrity declaration for the extension directory. */
  readonly integrity: ExtensionIntegrity
  /** Source trust class; the loader checks this independently. */
  readonly trust: ExtensionTrust
  /** Runtime isolation requested by the extension. */
  readonly isolation: ExtensionIsolation
  /** Static capabilities the extension may use. */
  readonly capabilities: readonly ExtensionCapability[]
  /** Static permissions the extension requests. */
  readonly permissions: readonly ExtensionPermission[]
  /** Namespaced package, entry, or skill identifiers that conflict with it. */
  readonly conflicts: readonly string[]
}

/** Allow-list fields in a profile's trusted extension policy. */
export interface ExtensionSecurityAllowList {
  /** Trust classes admitted by the profile. */
  readonly trust: readonly ExtensionTrust[]
  /** Isolation modes admitted by the profile. */
  readonly isolation: readonly ExtensionIsolation[]
  /** Capabilities admitted by the profile. */
  readonly capabilities: readonly ExtensionCapability[]
  /** Permissions admitted by the profile. */
  readonly permissions: readonly ExtensionPermission[]
}

/** Trusted profile policy for extension admission. */
export interface ExtensionSecurityPolicy {
  /** Schema version for this policy. */
  readonly schema: 1
  /** Whether packages without a matching allow-list entry are rejected. */
  readonly default: 'deny' | 'allow-system'
  /** Optional allow-lists; omitted lists use the secure empty list. */
  readonly allow: ExtensionSecurityAllowList
  /** Trusted package and skill digests keyed by an external identity. */
  readonly pins: Readonly<Record<string, string>>
}

const TRUST_VALUES = ['system', 'user', 'untrusted'] as const
const ISOLATION_VALUES = ['in-process', 'process', 'data-only'] as const
const CAPABILITY_VALUES = [
  'tool', 'llm', 'fs', 'shell', 'subprocess', 'web', 'credentials', 'session', 'skill', 'instructions',
] as const
const PERMISSION_VALUES = [
  'fs.read', 'fs.write', 'shell.exec', 'process.spawn', 'network.connect', 'credentials.read', 'session.write',
] as const

/**
 * Parse and validate one security envelope, rejecting unknown fields and values.
 * @param value - untrusted manifest data to validate.
 * @param expectedScope - optional integrity scope required by the caller.
 * @returns the normalized security manifest.
 */
export function parseExtensionSecurity(value: unknown, expectedScope?: ExtensionIntegrityScope): ExtensionSecurityManifest {
  const object = record(value, 'security')
  assertKnownKeys(object, ['schema', 'integrity', 'trust', 'isolation', 'capabilities', 'permissions', 'conflicts'], 'security')
  const schema = integer(object.schema, 'security.schema')
  if (schema !== EXTENSION_SECURITY_SCHEMA) throw new Error(`security.schema must be ${EXTENSION_SECURITY_SCHEMA}`)
  const integrity = record(object.integrity, 'security.integrity')
  assertKnownKeys(integrity, ['algorithm', 'scope'], 'security.integrity')
  const algorithm = literal(integrity.algorithm, ['sha256'], 'security.integrity.algorithm')
  const scope = literal(integrity.scope, ['package-tree', 'skill-directory'], 'security.integrity.scope')
  if (expectedScope !== undefined && scope !== expectedScope) {
    throw new Error(`security.integrity.scope must be ${JSON.stringify(expectedScope)}`)
  }
  const trust = literal(object.trust, TRUST_VALUES, 'security.trust')
  const isolation = literal(object.isolation, ISOLATION_VALUES, 'security.isolation')
  if (trust === 'untrusted' && isolation === 'in-process') {
    throw new Error('security.untrusted executable extensions require process or data-only isolation')
  }
  return {
    schema: 1,
    integrity: { algorithm, scope },
    trust,
    isolation,
    capabilities: uniqueLiterals(object.capabilities, CAPABILITY_VALUES, 'security.capabilities'),
    permissions: uniqueLiterals(object.permissions, PERMISSION_VALUES, 'security.permissions'),
    conflicts: uniqueStrings(object.conflicts, 'security.conflicts', false),
  }
}

/**
 * Parse a profile policy and default omitted lists to no admitted values.
 * @param value - untrusted profile policy data to validate.
 * @returns the normalized extension security policy.
 */
export function parseExtensionSecurityPolicy(value: unknown): ExtensionSecurityPolicy {
  const object = record(value, 'profile.security')
  assertKnownKeys(object, ['schema', 'default', 'allow', 'pins'], 'profile.security')
  const schema = integer(object.schema, 'profile.security.schema')
  if (schema !== EXTENSION_SECURITY_SCHEMA) throw new Error(`profile.security.schema must be ${EXTENSION_SECURITY_SCHEMA}`)
  const allowObject = object.allow === undefined ? {} : record(object.allow, 'profile.security.allow')
  assertKnownKeys(allowObject, ['trust', 'isolation', 'capabilities', 'permissions'], 'profile.security.allow')
  return {
    schema: 1,
    default: literal(object.default, ['deny', 'allow-system'], 'profile.security.default'),
    allow: {
      trust: uniqueLiterals(allowObject.trust ?? [], TRUST_VALUES, 'profile.security.allow.trust'),
      isolation: uniqueLiterals(allowObject.isolation ?? [], ISOLATION_VALUES, 'profile.security.allow.isolation'),
      capabilities: uniqueLiterals(allowObject.capabilities ?? [], CAPABILITY_VALUES, 'profile.security.allow.capabilities'),
      permissions: uniqueLiterals(allowObject.permissions ?? [], PERMISSION_VALUES, 'profile.security.allow.permissions'),
    },
    pins: parsePins(object.pins),
  }
}

/**
 * Return whether a declaration fits the profile's allow-lists.
 * @param manifest - validated extension security metadata.
 * @param policy - validated profile admission policy.
 * @param sourceTrust - trust derived from the extension's resolved source.
 * @returns whether the profile admits the declaration.
 */
export function isAllowedByExtensionPolicy(
  manifest: ExtensionSecurityManifest,
  policy: ExtensionSecurityPolicy,
  sourceTrust: ExtensionTrust,
): boolean {
  if (policy.default === 'allow-system' && sourceTrust === 'system' && manifest.trust === 'system') return true
  if (!policy.allow.trust.includes(manifest.trust)) return false
  if (!policy.allow.isolation.includes(manifest.isolation)) return false
  return manifest.capabilities.every(value => policy.allow.capabilities.includes(value))
    && manifest.permissions.every(value => policy.allow.permissions.includes(value))
}

/**
 * Return the external key used for a package integrity pin.
 * @param name - package name in the installed identity.
 * @param version - package version in the installed identity.
 * @returns the stable package pin key.
 */
export function packagePinKey(name: string, version: string): string {
  return `${name}@${version}`
}

/**
 * Format a SHA-256 digest for a policy pin.
 * @param bytes - digest bytes in their canonical hash order.
 * @returns the `sha256:` policy-pin representation.
 */
export function formatSha256Digest(bytes: Uint8Array): string {
  return `sha256:${Buffer.from(bytes).toString('hex')}`
}

/**
 * Validate a policy pin against a computed digest.
 * @param pin - configured digest pin, if one was supplied.
 * @param digest - digest computed from the admitted files.
 * @param identity - package or skill identity used in the diagnostic.
 */
export function assertDigestPin(pin: string | undefined, digest: string, identity: string): void {
  if (pin === undefined) throw new Error(`missing integrity pin for ${JSON.stringify(identity)}`)
  if (!/^sha256:[0-9a-f]{64}$/u.test(pin) || pin !== digest) {
    throw new Error(`integrity pin mismatch for ${JSON.stringify(identity)}`)
  }
}

/**
 * Compute a deterministic SHA-256 digest over every regular file below a
 * directory. Relative POSIX paths and exact bytes are hashed in sorted order;
 * symlinks and special files are rejected instead of being followed.
 * @param directory - root directory whose regular files are hashed.
 * @returns the deterministic `sha256:` digest.
 */
export function computeDirectoryDigest(directory: string): string {
  const root = resolve(directory)
  const hash = createHash('sha256')
  const files: string[] = []
  collectFiles(root, root, files)
  files.sort()
  for (const relativePath of files) {
    const absolutePath = resolve(root, relativePath)
    const bytes = readFileSync(absolutePath)
    hash.update(relativePath.replaceAll(sep, '/'))
    hash.update('\0')
    hash.update(bytes)
    hash.update('\0')
  }
  return `sha256:${hash.digest('hex')}`
}

/**
 * Check whether a resolved path remains inside a resolved directory.
 * @param directory - resolved root that owns the candidate.
 * @param candidate - path to check against the root.
 * @returns whether the candidate is a strict descendant of the root.
 */
export function isPathInside(directory: string, candidate: string): boolean {
  const root = resolve(directory)
  const child = resolve(candidate)
  const childRelative = relative(root, child)
  return childRelative.length > 0 && childRelative !== '..'
    && !childRelative.startsWith(`..${sep}`) && !childRelative.startsWith(sep)
}

function collectFiles(root: string, current: string, files: string[]): void {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    // Installed dependencies are resolved by the package manager and are not
    // part of the published package tree; workspace links must not become a
    // false integrity failure.
    if (entry.name === 'node_modules') continue
    const absolutePath = resolve(current, entry.name)
    const relativePath = relative(root, absolutePath)
    if (entry.isSymbolicLink()) throw new Error(`extension directory contains a symbolic link: ${relativePath}`)
    if (entry.isDirectory()) {
      collectFiles(root, absolutePath, files)
      continue
    }
    if (!entry.isFile()) throw new Error(`extension directory contains a non-regular file: ${relativePath}`)
    files.push(relativePath)
  }
}

function parsePins(value: unknown): Readonly<Record<string, string>> {
  if (value === undefined) return {}
  const object = record(value, 'profile.security.pins')
  const result: Record<string, string> = {}
  for (const [key, pin] of Object.entries(object)) {
    if (key.length === 0 || typeof pin !== 'string' || !/^sha256:[0-9a-f]{64}$/u.test(pin)) {
      throw new Error(`profile.security.pins[${JSON.stringify(key)}] must be a sha256 digest`)
    }
    result[key] = pin
  }
  return result
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${field} must be an object`)
  }
  return value as Record<string, unknown>
}

function assertKnownKeys(object: Record<string, unknown>, keys: readonly string[], field: string): void {
  const allowed = new Set(keys)
  const unknown = Object.keys(object).find(key => !allowed.has(key))
  if (unknown !== undefined) throw new Error(`${field} contains unknown field ${JSON.stringify(unknown)}`)
}

function integer(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value)) throw new Error(`${field} must be an integer`)
  return value as number
}

function literal<const T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== 'string' || !values.includes(value)) {
    throw new Error(`${field} must be one of ${values.map(item => JSON.stringify(item)).join(', ')}`)
  }
  return value
}

function uniqueLiterals<const T extends readonly string[]>(value: unknown, values: T, field: string): T[number][] {
  return uniqueStrings(value, field, true).map(item => literal(item, values, field))
}

function uniqueStrings(value: unknown, field: string, requireArray: boolean): string[] {
  if (!Array.isArray(value)) {
    if (!requireArray && value === undefined) return []
    throw new Error(`${field} must be an array`)
  }
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0) throw new Error(`${field} must contain non-empty strings`)
    if (result.includes(item)) throw new Error(`${field} must not contain duplicates`)
    result.push(item)
  }
  return result
}
