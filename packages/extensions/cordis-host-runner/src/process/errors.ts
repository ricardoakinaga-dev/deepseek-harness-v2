/**
 * Typed failures for the host-runner process and protocol primitives. Error
 * messages avoid raw frames, argv, environment values, and child exception
 * text; callers can render the separate redacted diagnostic record.
 * @module @deepseek-ai/dsh-cordis-host-runner/process/errors
 */

import type { ProcessProtocolErrorCode } from './protocol.ts'
import type { ProcessExitStatus } from './diagnostics.ts'
import { redactProcessText } from './diagnostics.ts'

const REMOTE_CODE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

/** Stable error codes for process-supervisor failures. */
export type ProcessErrorCode =
  | 'invalid-configuration'
  | 'spawn-failed'
  | 'transport-error'
  | 'timeout'
  | 'aborted'
  | 'request-cancelled'
  | 'queue-full'
  | 'remote-error'
  | 'closed'
  | 'crashed'
  | 'abnormal-exit'
  | ProcessProtocolErrorCode

/** Base class for failures raised by the process primitive. */
export class ProcessError extends Error {
  override readonly name: string = 'ProcessError'

  /**
   * @param code - stable process error code.
   * @param message - secret-safe explanation of the failure.
   */
  constructor(readonly code: ProcessErrorCode, message: string) {
    super(message)
  }
}

/** Invalid local supervisor options or request values. */
export class ProcessConfigurationError extends ProcessError {
  override readonly name = 'ProcessConfigurationError'

  /**
   * @param message - invalid-value explanation.
   */
  constructor(message: string) {
    super('invalid-configuration', message)
  }
}

/** Failure to start the requested executable. */
export class ProcessSpawnError extends ProcessError {
  override readonly name = 'ProcessSpawnError'

  /**
   * @param executable - safe executable label, not the full argv.
   * @param systemCode - optional operating-system error code.
   */
  constructor(readonly executable: string, readonly systemCode?: string) {
    super('spawn-failed', 'process executable ' + JSON.stringify(executable) + ' could not be started')
  }
}

/** Failure of the child stdio transport after spawning. */
export class ProcessTransportError extends ProcessError {
  override readonly name = 'ProcessTransportError'

  /** Construct a transport failure without copying a raw stream error. */
  constructor() {
    super('transport-error', 'process protocol transport failed')
  }
}

/** Wall-clock deadline reached before the supervisor terminated. */
export class ProcessTimeoutError extends ProcessError {
  override readonly name = 'ProcessTimeoutError'

  /**
   * @param timeoutMs - configured wall-clock deadline.
   */
  constructor(readonly timeoutMs: number) {
    super('timeout', `process exceeded its ${timeoutMs}ms wall-clock deadline`)
  }
}

/** Caller-owned abort signal reached the supervisor. */
export class ProcessAbortedError extends ProcessError {
  override readonly name = 'ProcessAbortedError'

  /** Construct an abort failure without rendering the signal's arbitrary reason. */
  constructor() {
    super('aborted', 'process was aborted by its caller')
  }
}

/** One request was cancelled while the process remains usable. */
export class ProcessRequestCancelledError extends ProcessError {
  override readonly name = 'ProcessRequestCancelledError'

  /**
   * @param requestId - cancelled request identifier.
   */
  constructor(readonly requestId: string) {
    super('request-cancelled', 'process request was cancelled')
  }
}

/** Too many queued or in-flight requests were retained. */
export class ProcessQueueFullError extends ProcessError {
  override readonly name = 'ProcessQueueFullError'

  /**
   * @param maxPendingRequests - configured pending-request limit.
   */
  constructor(readonly maxPendingRequests: number) {
    super('queue-full', 'process request queue reached its configured limit')
  }
}

/** The supervisor was closed before a request could complete. */
export class ProcessClosedError extends ProcessError {
  override readonly name = 'ProcessClosedError'

  /** Construct a closed-supervisor failure. */
  constructor() {
    super('closed', 'process supervisor is closed')
  }
}

/** Error returned by a child response with ok: false. */
export class ProcessRemoteError extends ProcessError {
  override readonly name = 'ProcessRemoteError'
  /** Sanitized child-owned error code. */
  readonly remoteCode: string

  /**
   * @param remoteCode - child-owned stable error code.
   * @param remoteMessage - child-owned message, redacted before local rendering.
   */
  constructor(remoteCode: string, remoteMessage: string) {
    const safeCode = REMOTE_CODE.test(remoteCode) ? remoteCode : 'invalid-remote-code'
    super('remote-error', `child request failed: ${safeCode}: ${redactProcessText(remoteMessage, 1024)}`)
    this.remoteCode = safeCode
  }
}

/** Unexpected non-zero or signal-based process termination. */
export class ProcessCrashError extends ProcessError {
  override readonly name = 'ProcessCrashError'

  /**
   * @param status - direct-child exit facts.
   */
  constructor(readonly status: ProcessExitStatus) {
    super('crashed', 'child process crashed or was terminated abnormally')
  }
}

/** Unexpected clean process exit before the supervisor was closed. */
export class ProcessAbnormalExitError extends ProcessError {
  override readonly name = 'ProcessAbnormalExitError'

  /**
   * @param status - direct-child exit facts.
   */
  constructor(readonly status: ProcessExitStatus) {
    super('abnormal-exit', 'child process exited before the supervisor was closed')
  }
}

/**
 * Use for a terminal protocol violation such as malformed JSON, an unknown
 * version, an uncorrelated response, or a response after settlement.
 */
export class ProcessProtocolError extends ProcessError {
  override readonly name = 'ProcessProtocolError'

  /**
   * @param code - protocol violation code.
   * @param message - stable explanation that excludes the raw frame.
   * @param frameId - optional safe frame identifier.
   */
  constructor(
    override readonly code: ProcessProtocolErrorCode,
    message: string,
    readonly frameId?: string,
  ) {
    super(code, message)
  }
}
