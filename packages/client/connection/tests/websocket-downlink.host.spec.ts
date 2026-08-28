import { once } from 'node:events'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { PassThrough } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { Context } from '@deepseek-ai/cordis'
import type {
  ApiProxy, HostFrame, MuxFrame, RpcRequest, ServerRequest,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import { RpcId } from '@deepseek-ai/dsh-host-apiproxy/api'
import { HOST_EVENTS_PATH, MUX_EVENTS_PATH } from '../src/api-path.ts'
import { WebSocketDownlinks } from '../src/websocket-downlink.ts'
import { HostConnectionService } from '../src/rpc-host.ts'

type MuxSource = (signal: AbortSignal) => AsyncIterable<RpcRequest<MuxFrame>>
type HostSource = (signal: AbortSignal) => AsyncIterable<RpcRequest<HostFrame>>

const running: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(running.splice(0).map(close => close()))
})

function untilAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => { resolve() }, { once: true })
  })
}

async function * idle<F>(signal: AbortSignal): AsyncGenerator<RpcRequest<F>> {
  await untilAbort(signal)
}

function api(mux: MuxSource, host: HostSource): ApiProxy {
  return {
    events: {
      mux: (_request, signal) => mux(signal),
      host: (_request, signal) => host(signal),
    },
  } as ApiProxy
}

async function serve(downlinks: WebSocketDownlinks, authorizedHost = false): Promise<{
  origin: string
  close: () => Promise<void>
}> {
  const server = createServer()
  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url ?? '/', 'http://dsh.internal').pathname
    if (pathname === MUX_EVENTS_PATH) downlinks.handleMux(request, socket, head)
    else if (pathname === HOST_EVENTS_PATH) {
      if (authorizedHost) downlinks.handleAuthorizedHost(request, socket, head, 'loopback')
      else downlinks.handleHost(request, socket, head)
    }
    else socket.destroy()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    origin: `ws://127.0.0.1:${String(port)}`,
    close: async () => {
      await downlinks.close()
      await new Promise<void>(resolve => server.close(() => { resolve() }))
    },
  }
}

function read(socket: WebSocket): Promise<ServerRequest> {
  return once(socket, 'message').then(([data]) => JSON.parse(String(data)) as ServerRequest)
}

async function acceptedSocket(downlinks: WebSocketDownlinks): Promise<WebSocket> {
  const server = (downlinks as unknown as { server: { clients: Set<WebSocket> } }).server
  let accepted: WebSocket | undefined
  await vi.waitFor(() => {
    accepted = server.clients.values().next().value
    expect(accepted).toBeDefined()
  })
  return accepted as WebSocket
}

function arrayBuffer(value: string): ArrayBuffer {
  const bytes = Buffer.from(value)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

function hostRequest(rpcId: string, capability: string): Record<string, unknown> {
  return {
    type: 'host-downlink-request',
    rpcId,
    capability,
    channel: '/api',
    method: 'dynamicCordisRunner/other',
    payload: {},
  }
}

function messageQueue(socket: WebSocket): { next(): Promise<ServerRequest>; stop(): void } {
  const messages: ServerRequest[] = []
  const waiters: ((message: ServerRequest) => void)[] = []
  const listener = (data: unknown): void => {
    const message = JSON.parse(String(data)) as ServerRequest
    const resolve = waiters.shift()
    if (resolve === undefined) messages.push(message)
    else resolve(message)
  }
  socket.on('message', listener)
  return {
    next: () => {
      const message = messages.shift()
      if (message !== undefined) return Promise.resolve(message)
      return new Promise((resolve) => { waiters.push(resolve) })
    },
    stop: () => { socket.off('message', listener) },
  }
}

describe('WebSocket downlinks', () => {
  it('keeps production Host upgrades authority-bound and reserves the fixture path', async () => {
    const fixture = WebSocketDownlinks.trustedFixture(api(idle, idle))
    expect(() => {
      fixture.handleAuthorizedHost(
        {} as IncomingMessage,
        new PassThrough(),
        Buffer.alloc(0),
        'loopback',
      )
    }).toThrow('trusted fixture has no authorized Host uplink')

    const connection = new HostConnectionService(new Context(), [])
    const production = new WebSocketDownlinks(api(idle, idle), connection)
    expect(() => {
      production.handleHost(
        {} as IncomingMessage,
        new PassThrough(),
        Buffer.alloc(0),
      )
    }).toThrow('Host WebSocket authority is required')
    await fixture.close()
    await production.close()
  })

  it('pumps authorized Host frames and decodes Buffer arrays and ArrayBuffer uplinks', async () => {
    const ctx = new Context()
    const connection = new HostConnectionService(ctx, [])
    let calls = 0
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint === 'dynamicCordisRunner/other',
      async () => {
        calls += 1
        return { ok: true, value: { accepted: true } }
      },
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(
      idle,
      async function * (signal) {
        yield { rpcId: RpcId('host-frame'), payload: { type: 'host/remote-event', event: 'commands/change', args: [] } }
        await untilAbort(signal)
      },
    ), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)
    const page = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const messages = messageQueue(page)
    const ready = await messages.next()
    expect(ready.payload).toMatchObject({ type: 'host/downlink-ready' })
    const capability = (ready.payload as { capability: string }).capability
    const frame = await messages.next()
    expect(frame).toMatchObject({ rpcId: 'host-frame', payload: { type: 'host/remote-event' } })
    const accepted = await acceptedSocket(downlinks)
    const first = JSON.stringify(hostRequest('array-request', capability))
    accepted.emit('message', [Buffer.from(first)], false)
    expect(await messages.next()).toMatchObject({
      type: 'server-response', rpcId: 'array-request', result: { ok: true, value: { accepted: true } },
    })
    const second = JSON.stringify(hostRequest('array-buffer-request', capability))
    accepted.emit('message', arrayBuffer(second), false)
    expect(await messages.next()).toMatchObject({
      type: 'server-response', rpcId: 'array-buffer-request', result: { ok: true, value: { accepted: true } },
    })
    expect(calls).toBe(2)
    const closed = once(page, 'close')
    page.close()
    await closed
    messages.stop()
  })

  it('cancels an authorized Host request and rejects duplicate or foreign capability messages', async () => {
    const ctx = new Context()
    const connection = new HostConnectionService(ctx, [])
    let started = 0
    let firstStarted!: () => void
    let secondStarted!: () => void
    const first = new Promise<void>((resolve) => { firstStarted = resolve })
    const second = new Promise<void>((resolve) => { secondStarted = resolve })
    const signals: AbortSignal[] = []
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint === 'dynamicCordisRunner/other',
      async (_endpoint, _payload, signal) => {
        started += 1
        signals.push(signal)
        if (started === 1) firstStarted()
        else secondStarted()
        await untilAbort(signal)
        return { ok: true, value: { accepted: false } }
      },
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)
    const page = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const messages = messageQueue(page)
    const ready = await messages.next()
    const capability = (ready.payload as { capability: string }).capability

    page.send(JSON.stringify({
      type: 'host-downlink-cancel', rpcId: 'unknown', capability,
    }))
    const request = hostRequest('cancelled', capability)
    page.send(JSON.stringify(request))
    await first
    page.send(JSON.stringify({
      type: 'host-downlink-cancel', rpcId: 'cancelled', capability,
    }))
    await vi.waitFor(() => { expect(signals[0]?.aborted).toBe(true) })
    expect(await messages.next()).toMatchObject({
      type: 'server-response', rpcId: 'cancelled', result: { ok: true, value: { accepted: false } },
    })

    const duplicateRequest = hostRequest('duplicate', capability)
    page.send(JSON.stringify(duplicateRequest))
    await second
    const duplicateClosed = once(page, 'close')
    page.send(JSON.stringify(duplicateRequest))
    const [duplicateCode, duplicateReason] = await duplicateClosed as [number, Buffer]
    expect(duplicateCode).toBe(1008)
    expect(String(duplicateReason)).toBe('duplicate host rpc id')
    await vi.waitFor(() => { expect(signals[1]?.aborted).toBe(true) })

    const foreign = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const foreignReady = await read(foreign)
    const foreignClosed = once(foreign, 'close')
    foreign.send(JSON.stringify({
      type: 'host-downlink-cancel',
      rpcId: 'foreign-cancel',
      capability: (foreignReady.payload as { capability: string }).capability.replace(/.$/, 'Z'),
    }))
    const [foreignCode, foreignReason] = await foreignClosed as [number, Buffer]
    expect(foreignCode).toBe(1008)
    expect(String(foreignReason)).toBe('invalid host capability')
    messages.stop()
  })

  it('closes authorized Host sockets for malformed JSON and binary uplinks', async () => {
    const connection = new HostConnectionService(new Context(), [])
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)

    const malformed = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    await read(malformed)
    const malformedClosed = once(malformed, 'close')
    malformed.send('{')
    const [malformedCode, malformedReason] = await malformedClosed as [number, Buffer]
    expect(malformedCode).toBe(1008)
    expect(String(malformedReason)).toBe('invalid host uplink')

    const binary = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    await read(binary)
    const binaryClosed = once(binary, 'close')
    binary.send(Buffer.from('{}'))
    const [binaryCode, binaryReason] = await binaryClosed as [number, Buffer]
    expect(binaryCode).toBe(1008)
    expect(String(binaryReason)).toBe('invalid host uplink')
  })

  it('sends an authorized stream failure before closing, but suppresses it after abort', async () => {
    const failing = new WebSocketDownlinks(api(
      idle,
      async function * () {
        throw new Error('authorized host source failed')
      },
    ), new HostConnectionService(new Context(), []))
    const failingHost = await serve(failing, true)
    running.push(failingHost.close)
    const failingPage = new WebSocket(`${failingHost.origin}${HOST_EVENTS_PATH}`)
    const failingMessages = messageQueue(failingPage)
    expect((await failingMessages.next()).payload).toMatchObject({ type: 'host/downlink-ready' })
    const failureClosed = once(failingPage, 'close')
    expect(await failingMessages.next()).toMatchObject({
      payload: { type: 'stream/error', error: { message: 'Error: authorized host source failed' } },
    })
    await failureClosed
    failingMessages.stop()

    let sourceStarted!: () => void
    const started = new Promise<void>((resolve) => { sourceStarted = resolve })
    const aborted = new WebSocketDownlinks(api(
      idle,
      async function * (signal) {
        sourceStarted()
        await untilAbort(signal)
        throw new Error('source failed after abort')
      },
    ), new HostConnectionService(new Context(), []))
    const abortedHost = await serve(aborted, true)
    running.push(abortedHost.close)
    const abortedPage = new WebSocket(`${abortedHost.origin}${HOST_EVENTS_PATH}`)
    expect((await read(abortedPage)).payload).toMatchObject({ type: 'host/downlink-ready' })
    await started
    const abortedClosed = once(abortedPage, 'close')
    abortedPage.close()
    await abortedClosed
  })

  it('aborts authorized requests on socket errors and skips response delivery after close', async () => {
    const ctx = new Context()
    const connection = new HostConnectionService(ctx, [])
    let requestStarted!: () => void
    const started = new Promise<void>((resolve) => { requestStarted = resolve })
    let requestSignal: AbortSignal | undefined
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint === 'dynamicCordisRunner/other',
      async (_endpoint, _payload, signal) => {
        requestSignal = signal
        requestStarted()
        await untilAbort(signal)
        return { ok: true, value: { accepted: true } }
      },
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)
    const page = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const ready = await read(page)
    const capability = (ready.payload as { capability: string }).capability
    page.send(JSON.stringify(hostRequest('error-request', capability)))
    await started
    const accepted = await acceptedSocket(downlinks)
    const closed = once(page, 'close')
    accepted.emit('error', new Error('authorized transport failed'))
    await closed
    expect(requestSignal?.aborted).toBe(true)
  })

  it('closes the authorized socket when a response send fails', async () => {
    const connection = new HostConnectionService(new Context(), [])
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint === 'dynamicCordisRunner/other',
      async () => ({ ok: true, value: { accepted: true } }),
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)
    const page = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const ready = await read(page)
    const capability = (ready.payload as { capability: string }).capability
    const accepted = await acceptedSocket(downlinks)
    const send = vi.spyOn(accepted, 'send').mockImplementation((
      (_data: unknown, optionsOrCallback?: unknown, callback?: (error?: Error) => void) => {
        const done = typeof optionsOrCallback === 'function'
          ? optionsOrCallback as (error?: Error) => void
          : callback
        done?.(new Error('response send failed'))
      }
    ) as WebSocket['send'])
    const closed = once(page, 'close')
    page.send(JSON.stringify(hostRequest('response-failure', capability)))
    const [code, reason] = await closed as [number, Buffer]
    expect(code).toBe(1011)
    expect(String(reason)).toBe('host rpc failed')
    send.mockRestore()
  })

  it('contains a response send failure when the socket closes during delivery', async () => {
    const connection = new HostConnectionService(new Context(), [])
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint === 'dynamicCordisRunner/other',
      async () => ({ ok: true, value: { accepted: true } }),
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)
    const page = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const ready = await read(page)
    const capability = (ready.payload as { capability: string }).capability
    const accepted = await acceptedSocket(downlinks)
    const send = vi.spyOn(accepted, 'send').mockImplementation((
      (_data: unknown, optionsOrCallback?: unknown, callback?: (error?: Error) => void) => {
        accepted.close()
        const done = typeof optionsOrCallback === 'function'
          ? optionsOrCallback as (error?: Error) => void
          : callback
        done?.(new Error('socket closed during response'))
      }
    ) as WebSocket['send'])
    const closed = once(page, 'close')
    page.send(JSON.stringify(hostRequest('response-race', capability)))
    await closed
    expect(send).toHaveBeenCalled()
    send.mockRestore()
  })

  it('binds protected Remote calls to the issuing Host socket', async () => {
    const ctx = new Context()
    const connection = new HostConnectionService(ctx, [])
    let handled = 0
    connection.rpc.intercept(
      '/api',
      endpoint => endpoint.startsWith('dynamicCordisRunner/'),
      async (endpoint) => {
        handled += 1
        if (endpoint === 'dynamicCordisRunner/runHostHalf') {
          return await Promise.resolve({
            ok: true,
            value: {
              ok: true,
              pluginId: 'plugin-1',
              packageId: 'package-1',
              pluginRunId: 'run-1',
              waitingFor: [],
              startedHere: true,
            },
          })
        }
        return await Promise.resolve({ ok: true, value: { accepted: true } })
      },
      { authority: 'trusted-host' },
    )
    const downlinks = new WebSocketDownlinks(api(idle, idle), connection)
    const host = await serve(downlinks, true)
    running.push(host.close)

    const pageA = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const pageB = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const [readyA, readyB] = await Promise.all([read(pageA), read(pageB)])
    expect(readyA.payload).toMatchObject({ type: 'host/downlink-ready' })
    expect(readyB.payload).toMatchObject({ type: 'host/downlink-ready' })
    const capabilityA = (readyA.payload as { capability: string }).capability
    const capabilityB = (readyB.payload as { capability: string }).capability
    expect(capabilityA).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(capabilityB).not.toBe(capabilityA)

    pageA.send(JSON.stringify({
      type: 'host-downlink-request',
      rpcId: 'page-a',
      capability: capabilityA,
      channel: '/api',
      method: 'dynamicCordisRunner/runHostHalf',
      payload: {
        args: {
          agentId: 'agent-1',
          pluginId: 'plugin-1',
          packageId: 'package-1',
          mode: 'run',
          requestId: 'approval-1',
          approveFutureVersions: false,
        },
      },
    }))
    expect(await read(pageA)).toMatchObject({
      type: 'server-response',
      rpcId: 'page-a',
      result: { ok: true, value: { ok: true, pluginRunId: 'run-1' } },
    })
    expect(handled).toBe(1)

    pageB.send(JSON.stringify({
      type: 'host-downlink-request',
      rpcId: 'page-b-stolen-capability',
      capability: capabilityA,
      channel: '/api',
      method: 'dynamicCordisRunner/resolveRequestRun',
      payload: { args: { requestId: 'approval-1', resolution: { ok: false, reason: 'rejected' } } },
    }))
    expect(await read(pageB)).toMatchObject({
      type: 'server-response',
      rpcId: 'page-b-stolen-capability',
      result: { ok: false, error: { code: 'bad-request' } },
    })
    expect(handled).toBe(1)

    pageB.send(JSON.stringify({
      type: 'host-downlink-request',
      rpcId: 'page-b-run',
      capability: capabilityB,
      channel: '/api',
      method: 'dynamicCordisRunner/runHostHalf',
      payload: {
        args: {
          agentId: 'agent-1',
          pluginId: 'plugin-1',
          packageId: 'package-1',
          mode: 'run',
          requestId: 'approval-1',
          approveFutureVersions: false,
        },
      },
    }))
    expect(await read(pageB)).toMatchObject({
      type: 'server-response',
      rpcId: 'page-b-run',
      result: { ok: false, error: { code: 'bad-request' } },
    })
    expect(handled).toBe(1)

    pageB.send(JSON.stringify({
      type: 'host-downlink-request',
      rpcId: 'page-b-resolve',
      capability: capabilityB,
      channel: '/api',
      method: 'dynamicCordisRunner/resolveRequestRun',
      payload: { args: { requestId: 'approval-1', resolution: { ok: false, reason: 'rejected' } } },
    }))
    expect(await read(pageB)).toMatchObject({
      type: 'server-response',
      rpcId: 'page-b-resolve',
      result: { ok: false, error: { code: 'bad-request' } },
    })
    expect(handled).toBe(1)

    pageA.send(JSON.stringify({
      type: 'host-downlink-request',
      rpcId: 'page-a-resolve',
      capability: capabilityA,
      channel: '/api',
      method: 'dynamicCordisRunner/resolveRequestRun',
      payload: { args: { requestId: 'approval-1', resolution: { ok: true, pluginRunId: 'run-1' } } },
    }))
    expect(await read(pageA)).toMatchObject({
      type: 'server-response',
      rpcId: 'page-a-resolve',
      result: { ok: true, value: { accepted: true } },
    })
    expect(handled).toBe(2)

    const rejected = once(pageB, 'close')
    pageB.send(JSON.stringify({
      type: 'client-request',
      rpcId: 'request-id-only',
      method: 'dynamicCordisRunner/resolveRequestRun',
      payload: { args: { requestId: 'approval-1' } },
    }))
    const [code, reason] = await rejected as [number, Buffer]
    expect(code).toBe(1008)
    expect(String(reason)).toBe('invalid host uplink')
    expect(handled).toBe(2)

    const http = connection.createSharedFetchHandler('/api', {
      fetch: () => Promise.resolve(new Response('fallback', { status: 418 })),
    })
    const response = await http.fetch(new Request(
      'http://dsh.internal/api/dynamicCordisRunner/resolveRequestRun',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request',
          rpcId: 'request-id-http',
          method: 'dynamicCordisRunner/resolveRequestRun',
          payload: { args: { requestId: 'approval-1' } },
        }),
      },
    ))
    expect(response.status).toBe(403)
    expect(handled).toBe(2)
    pageA.close()
  })

  it('carries mux and host over independent downstream sockets and cancels each source on close', async () => {
    let muxAborted = false
    let hostAborted = false
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * (signal) {
        try {
          yield {
            rpcId: RpcId('mux-1'),
            payload: { type: 'session/subscribed', sessionId: 'session-1' as never, lastSeq: 4 },
          }
          await untilAbort(signal)
        } finally {
          muxAborted = true
        }
      },
      async function * (signal) {
        try {
          yield { rpcId: RpcId('host-1'), payload: { type: 'host/remote-event', event: 'commands/change', args: [] } }
          await untilAbort(signal)
        } finally {
          hostAborted = true
        }
      },
    ))
    const host = await serve(downlinks)
    running.push(host.close)

    const mux = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    const hostSocket = new WebSocket(`${host.origin}${HOST_EVENTS_PATH}`)
    const muxFrame = read(mux)
    const hostFrame = read(hostSocket)
    expect(await muxFrame).toEqual({
      type: 'server-request',
      rpcId: 'mux-1',
      method: 'session/subscribed',
      payload: { type: 'session/subscribed', sessionId: 'session-1', lastSeq: 4 },
    })
    expect(await hostFrame).toEqual({
      type: 'server-request',
      rpcId: 'host-1',
      method: 'host/remote-event',
      payload: { type: 'host/remote-event', event: 'commands/change', args: [] },
    })

    const muxClosed = once(mux, 'close')
    const hostClosed = once(hostSocket, 'close')
    mux.close()
    hostSocket.close()
    await Promise.all([muxClosed, hostClosed])
    await vi.waitFor(() => {
      expect(muxAborted).toBe(true)
      expect(hostAborted).toBe(true)
    })
  })

  it('keeps mux and trusted fixture Host sockets downlink-only', async () => {
    let aborted = false
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * (signal) {
        try {
          await untilAbort(signal)
        } finally {
          aborted = true
        }
      },
      idle,
    ))
    const host = await serve(downlinks)
    running.push(host.close)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    await once(socket, 'open')
    const closed = once(socket, 'close')
    socket.send('upstream payload')
    const [code, reason] = await closed as [number, Buffer]
    expect(code).toBe(1008)
    expect(String(reason)).toBe('downlink only')
    await vi.waitFor(() => { expect(aborted).toBe(true) })
  })

  it('sends stream/error before closing when a source fails', async () => {
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * () {
        throw new Error('mux source failed')
      },
      idle,
    ))
    const host = await serve(downlinks)
    running.push(host.close)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    const failure = read(socket)
    const closed = once(socket, 'close')
    expect((await failure).payload).toEqual({
      type: 'stream/error',
      error: { code: 'internal', message: 'Error: mux source failed', details: {} },
    })
    await closed
  })

  it('aborts the source when an accepted socket reports a transport error', async () => {
    let aborted = false
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * (signal) {
        try {
          await untilAbort(signal)
        } finally {
          aborted = true
        }
      },
      idle,
    ))
    const host = await serve(downlinks)
    running.push(host.close)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    await once(socket, 'open')
    const accepted = await acceptedSocket(downlinks)
    const closed = once(socket, 'close')
    accepted.emit('error', new Error('transport failed'))
    await closed
    expect(aborted).toBe(true)
  })

  it('drops a source frame that races after the client has closed', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let finish!: () => void
    const finished = new Promise<void>((resolve) => { finish = resolve })
    let sourceSignal: AbortSignal | undefined
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * (signal) {
        sourceSignal = signal
        try {
          await gate
          yield {
            rpcId: RpcId('late'),
            payload: { type: 'session/subscribed', sessionId: 'session-late' as never, lastSeq: 0 },
          }
        } finally {
          finish()
        }
      },
      idle,
    ))
    const host = await serve(downlinks)
    running.push(host.close)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    await once(socket, 'open')
    const closed = once(socket, 'close')
    socket.close()
    await closed
    await vi.waitFor(() => { expect(sourceSignal?.aborted).toBe(true) })
    release()
    await finished
  })

  it('contains socket send callback failures and closes the downlink', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * () {
        await gate
        yield {
          rpcId: RpcId('send-failure'),
          payload: { type: 'session/subscribed', sessionId: 'session-send' as never, lastSeq: 0 },
        }
      },
      idle,
    ))
    const host = await serve(downlinks)
    running.push(host.close)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    await once(socket, 'open')
    const accepted = await acceptedSocket(downlinks)
    const send = vi.spyOn(accepted, 'send').mockImplementation(((
      _data: unknown,
      optionsOrCallback?: unknown,
      callback?: (error?: Error) => void,
    ) => {
      const done = typeof optionsOrCallback === 'function'
        ? optionsOrCallback as (error?: Error) => void
        : callback
      done?.(new Error('socket send failed'))
    }) as WebSocket['send'])
    const closed = once(socket, 'close')
    release()
    await closed
    expect(send).toHaveBeenCalledTimes(2)
    send.mockRestore()
  })

  it('rejects when its acceptor has already closed', async () => {
    const downlinks = WebSocketDownlinks.trustedFixture(api(idle, idle))
    await downlinks.close()
    await expect(downlinks.close()).rejects.toThrow('The server is not running')
  })

  it('waits for source cleanup before teardown resolves', async () => {
    let cleanupStarted!: () => void
    const started = new Promise<void>((resolve) => { cleanupStarted = resolve })
    let releaseCleanup!: () => void
    const cleanupGate = new Promise<void>((resolve) => { releaseCleanup = resolve })
    let cleaned = false
    const downlinks = WebSocketDownlinks.trustedFixture(api(
      async function * (signal) {
        try {
          await untilAbort(signal)
        } finally {
          cleanupStarted()
          await cleanupGate
          cleaned = true
        }
      },
      idle,
    ))
    const host = await serve(downlinks)
    const socket = new WebSocket(`${host.origin}${MUX_EVENTS_PATH}`)
    await once(socket, 'open')
    let closed = false
    const closing = host.close().then(() => { closed = true })
    try {
      await started
      expect(closed).toBe(false)
      releaseCleanup()
      await closing
      expect(cleaned).toBe(true)
    } finally {
      releaseCleanup()
      await closing
    }
  })
})
