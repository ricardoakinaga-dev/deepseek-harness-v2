/**
 * Secret-safe diagnostics for the host-runner process primitive. The process
 * boundary keeps only a bounded stderr tail and never includes argv or env
 * contents in its rendered failure text.
 * @module @deepseek-ai/dsh-cordis-host-runner/process/diagnostics
 */

import { Buffer } from 'node:buffer'

/** Exit facts observed for one supervised process tree. */
export interface ProcessExitStatus {
  /** Root process id, or -1 when spawning failed before an id was assigned. */
  readonly pid: number
  /** Direct-child exit code; null means no numeric exit code was observed. */
  readonly exitCode: number | null
  /** Direct-child terminating signal, or null for an exit-code result. */
  readonly signal: NodeJS.Signals | null
}

/** Bounded diagnostic facts retained after a process reaches its terminal state. */
export interface ProcessDiagnostic extends ProcessExitStatus {
  /** Basename-like executable label; arguments and environment are excluded. */
  readonly executable: string
  /** Secret-redacted bounded stderr tail. */
  readonly stderr: string
  /** Whether the supervisor observed the process tree disappear within its cleanup bound. */
  readonly cleanupComplete: boolean
}

const SECRET_ASSIGNMENT = new RegExp(
  String.raw`((?:api[-_]?key|token|password|secret|authorization|cookie|`
    + String.raw`credential|[a-z0-9_-]*(?:key|token|password|secret))\s*["']?\s*[:=]\s*)`
    + String.raw`("[^"]*"|'[^']*'|[^\s,;}]+)`,
  'gi',
)
const BEARER_TOKEN = /\bBearer\s+[^\s,;}]+/gi

/**
 * Redact common credential assignments and bearer values from diagnostic text.
 * The result is also bounded by UTF-8 bytes, retaining the tail when needed.
 * @param value - untrusted text from a child diagnostic stream.
 * @param maxBytes - maximum UTF-8 bytes returned.
 * @returns secret-redacted diagnostic text.
 */
export function redactProcessText(value: string, maxBytes: number): string {
  const redacted = value
    .replace(SECRET_ASSIGNMENT, '$1[REDACTED]')
    .replace(BEARER_TOKEN, 'Bearer [REDACTED]')
  const bytes = Buffer.from(redacted, 'utf8')
  if (bytes.byteLength <= maxBytes) return redacted
  return bytes.subarray(bytes.byteLength - maxBytes).toString('utf8')
}

/**
 * Render a terminal process diagnostic without exposing command arguments or
 * unsanitized child output.
 * @param diagnostic - bounded process facts produced by the supervisor.
 * @returns a concise diagnostic suitable for logs or error presentation.
 */
export function renderProcessDiagnostic(diagnostic: ProcessDiagnostic): string {
  const termination = diagnostic.signal === null
    ? `exit code ${diagnostic.exitCode === null ? 'unknown' : diagnostic.exitCode}`
    : `signal ${diagnostic.signal}`
  const cleanup = diagnostic.cleanupComplete
    ? 'process tree cleanup complete'
    : 'process tree cleanup did not complete within its bound'
  const stderr = redactProcessText(diagnostic.stderr, Buffer.byteLength(diagnostic.stderr, 'utf8'))
  return [
    `process ${diagnostic.executable} (pid ${diagnostic.pid}) ${termination}`,
    cleanup,
    stderr.length === 0 ? undefined : `stderr: ${stderr}`,
  ].filter((line): line is string => line !== undefined).join('; ')
}
