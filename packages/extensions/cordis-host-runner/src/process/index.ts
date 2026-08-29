/**
 * Public process-supervision primitive kept separate from the dynamic
 * Cordis runner until a later integration consumer is intentionally added.
 * @module @deepseek-ai/dsh-cordis-host-runner/process
 */

export {
  PROCESS_PROTOCOL_VERSION,
  assertJsonValue,
  encodeProcessFrame,
  parseProcessFrame,
  ProcessFrameDecoder,
} from './protocol.ts'
export type {
  JsonObject, JsonPrimitive, JsonValue, ProcessCancelFrame, ProcessFailureResponseFrame, ProcessFrame,
  ProcessHelloAckFrame, ProcessHelloFrame, ProcessProtocolErrorCode, ProcessProtocolLimits, ProcessRequestFrame,
  ProcessShutdownFrame, ProcessSuccessResponseFrame, ProcessWireError,
} from './protocol.ts'
export {
  ProcessAbnormalExitError, ProcessAbortedError, ProcessClosedError, ProcessConfigurationError, ProcessCrashError,
  ProcessError, ProcessProtocolError, ProcessQueueFullError, ProcessRemoteError, ProcessRequestCancelledError,
  ProcessSpawnError, ProcessTimeoutError, ProcessTransportError,
} from './errors.ts'
export type { ProcessErrorCode } from './errors.ts'
export { redactProcessText, renderProcessDiagnostic } from './diagnostics.ts'
export type { ProcessDiagnostic, ProcessExitStatus } from './diagnostics.ts'
export {
  createProcessSupervisor, PROCESS_MAX_TIMER_DELAY_MS, PROCESS_SENSITIVE_ENV_PATTERN, scrubbedProcessEnvironment,
} from './supervisor.ts'
export type { ProcessCall, ProcessSupervisor, ProcessSupervisorOptions, ProcessTerminalOutcome } from './supervisor.ts'
