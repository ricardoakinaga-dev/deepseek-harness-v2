/** Page-side Host-downlink correlation, cancellation, and socket ownership. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HostDownlinkCapability, RpcId, type ServerResponse } from '../src/client/api.ts'
import { HostDownlinkRpcClient } from '../src/client/host-downlink-rpc.ts'

class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  readyState = FakeSocket.OPEN
  readonly sent: string[] = []
  failSend: unknown = undefined
  failCancel = false

  send(data: string): void {
    if (this.failSend !== undefined && (!this.failCancel || data.includes('host-downlink-cancel'))) {
      throw this.failSend
    }
    this.sent.push(data)
  }
}

const CAPABILITY = HostDownlinkCapability('A'.repeat(43))

function socket(): FakeSocket & WebSocket {
  return new FakeSocket() as FakeSocket & WebSocket
}

function response(id: string): ServerResponse {
  return {
    type: 'server-response',
    rpcId: RpcId(id),
    result: { ok: true, value: { accepted: true } },
  }
}

function requestId(fake: FakeSocket): string {
  const message = JSON.parse(fake.sent[0] ?? '{}') as { rpcId?: string }
  if (message.rpcId === undefined) throw new Error('fake socket did not receive an RPC request')
  return message.rpcId
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('HostDownlinkRpcClient', () => {
  it('fails closed without an open capability-bearing socket', async () => {
    const client = new HostDownlinkRpcClient()
    await expect(client.call('/api', 'goals/create', {})).rejects.toThrow('capability unavailable')

    const closed = socket()
    closed.readyState = FakeSocket.CLOSED
    client.attach(closed, CAPABILITY)
    await expect(client.call('/api', 'goals/create', {})).rejects.toThrow('capability unavailable')

    const aborted = new AbortController()
    aborted.abort()
    const open = socket()
    client.attach(open, CAPABILITY)
    await expect(client.call('/api', 'goals/create', {}, aborted.signal)).rejects.toThrow('was aborted')
    expect(open.sent).toEqual([])
  })

  it('replaces sockets, ignores stale responses, and detaches only the requested generation', async () => {
    const client = new HostDownlinkRpcClient()
    const first = socket()
    const firstAbort = new AbortController()
    client.attach(first, CAPABILITY)
    const firstPending = client.call('/api', 'goals/create', {}, firstAbort.signal)

    const second = socket()
    client.attach(second, HostDownlinkCapability('B'.repeat(43)))
    await expect(firstPending).rejects.toThrow('was replaced')

    // Re-attaching the same generation does not reject or replace anything.
    client.attach(second, HostDownlinkCapability('C'.repeat(43)))
    const secondPending = client.call('/api', 'goals/create', {})
    const secondId = requestId(second)

    // A stale generation cannot consume a pending response. An unknown id is
    // ignored by the same receive path.
    client.detach(first, new Error('stale generation'))
    client.receive(first, response(secondId))
    client.receive(second, response('unknown-rpc'))
    expect(secondPending).toBeInstanceOf(Promise)
    client.receive(second, response(secondId))
    await expect(secondPending).resolves.toMatchObject({ ok: true, value: { accepted: true } })

    client.detach(second, new Error('socket closed'))
    await expect(client.call('/api', 'goals/create', {})).rejects.toThrow('capability unavailable')
  })

  it('sends cancellation and rejects locally when the cancellation send also fails', async () => {
    const client = new HostDownlinkRpcClient()
    const socketWithCancel = socket()
    client.attach(socketWithCancel, CAPABILITY)
    const abort = new AbortController()
    const pending = client.call('/api', 'goals/create', {}, abort.signal)
    const id = requestId(socketWithCancel)
    abort.abort()
    await expect(pending).rejects.toThrow('was aborted')
    expect(JSON.parse(socketWithCancel.sent[1] ?? '{}')).toMatchObject({
      type: 'host-downlink-cancel', rpcId: id, capability: CAPABILITY,
    })

    const cancelFailure = socket()
    cancelFailure.failSend = new Error('cancel send failed')
    cancelFailure.failCancel = true
    client.attach(cancelFailure, CAPABILITY)
    const cancelAbort = new AbortController()
    const cancelPending = client.call('/api', 'goals/create', {}, cancelAbort.signal)
    cancelAbort.abort()
    await expect(cancelPending).rejects.toThrow('was aborted')
  })

  it('folds request send failures from both Error and non-Error throws', async () => {
    const client = new HostDownlinkRpcClient()
    const errorSocket = socket()
    errorSocket.failSend = new Error('request send failed')
    client.attach(errorSocket, CAPABILITY)
    await expect(client.call('/api', 'goals/create', {})).rejects.toThrow('request send failed')

    const valueSocket = socket()
    valueSocket.failSend = 'raw send failure'
    client.attach(valueSocket, CAPABILITY)
    await expect(client.call('/api', 'goals/create', {})).rejects.toThrow('raw send failure')
  })

  it('ignores a late abort callback after a response has already removed its pending call', async () => {
    const client = new HostDownlinkRpcClient()
    const fake = socket()
    client.attach(fake, CAPABILITY)
    const abort = new AbortController()
    const remove = vi.spyOn(abort.signal, 'removeEventListener').mockImplementation(() => undefined)
    const pending = client.call('/api', 'goals/create', {}, abort.signal)
    const id = requestId(fake)
    client.receive(fake, response(id))
    await expect(pending).resolves.toMatchObject({ ok: true })
    expect(remove).toHaveBeenCalled()
    abort.abort()
  })
})
