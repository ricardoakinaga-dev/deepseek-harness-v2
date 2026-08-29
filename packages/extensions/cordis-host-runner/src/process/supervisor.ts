/**
 * Real-OS-process supervisor for a future host-runner consumer. It starts one
 * detached process tree with explicit argv and a credential-scrubbed env,
 * performs the version-one handshake, correlates bounded JSON requests, and
 * owns terminal cleanup without a worker-thread, VM, or in-process fallback.
 * @module @deepseek-ai/dsh-cordis-host-runner/process/supervisor
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { ProcessFrameDecoder, PROCESS_PROTOCOL_VERSION, assertJsonValue, encodeProcessFrame } from './protocol.ts'
import type {
  JsonValue, ProcessCancelFrame, ProcessFrame, ProcessHelloFrame, ProcessRequestFrame, ProcessShutdownFrame,
} from './protocol.ts'
import {
  ProcessAbnormalExitError, ProcessAbortedError, ProcessClosedError, ProcessConfigurationError, ProcessCrashError,
  ProcessError, ProcessProtocolError, ProcessQueueFullError, ProcessRemoteError, ProcessRequestCancelledError,
  ProcessSpawnError, ProcessTimeoutError, ProcessTransportError,
} from './errors.ts'
import { redactProcessText } from './diagnostics.ts'
import type { ProcessDiagnostic, ProcessExitStatus } from './diagnostics.ts'

/** Largest delay accepted by one Node timer. */
export const PROCESS_MAX_TIMER_DELAY_MS = 2_147_483_647

/** Environment names removed from or rejected in the process environment. */
export const PROCESS_SENSITIVE_ENV_PATTERN = /KEY|PASSWORD|SECRET|TOKEN|AUTH|CREDENTIAL|COOKIE/i

/** Options required to start one process supervisor. */
export interface ProcessSupervisorOptions {
  /** Direct executable and argument vector; no shell interpretation is performed. */
  readonly argv: readonly string[]
  /** Explicit working directory passed to spawn. */
  readonly cwd: string
  /** Whether non-sensitive ambient variables are inherited before explicit overrides. */
  readonly inheritEnvironment?: boolean
  /** Explicit non-sensitive environment entries layered after the ambient scrub. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Maximum UTF-8 bytes for one newline-delimited frame, including newline. */
  readonly maxFrameBytes: number
  /** Maximum UTF-8 bytes for one request payload, response result, or wire error. */
  readonly maxMessageBytes: number
  /** Maximum number of queued or in-flight requests. */
  readonly maxPendingRequests: number
  /** Wall-clock lifetime bound from supervisor creation, in milliseconds. */
  readonly timeoutMs: number
  /** SIGTERM-to-SIGKILL grace period for process-tree cleanup. */
  readonly graceMs: number
  /** Maximum retained stderr tail in UTF-8 bytes. */
  readonly maxDiagnosticBytes: number
  /** Caller-owned cancellation signal for the whole supervisor. */
  readonly signal?: AbortSignal
}

/** One JSON request submitted to a supervised child. */
export interface ProcessCall {
  /** Unique caller-chosen request id used in the response requestId. */
  readonly id: string
  /** Child-owned operation name. */
  readonly method: string
  /** Lossless JSON payload; live Contexts and arbitrary references are not accepted. */
  readonly payload: JsonValue
}

/** Terminal reason exposed by a supervisor's single done promise. */
export type ProcessTerminalOutcome =
  | { readonly kind: 'closed'; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'aborted'; readonly error: ProcessAbortedError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'timed-out'; readonly error: ProcessTimeoutError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'protocol-error'; readonly error: ProcessProtocolError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'transport-error'; readonly error: ProcessTransportError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'spawn-error'; readonly error: ProcessSpawnError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'crashed'; readonly error: ProcessCrashError; readonly diagnostic: ProcessDiagnostic }
  | { readonly kind: 'abnormal-exit'; readonly error: ProcessAbnormalExitError; readonly diagnostic: ProcessDiagnostic }

/** Public handle for one real child process and its process-tree lifecycle. */
export interface ProcessSupervisor {
  /** Root process id, or -1 when the executable failed before spawning. */
  readonly pid: number
  /** Resolves only after the version-one hello acknowledgement; rejects on terminal failure. */
  readonly ready: Promise<void>
  /** Resolves exactly once after the terminal outcome and bounded tree cleanup are observed. */
  readonly done: Promise<ProcessTerminalOutcome>
  /**
   * Queue or send one JSON request after the handshake. The returned promise
   * rejects for a child error, cancellation, protocol failure, or terminal
   * process outcome.
   * @param request - explicit id, method, and JSON payload.
   * @returns the child response result.
   * @throws ProcessConfigurationError, ProcessProtocolError, or ProcessQueueFullError for local misuse.
   */
  request<T extends JsonValue = JsonValue>(request: ProcessCall): Promise<T>
  /**
   * Cancel one queued or in-flight request while keeping the process alive.
   * A response arriving after cancellation is a terminal late-frame violation.
   * @param requestId - request id supplied to request.
   * @param reason - short child-visible cancellation reason.
   * @throws ProcessProtocolError when the id is unknown or already settled.
   */
  cancel(requestId: string, reason?: string): void
  /**
   * End the supervisor, send a shutdown frame when the handshake is complete,
   * and terminate the complete process tree within the configured bound.
   * @param reason - child-visible shutdown reason.
   * @returns the same terminal outcome exposed by done.
   */
  close(reason?: string): Promise<ProcessTerminalOutcome>
}

interface PendingCall {
  readonly frame: ProcessRequestFrame
  readonly encoded: Buffer
  readonly resolve: (value: JsonValue) => void
  readonly reject: (reason?: unknown) => void
  sent: boolean
}

type TerminalIntent =
  | { readonly kind: 'closed' }
  | { readonly kind: 'aborted'; readonly error: ProcessAbortedError }
  | { readonly kind: 'timed-out'; readonly error: ProcessTimeoutError }
  | { readonly kind: 'protocol-error'; readonly error: ProcessProtocolError }
  | { readonly kind: 'transport-error'; readonly error: ProcessTransportError }
  | { readonly kind: 'spawn-error'; readonly error: ProcessSpawnError }
  | { readonly kind: 'crashed'; readonly error: ProcessCrashError }
  | { readonly kind: 'abnormal-exit'; readonly error: ProcessAbnormalExitError }

interface ExitFacts {
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
}

/**
 * Build the child environment from a scrubbed ambient snapshot and explicit
 * caller entries. Explicit strings are opt-ins; undefined removes a name.
 * @param overrides - explicit environment entries and tombstones.
 * @param inheritEnvironment - whether to retain non-sensitive ambient entries.
 * @returns a fresh environment object safe to pass to spawn.
 */
export function scrubbedProcessEnvironment(
  overrides?: Readonly<Record<string, string | undefined>>,
  inheritEnvironment = true,
): Record<string, string> {
  const entries = new Map<string, [string, string]>()
  if (inheritEnvironment) {
    for (const [key, value] of Object.entries(process.env)) {
      if (value === undefined || PROCESS_SENSITIVE_ENV_PATTERN.test(key) || key.toUpperCase().startsWith('DSH_')) continue
      entries.set(environmentLookupKey(key), [key, value])
    }
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (PROCESS_SENSITIVE_ENV_PATTERN.test(key) || key.toUpperCase().startsWith('DSH_')) {
      throw new ProcessConfigurationError(`explicit environment name ${JSON.stringify(key)} is not permitted`)
    }
    const lookup = environmentLookupKey(key)
    entries.delete(lookup)
    if (value !== undefined) entries.set(lookup, [key, value])
  }
  return Object.fromEntries(entries.values())
}

function environmentLookupKey(key: string): string {
  return process.platform === 'win32' ? key.toUpperCase() : key
}

function validatePositiveTimer(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0 || value > PROCESS_MAX_TIMER_DELAY_MS) {
    throw new ProcessConfigurationError(`${name} must be a positive safe integer no greater than ${PROCESS_MAX_TIMER_DELAY_MS}`)
  }
}

function validateOptions(options: ProcessSupervisorOptions): void {
  if (options.argv.length === 0 || options.argv.some(argument => typeof argument !== 'string')) {
    throw new ProcessConfigurationError('argv must contain a non-empty executable followed by string arguments')
  }
  const program = options.argv.at(0)
  if (program === undefined || program.length === 0) throw new ProcessConfigurationError('argv[0] must be a non-empty executable')
  if (typeof options.cwd !== 'string' || options.cwd.length === 0) throw new ProcessConfigurationError('cwd must be a non-empty path')
  if (!Number.isSafeInteger(options.maxFrameBytes) || options.maxFrameBytes <= 0) {
    throw new ProcessConfigurationError('maxFrameBytes must be a positive safe integer')
  }
  if (!Number.isSafeInteger(options.maxMessageBytes) || options.maxMessageBytes <= 0) {
    throw new ProcessConfigurationError('maxMessageBytes must be a positive safe integer')
  }
  if (!Number.isSafeInteger(options.maxPendingRequests) || options.maxPendingRequests <= 0) {
    throw new ProcessConfigurationError('maxPendingRequests must be a positive safe integer')
  }
  validatePositiveTimer(options.timeoutMs, 'timeoutMs')
  validatePositiveTimer(options.graceMs, 'graceMs')
  if (!Number.isSafeInteger(options.maxDiagnosticBytes) || options.maxDiagnosticBytes <= 0) {
    throw new ProcessConfigurationError('maxDiagnosticBytes must be a positive safe integer')
  }
}

function executableLabel(program: string): string {
  const lastSlash = Math.max(program.lastIndexOf('/'), program.lastIndexOf('\\'))
  const label = program.slice(lastSlash + 1)
  return redactProcessText(label.length === 0 ? '<executable>' : label, 128)
}

function exitStatus(pid: number, facts: ExitFacts | undefined, child: ChildProcess): ProcessExitStatus {
  return {
    pid,
    exitCode: facts?.exitCode ?? child.exitCode ?? null,
    signal: facts?.signal ?? child.signalCode ?? null,
  }
}

function systemCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function signalTree(child: ChildProcess, pid: number, signal: NodeJS.Signals): void {
  if (pid <= 0) return
  if (process.platform === 'win32') {
    // taskkill is invoked directly, without a shell, and its result is
    // intentionally ignored because exit races and an absent tree are safe.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    try {
      child.kill(signal)
    } catch {
      // The direct child has already disappeared; tree teardown stays idempotent.
    }
  }
}

function treeAlive(child: ChildProcess, pid: number): boolean {
  if (pid <= 0) return false
  if (process.platform === 'win32') return child.exitCode === null && child.signalCode === null
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    const code = systemCode(error)
    if (code === 'ESRCH') return false
    if (code === 'EPERM') return true
    return child.exitCode === null && child.signalCode === null
  }
}

async function waitForTreeExit(child: ChildProcess, pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (treeAlive(child, pid)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    await sleep(Math.min(remaining, 25))
  }
  return true
}

/** Bounded tail collector for child stderr. */
class DiagnosticTail {
  private bytes = Buffer.alloc(0)
  private truncated = false

  /**
   * @param maxBytes - maximum retained bytes.
   */
  constructor(private readonly maxBytes: number) {}

  /**
   * @param chunk - untrusted child stderr bytes.
   */
  push(chunk: Uint8Array): void {
    const incoming = Buffer.from(chunk)
    if (incoming.byteLength > this.maxBytes) this.truncated = true
    const combined = incoming.byteLength >= this.maxBytes
      ? incoming.subarray(incoming.byteLength - this.maxBytes)
      : Buffer.concat([this.bytes, incoming]).subarray(-this.maxBytes)
    if (this.bytes.byteLength + incoming.byteLength > this.maxBytes) this.truncated = true
    this.bytes = combined
  }

  /**
   * @returns redacted tail text.
   */
  text(): string {
    if (this.truncated) return '[REDACTED DIAGNOSTICS OMITTED]'
    return redactProcessText(this.bytes.toString('utf8'), this.maxBytes)
  }
}

/**
 * Start one real process supervisor.
 * @param options - explicit argv, limits, lifecycle bounds, and environment.
 * @returns a live supervisor; ready and done expose its lifecycle.
 * @throws ProcessConfigurationError for invalid options or an already-aborted signal.
 */
export function createProcessSupervisor(options: ProcessSupervisorOptions): ProcessSupervisor {
  validateOptions(options)
  if (options.signal?.aborted) throw new ProcessAbortedError()
  const program = options.argv[0]
  if (program === undefined) throw new ProcessConfigurationError('argv[0] must be a non-empty executable')
  const limits = { maxFrameBytes: options.maxFrameBytes, maxMessageBytes: options.maxMessageBytes } as const
  const label = executableLabel(program)
  const environment = scrubbedProcessEnvironment(options.env, options.inheritEnvironment ?? true)

  let child: ChildProcess
  try {
    child = spawn(program, [...options.argv.slice(1)], {
      cwd: options.cwd,
      env: environment,
      shell: false,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
  } catch (error) {
    throw new ProcessSpawnError(label, systemCode(error))
  }

  const readyDeferred = Promise.withResolvers<void>()
  const doneDeferred = Promise.withResolvers<ProcessTerminalOutcome>()
  const decoder = new ProcessFrameDecoder(limits)
  const stderr = new DiagnosticTail(options.maxDiagnosticBytes)
  const pending = new Map<string, PendingCall>()
  const queued: PendingCall[] = []
  const settledRequestIds = new Set<string>()
  const inboundFrameIds = new Set<string>()
  const allocatedFrameIds = new Set<string>()
  let controlCounter = 0
  let ready = false
  let readySettled = false
  let terminalIntent: TerminalIntent | undefined
  let exitFacts: ExitFacts | undefined
  let spawnObserved = false
  let cleanupRequested = false
  let cleanupComplete: boolean | undefined
  let cleanupPromise: Promise<boolean> | undefined
  let finalized = false

  function allocateControlId(prefix: string): string {
    let id: string
    do id = `dsh-process-${prefix}-${++controlCounter}`
    while (allocatedFrameIds.has(id))
    allocatedFrameIds.add(id)
    return id
  }

  const helloId = allocateControlId('hello')

  function rejectReady(error: unknown): void {
    if (readySettled) return
    readySettled = true
    readyDeferred.reject(error)
  }

  function resolveReady(): void {
    if (readySettled) return
    readySettled = true
    readyDeferred.resolve()
  }

  function intentError(intent: TerminalIntent): ProcessError {
    if (intent.kind === 'closed') return new ProcessClosedError()
    return intent.error
  }

  function hasTerminalIntent(): boolean {
    return terminalIntent !== undefined
  }

  function rejectPending(error: ProcessError): void {
    for (const call of pending.values()) call.reject(error)
    pending.clear()
    queued.length = 0
  }

  function buildOutcome(): ProcessTerminalOutcome {
    const status = exitStatus(child.pid ?? -1, exitFacts, child)
    const diagnostic: ProcessDiagnostic = {
      ...status,
      executable: label,
      stderr: stderr.text(),
      cleanupComplete: cleanupComplete ?? false,
    }
    const intent = terminalIntent
    if (intent === undefined) throw new Error('process supervisor finalized without a terminal intent')
    switch (intent.kind) {
      case 'closed': return { kind: 'closed', diagnostic }
      case 'aborted': return { kind: 'aborted', error: intent.error, diagnostic }
      case 'timed-out': return { kind: 'timed-out', error: intent.error, diagnostic }
      case 'protocol-error': return { kind: 'protocol-error', error: intent.error, diagnostic }
      case 'transport-error': return { kind: 'transport-error', error: intent.error, diagnostic }
      case 'spawn-error': return { kind: 'spawn-error', error: intent.error, diagnostic }
      case 'crashed': return { kind: 'crashed', error: intent.error, diagnostic }
      case 'abnormal-exit': return { kind: 'abnormal-exit', error: intent.error, diagnostic }
    }
  }

  function maybeFinalize(): void {
    if (finalized || terminalIntent === undefined || !spawnObserved || cleanupComplete === undefined) return
    if (exitFacts === undefined) {
      if (!cleanupComplete) {
        exitFacts = { exitCode: child.exitCode, signal: child.signalCode }
      } else {
        return
      }
    }
    finalized = true
    clearTimeout(wallClockTimer)
    if (options.signal !== undefined) options.signal.removeEventListener('abort', onAbort)
    child.stdout?.removeListener('data', onStdout)
    child.stdout?.removeListener('end', onStdoutEnd)
    child.stdout?.removeListener('error', onTransportError)
    child.stderr?.removeListener('data', onStderr)
    child.stderr?.removeListener('error', onTransportError)
    child.stdin?.removeListener('error', onTransportError)
    child.stdout?.destroy()
    child.stderr?.destroy()
    child.stdin?.destroy()
    doneDeferred.resolve(buildOutcome())
  }

  async function cleanupTree(): Promise<boolean> {
    const pid = child.pid ?? -1
    if (pid <= 0) return true
    if (treeAlive(child, pid)) signalTree(child, pid, 'SIGTERM')
    if (await waitForTreeExit(child, pid, options.graceMs)) return true
    signalTree(child, pid, 'SIGKILL')
    return waitForTreeExit(child, pid, options.graceMs)
  }

  function startCleanup(): void {
    if (!cleanupRequested || !spawnObserved || cleanupPromise !== undefined) return
    cleanupPromise = cleanupTree()
    void cleanupPromise.then(
      (complete) => {
        cleanupComplete = complete
        maybeFinalize()
      },
      () => {
        cleanupComplete = false
        maybeFinalize()
      },
    )
  }

  function beginTerminal(intent: TerminalIntent): void {
    if (terminalIntent !== undefined) return
    terminalIntent = intent
    clearTimeout(wallClockTimer)
    cleanupRequested = true
    const error = intentError(intent)
    rejectPending(error)
    if (!ready) rejectReady(error)
    startCleanup()
  }

  function failProtocol(error: ProcessProtocolError): void {
    beginTerminal({ kind: 'protocol-error', error })
  }

  function failTransport(): void {
    beginTerminal({ kind: 'transport-error', error: new ProcessTransportError() })
  }

  function writeFrame(frame: ProcessFrame, encoded?: Buffer): boolean {
    if (terminalIntent !== undefined) return false
    if (child.stdin === null || child.stdin.destroyed) {
      failTransport()
      return false
    }
    let bytes = encoded
    try {
      bytes ??= encodeProcessFrame(frame, limits)
    } catch (error) {
      failProtocol(error instanceof ProcessProtocolError
        ? error
        : new ProcessProtocolError('malformed-frame', 'frame could not be encoded'))
      return false
    }
    try {
      child.stdin.write(bytes)
      return true
    } catch {
      failTransport()
      return false
    }
  }

  function flushQueue(): void {
    while (ready && terminalIntent === undefined) {
      const call = queued.shift()
      if (call === undefined) return
      if (!pending.has(call.frame.id)) continue
      call.sent = true
      if (!writeFrame(call.frame, call.encoded)) return
    }
  }

  function handleResponse(frame: Extract<ProcessFrame, { kind: 'response' }>): void {
    const call = pending.get(frame.requestId)
    if (call === undefined) {
      const late = settledRequestIds.has(frame.requestId)
      throw new ProcessProtocolError(
        late ? 'late-frame' : 'unknown-id',
        late ? 'response arrived after its request was settled' : 'response referenced an unknown request id',
        frame.id,
      )
    }
    pending.delete(frame.requestId)
    settledRequestIds.add(frame.requestId)
    if (frame.ok) call.resolve(frame.result)
    else call.reject(new ProcessRemoteError(frame.error.code, frame.error.message))
  }

  function handleFrame(frame: ProcessFrame): void {
    if (inboundFrameIds.has(frame.id)) throw new ProcessProtocolError('duplicate-id', 'child reused a frame id', frame.id)
    inboundFrameIds.add(frame.id)
    if (!ready) {
      if (frame.kind !== 'hello-ack') {
        throw new ProcessProtocolError('unexpected-frame', 'child sent a non-handshake frame before hello acknowledgement', frame.id)
      }
      if (frame.requestId !== helloId) {
        throw new ProcessProtocolError('unknown-id', 'hello acknowledgement referenced an unknown request id', frame.id)
      }
      ready = true
      resolveReady()
      flushQueue()
      return
    }
    if (frame.kind !== 'response') {
      throw new ProcessProtocolError(
        frame.kind === 'hello-ack' ? 'late-frame' : 'unexpected-frame',
        frame.kind === 'hello-ack'
          ? 'duplicate handshake acknowledgement arrived after readiness'
          : 'child sent a non-response frame',
        frame.id,
      )
    }
    handleResponse(frame)
  }

  function onStdout(chunk: Buffer | string): void {
    if (terminalIntent !== undefined) return
    try {
      const frames = decoder.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
      for (const frame of frames) {
        handleFrame(frame)
        if (hasTerminalIntent()) return
      }
    } catch (error) {
      failProtocol(error instanceof ProcessProtocolError
        ? error
        : new ProcessProtocolError('malformed-frame', 'child protocol frame could not be decoded'))
    }
  }

  function onStdoutEnd(): void {
    if (terminalIntent !== undefined) return
    try {
      decoder.finish()
    } catch (error) {
      failProtocol(error instanceof ProcessProtocolError
        ? error
        : new ProcessProtocolError('malformed-frame', 'child protocol stream ended unexpectedly'))
    }
  }

  function onStderr(chunk: Buffer | string): void {
    stderr.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }

  function onTransportError(): void {
    if (terminalIntent === undefined) failTransport()
  }

  function onAbort(): void {
    beginTerminal({ kind: 'aborted', error: new ProcessAbortedError() })
  }

  function onSpawn(): void {
    spawnObserved = true
    startCleanup()
    if (terminalIntent !== undefined) return
    const hello: ProcessHelloFrame = {
      version: PROCESS_PROTOCOL_VERSION,
      kind: 'hello',
      id: helloId,
      maxMessageBytes: options.maxMessageBytes,
    }
    writeFrame(hello)
  }

  function onSpawnError(error: unknown): void {
    if (spawnObserved) {
      if (terminalIntent === undefined) failTransport()
      return
    }
    spawnObserved = true
    exitFacts = { exitCode: null, signal: null }
    const spawnError = new ProcessSpawnError(label, systemCode(error))
    if (terminalIntent === undefined || terminalIntent.kind === 'closed') {
      terminalIntent = { kind: 'spawn-error', error: spawnError }
      clearTimeout(wallClockTimer)
      rejectPending(spawnError)
      rejectReady(spawnError)
      cleanupRequested = true
    }
    startCleanup()
    maybeFinalize()
  }

  function onExit(code: number | null, signal: NodeJS.Signals | null): void {
    exitFacts = { exitCode: code, signal }
    if (terminalIntent === undefined) {
      const status = exitStatus(child.pid ?? -1, exitFacts, child)
      terminalIntent = code === 0 && signal === null
        ? { kind: 'abnormal-exit', error: new ProcessAbnormalExitError(status) }
        : { kind: 'crashed', error: new ProcessCrashError(status) }
      clearTimeout(wallClockTimer)
      const error = intentError(terminalIntent)
      rejectPending(error)
      if (!ready) rejectReady(error)
      cleanupRequested = true
      startCleanup()
    }
    maybeFinalize()
  }

  function onClose(code: number | null, signal: NodeJS.Signals | null): void {
    if (exitFacts === undefined) onExit(code, signal)
    else maybeFinalize()
  }

  child.stdout?.on('data', onStdout)
  child.stdout?.once('end', onStdoutEnd)
  child.stdout?.once('error', onTransportError)
  child.stderr?.on('data', onStderr)
  child.stderr?.once('error', onTransportError)
  child.stdin?.once('error', onTransportError)
  child.once('spawn', onSpawn)
  child.once('error', onSpawnError)
  child.once('exit', onExit)
  child.once('close', onClose)

  const wallClockTimer = setTimeout(() => {
    beginTerminal({ kind: 'timed-out', error: new ProcessTimeoutError(options.timeoutMs) })
  }, options.timeoutMs)
  if (options.signal !== undefined) {
    options.signal.addEventListener('abort', onAbort, { once: true })
    if (options.signal.aborted) onAbort()
  }

  const request = <T extends JsonValue = JsonValue>(call: ProcessCall): Promise<T> => {
    if (typeof call.id !== 'string' || call.id.length === 0) throw new ProcessConfigurationError('request id must be a non-empty string')
    if (typeof call.method !== 'string' || call.method.length === 0) throw new ProcessConfigurationError('request method must be a non-empty string')
    if (terminalIntent !== undefined) return Promise.reject(intentError(terminalIntent))
    if (allocatedFrameIds.has(call.id)) throw new ProcessProtocolError('duplicate-id', 'request id was already allocated', call.id)
    if (pending.size >= options.maxPendingRequests) throw new ProcessQueueFullError(options.maxPendingRequests)
    assertJsonValue(call.payload, 'request.payload')
    const frame: ProcessRequestFrame = {
      version: PROCESS_PROTOCOL_VERSION,
      kind: 'request',
      id: call.id,
      method: call.method,
      payload: call.payload,
    }
    const encoded = encodeProcessFrame(frame, limits)
    allocatedFrameIds.add(call.id)
    const deferred = Promise.withResolvers<JsonValue>()
    const pendingCall: PendingCall = {
      frame,
      encoded,
      resolve: deferred.resolve,
      reject: deferred.reject,
      sent: false,
    }
    pending.set(call.id, pendingCall)
    queued.push(pendingCall)
    flushQueue()
    return deferred.promise as Promise<T>
  }

  const cancel = (requestId: string, reason = 'cancelled'): void => {
    if (typeof requestId !== 'string' || requestId.length === 0) throw new ProcessConfigurationError('requestId must be a non-empty string')
    if (typeof reason !== 'string') throw new ProcessConfigurationError('cancel reason must be a string')
    if (terminalIntent !== undefined) throw intentError(terminalIntent)
    const call = pending.get(requestId)
    if (call === undefined) {
      throw new ProcessProtocolError(
        settledRequestIds.has(requestId) ? 'late-frame' : 'unknown-id',
        settledRequestIds.has(requestId) ? 'request was already settled' : 'request id is unknown',
      )
    }
    let encoded: Buffer | undefined
    const frame: ProcessCancelFrame = {
      version: PROCESS_PROTOCOL_VERSION,
      kind: 'cancel',
      id: allocateControlId('cancel'),
      requestId,
      reason,
    }
    if (call.sent) encoded = encodeProcessFrame(frame, limits)
    pending.delete(requestId)
    settledRequestIds.add(requestId)
    call.reject(new ProcessRequestCancelledError(requestId))
    if (encoded !== undefined) writeFrame(frame, encoded)
  }

  const close = (reason = 'closed'): Promise<ProcessTerminalOutcome> => {
    if (typeof reason !== 'string') throw new ProcessConfigurationError('shutdown reason must be a string')
    if (terminalIntent === undefined && ready) {
      const frame: ProcessShutdownFrame = {
        version: PROCESS_PROTOCOL_VERSION,
        kind: 'shutdown',
        id: allocateControlId('shutdown'),
        reason,
      }
      const encoded = encodeProcessFrame(frame, limits)
      writeFrame(frame, encoded)
    }
    if (terminalIntent === undefined) beginTerminal({ kind: 'closed' })
    return doneDeferred.promise
  }

  return {
    pid: child.pid ?? -1,
    ready: readyDeferred.promise,
    done: doneDeferred.promise,
    request,
    cancel,
    close,
  }
}
