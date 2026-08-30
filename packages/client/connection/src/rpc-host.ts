/** Host registry and HTTP adapter for generic Connection RPC channels. */

import { randomBytes } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { AuthorizationAttemptView } from '@deepseek-ai/dsh-authorization/types'
import {
  clientRequestSchema,
  RpcId,
  type ClientRequest,
  HostDownlinkCapability,
  type HostFrame,
  type RpcError,
  type RpcErrorDetailsMap,
  type RpcId as RpcIdType,
  type RpcResult,
  type RpcRequest,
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

type AuthorizationDownlinkOperation =
  | { readonly kind: 'list' }
  | { readonly kind: 'start' }
  | { readonly kind: 'attempt'; readonly attemptId: string }

type HostDownlinkFrameSink = (frame: RpcRequest<HostFrame>) => Promise<void>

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
  private readonly protectedInterceptors = new Map<string, ConnectionRpcInterceptor>()
  private readonly hostDownlinks = new Set<HostDownlinkLease>()
  private readonly approvalDownlinks = new Map<string, HostDownlinkLease>()
  private readonly authorizationDownlinks = new Map<string, HostDownlinkLease>()
  private readonly hostDownlinkSinks = new Map<HostDownlinkLease, HostDownlinkFrameSink>()
  private authorizationCancellation: ((attemptId: string) => Promise<void>) | undefined

  /**
   * Provide the Host half over the active HTTP server.
   * @param ctx - owning Connection plugin context.
   * @param trustedHosts - deployment authorities accepted by trusted-host channels.
   */
  constructor(ctx: Context, private readonly trustedHosts: readonly string[]) {
    super(ctx, 'connection')
    ctx.on('authorization/updated', (attempt) => { this.publishAuthorizationAttempt(attempt) })
  }

  /** Generic channel registry scoped to the Context reading this service. */
  get rpc(): HostConnectionRpc {
    const owner = this.ctx
    return {
      handle: (channel, handler, options) => this.register(owner, channel, handler, options),
      intercept: (channel, matches, handler, options) =>
        this.registerInterceptor(owner, channel, matches, handler, options),
      interceptProtected: (channel, matches, handler, options) =>
        this.registerProtectedInterceptor(owner, channel, matches, handler, options),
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
    this.hostDownlinkSinks.delete(lease)
    for (const [requestId, owner] of this.approvalDownlinks) {
      if (owner === lease) this.approvalDownlinks.delete(requestId)
    }
    for (const [attemptId, owner] of this.authorizationDownlinks) {
      if (owner !== lease) continue
      this.authorizationDownlinks.delete(attemptId)
      const cancel = this.authorizationCancellation
      if (cancel !== undefined) void cancel(attemptId).catch(() => undefined)
    }
  }

  /**
   * Attach the private Host-frame sink for one exact WebSocket lease.
   * @param lease - the socket lease receiving the frames.
   * @param sink - serialized frame sender owned by the WebSocket carrier.
   * @returns disposer that detaches only this lease's sink.
   */
  attachHostDownlink(lease: HostDownlinkLease, sink: HostDownlinkFrameSink): () => void {
    if (!this.hostDownlinks.has(lease)) throw new Error('cannot attach a closed Host-downlink lease')
    this.hostDownlinkSinks.set(lease, sink)
    return () => {
      if (this.hostDownlinkSinks.get(lease) === sink) this.hostDownlinkSinks.delete(lease)
    }
  }

  /**
   * Give the Connection transport a private cancellation path for attempts it
   * owns. The callback is used only when the issuing socket closes.
   * @param cancel - host-local authorization cancellation callback.
   * @returns disposer restoring the previous callback.
   */
  bindAuthorizationCancellation(cancel: (attemptId: string) => Promise<void>): () => void {
    if (this.authorizationCancellation !== undefined) {
      throw new Error('authorization cancellation is already bound')
    }
    this.authorizationCancellation = cancel
    return () => {
      if (this.authorizationCancellation === cancel) this.authorizationCancellation = undefined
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
    const authorization = authorizationOperation(endpoint, payload)
    if (authorization === 'invalid') {
      return rejectedHostDownlink('invalid authorization request')
    }
    if (authorization?.kind === 'attempt') {
      const owner = this.authorizationDownlinks.get(authorization.attemptId)
      if (owner !== lease) return rejectedAuthorizationAttempt(authorization.attemptId)
    }
    const protectedInterceptor = this.protectedInterceptors.get(channel)
    const interceptor = protectedInterceptor?.matches(endpoint) === true
      ? protectedInterceptor
      : this.interceptors.get(channel)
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
      if (authorization?.kind === 'start') {
        const attemptId = authorizationAttemptIdFrom(result)
        if (attemptId !== undefined) {
          if (this.hostDownlinks.has(lease)) {
            this.authorizationDownlinks.set(attemptId, lease)
          } else {
            const cancel = this.authorizationCancellation
            if (cancel !== undefined) void cancel(attemptId).catch(() => undefined)
          }
        }
      } else if (authorization?.kind === 'attempt'
        && endpoint === 'authorization.cancel'
        && acceptedResolution(result)) {
        if (this.authorizationDownlinks.get(authorization.attemptId) === lease) {
          this.authorizationDownlinks.delete(authorization.attemptId)
        }
      }
      if (authorization?.kind === 'list') return filterAuthorizationList(result, lease, this.authorizationDownlinks)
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

  private registerProtectedInterceptor(
    owner: Context,
    channel: '/api',
    matches: ConnectionRpcEndpointMatcher,
    handler: ConnectionRpcHandler,
    options: ConnectionRpcHandlerOptions,
  ): () => Promise<void> {
    const interceptor: ConnectionRpcInterceptor = {
      matches,
      handler,
      fetchHandler: rpcFetchHandler(channel, handler),
      options,
    }
    return owner.effect(() => {
      if (this.protectedInterceptors.has(channel)) {
        throw new Error(`connection: protected shared RPC channel ${JSON.stringify(channel)} already has an interceptor`)
      }
      this.protectedInterceptors.set(channel, interceptor)
      return () => {
        this.protectedInterceptors.delete(channel)
      }
    }, `client-connection: ${channel} protected RPC interceptor`)
  }

  /** Route a redacted authorization update only to the lease that started it. */
  private publishAuthorizationAttempt(attempt: AuthorizationAttemptView): void {
    const lease = this.authorizationDownlinks.get(attempt.attemptId)
    if (lease === undefined) return
    const sink = this.hostDownlinkSinks.get(lease)
    if (sink !== undefined) {
      void sink({
        rpcId: RpcId(randomBytes(16).toString('hex')),
        payload: { type: 'host/authorization-updated', attempt },
      }).catch(() => undefined)
    }
    if (attempt.state !== 'starting' && attempt.state !== 'waiting') {
      this.authorizationDownlinks.delete(attempt.attemptId)
    }
  }
}

function authorizationOperation(endpoint: string, payload: unknown): AuthorizationDownlinkOperation | 'invalid' | undefined {
  if (endpoint === 'authorization.list') return { kind: 'list' }
  if (endpoint === 'authorization.start') return { kind: 'start' }
  if (endpoint !== 'authorization.respond' && endpoint !== 'authorization.cancel') return undefined
  if (!isRecord(payload) || typeof payload.attemptId !== 'string' || payload.attemptId.length === 0) return 'invalid'
  return { kind: 'attempt', attemptId: payload.attemptId }
}

/** Keep the private authorization baseline scoped to the socket that owns each attempt. */
function filterAuthorizationList(
  result: RpcResult<unknown>,
  lease: HostDownlinkLease,
  owners: ReadonlyMap<string, HostDownlinkLease>,
): RpcResult<unknown> {
  if (!result.ok || !isRecord(result.value) || !Array.isArray(result.value.attempts)) return result
  return {
    ok: true,
    value: {
      ...result.value,
      attempts: result.value.attempts.filter(attempt =>
        isRecord(attempt) && typeof attempt.attemptId === 'string'
        && owners.get(attempt.attemptId) === lease),
    },
  }
}

function authorizationAttemptIdFrom(result: RpcResult<unknown>): string | undefined {
  if (!result.ok || !isRecord(result.value) || !isRecord(result.value.attempt)) return undefined
  const attemptId = result.value.attempt.attemptId
  return typeof attemptId === 'string' && attemptId.length > 0 ? attemptId : undefined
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

function rejectedAuthorizationAttempt(attemptId: string): RpcResult<never> {
  return {
    ok: false,
    error: {
      code: 'authorization-attempt-not-found',
      message: 'This authorization attempt is not owned by this Host socket',
      details: { attemptId },
    },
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
