/** Wire-level validation for the capability-bound Host-downlink messages. */

import { describe, expect, it } from 'vitest'
import {
  HostDownlinkCapability,
  RpcId,
  type RpcResult,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import {
  hostDownlinkRequest,
  hostDownlinkResponse,
  parseHostDownlinkClientMessage,
  parseHostDownlinkResponse,
} from '../src/downlink-rpc.ts'

const CAPABILITY = 'A'.repeat(43)
const capability = HostDownlinkCapability(CAPABILITY)
const rpcId = RpcId('rpc-1')

function request(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'host-downlink-request',
    rpcId: 'rpc-1',
    capability: CAPABILITY,
    channel: '/api',
    method: 'goals/create',
    payload: { args: {} },
    ...overrides,
  }
}

function cancel(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'host-downlink-cancel',
    rpcId: 'rpc-1',
    capability: CAPABILITY,
    ...overrides,
  }
}

describe('Host-downlink wire messages', () => {
  it('builds and parses valid requests and cancellations with exact fields', () => {
    const built = hostDownlinkRequest(rpcId, capability, '/api', 'goals/create', { args: {} })
    expect(parseHostDownlinkClientMessage(built)).toEqual(built)

    expect(parseHostDownlinkClientMessage(cancel())).toEqual({
      type: 'host-downlink-cancel',
      rpcId,
      capability,
    })
  })

  it('rejects non-records, arrays, malformed cancellations, and malformed requests', () => {
    for (const value of [undefined, null, 'request', 42, []]) {
      expect(parseHostDownlinkClientMessage(value)).toBeUndefined()
    }

    for (const value of [
      cancel({ extra: true }),
      cancel({ rpcId: 7 }),
      cancel({ capability: 7 }),
      cancel({ capability: 'short' }),
    ]) {
      expect(parseHostDownlinkClientMessage(value)).toBeUndefined()
    }

    for (const value of [
      request({ type: 'other' }),
      request({ extra: true }),
      request({ rpcId: 7 }),
      request({ capability: 7 }),
      request({ capability: 'short' }),
      request({ channel: '/api/extra' }),
      request({ method: 7 }),
      request({ channel: 'api' }),
      request({ method: 'goals//create' }),
      request({ method: 'goals/.' }),
      request({ method: 'goals/..' }),
      request({ method: 'goals/unsafe?' }),
    ]) {
      expect(parseHostDownlinkClientMessage(value)).toBeUndefined()
    }
  })

  it('parses exact response envelopes and rejects invalid response values', () => {
    const result: RpcResult<unknown> = { ok: true, value: { accepted: true } }
    const response = hostDownlinkResponse(rpcId, result)
    expect(response).toEqual({ type: 'server-response', rpcId, result })
    expect(parseHostDownlinkResponse(response)).toEqual(response)

    for (const value of [null, {}, { type: 'server-response', rpcId: 'rpc-1', result: {} }]) {
      expect(parseHostDownlinkResponse(value)).toBeUndefined()
    }
  })

  it('accepts the endpoint grammar at every segment boundary', () => {
    const valid = (channel: string, method: string): unknown =>
      parseHostDownlinkClientMessage(request({ channel, method }))

    expect(valid('/api._~', 'a/$-._')).toMatchObject({
      type: 'host-downlink-request', channel: '/api._~', method: 'a/$-._',
    })
    expect(valid('/api', 'goals/create')).toBeDefined()
  })
})
