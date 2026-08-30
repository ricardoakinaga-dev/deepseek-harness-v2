/** Host-side WebSocket carrier for the two server-to-browser event streams. */

import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import WebSocket, { type RawData, WebSocketServer } from 'ws'
import type {
  ApiProxy, HostFrame, MuxFrame, RpcId as RpcIdType, RpcRequest, ServerRequest, ServerResponse,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import { RpcId } from '@deepseek-ai/dsh-host-apiproxy/api'
import type { ConnectionRpcAuthority } from './rpc.ts'
import type { HostDownlinkLease } from './rpc-host.ts'
import { HostConnectionService } from './rpc-host.ts'
import {
  hostDownlinkResponse,
  parseHostDownlinkClientMessage,
  type HostDownlinkRequest,
} from './downlink-rpc.ts'

type Frame = MuxFrame | HostFrame

function serverRequest(frame: RpcRequest<Frame>): ServerRequest {
  return {
    type: 'server-request',
    rpcId: frame.rpcId,
    method: frame.payload.type,
    payload: frame.payload,
  }
}

function sendMessage(socket: WebSocket, message: ServerRequest | ServerResponse): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) {
      reject(new Error('websocket downlink closed before frame delivery'))
      return
    }
    socket.send(JSON.stringify(message), (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

function send(socket: WebSocket, frame: RpcRequest<Frame>): Promise<void> {
  return sendMessage(socket, serverRequest(frame))
}

function textFrame(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  return data.toString('utf8')
}

function failureFrame(error: unknown): RpcRequest<Frame> {
  return {
    rpcId: RpcId(randomUUID()),
    payload: {
      type: 'stream/error',
      error: { code: 'internal', message: String(error), details: {} },
    },
  }
}

/**
 * Owns WebSocket negotiation and frame pumping for the connection plugin's
 * event streams. Mux remains downlink-only; the Host socket accepts only
 * capability-bound Remote requests and their cancellations.
 */
export class WebSocketDownlinks {
  private readonly server = new WebSocketServer({ noServer: true })
  private readonly pumps = new Set<Promise<void>>()
  private readonly connection: HostConnectionService | undefined

  /**
   * @param api - host API supplying the typed event streams.
   * @param connection - Connection service that mints and validates Host-socket capabilities.
   */
  constructor(private readonly api: ApiProxy, connection: HostConnectionService | 'trusted-fixture') {
    this.connection = connection === 'trusted-fixture' ? undefined : connection
  }

  /**
   * Construct a downlink-only carrier for same-process tests with no browser authority.
   * @param api - in-memory API fixture.
   * @returns explicit trusted fixture carrier; it never accepts Host-socket RPC.
   */
  static trustedFixture(api: ApiProxy): WebSocketDownlinks {
    return new WebSocketDownlinks(api, 'trusted-fixture')
  }

  /**
   * Upgrade one socket and pump the mux stream until either side closes.
   * @param req - HTTP upgrade request.
   * @param socket - Raw socket transferred by the HTTP server.
   * @param head - Bytes already read after the upgrade headers.
   */
  handleMux(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    this.upgrade(req, socket, head, signal => this.api.events.mux({
      rpcId: RpcId(randomUUID()),
      payload: {},
    }, signal))
  }

  /**
   * Upgrade one socket and pump the host stream until either side closes.
   * @param req - HTTP upgrade request.
   * @param socket - Raw socket transferred by the HTTP server.
   * @param head - Bytes already read after the upgrade headers.
   */
  handleHost(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (this.connection === undefined) {
      this.upgrade(req, socket, head, signal => this.api.events.host({
        rpcId: RpcId(randomUUID()),
        payload: {},
      }, signal))
      return
    }
    throw new Error('Host WebSocket authority is required outside the trusted fixture path')
  }

  /**
   * Upgrade a production Host socket and bind its RPC capability to that socket.
   * @param req - HTTP upgrade request.
   * @param socket - Raw socket transferred by the HTTP server.
   * @param head - Bytes already read after the upgrade headers.
   * @param authority - browser authority established before this call.
   */
  handleAuthorizedHost(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    authority: ConnectionRpcAuthority,
  ): void {
    const connection = this.connection
    if (connection === undefined) throw new Error('trusted fixture has no authorized Host uplink')
    this.server.handleUpgrade(req, socket, head, (websocket) => {
      const abort = new AbortController()
      const lease = connection.openHostDownlink(authority)
      const detachAuthorizationFrames = connection.attachHostDownlink(
        lease,
        frame => sendMessage(websocket, serverRequest(frame)),
      )
      const requests = new Map<RpcIdType, AbortController>()
      websocket.once('close', () => {
        abort.abort()
        for (const request of requests.values()) request.abort()
      })
      websocket.once('error', () => {
        abort.abort()
        for (const request of requests.values()) request.abort()
      })
      websocket.on('message', (data, isBinary) => {
        let value: unknown
        try {
          if (isBinary) throw new Error('binary Host-uplink frame')
          value = JSON.parse(textFrame(data))
        } catch {
          websocket.close(1008, 'invalid host uplink')
          return
        }
        const message = parseHostDownlinkClientMessage(value)
        if (message === undefined) {
          websocket.close(1008, 'invalid host uplink')
          return
        }
        if (message.type === 'host-downlink-cancel') {
          if (message.capability !== lease.capability) {
            websocket.close(1008, 'invalid host capability')
            return
          }
          requests.get(message.rpcId)?.abort()
          return
        }
        if (requests.has(message.rpcId)) {
          websocket.close(1008, 'duplicate host rpc id')
          return
        }
        const requestAbort = new AbortController()
        requests.set(message.rpcId, requestAbort)
        const task = this.answerHostRequest(websocket, connection, lease, message, requestAbort.signal)
          .finally(() => {
            requests.delete(message.rpcId)
          })
        void task.catch(() => {
          if (websocket.readyState === WebSocket.OPEN) websocket.close(1011, 'host rpc failed')
        })
      })
      const pump = this.pumpAuthorizedHost(websocket, this.api.events.host({
        rpcId: RpcId(randomUUID()),
        payload: {},
      }, abort.signal), abort, connection, lease, requests, detachAuthorizationFrames)
      this.pumps.add(pump)
      void pump.then(() => { this.pumps.delete(pump) })
    })
  }

  private async answerHostRequest(
    socket: WebSocket,
    connection: HostConnectionService,
    lease: HostDownlinkLease,
    request: HostDownlinkRequest,
    signal: AbortSignal,
  ): Promise<void> {
    const result = await connection.dispatchHostDownlink(
      lease,
      request.capability,
      request.channel,
      request.method,
      request.payload,
      signal,
    )
    if (socket.readyState === WebSocket.OPEN) {
      await sendMessage(socket, hostDownlinkResponse(request.rpcId, result))
    }
  }

  private async pumpAuthorizedHost(
    socket: WebSocket,
    frames: AsyncIterable<RpcRequest<HostFrame>>,
    abort: AbortController,
    connection: HostConnectionService,
    lease: HostDownlinkLease,
    requests: Map<RpcIdType, AbortController>,
    detachAuthorizationFrames: () => void,
  ): Promise<void> {
    try {
      await send(socket, {
        rpcId: RpcId(randomUUID()),
        payload: { type: 'host/downlink-ready', capability: lease.capability },
      })
      for await (const frame of frames) await send(socket, frame)
    } catch (error) {
      if (!abort.signal.aborted) {
        try {
          await send(socket, failureFrame(error))
        } catch {
          // Socket loss won the race; no downstream remains to receive the failure frame.
        }
      }
    } finally {
      detachAuthorizationFrames()
      connection.closeHostDownlink(lease)
      abort.abort()
      for (const request of requests.values()) request.abort()
      if (socket.readyState === WebSocket.OPEN) socket.close()
    }
  }

  /**
   * Terminate owned sockets and await the no-server acceptor plus frame pumps.
   * @returns A promise resolving after every socket and source iterator stops.
   */
  async close(): Promise<void> {
    for (const socket of this.server.clients) socket.terminate()
    await new Promise<void>((resolve, reject) => {
      this.server.close((error) => {
        if (error === undefined) resolve()
        else reject(error)
      })
    })
    await Promise.all(this.pumps)
  }

  private upgrade<F extends Frame>(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    open: (signal: AbortSignal) => AsyncIterable<RpcRequest<F>>,
  ): void {
    this.server.handleUpgrade(req, socket, head, (websocket) => {
      const abort = new AbortController()
      websocket.once('close', () => { abort.abort() })
      websocket.once('error', () => { abort.abort() })
      websocket.once('message', () => {
        websocket.close(1008, 'downlink only')
      })
      const pump = this.pump(websocket, open(abort.signal), abort)
      this.pumps.add(pump)
      void pump.then(() => { this.pumps.delete(pump) })
    })
  }

  private async pump<F extends Frame>(
    socket: WebSocket,
    frames: AsyncIterable<RpcRequest<F>>,
    abort: AbortController,
  ): Promise<void> {
    try {
      for await (const frame of frames) await send(socket, frame)
    } catch (error) {
      if (!abort.signal.aborted) {
        try {
          await send(socket, failureFrame(error))
        } catch {
          // Socket loss won the race; no downstream remains to receive the failure frame.
        }
      }
    } finally {
      abort.abort()
      if (socket.readyState === WebSocket.OPEN) socket.close()
    }
  }
}

/**
 * Reject an untrusted upgrade before protocol negotiation.
 * @param socket - Raw HTTP socket that remains owned by the caller.
 */
export function rejectWebSocketUpgrade(socket: Duplex): void {
  socket.end([
    'HTTP/1.1 403 Forbidden',
    'Connection: close',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Length: 9',
    '',
    'forbidden',
  ].join('\r\n'))
}
