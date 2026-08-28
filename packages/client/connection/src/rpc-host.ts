/** Host registry and HTTP adapter for generic Connection RPC channels. */

import { randomBytes } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import {
  clientRequestSchema,
  RpcId,
  type ClientRequest,
  HostDownlinkCapability,
  type RpcError,
  type RpcErrorDetailsMap,
  type RpcId as RpcIdType,
  type RpcResult,
  type ServerResponse as RpcServerResponse,
} from '@deepseek-ai/dsh-host-apiproxy/api'
import { bridge, type FetchHandler } from './http-bridge.ts'
import { isTrustedApiRequest } from './api-request-trust.ts'
import { API_PATH } from './api-path.ts'
import { requiresHostDownlinkRpc } from './rpc.ts'
import type {
  ConnectionRpcEndpointMatcher,
  ConnectionRpcAuthority,
  ConnectionRpcHandler,
  ConnectionRpcHandlerOptions,
  HostConnectionHandle,
  HostConnectionRpc,
} from './rpc.ts'

const INVALID_REQUEST_RPC_ID = RpcId('invalid-request')
const CHANNEL_PATTERN = /^\/[A-Za-z0-9._~-]+$/
const ENDPOINT_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/

interface ConnectionRpcInterceptor {
  readonly matches: ConnectionRpcEndpointMatcher
  readonly handler: ConnectionRpcHandler
  readonly fetchHandler: FetchHandler
  readonly options: ConnectionRpcHandlerOptions
}

interface HostApprovalOperation {
  readonly requestId: string
  readonly settles: boolean
}

/** One capability lease whose object identity belongs to one accepted Host socket. */
export interface HostDownlinkLease {
  /** Opaque 256-bit authority sent only over the leased socket. */
  readonly capability: HostDownlinkCapability
  /** Browser authority established by the Host WebSocket upgrade. */
  readonly authority: ConnectionRpcAuthority
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host Connection transport and RPC registrations. */
    connection: HostConnectionHandle
  }
}

/** Host Connection service whose channel registrations belong to the caller fiber. */
export class HostConnectionService extends Service implements HostConnectionHandle {
  private readonly interceptors = new Map<string, ConnectionRpcInterceptor>()
  private readonly hostDownlinks = new Set<HostDownlinkLease>()
  private readonly approvalDownlinks = new Map<string, HostDownlinkLease>()

  /**
   * Provide the Host half over the active HTTP server.
   * @param ctx - owning Connection plugin context.
   * @param trustedHosts - deployment authorities accepted by trusted-host channels.
   */
  constructor(ctx: Context, private readonly trustedHosts: readonly string[]) {
    super(ctx, 'connection')
  }

  /** Generic channel registry scoped to the Context reading this service. */
  get rpc(): HostConnectionRpc {
    const owner = this.ctx
    return {
      handle: (channel, handler, options) => this.register(owner, channel, handler, options),
      intercept: (channel, matches, handler, options) =>
        this.registerInterceptor(owner, channel, matches, handler, options),
    }
  }

  /**
   * Mint one socket-bound capability after a trusted Host WebSocket upgrade.
   * @param authority - authority established for the upgrade request.
   * @returns Lease that must accompany every request and be closed with the socket.
   */
  openHostDownlink(authority: ConnectionRpcAuthority): HostDownlinkLease {
    const lease: HostDownlinkLease = {
      capability: HostDownlinkCapability(randomBytes(32).toString('base64url')),
      authority,
    }
    this.hostDownlinks.add(lease)
    return lease
  }

  /**
   * Revoke one Host socket's capability. In-flight calls already admitted retain their result path.
   * @param lease - exact lease returned by {@link openHostDownlink}.
   */
  closeHostDownlink(lease: HostDownlinkLease): void {
    this.hostDownlinks.delete(lease)
    for (const [requestId, owner] of this.approvalDownlinks) {
      if (owner === lease) this.approvalDownlinks.delete(requestId)
    }
  }

  /**
   * Dispatch a protected RPC only when capability and socket lease are the same.
   * @param lease - server-owned identity of the socket carrying the message.
   * @param capability - capability echoed by the Client message.
   * @param channel - logical RPC channel.
   * @param endpoint - channel-relative endpoint.
   * @param payload - channel-owned request payload.
   * @param signal - socket or request cancellation.
   * @returns business result, or a fail-closed transport result before the handler runs.
   */
  async dispatchHostDownlink(
    lease: HostDownlinkLease,
    capability: HostDownlinkCapability,
    channel: string,
    endpoint: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<RpcResult<unknown>> {
    if (!this.hostDownlinks.has(lease) || lease.capability !== capability) {
      return rejectedHostDownlink('Host-downlink capability does not belong to this socket')
    }
    if (channel !== API_PATH || !requiresHostDownlinkRpc(channel, endpoint)) {
      return rejectedHostDownlink('endpoint is not registered for Host-downlink RPC')
    }
    const interceptor = this.interceptors.get(channel)
    if (interceptor === undefined || !interceptor.matches(endpoint)) {
      return rejectedHostDownlink('protected RPC endpoint is unavailable')
    }
    if (interceptor.options.authority === 'loopback' && lease.authority !== 'loopback') {
      return rejectedHostDownlink('protected RPC endpoint requires loopback authority')
    }
    const approval = approvalOperation(endpoint, payload)
    if (approval === 'invalid') {
      return rejectedHostDownlink('protected approval RPC has no valid request identity')
    }
    const approvalOwner = approval === undefined
      ? undefined
      : this.approvalDownlinks.get(approval.requestId)
    if (approval !== undefined && approvalOwner !== undefined && approvalOwner !== lease) {
      return rejectedHostDownlink('run approval belongs to another Host socket')
    }
    const claimedApproval = approvalOwner === undefined ? approval : undefined
    if (claimedApproval !== undefined) this.approvalDownlinks.set(claimedApproval.requestId, lease)
    try {
      const result = await interceptor.handler(endpoint, payload, signal)
      if (approval !== undefined) {
        const completed = approval.settles && acceptedResolution(result)
        const failedStart = !approval.settles && !acceptedHostStart(result)
        if (completed || (claimedApproval !== undefined && failedStart)) {
          if (this.approvalDownlinks.get(approval.requestId) === lease) {
            this.approvalDownlinks.delete(approval.requestId)
          }
        }
      }
      return result
    } catch {
      if (claimedApproval !== undefined
        && this.approvalDownlinks.get(claimedApproval.requestId) === lease) {
        this.approvalDownlinks.delete(claimedApproval.requestId)
      }
      return {
        ok: false,
        error: { code: 'internal', message: 'Host-downlink RPC handler failed', details: {} },
      }
    }
  }

  /**
   * Compose one shared-channel Fetch handler from its interceptor and fallback.
   * @param channel - shared channel mounted by Connection.
   * @param fallback - handler for endpoints not claimed by the interceptor.
   * @returns Fetch handler that selects exactly one target for each request.
   */
  createSharedFetchHandler(
    channel: '/api',
    fallback: FetchHandler,
  ): FetchHandler {
    return {
      fetch: (request) => {
        const endpoint = endpointFromPath(channel, new URL(request.url).pathname)
        if (endpoint !== undefined && requiresHostDownlinkRpc(channel, endpoint)) {
          return Promise.resolve(new Response('forbidden', { status: 403 }))
        }
        const interceptor = this.interceptors.get(channel)
        if (endpoint === undefined || interceptor === undefined || !interceptor.matches(endpoint)) {
          return fallback.fetch(request)
        }
        if (interceptor.options.authority === 'loopback' && !isTrustedApiRequest(request, [])) {
          return Promise.resolve(new Response('forbidden', { status: 403 }))
        }
        return interceptor.fetchHandler.fetch(request)
      },
    }
  }

  private register(
    owner: Context,
    channel: string,
    handler: ConnectionRpcHandler,
    options: ConnectionRpcHandlerOptions,
  ): () => Promise<void> {
    assertChannel(channel)
    const trustedHosts = options.authority === 'loopback' ? [] : this.trustedHosts
    const fetchHandler = rpcFetchHandler(channel, handler)
    const route: WebRoute = {
      kind: 'prefix',
      path: channel,
      handler: async (req, res) => {
        if (!isTrustedApiRequest(req, trustedHosts)) {
          res.writeHead(403)
          res.end('forbidden')
          return
        }
        await bridge(req, res, fetchHandler)
      },
    }
    return owner.effect(
      () => owner.webServer.register(route),
      `client-connection: ${channel} rpc channel`,
    )
  }

  private registerInterceptor(
    owner: Context,
    channel: string,
    matches: ConnectionRpcEndpointMatcher,
    handler: ConnectionRpcHandler,
    options: ConnectionRpcHandlerOptions,
  ): () => Promise<void> {
    if (channel !== API_PATH) {
      throw new Error(`connection: invalid shared RPC channel ${JSON.stringify(channel)}`)
    }
    const interceptor: ConnectionRpcInterceptor = {
      matches,
      handler,
      fetchHandler: rpcFetchHandler(channel, handler),
      options,
    }
    return owner.effect(() => {
      if (this.interceptors.has(channel)) {
        throw new Error(`connection: shared RPC channel ${JSON.stringify(channel)} already has an interceptor`)
      }
      this.interceptors.set(channel, interceptor)
      return () => {
        this.interceptors.delete(channel)
      }
    }, `client-connection: ${channel} rpc interceptor`)
  }
}

function approvalOperation(endpoint: string, payload: unknown): HostApprovalOperation | 'invalid' | undefined {
  if (endpoint !== 'dynamicCordisRunner/runHostHalf'
    && endpoint !== 'dynamicCordisRunner/resolveRequestRun') return undefined
  if (!isRecord(payload) || !isRecord(payload.args)) return 'invalid'
  const requestId = payload.args.requestId
  if (endpoint === 'dynamicCordisRunner/runHostHalf' && requestId === null) return undefined
  if (typeof requestId !== 'string') return 'invalid'
  return { requestId, settles: endpoint === 'dynamicCordisRunner/resolveRequestRun' }
}

function acceptedHostStart(result: RpcResult<unknown>): boolean {
  return result.ok && isRecord(result.value) && result.value.ok === true
}

function acceptedResolution(result: RpcResult<unknown>): boolean {
  return result.ok && isRecord(result.value) && result.value.accepted === true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rejectedHostDownlink(message: string): RpcResult<never> {
  return {
    ok: false,
    error: { code: 'bad-request', message, details: { issues: [] } },
  }
}

function rpcFetchHandler(
  channel: string,
  handler: ConnectionRpcHandler,
): FetchHandler {
  return {
    async fetch(request: Request): Promise<Response> {
      const endpoint = endpointFromPath(channel, new URL(request.url).pathname)
      if (request.method !== 'POST' || endpoint === undefined) {
        return new Response('not found', { status: 404 })
      }

      const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (mediaType !== 'application/json') {
        return new Response('content type must be application/json', { status: 415 })
      }

      let body: unknown
      try {
        body = await request.json()
      } catch {
        return new Response('body is not JSON', { status: 400 })
      }

      const envelope = clientRequestSchema.safeParse(body)
      if (!envelope.success) {
        return invalidEnvelopeResponse(body, envelope.error.issues)
      }
      const message: ClientRequest = envelope.data
      if (message.method !== endpoint) {
        return errorResponse(message.rpcId, {
          code: 'bad-request',
          message: `method ${JSON.stringify(message.method)} does not match endpoint ${JSON.stringify(endpoint)}`,
          details: { issues: [] },
        })
      }

      try {
        const result = await handler(endpoint, message.payload, request.signal)
        return fullResponse(message.rpcId, result)
      } catch (error) {
        return new Response(`handler failure: ${String(error)}`, { status: 500 })
      }
    },
  }
}

function invalidEnvelopeResponse(body: unknown, issues: RpcErrorDetailsMap['bad-request']['issues']): Response {
  const rawId = (body as { rpcId?: unknown } | null)?.rpcId
  const rpcId = typeof rawId === 'string' ? RpcId(rawId) : INVALID_REQUEST_RPC_ID
  return errorResponse(rpcId, {
    code: 'bad-request',
    message: 'invalid client-request message',
    details: { issues },
  })
}

function endpointFromPath(channel: string, pathname: string): string | undefined {
  if (!pathname.startsWith(`${channel}/`)) return undefined
  const endpoint = pathname.slice(channel.length + 1)
  const segments = endpoint.split('/')
  if (segments.some(segment =>
    segment === '' || segment === '.' || segment === '..' || !ENDPOINT_SEGMENT_PATTERN.test(segment))) {
    return undefined
  }
  return endpoint
}

function errorResponse(rpcId: RpcIdType, error: RpcError): Response {
  return fullResponse(rpcId, { ok: false, error })
}

function fullResponse(rpcId: RpcIdType, result: RpcServerResponse['result']): Response {
  const body: RpcServerResponse = { type: 'server-response', rpcId, result }
  return Response.json(body)
}

function assertChannel(channel: string): void {
  if (!CHANNEL_PATTERN.test(channel) || channel === '/api') {
    throw new Error(`connection: invalid or reserved RPC channel ${JSON.stringify(channel)}`)
  }
}
