/**
 * Version-one newline-delimited JSON protocol for a supervised child process.
 * Frames carry explicit ids, contain only lossless JSON values, and are
 * checked against byte limits before a caller can observe them.
 * @module @deepseek-ai/dsh-cordis-host-runner/process/protocol
 */

import { Buffer } from 'node:buffer'
import { TextDecoder } from 'node:util'
import { ProcessProtocolError } from './errors.ts'

/** Current process protocol version. */
export const PROCESS_PROTOCOL_VERSION = 1 as const

/** A JSON primitive accepted by the process protocol. */
export type JsonPrimitive = null | boolean | number | string

/** A JSON object with no executable or host-owned references. */
export type JsonObject = { readonly [key: string]: JsonValue }

/** A lossless JSON value accepted in request and response payloads. */
export type JsonValue = JsonPrimitive | readonly JsonValue[] | JsonObject

/** Protocol violation codes. */
export type ProcessProtocolErrorCode =
  | 'malformed-frame'
  | 'invalid-utf8'
  | 'frame-too-large'
  | 'message-too-large'
  | 'unknown-version'
  | 'unknown-kind'
  | 'unexpected-frame'
  | 'unknown-id'
  | 'duplicate-id'
  | 'late-frame'

/** Maximum byte limits enforced by the frame encoder and decoder. */
export interface ProcessProtocolLimits {
  /** Maximum UTF-8 bytes for one JSON line, including its newline. */
  readonly maxFrameBytes: number
  /** Maximum UTF-8 bytes for a request payload, response result, or wire error. */
  readonly maxMessageBytes: number
}

/** Parent-to-child handshake frame. */
export interface ProcessHelloFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'hello'
  readonly id: string
  readonly maxMessageBytes: number
}

/** Child-to-parent handshake acknowledgement. */
export interface ProcessHelloAckFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'hello-ack'
  readonly id: string
  readonly requestId: string
}

/** Parent-to-child request frame. */
export interface ProcessRequestFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'request'
  readonly id: string
  readonly method: string
  readonly payload: JsonValue
}

/** Successful child response frame. */
export interface ProcessSuccessResponseFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'response'
  readonly id: string
  readonly requestId: string
  readonly ok: true
  readonly result: JsonValue
}

/** Failed child response frame. */
export interface ProcessFailureResponseFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'response'
  readonly id: string
  readonly requestId: string
  readonly ok: false
  readonly error: ProcessWireError
}

/** A child-owned error carried in a failed response. */
export interface ProcessWireError {
  readonly code: string
  readonly message: string
}

/** Parent-to-child request cancellation frame. */
export interface ProcessCancelFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'cancel'
  readonly id: string
  readonly requestId: string
  readonly reason: string
}

/** Parent-to-child graceful close frame. */
export interface ProcessShutdownFrame {
  readonly version: typeof PROCESS_PROTOCOL_VERSION
  readonly kind: 'shutdown'
  readonly id: string
  readonly reason: string
}

/** Every frame in protocol version one. */
export type ProcessFrame =
  | ProcessHelloFrame
  | ProcessHelloAckFrame
  | ProcessRequestFrame
  | ProcessSuccessResponseFrame
  | ProcessFailureResponseFrame
  | ProcessCancelFrame
  | ProcessShutdownFrame

const textDecoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Assert that a value is lossless JSON data. Plain objects and dense arrays
 * are required so accessors, class instances, cycles, and hidden references
 * cannot cross the process API.
 * @param value - value to inspect.
 * @param path - path used in the local validation error.
 * @returns nothing; throws when the value is not JSON data.
 */
export function assertJsonValue(value: unknown, path = 'value'): asserts value is JsonValue {
  const ancestors = new Set<object>()
  const stack: Array<{ value: unknown; path: string }> = [{ value, path }]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) continue
    const item = current.value
    if (item === null || typeof item === 'string' || typeof item === 'boolean') continue
    if (typeof item === 'number') {
      if (!Number.isFinite(item) || Object.is(item, -0)) throw malformedJson(current.path)
      continue
    }
    if (typeof item !== 'object' || ancestors.has(item)) throw malformedJson(current.path)
    ancestors.add(item)
    if (Array.isArray(item)) {
      if (Object.getPrototypeOf(item) !== Array.prototype || Reflect.ownKeys(item).length !== item.length + 1) {
        throw malformedJson(current.path)
      }
      for (let index = item.length - 1; index >= 0; index--) {
        const descriptor = Object.getOwnPropertyDescriptor(item, String(index))
        if (descriptor === undefined || !('value' in descriptor)) throw malformedJson(`${current.path}[${index}]`)
        stack.push({ value: descriptor.value, path: `${current.path}[${index}]` })
      }
      continue
    }
    const prototype = Reflect.getPrototypeOf(item)
    if (prototype !== Object.prototype && prototype !== null) throw malformedJson(current.path)
    for (const key of Reflect.ownKeys(item)) {
      if (typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(item, key)) {
        throw malformedJson(current.path + '.' + String(key))
      }
      const descriptor = Object.getOwnPropertyDescriptor(item, key)
      if (descriptor === undefined || !('value' in descriptor)) throw malformedJson(current.path + '.' + key)
      stack.push({ value: descriptor.value, path: current.path + '.' + key })
    }
    // Retaining visited nodes also rejects shared references, so only a JSON
    // tree crosses the API rather than an aliasing object graph.
  }
}

function malformedJson(path: string): ProcessProtocolError {
  return new ProcessProtocolError('malformed-frame', 'value at ' + path + ' is not lossless JSON data')
}

function assertLimits(limits: ProcessProtocolLimits): void {
  if (!Number.isSafeInteger(limits.maxFrameBytes) || limits.maxFrameBytes <= 0) {
    throw new ProcessProtocolError('malformed-frame', 'maxFrameBytes must be a positive safe integer')
  }
  if (!Number.isSafeInteger(limits.maxMessageBytes) || limits.maxMessageBytes <= 0) {
    throw new ProcessProtocolError('malformed-frame', 'maxMessageBytes must be a positive safe integer')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.some(key => typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(value, key))) {
    return false
  }
  const actual = ownKeys as string[]
  actual.sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function requiredString(value: Record<string, unknown>, key: string): string | undefined {
  const result = value[key]
  return typeof result === 'string' && result.length > 0 ? result : undefined
}

function requireVersion(value: Record<string, unknown>): void {
  if (typeof value.version === 'number' && value.version !== PROCESS_PROTOCOL_VERSION) {
    throw new ProcessProtocolError('unknown-version', 'child used an unsupported process protocol version')
  }
  if (value.version !== PROCESS_PROTOCOL_VERSION) {
    throw new ProcessProtocolError('malformed-frame', 'frame version must be the numeric process protocol version')
  }
}

function requireMessageSize(value: JsonValue, limits: ProcessProtocolLimits, frameId: string): void {
  const encoded = JSON.stringify(value)
  if (Buffer.byteLength(encoded, 'utf8') > limits.maxMessageBytes) {
    throw new ProcessProtocolError('message-too-large', 'frame message exceeds the configured byte limit', frameId)
  }
}

function parseRecord(value: unknown, limits: ProcessProtocolLimits): ProcessFrame {
  if (!isRecord(value)) throw new ProcessProtocolError('malformed-frame', 'frame must be a JSON object')
  requireVersion(value)
  if (typeof value.kind !== 'string') throw new ProcessProtocolError('malformed-frame', 'frame kind must be a string')
  const kind = value.kind
  const id = requiredString(value, 'id')
  if (id === undefined) throw new ProcessProtocolError('malformed-frame', 'frame id must be a non-empty string')

  if (kind === 'hello') {
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'maxMessageBytes'])) {
      throw new ProcessProtocolError('malformed-frame', 'hello frame fields are invalid', id)
    }
    const maxMessageBytes = value.maxMessageBytes
    if (typeof maxMessageBytes !== 'number' || !Number.isSafeInteger(maxMessageBytes) || maxMessageBytes <= 0) {
      throw new ProcessProtocolError('malformed-frame', 'hello maxMessageBytes must be a positive safe integer', id)
    }
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, maxMessageBytes }
  }
  if (kind === 'hello-ack') {
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'requestId'])) {
      throw new ProcessProtocolError('malformed-frame', 'hello acknowledgement fields are invalid', id)
    }
    const requestId = requiredString(value, 'requestId')
    if (requestId === undefined) throw new ProcessProtocolError('malformed-frame', 'hello acknowledgement requestId is invalid', id)
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, requestId }
  }
  if (kind === 'request') {
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'method', 'payload'])) {
      throw new ProcessProtocolError('malformed-frame', 'request frame fields are invalid', id)
    }
    const method = requiredString(value, 'method')
    if (method === undefined) throw new ProcessProtocolError('malformed-frame', 'request method is invalid', id)
    assertJsonValue(value.payload, 'request.payload')
    requireMessageSize(value.payload, limits, id)
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, method, payload: value.payload }
  }
  if (kind === 'response') {
    if (typeof value.requestId !== 'string' || value.requestId.length === 0 || typeof value.ok !== 'boolean') {
      throw new ProcessProtocolError('malformed-frame', 'response correlation fields are invalid', id)
    }
    if (value.ok) {
      if (!hasExactKeys(value, ['version', 'kind', 'id', 'requestId', 'ok', 'result'])) {
        throw new ProcessProtocolError('malformed-frame', 'successful response fields are invalid', id)
      }
      assertJsonValue(value.result, 'response.result')
      requireMessageSize(value.result, limits, id)
      return { version: PROCESS_PROTOCOL_VERSION, kind, id, requestId: value.requestId, ok: true, result: value.result }
    }
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'requestId', 'ok', 'error']) || !isRecord(value.error)) {
      throw new ProcessProtocolError('malformed-frame', 'failed response fields are invalid', id)
    }
    if (!hasExactKeys(value.error, ['code', 'message'])) {
      throw new ProcessProtocolError('malformed-frame', 'response error fields are invalid', id)
    }
    const code = requiredString(value.error, 'code')
    const message = requiredString(value.error, 'message')
    if (code === undefined || message === undefined) {
      throw new ProcessProtocolError('malformed-frame', 'response error strings are invalid', id)
    }
    const error = { code, message }
    requireMessageSize(error, limits, id)
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, requestId: value.requestId, ok: false, error }
  }
  if (kind === 'cancel') {
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'requestId', 'reason'])) {
      throw new ProcessProtocolError('malformed-frame', 'cancel frame fields are invalid', id)
    }
    const requestId = requiredString(value, 'requestId')
    if (requestId === undefined || typeof value.reason !== 'string') {
      throw new ProcessProtocolError('malformed-frame', 'cancel frame values are invalid', id)
    }
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, requestId, reason: value.reason }
  }
  if (kind === 'shutdown') {
    if (!hasExactKeys(value, ['version', 'kind', 'id', 'reason']) || typeof value.reason !== 'string') {
      throw new ProcessProtocolError('malformed-frame', 'shutdown frame fields are invalid', id)
    }
    return { version: PROCESS_PROTOCOL_VERSION, kind, id, reason: value.reason }
  }
  throw new ProcessProtocolError('unknown-kind', 'frame kind is not supported by process protocol version one', id)
}

/**
 * Parse one JSON frame body without its newline delimiter.
 * @param input - UTF-8 frame body as text or bytes.
 * @param limits - frame and payload limits.
 * @returns the validated protocol frame.
 */
export function parseProcessFrame(input: string | Uint8Array, limits: ProcessProtocolLimits): ProcessFrame {
  assertLimits(limits)
  let text: string
  let byteLength: number
  if (typeof input === 'string') {
    text = input
    byteLength = Buffer.byteLength(input, 'utf8')
  } else {
    byteLength = input.byteLength
    try {
      text = textDecoder.decode(input)
    } catch {
      throw new ProcessProtocolError('invalid-utf8', 'frame is not valid UTF-8')
    }
  }
  if (byteLength + 1 > limits.maxFrameBytes) {
    throw new ProcessProtocolError('frame-too-large', 'frame exceeds the configured byte limit')
  }
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    throw new ProcessProtocolError('malformed-frame', 'frame is not valid JSON')
  }
  return parseRecord(value, limits)
}

/**
 * Encode a validated protocol frame as one newline-delimited UTF-8 record.
 * @param frame - frame to encode.
 * @param limits - frame and payload limits.
 * @returns bytes ready for a child stdin or stdout stream.
 */
export function encodeProcessFrame(frame: ProcessFrame, limits: ProcessProtocolLimits): Buffer {
  assertLimits(limits)
  assertJsonValue(frame, 'frame')
  const parsed = parseRecord(frame, limits)
  const text = JSON.stringify(parsed)
  const bytes = Buffer.from(text + '\n', 'utf8')
  if (bytes.byteLength > limits.maxFrameBytes) {
    throw new ProcessProtocolError('frame-too-large', 'frame exceeds the configured byte limit', parsed.id)
  }
  return bytes
}

/**
 * Incremental newline-delimited frame decoder. It rejects a partial or
 * oversized record before retaining more than one frame's unfinished bytes.
 */
export class ProcessFrameDecoder {
  private buffer = Buffer.alloc(0)

  /**
   * @param limits - frame and payload limits.
   */
  constructor(private readonly limits: ProcessProtocolLimits) {
    assertLimits(limits)
  }

  /**
   * Add one stream chunk and return every complete frame in it.
   * @param chunk - raw child stdout bytes.
   * @returns validated frames in delivery order.
   */
  push(chunk: Uint8Array): ProcessFrame[] {
    if (chunk.byteLength > 0) this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)])
    const frames: ProcessFrame[] = []
    let newline = this.buffer.indexOf(0x0a)
    while (newline >= 0) {
      let body = this.buffer.subarray(0, newline)
      this.buffer = this.buffer.subarray(newline + 1)
      if (body.byteLength > 0 && body[body.byteLength - 1] === 0x0d) body = body.subarray(0, body.byteLength - 1)
      frames.push(parseProcessFrame(body, this.limits))
      newline = this.buffer.indexOf(0x0a)
    }
    if (this.buffer.byteLength >= this.limits.maxFrameBytes) {
      throw new ProcessProtocolError('frame-too-large', 'unfinished frame exceeds the configured byte limit')
    }
    return frames
  }

  /**
   * Reject a stream that ended without a newline-terminated frame.
   * @returns nothing when no partial frame remains.
   */
  finish(): void {
    if (this.buffer.byteLength !== 0) {
      throw new ProcessProtocolError('malformed-frame', 'protocol stream ended with a partial frame')
    }
  }
}
