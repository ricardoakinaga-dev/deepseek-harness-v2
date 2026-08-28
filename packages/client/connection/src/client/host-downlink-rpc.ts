/** Page-side request correlation for Remote calls bound to the Host WebSocket. */

import type { HostDownlinkCapability, RpcId, RpcResult, ServerResponse } from './api.ts'
import { RpcId as rpcId } from './api.ts'
import { hostDownlinkRequest } from '../downlink-rpc.ts'
import { randomUuid } from './random-uuid.ts'

interface PendingCall {
  readonly socket: WebSocket
  readonly resolve: (result: RpcResult<unknown>) => void
  readonly reject: (error: Error) => void
  readonly signal: AbortSignal | undefined
  readonly abort: () => void
}

/** Browser RPC channel whose current capability is valid only on its issuing socket. */
export class HostDownlinkRpcClient {
  private socket: WebSocket | undefined
  private capability: HostDownlinkCapability | undefined
  private readonly pending = new Map<RpcId, PendingCall>()

  /**
   * Activate the capability received as the first frame on a Host socket.
   * @param socket - exact WebSocket that carried the capability.
   * @param capability - server-minted authority for that socket.
   */
  attach(socket: WebSocket, capability: HostDownlinkCapability): void {
    if (this.socket !== undefined && this.socket !== socket) {
      this.detach(this.socket, new Error('Host downlink was replaced'))
    }
    this.socket = socket
    this.capability = capability
  }

  /**
   * Retract a socket generation and reject only calls that used it.
   * @param socket - generation being closed.
   * @param error - transport failure reported to pending callers.
   */
  detach(socket: WebSocket, error: Error): void {
    if (this.socket === socket) {
      this.socket = undefined
      this.capability = undefined
    }
    for (const [id, pending] of this.pending) {
      if (pending.socket !== socket) continue
      this.pending.delete(id)
      pending.signal?.removeEventListener('abort', pending.abort)
      pending.reject(error)
    }
  }

  /**
   * Resolve one response delivered on the Host socket that carried its request.
   * @param socket - exact WebSocket that delivered the response.
   * @param response - parsed response envelope.
   */
  receive(socket: WebSocket, response: ServerResponse): void {
    const pending = this.pending.get(response.rpcId)
    if (pending === undefined || pending.socket !== socket) return
    this.pending.delete(response.rpcId)
    pending.signal?.removeEventListener('abort', pending.abort)
    pending.resolve(response.result)
  }

  /**
   * Call one endpoint on the current Host socket.
   * @param channel - registered logical channel.
   * @param endpoint - channel-relative endpoint.
   * @param payload - endpoint payload.
   * @param signal - optional caller cancellation.
   * @returns the Remote result returned on the same socket.
   */
  call(
    channel: string,
    endpoint: string,
    payload: unknown,
    signal?: AbortSignal,
  ): Promise<RpcResult<unknown>> {
    const socket = this.socket
    const capability = this.capability
    if (socket === undefined || capability === undefined || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`Host-downlink capability unavailable for ${channel}/${endpoint}`))
    }
    if (signal?.aborted === true) {
      return Promise.reject(new Error(`Host-downlink RPC ${channel}/${endpoint} was aborted`))
    }
    const id = rpcId(randomUuid())
    return new Promise<RpcResult<unknown>>((resolve, reject) => {
      const abort = (): void => {
        const pending = this.pending.get(id)
        if (pending === undefined) return
        this.pending.delete(id)
        signal?.removeEventListener('abort', abort)
        try {
          socket.send(JSON.stringify({ type: 'host-downlink-cancel', rpcId: id, capability }))
        } catch {
          // The local rejection owns cancellation even when socket loss wins the send race.
        }
        reject(new Error(`Host-downlink RPC ${channel}/${endpoint} was aborted`))
      }
      this.pending.set(id, { socket, resolve, reject, signal, abort })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        socket.send(JSON.stringify(hostDownlinkRequest(id, capability, channel, endpoint, payload)))
      } catch (error) {
        this.pending.delete(id)
        signal?.removeEventListener('abort', abort)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }
}
