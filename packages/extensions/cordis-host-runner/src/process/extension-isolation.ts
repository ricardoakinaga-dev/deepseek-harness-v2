/**
 * Linux isolation policy for executable extensions. The builder emits only
 * explicit bwrap mounts and always denies network access. Capability discovery
 * is functional; an unavailable runner never turns into an unconfined spawn.
 *
 * @module @deepseek-ai/dsh-cordis-host-runner/process/extension-isolation
 */

import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { ExtensionSecurityManifest } from './extension-manifest.ts'

/** Default bwrap executable resolved through the host PATH. */
export const DEFAULT_EXTENSION_BWRAP_PATH = 'bwrap' as const

/** Default bound for the functional bwrap capability probe. */
export const DEFAULT_EXTENSION_BWRAP_PROBE_TIMEOUT_MS = 5_000

/** Capabilities that the extension consumer can require explicitly. */
export type ExtensionIsolationCapability =
  | 'bwrap'
  | 'filesystem-roots'
  | 'filesystem-write'
  | 'network-deny'
  | 'process-namespace'
  | 'process-tree-cleanup'
  | 'jsonl-ipc'
  | 'cpu-limit'
  | 'memory-limit'

/** Optional resource requirements; CPU and memory are intentionally unsupported here. */
export interface ExtensionResourceLimits {
  /** Requested CPU limit in milliseconds. No local enforcement exists. */
  readonly cpuMs?: number
  /** Requested memory limit in bytes. No local enforcement exists. */
  readonly memoryBytes?: number
}

/** Functional capability facts for this Linux process consumer. */
export interface LinuxExtensionIsolationCapabilities {
  /** Whether the bwrap executable passed the real namespace probe. */
  readonly bwrap: boolean
  /** Whether explicit filesystem roots can be mounted by the selected runner. */
  readonly filesystemRoots: boolean
  /** Whether the selected runner denies network access with a private namespace. */
  readonly networkDenied: boolean
  /** Whether the selected runner creates a private PID namespace. */
  readonly processNamespace: boolean
  /** Whether the existing supervisor can clean the complete process tree. */
  readonly processTreeCleanup: boolean
  /** Whether the existing versioned JSONL process protocol is available. */
  readonly jsonlIpc: boolean
  /** CPU limit enforcement is not provided by this consumer. */
  readonly cpuLimit: false
  /** Memory limit enforcement is not provided by this consumer. */
  readonly memoryLimit: false
}

/** Options for the functional Linux bwrap capability probe. */
export interface LinuxExtensionIsolationProbeOptions {
  /** bwrap executable or absolute path to probe. */
  readonly bwrapPath?: string
  /** Positive timeout for the probe process. */
  readonly timeoutMs?: number
}

/** Result of the extension isolation admission decision. */
export interface ExtensionIsolationDecision {
  /** Whether this request can be admitted by the process consumer. */
  readonly accepted: boolean
  /** The only execution mode this consumer ever selects. */
  readonly mode: 'process'
  /** The only runner this Linux implementation selects. */
  readonly runner: 'bwrap'
  /** Fallback is deliberately forbidden for untrusted executable extensions. */
  readonly fallback: 'forbidden'
  /** Capability facts used by the decision. */
  readonly capabilities: LinuxExtensionIsolationCapabilities
  /** Required capabilities that were not available. */
  readonly missingCapabilities: readonly ExtensionIsolationCapability[]
  /** Manifest permissions that this consumer cannot grant safely. */
  readonly unsupportedPermissions: readonly string[]
  /** Safe refusal explanation when `accepted` is false. */
  readonly refusal?: string
}

/** Error raised before spawn when isolation cannot be established. */
export class ExtensionIsolationError extends Error {
  override readonly name = 'ExtensionIsolationError'

  /**
   * @param code - stable local failure category.
   * @param message - safe refusal explanation.
   * @param missingCapabilities - unavailable required capabilities.
   */
  constructor(
    readonly code:
      | 'invalid-configuration'
      | 'invalid-roots'
      | 'unsupported-platform'
      | 'capability-unavailable'
      | 'permission-unavailable'
      | 'fallback-forbidden',
    message: string,
    readonly missingCapabilities: readonly ExtensionIsolationCapability[] = [],
  ) {
    super(message)
  }
}

/** Options for the Linux bwrap argv builder. */
export interface LinuxExtensionArgvOptions {
  /** Absolute working directory visible inside the namespace. */
  readonly cwd: string
  /** Absolute directories mounted read-only at their explicit paths. */
  readonly readOnlyRoots: readonly string[]
  /** Absolute directories mounted writable at their explicit paths. */
  readonly writableRoots?: readonly string[]
  /** bwrap executable or absolute path used as argv[0]. */
  readonly bwrapPath?: string
}

interface MountRoot {
  readonly source: string
  readonly target: string
}

const RESERVED_NAMESPACE_PATHS = ['/proc', '/dev', '/sys', '/run'] as const

function fail(code: ConstructorParameters<typeof ExtensionIsolationError>[0], message: string): never {
  throw new ExtensionIsolationError(code, message)
}

function assertPositiveTimeout(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail('invalid-configuration', `${field} must be a positive safe integer`)
  }
}

function pathWithin(root: string, candidate: string): boolean {
  const child = relative(root, candidate)
  return child.length === 0 || (child !== '..' && !child.startsWith(`..${sep}`) && !child.startsWith(sep))
}

function overlapsReservedNamespace(path: string): boolean {
  return RESERVED_NAMESPACE_PATHS.some(reserved => pathWithin(reserved, path) || pathWithin(path, reserved))
}

function normalizeRoot(value: unknown, field: string): MountRoot {
  if (typeof value !== 'string' || value.length === 0 || !isAbsolute(value) || value.includes('\0')) {
    fail('invalid-roots', `${field} must contain absolute directory paths`)
  }
  const target = resolve(value)
  let source: string
  try {
    source = realpathSync.native(target)
    if (!statSync(source).isDirectory()) fail('invalid-roots', `${field} must contain directories`)
  } catch {
    fail('invalid-roots', `${field} contains a missing or unreadable directory`)
  }
  if (source === '/') fail('invalid-roots', `${field} must not grant the host root directory`)
  if (overlapsReservedNamespace(source) || overlapsReservedNamespace(target)) {
    fail('invalid-roots', `${field} must not overlap a namespace-managed path`)
  }
  return { source, target }
}

function normalizeRoots(values: readonly string[], field: string): MountRoot[] {
  if (!Array.isArray(values)) fail('invalid-roots', `${field} must be an array`)
  const roots: MountRoot[] = []
  const seen = new Set<string>()
  const input = values as readonly unknown[]
  for (const [index, value] of input.entries()) {
    const root = normalizeRoot(value, `${field}[${index}]`)
    const key = `${root.source}\0${root.target}`
    if (seen.has(key)) continue
    seen.add(key)
    roots.push(root)
  }
  return roots
}

function assertDisjoint(readOnlyRoots: readonly MountRoot[], writableRoots: readonly MountRoot[]): void {
  for (const readOnly of readOnlyRoots) {
    for (const writable of writableRoots) {
      if (pathWithin(readOnly.source, writable.source) || pathWithin(writable.source, readOnly.source)) {
        fail('invalid-roots', 'read-only and writable extension roots must not overlap')
      }
    }
  }
}

function assertCommandVisible(argv: readonly string[], roots: readonly MountRoot[]): void {
  if (argv.length === 0 || argv.some(argument => typeof argument !== 'string' || argument.includes('\0'))) {
    fail('invalid-configuration', 'extension argv must contain a non-empty executable and string arguments')
  }
  const executable = argv[0]
  if (executable === undefined || !isAbsolute(executable)) {
    fail('invalid-configuration', 'extension executable must be an absolute path')
  }
  let executablePath: string
  try {
    executablePath = realpathSync.native(executable)
    if (!statSync(executablePath).isFile()) fail('invalid-configuration', 'extension executable must be a regular file')
  } catch {
    fail('invalid-configuration', 'extension executable is missing or unreadable')
  }
  if (!roots.some(root => pathWithin(root.source, executablePath))) {
    fail('invalid-roots', 'extension executable must be inside an explicit read-only or writable root')
  }
}

function assertCwdVisible(cwd: string, roots: readonly MountRoot[]): string {
  if (typeof cwd !== 'string' || cwd.length === 0 || !isAbsolute(cwd) || cwd.includes('\0')) {
    fail('invalid-configuration', 'extension cwd must be an absolute directory')
  }
  let canonical: string
  try {
    canonical = realpathSync.native(cwd)
    if (!statSync(canonical).isDirectory()) fail('invalid-configuration', 'extension cwd must be a directory')
  } catch {
    fail('invalid-configuration', 'extension cwd is missing or unreadable')
  }
  if (!roots.some(root => pathWithin(root.source, canonical))) {
    fail('invalid-roots', 'extension cwd must be inside an explicit extension root')
  }
  return canonical
}

/**
 * Build a direct bwrap argv for one extension process. The result contains no
 * shell, mounts only the supplied roots, creates private PID and network
 * namespaces, and ends with `--` followed by the exact child argv.
 *
 * @param argv - absolute executable followed by direct child arguments.
 * @param options - working directory and explicit read-only/writable roots.
 * @returns argv ready for `createProcessSupervisor`.
 * @throws ExtensionIsolationError when the request would be ambiguous or broad.
 */
export function buildLinuxExtensionArgv(
  argv: readonly string[],
  options: LinuxExtensionArgvOptions,
): string[] {
  if (process.platform !== 'linux') fail('unsupported-platform', 'untrusted process extensions require Linux bwrap isolation')
  const bwrapPath = options.bwrapPath ?? DEFAULT_EXTENSION_BWRAP_PATH
  if (typeof bwrapPath !== 'string' || bwrapPath.length === 0 || bwrapPath.includes('\0')) {
    fail('invalid-configuration', 'bwrapPath must be a non-empty executable path')
  }
  const readOnlyRoots = normalizeRoots(options.readOnlyRoots, 'readOnlyRoots')
  const writableRoots = normalizeRoots(options.writableRoots ?? [], 'writableRoots')
  assertDisjoint(readOnlyRoots, writableRoots)
  const allRoots = [...readOnlyRoots, ...writableRoots]
  assertCommandVisible(argv, allRoots)
  const cwd = assertCwdVisible(options.cwd, allRoots)

  const result = [bwrapPath, '--unshare-net', '--unshare-pid', '--proc', '/proc', '--dev', '/dev', '--die-with-parent']
  for (const root of readOnlyRoots) result.push('--ro-bind', root.source, root.target)
  for (const root of writableRoots) result.push('--bind', root.source, root.target)
  result.push('--chdir', cwd, '--', ...argv)
  return result
}

function probeRoots(): string[] {
  const candidates = [dirname(process.execPath), '/usr', '/lib', '/lib64']
  const roots: string[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const root = resolve(candidate)
    if (seen.has(root)) continue
    seen.add(root)
    roots.push(root)
  }
  return roots
}

/**
 * Run the real bwrap namespace probe used by the extension consumer. CPU and
 * memory limits remain false because this probe deliberately does not pretend
 * that bwrap enforces either resource class.
 *
 * @param options - optional runner path and probe timeout.
 * @returns current capability facts for this host.
 */
export function inspectLinuxExtensionIsolationCapabilities(
  options: LinuxExtensionIsolationProbeOptions = {},
): LinuxExtensionIsolationCapabilities {
  const timeoutMs = options.timeoutMs ?? DEFAULT_EXTENSION_BWRAP_PROBE_TIMEOUT_MS
  assertPositiveTimeout(timeoutMs, 'extension bwrap probe timeout')
  const unavailable: LinuxExtensionIsolationCapabilities = {
    bwrap: false,
    filesystemRoots: false,
    networkDenied: false,
    processNamespace: false,
    processTreeCleanup: false,
    jsonlIpc: true,
    cpuLimit: false,
    memoryLimit: false,
  }
  if (process.platform !== 'linux') return unavailable
  const bwrapPath = options.bwrapPath ?? DEFAULT_EXTENSION_BWRAP_PATH
  if (typeof bwrapPath !== 'string' || bwrapPath.length === 0 || bwrapPath.includes('\0')) {
    fail('invalid-configuration', 'bwrapPath must be a non-empty executable path')
  }
  const command = process.execPath
  const roots = probeRoots()
  const writableProbeRoot = roots[0]
  if (writableProbeRoot === undefined) return unavailable
  const args: string[] = []
  for (const root of roots) args.push('--ro-bind', root, root)
  args.push('--bind', writableProbeRoot, '/dsh-extension-probe-writable')
  args.push('--unshare-net', '--unshare-pid', '--proc', '/proc', '--dev', '/dev', '--die-with-parent', '--', command, '--version')
  try {
    const probe = spawnSync(bwrapPath, args, { stdio: 'ignore', timeout: timeoutMs, windowsHide: true })
    if (probe.error !== undefined || probe.status !== 0) return unavailable
  } catch {
    return unavailable
  }
  return {
    bwrap: true,
    filesystemRoots: true,
    networkDenied: true,
    processNamespace: true,
    processTreeCleanup: true,
    jsonlIpc: true,
    cpuLimit: false,
    memoryLimit: false,
  }
}

function requestedCapabilities(value: readonly ExtensionIsolationCapability[] | undefined): ExtensionIsolationCapability[] {
  const accepted: readonly ExtensionIsolationCapability[] = [
    'bwrap', 'filesystem-roots', 'filesystem-write', 'network-deny', 'process-namespace', 'process-tree-cleanup', 'jsonl-ipc',
    'cpu-limit', 'memory-limit',
  ]
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ExtensionIsolationError('invalid-configuration', 'requiredCapabilities must be an array')
  const result: ExtensionIsolationCapability[] = []
  for (const item of value as readonly unknown[]) {
    if (typeof item !== 'string' || !accepted.includes(item as ExtensionIsolationCapability)) {
      throw new ExtensionIsolationError('invalid-configuration', 'requiredCapabilities contains an unsupported capability')
    }
    const capability = item as ExtensionIsolationCapability
    if (result.includes(capability)) throw new ExtensionIsolationError('invalid-configuration', 'requiredCapabilities must not contain duplicates')
    result.push(capability)
  }
  return result
}

function assertResourceValue(value: number | undefined, field: string): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
    throw new ExtensionIsolationError('invalid-configuration', `${field} must be a positive safe integer`)
  }
}

function capabilityAvailable(
  capabilities: LinuxExtensionIsolationCapabilities,
  required: ExtensionIsolationCapability,
  writableRoots: readonly string[],
): boolean {
  switch (required) {
    case 'bwrap': return capabilities.bwrap
    case 'filesystem-roots': return capabilities.filesystemRoots
    case 'filesystem-write': return capabilities.filesystemRoots && writableRoots.length > 0
    case 'network-deny': return capabilities.networkDenied
    case 'process-namespace': return capabilities.processNamespace
    case 'process-tree-cleanup': return capabilities.processTreeCleanup
    case 'jsonl-ipc': return capabilities.jsonlIpc
    case 'cpu-limit': return capabilities.cpuLimit
    case 'memory-limit': return capabilities.memoryLimit
  }
}

/**
 * Decide whether a parsed security manifest can use this consumer. The
 * decision is process-only and fail-closed: it never selects VM, Worker, or
 * in-process execution, and it reports unsupported CPU/memory enforcement.
 *
 * @param manifest - validated extension security metadata.
 * @param options - observed host capabilities and requested roots/limits.
 * @returns an explicit admission decision with absent capabilities represented.
 */
export function decideExtensionIsolation(
  manifest: ExtensionSecurityManifest,
  options: ExtensionIsolationDecisionOptions,
): ExtensionIsolationDecision {
  const writableRoots = options.writableRoots
  if (!Array.isArray(options.readOnlyRoots) || !Array.isArray(writableRoots)) {
    throw new ExtensionIsolationError('invalid-configuration', 'extension roots must be arrays')
  }
  const resourceLimits = options.resourceLimits
  assertResourceValue(resourceLimits?.cpuMs, 'resourceLimits.cpuMs')
  assertResourceValue(resourceLimits?.memoryBytes, 'resourceLimits.memoryBytes')
  const required = requestedCapabilities(options.requiredCapabilities)
  if (resourceLimits?.cpuMs !== undefined && !required.includes('cpu-limit')) required.push('cpu-limit')
  if (resourceLimits?.memoryBytes !== undefined && !required.includes('memory-limit')) required.push('memory-limit')

  const missing = required.filter(capability => !capabilityAvailable(options.capabilities, capability, writableRoots))
  const base: ExtensionIsolationCapability[] = [
    'bwrap', 'filesystem-roots', 'network-deny', 'process-namespace', 'process-tree-cleanup', 'jsonl-ipc',
  ]
  for (const capability of base) {
    if (!capabilityAvailable(options.capabilities, capability, writableRoots) && !missing.includes(capability)) missing.push(capability)
  }

  const unsupportedPermissions: string[] = []
  if (manifest.permissions.includes('network.connect')) unsupportedPermissions.push('network.connect')
  if (manifest.permissions.includes('credentials.read')) unsupportedPermissions.push('credentials.read')
  if (manifest.permissions.includes('session.write')) unsupportedPermissions.push('session.write')
  if (manifest.permissions.includes('fs.write') && writableRoots.length === 0) unsupportedPermissions.push('fs.write')
  if (writableRoots.length > 0 && !manifest.permissions.includes('fs.write')) unsupportedPermissions.push('undeclared-fs.write')

  let refusal: string | undefined
  if (manifest.trust !== 'untrusted') refusal = 'the process consumer admits only untrusted extensions'
  else if (manifest.isolation !== 'process') refusal = 'untrusted executable extensions require process isolation; fallback is forbidden'
  else if (unsupportedPermissions.length > 0) refusal = 'the requested extension permissions are unavailable under this denied-network process policy'
  else if (missing.length > 0) refusal = 'required extension isolation capabilities are unavailable; refusing an unconfined fallback'

  return {
    accepted: refusal === undefined,
    mode: 'process',
    runner: 'bwrap',
    fallback: 'forbidden',
    capabilities: options.capabilities,
    missingCapabilities: Object.freeze([...missing]),
    unsupportedPermissions: Object.freeze([...unsupportedPermissions]),
    ...(refusal === undefined ? {} : { refusal }),
  }
}

/** Options accepted by {@link decideExtensionIsolation}. */
export interface ExtensionIsolationDecisionOptions {
  /** Functional capabilities observed by the caller. */
  readonly capabilities: LinuxExtensionIsolationCapabilities
  /** Read-only roots requested for the extension process. */
  readonly readOnlyRoots: readonly string[]
  /** Writable roots requested for the extension process. */
  readonly writableRoots: readonly string[]
  /** Additional capabilities the caller requires. */
  readonly requiredCapabilities?: readonly ExtensionIsolationCapability[]
  /** Resource requirements, rejected because this consumer cannot enforce them. */
  readonly resourceLimits?: ExtensionResourceLimits
}
