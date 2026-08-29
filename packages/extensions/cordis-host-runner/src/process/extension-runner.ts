/**
 * Additive consumer that executes an untrusted extension through a real Linux
 * bwrap process and the existing versioned process supervisor. It owns
 * admission and argv construction; request correlation, timeout, cancellation,
 * crash handling, redacted diagnostics, and descendant cleanup remain owned by
 * the shared process primitive.
 *
 * @module @deepseek-ai/dsh-cordis-host-runner/process/extension-runner
 */

import { createProcessSupervisor } from './supervisor.ts'
import type { ProcessSupervisor, ProcessSupervisorOptions } from './supervisor.ts'
import {
  buildLinuxExtensionArgv,
  decideExtensionIsolation,
  ExtensionIsolationError,
  inspectLinuxExtensionIsolationCapabilities,
} from './extension-isolation.ts'
import type {
  ExtensionIsolationCapability,
  ExtensionIsolationDecision,
  ExtensionResourceLimits,
  LinuxExtensionIsolationProbeOptions,
} from './extension-isolation.ts'
import { parseExtensionSecurityManifest } from './extension-manifest.ts'
import type { ExtensionSecurityManifest } from './extension-manifest.ts'

/** Options for one untrusted extension process. */
export interface UntrustedExtensionProcessOptions extends Omit<ProcessSupervisorOptions, 'argv'> {
  /** Strict v1 security envelope, accepted as an unknown config value at runtime. */
  readonly manifest: unknown
  /** Absolute extension executable path. */
  readonly executable: string
  /** Direct arguments passed after `executable`; no shell is used. */
  readonly args?: readonly string[]
  /** Read-only roots visible inside the bwrap namespace. */
  readonly readOnlyRoots: readonly string[]
  /** Writable roots visible inside the bwrap namespace. */
  readonly writableRoots?: readonly string[]
  /** Additional isolation capabilities required by the caller. */
  readonly requiredCapabilities?: readonly ExtensionIsolationCapability[]
  /** CPU/memory requirements, which this consumer rejects as unenforced. */
  readonly resourceLimits?: ExtensionResourceLimits
  /** bwrap executable or absolute path. */
  readonly bwrapPath?: string
  /** Functional bwrap probe timeout. */
  readonly probeTimeoutMs?: LinuxExtensionIsolationProbeOptions['timeoutMs']
}

/** A live admitted extension process plus its immutable admission decision. */
export interface UntrustedExtensionProcess extends ProcessSupervisor {
  /** Parsed security metadata used for admission. */
  readonly manifest: ExtensionSecurityManifest
  /** Process-only isolation decision used to construct the child argv. */
  readonly isolation: ExtensionIsolationDecision
}

/**
 * Start one admitted untrusted extension in a real Linux child process.
 * Admission and bwrap probing happen before spawn; no VM, Worker, or
 * in-process fallback exists. The returned handle delegates all wire and
 * lifecycle operations to the existing `ProcessSupervisor`.
 *
 * @param options - manifest, direct executable, explicit roots, and supervisor bounds.
 * @returns a live process supervisor with the parsed manifest and decision.
 * @throws ExtensionManifestError for malformed security metadata and
 *   ExtensionIsolationError when the Linux capability or permission decision refuses the run.
 */
export function createUntrustedExtensionProcess(
  options: UntrustedExtensionProcessOptions,
): UntrustedExtensionProcess {
  const manifest = parseExtensionSecurityManifest(options.manifest)
  const writableRoots = options.writableRoots ?? []
  const childArgv = [options.executable, ...(options.args ?? [])]
  const confinedArgv = buildLinuxExtensionArgv(childArgv, {
    cwd: options.cwd,
    readOnlyRoots: options.readOnlyRoots,
    writableRoots,
    ...(options.bwrapPath === undefined ? {} : { bwrapPath: options.bwrapPath }),
  })
  const capabilities = inspectLinuxExtensionIsolationCapabilities({
    ...(options.bwrapPath === undefined ? {} : { bwrapPath: options.bwrapPath }),
    ...(options.probeTimeoutMs === undefined ? {} : { timeoutMs: options.probeTimeoutMs }),
  })
  const decisionOptions = {
    capabilities,
    readOnlyRoots: options.readOnlyRoots,
    writableRoots,
    ...(options.requiredCapabilities === undefined ? {} : { requiredCapabilities: options.requiredCapabilities }),
    ...(options.resourceLimits === undefined ? {} : { resourceLimits: options.resourceLimits }),
  }
  const isolation = decideExtensionIsolation(manifest, decisionOptions)
  if (!isolation.accepted) {
    const code = isolation.unsupportedPermissions.length > 0
      ? 'permission-unavailable'
      : isolation.missingCapabilities.includes('bwrap')
        ? 'capability-unavailable'
        : 'fallback-forbidden'
    throw new ExtensionIsolationError(
      code,
      isolation.refusal ?? 'untrusted extension isolation was refused',
      isolation.missingCapabilities,
    )
  }
  const supervisor = createProcessSupervisor({
    ...options,
    inheritEnvironment: false,
    argv: confinedArgv,
  })
  return { ...supervisor, manifest, isolation }
}
