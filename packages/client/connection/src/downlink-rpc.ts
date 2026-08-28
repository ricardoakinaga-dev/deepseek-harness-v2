/** Wire messages for Remote calls bound to one Host WebSocket. */

import type {
  HostDownlinkCapability,
  RpcId,
  RpcResult,
  ServerResponse,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import { HostDownlinkCapability as capability, RpcId as rpcId } from '@deepseek-ai/dsh-host-apiproxy/api'
import { serverResponseSchema } from '@deepseek-ai/dsh-host-apiproxy/api/rpc.schema'

const CAPABILITY_PATTERN = /^[A-Za-z0-9_-]{43}$/
const CHANNEL_PATTERN = /^\/[A-Za-z0-9._~-]+$/
const ENDPOINT_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/

/** One Remote request sent upstream on the Host socket that issued its capability. */
export interface HostDownlinkRequest {
  readonly type: 'host-downlink-request'
  readonly rpcId: RpcId
  readonly capability: HostDownlinkCapability
  readonly channel: string
  readonly method: string
  readonly payload: unknown
}

/** Cancellation of one in-flight Host-downlink request. */
export interface HostDownlinkCancel {
  readonly type: 'host-downlink-cancel'
  readonly rpcId: RpcId
  readonly capability: HostDownlinkCapability
}

/** Client-to-Host messages accepted by the Host WebSocket. */
export type HostDownlinkClientMessage = HostDownlinkRequest | HostDownlinkCancel

/**
 * Build a request after the local target validator accepted its channel and method.
 * @param rpcIdValue - correlation id for this request.
 * @param capabilityValue - server-minted capability bound to the issuing socket.
 * @param channel - registered logical channel.
 * @param method - channel-relative endpoint.
 * @param payload - JSON-compatible endpoint payload.
 * @returns the wire request envelope.
 */
export function hostDownlinkRequest(
  rpcIdValue: RpcId,
  capabilityValue: HostDownlinkCapability,
  channel: string,
  method: string,
  payload: unknown,
): HostDownlinkRequest {
  return {
    type: 'host-downlink-request',
    rpcId: rpcIdValue,
    capability: capabilityValue,
    channel,
    method,
    payload,
  }
}

/**
 * Parse an exact Client message from JSON received on the Host socket.
 * @param value - decoded WebSocket payload.
 * @returns the validated request or cancellation, or `undefined` for an invalid payload.
 */
export function parseHostDownlinkClientMessage(value: unknown): HostDownlinkClientMessage | undefined {
  if (!isRecord(value) || Array.isArray(value)) return undefined
  if (value.type === 'host-downlink-cancel') {
    if (!hasExactKeys(value, ['type', 'rpcId', 'capability'])
      || typeof value.rpcId !== 'string'
      || typeof value.capability !== 'string'
      || !CAPABILITY_PATTERN.test(value.capability)) return undefined
    return {
      type: 'host-downlink-cancel',
      rpcId: rpcId(value.rpcId),
      capability: capability(value.capability),
    }
  }
  if (value.type !== 'host-downlink-request'
    || !hasExactKeys(value, ['type', 'rpcId', 'capability', 'channel', 'method', 'payload'])
    || typeof value.rpcId !== 'string'
    || typeof value.capability !== 'string'
    || !CAPABILITY_PATTERN.test(value.capability)
    || typeof value.channel !== 'string'
    || typeof value.method !== 'string'
    || !validTarget(value.channel, value.method)) return undefined
  return {
    type: 'host-downlink-request',
    rpcId: rpcId(value.rpcId),
    capability: capability(value.capability),
    channel: value.channel,
    method: value.method,
    payload: value.payload,
  }
}

/**
 * Parse one exact response to a Host-downlink request.
 * @param value - decoded response candidate.
 * @returns the validated response, or `undefined` for an invalid payload.
 */
export function parseHostDownlinkResponse(value: unknown): ServerResponse | undefined {
  const parsed = serverResponseSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/**
 * Convert a result into the ordinary response envelope used by Connection RPC.
 * @param rpcIdValue - correlation id being completed.
 * @param result - success or error result for the request.
 * @returns the wire response envelope.
 */
export function hostDownlinkResponse(rpcIdValue: RpcId, result: RpcResult<unknown>): ServerResponse {
  return { type: 'server-response', rpcId: rpcIdValue, result }
}

function validTarget(channel: string, method: string): boolean {
  const segments = method.split('/')
  return CHANNEL_PATTERN.test(channel)
    && segments.every(segment => segment !== '' && segment !== '.' && segment !== '..'
      && ENDPOINT_SEGMENT_PATTERN.test(segment))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Reflect.ownKeys(value)
  return keys.length === expected.length && expected.every(key => Object.hasOwn(value, key))
}
