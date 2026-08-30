/** Browser API carrier: HTTP upstream plus one WebSocket per downstream event stream. */

import type { ApiProxy, ClientRequest, HostFrame, MuxFrame, RpcRequest, RpcResult, ServerRequest } from './api.ts'
import { AbstractApiClient } from './api.ts'
import { hostFrameSchema, muxFrameSchema } from '@deepseek-ai/dsh-host-apiproxy/api/events.schema'
import { serverRequestSchema } from '@deepseek-ai/dsh-host-apiproxy/api/rpc.schema'
import { HOST_EVENTS_PATH, MUX_EVENTS_PATH } from '../api-path.ts'
import { parseHostDownlinkResponse } from '../downlink-rpc.ts'
import { HostDownlinkRpcClient } from './host-downlink-rpc.ts'

type SocketItem<F> = { kind: 'frame'; envelope: RpcRequest<F> } | { kind: 'end' }
type Parser<F> = { parse(value: unknown): F }

/** Browser carrier: ordinary uplink uses fetch; protected Remote calls share the Host WebSocket. */
export class WebApiClient extends AbstractApiClient {
  /** @param hostDownlink - page-local RPC channel sharing this client's Host socket. */
  constructor(private readonly hostDownlink: HostDownlinkRpcClient) {
    super()
  }

  protected doFetch(input: URL, init?: RequestInit): Promise<Response> {
    return globalThis.fetch(input, init)
  }

  /** Carry authorization mutations over the socket-bound channel, never HTTP or envelope taps. */
  protected override callProtected(
    message: ClientRequest,
    signal: AbortSignal | undefined,
  ): Promise<RpcResult<unknown> | undefined> {
    if (message.method !== 'authorization.list'
      && message.method !== 'authorization.start'
      && message.method !== 'authorization.respond'
      && message.method !== 'authorization.cancel') return Promise.resolve(undefined)
    return this.hostDownlink.call('/api', message.method, message.payload, signal)
  }

  protected override openMux(
    _payload: Parameters<ApiProxy['events']['mux']>[0]['payload'],
    signal: AbortSignal,
    onOpen?: () => void,
  ): AsyncIterable<RpcRequest<MuxFrame>> {
    return this.readWebSocket(MUX_EVENTS_PATH, signal, muxFrameSchema, onOpen)
  }

  protected override openHost(
    _payload: Parameters<ApiProxy['events']['host']>[0]['payload'],
    signal: AbortSignal,
    onOpen?: () => void,
  ): AsyncIterable<RpcRequest<HostFrame>> {
    return this.readHostWebSocket(signal, onOpen)
  }

  private async *readHostWebSocket(
    signal: AbortSignal,
    onOpen?: () => void,
  ): AsyncGenerator<RpcRequest<HostFrame>> {
    const url = new URL(HOST_EVENTS_PATH, this.resolveBase())
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    const inbox: SocketItem<HostFrame>[] = []
    let wake: (() => void) | undefined
    let ready = false
    const enqueue = (item: SocketItem<HostFrame>): void => {
      inbox.push(item)
      const notify = wake
      wake = undefined
      notify?.()
    }
    const handleMessage = (event: MessageEvent): void => {
      let raw: unknown
      try {
        if (typeof event.data !== 'string') throw new Error('binary WebSocket frame')
        raw = JSON.parse(event.data)
        const response = parseHostDownlinkResponse(raw)
        if (response !== undefined) {
          this.onEnvelope(response)
          this.hostDownlink.receive(socket, response)
          return
        }
        const full = serverRequestSchema.parse(raw)
        const frame = hostFrameSchema.parse(full.payload)
        if (frame.type === 'host/downlink-ready') {
          if (ready) throw new Error('duplicate Host-downlink capability')
          ready = true
          this.hostDownlink.attach(socket, frame.capability)
          onOpen?.()
          return
        }
        if (!ready) throw new Error('Host frame preceded the downlink capability')
        this.onEnvelope(full)
        enqueue({ kind: 'frame', envelope: { rpcId: full.rpcId, payload: frame } })
      } catch (error) {
        console.error(`[client-connection] dropping malformed WebSocket frame on ${HOST_EVENTS_PATH}:`, error)
        socket.close(1008, 'invalid host frame')
      }
    }
    const handleClose = (): void => { enqueue({ kind: 'end' }) }
    const handleAbort = (): void => {
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close()
    }
    // The two WebSocket readers intentionally share this setup, queue, and teardown lifecycle.
    /* jscpd:ignore-start */
    socket.addEventListener('message', handleMessage)
    socket.addEventListener('close', handleClose, { once: true })
    signal.addEventListener('abort', handleAbort, { once: true })
    if (signal.aborted) handleAbort()
    try {
      while (true) {
        while (inbox.length > 0) {
          const item = inbox.shift() as SocketItem<HostFrame>
          if (item.kind === 'end') return
          yield item.envelope
        }
        await new Promise<void>((resolve) => { wake = resolve })
      }
    } finally {
      signal.removeEventListener('abort', handleAbort)
      socket.removeEventListener('message', handleMessage)
      socket.removeEventListener('close', handleClose)
      this.hostDownlink.detach(socket, new Error('Host downlink closed'))
      handleAbort()
    }
    /* jscpd:ignore-end */
  }

  private async *readWebSocket<F extends MuxFrame | HostFrame>(
    path: string,
    signal: AbortSignal,
    frameSchema: Parser<F>,
    onOpen?: () => void,
  ): AsyncGenerator<RpcRequest<F>> {
    const url = new URL(path, this.resolveBase())
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    const inbox: SocketItem<F>[] = []
    let wake: (() => void) | undefined
    const enqueue = (item: SocketItem<F>): void => {
      inbox.push(item)
      wake?.()
      wake = undefined
    }
    const handleOpen = (): void => { onOpen?.() }
    const handleMessage = (event: MessageEvent): void => {
      let full: ServerRequest
      let frame: F
      try {
        if (typeof event.data !== 'string') throw new Error('binary WebSocket frame')
        full = serverRequestSchema.parse(JSON.parse(event.data))
        frame = frameSchema.parse(full.payload)
      } catch (error) {
        console.error(`[client-connection] dropping malformed WebSocket frame on ${path}:`, error)
        return
      }
      this.onEnvelope(full)
      enqueue({ kind: 'frame', envelope: { rpcId: full.rpcId, payload: frame } })
    }
    const handleClose = (): void => { enqueue({ kind: 'end' }) }
    const handleAbort = (): void => {
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close()
    }
    // Keep the generic reader's lifecycle aligned with the host reader.
    /* jscpd:ignore-start */
    socket.addEventListener('open', handleOpen)
    socket.addEventListener('message', handleMessage)
    socket.addEventListener('close', handleClose, { once: true })
    signal.addEventListener('abort', handleAbort, { once: true })
    if (signal.aborted) handleAbort()
    try {
      while (true) {
        while (inbox.length > 0) {
          const item = inbox.shift() as SocketItem<F>
          if (item.kind === 'end') return
          yield item.envelope
        }
        await new Promise<void>((resolve) => { wake = resolve })
      }
    } finally {
      signal.removeEventListener('abort', handleAbort)
      socket.removeEventListener('open', handleOpen)
      socket.removeEventListener('message', handleMessage)
      socket.removeEventListener('close', handleClose)
      handleAbort()
    }
    /* jscpd:ignore-end */
  }
}
