/**
 * Safe HTTP(S) retrieval for `ctx.web`: validates URLs, resolves and classifies every
 * destination, pins each connection to a validated public address, follows only same-origin
 * redirects, enforces time and size limits, classifies and decodes text, and leaves presentation
 * to `@deepseek-ai/dsh-tool-web`. Requests carry no browser cookies or ambient credentials.
 * @module @deepseek-ai/dsh-web-fetch-http/provider
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type { WebFetchBody, WebFetchProvider, WebFetchRequest, WebFetchResult } from '@deepseek-ai/dsh-web'
import type { WebTransport, WebTransportRequest } from '@deepseek-ai/dsh-web-transport'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { lookup as dnsLookup } from 'node:dns/promises'
import type { LookupAddress } from 'node:dns'
import { request as httpRequest, Agent as HttpAgent, type ClientRequest, type ClientRequestArgs, type IncomingMessage } from 'node:http'
import { isIP, connect as netConnect } from 'node:net'
import { request as httpsRequest, Agent as HttpsAgent, type RequestOptions as HttpsRequestOptions } from 'node:https'
import { connect as tlsConnect } from 'node:tls'
import { Readable } from 'node:stream'
import type { Duplex } from 'node:stream'
import {
  classifyContentType,
  decoderForCharset,
  isAllowedPeerAddress,
  isSameOrigin,
  parseCharset,
  DEFAULT_EGRESS_POLICY,
  resolveEgressPolicy,
  validateFetchUrl,
  validateResolvedAddresses,
} from './policy.ts'
import type { EgressPolicy, ResolvedAddress } from './policy.ts'

/** Resolved provider limits (the plugin's schemastery Config supplies defaults). */
export interface HttpFetchLimits {
  /** Maximum accepted request URL length. */
  maxUrlLength: number
  /** Maximum response body size in bytes (read is aborted past this). */
  maxResponseBytes: number
  /** Maximum decoded body length in characters (truncated past this). */
  maxBodyChars: number
  /** Default fetch timeout in milliseconds. */
  timeoutMs: number
  /** Maximum number of (same-origin) redirect hops to follow. */
  maxRedirects: number
  /** `User-Agent` header sent on every request. */
  userAgent: string
  /** Resolved public/private destination policy. */
  egressPolicy?: EgressPolicy
}

type ResolvedHttpFetchLimits = Omit<HttpFetchLimits, 'egressPolicy'> & { egressPolicy: EgressPolicy }

/** Structured, URL-safe observation emitted by one provider fetch attempt. */
export interface HttpFetchAuditEvent {
  /** Lifecycle point that produced the record. */
  readonly phase: 'start' | 'destination' | 'redirect' | 'complete' | 'failure'
  /** Decision made at that lifecycle point. */
  readonly decision: 'allow' | 'block' | 'error'
  /** URL with credentials, query values, and fragment redacted. */
  readonly url: string
  /** Hostname used for policy and HTTP Host/SNI checks. */
  readonly hostname?: string
  /** Addresses accepted by DNS policy for the current request. */
  readonly resolvedAddresses?: readonly string[]
  /** Redacted source URL for a redirect observation. */
  readonly sourceUrl?: string
  /** Redacted target URL for a redirect observation. */
  readonly targetUrl?: string
  /** One-based redirect hop number. */
  readonly redirectHop?: number
  /** HTTP status that produced a redirect observation. */
  readonly redirectStatusCode?: number
  /** Stable provider error or policy code without arbitrary transport text. */
  readonly reason?: string
  /** Elapsed time for the overall fetch attempt, in milliseconds. */
  readonly durationMs?: number
  /** Final HTTP status when a response was received. */
  readonly statusCode?: number
  /** Number of response bytes retained before decoding. */
  readonly responseBytes?: number
}

/** Sink for structured provider observations; it must not receive raw secrets. */
export type HttpFetchAuditSink = (event: HttpFetchAuditEvent) => void

interface HttpFetchReadResult {
  readonly result: WebFetchResult
  readonly responseBytes: number
}

function resolveHttpFetchLimits(limits: HttpFetchLimits): ResolvedHttpFetchLimits {
  return {
    ...limits,
    egressPolicy: resolveEgressPolicy(limits.egressPolicy ?? DEFAULT_EGRESS_POLICY),
  }
}

/**
 * Input delivered to one low-level HTTP transport attempt after destination validation.
 * @internal
 */
export interface HttpFetchTransportRequest {
  /** URL whose hostname remains the HTTP Host/HTTPS SNI name. */
  readonly url: URL
  /** All validated DNS results; the default transport pins its connection to one of them. */
  readonly addresses: readonly ResolvedAddress[]
  /** Provider-wide cancellation and timeout signal. */
  readonly signal: AbortSignal
  /** Headers owned by this provider. */
  readonly headers: Readonly<Record<string, string>>
  /** HTTP method; omitted by the anonymous page fetcher, which uses GET. */
  readonly method?: 'GET' | 'POST'
  /** Optional request body for provider-neutral authenticated API calls. */
  readonly body?: string | Uint8Array
  /** Resolved destination policy used again for connected-peer validation. */
  readonly egressPolicy: EgressPolicy
}

/**
 * Low-level transport seam used by deterministic tests.
 * @internal
 */
export interface HttpFetchTransport {
  /** Make one request using only the already validated destination set. */
  request(input: HttpFetchTransportRequest): Promise<Response>
}

/** One bounded request sent through the shared validated HTTP client. */
export type HardenedHttpRequest = WebTransportRequest

/** Provider-neutral egress client used by authenticated API adapters. */
export type HardenedHttpClient = WebTransport

/**
 * Node implementation of {@link HardenedHttpClient}. It shares the same URL,
 * DNS, peer-pinning, redirect, timeout, and response-byte policy as the public
 * page fetcher. Redirects are rejected for credentialed API calls so an API key
 * cannot cross an origin boundary.
 */
export class NodeHardenedHttpClient implements WebTransport {
  private readonly limits: ResolvedHttpFetchLimits

  /**
   * @param limits - validated fetch limits and egress policy.
   * @param auditSink - optional sink for redacted transport observations.
   */
  constructor(limits: HttpFetchLimits, private readonly auditSink: HttpFetchAuditSink = () => {}) {
    this.limits = resolveHttpFetchLimits(limits)
  }

  async request(input: WebTransportRequest, signal?: AbortSignal): Promise<Response> {
    if (signal?.aborted === true) throw new WebError('web fetch aborted', 'WEB_ABORTED')
    using d = deadline(signal, this.limits.timeoutMs, 'WEB_FETCH_TIMEOUT')
    const startedAt = performance.now()
    this.emitAudit({ phase: 'start', decision: 'allow', url: redactUrlForAudit(input.url) })
    let url: URL | undefined
    let response: Response | undefined
    try {
      url = validateFetchUrl(input.url, this.limits.maxUrlLength, this.limits.egressPolicy)
      const hostname = stripIpv6Brackets(url.hostname)
      let addresses: readonly ResolvedAddress[]
      try {
        addresses = await resolveHardenedDestination(url, this.limits.egressPolicy, d.signal)
      } catch (error: unknown) {
        this.emitAudit({
          phase: 'destination',
          decision: auditDecision(error),
          url: redactUrlForAudit(url.toString()),
          hostname,
          reason: auditReason(error),
        })
        throw error
      }
      this.emitAudit({
        phase: 'destination',
        decision: 'allow',
        url: redactUrlForAudit(url.toString()),
        hostname,
        resolvedAddresses: addresses.map(address => address.address),
      })
      response = await requestWithNodeHttp({
        url,
        addresses,
        signal: d.signal,
        headers: { ...input.headers, 'user-agent': this.limits.userAgent },
        egressPolicy: this.limits.egressPolicy,
        method: input.method,
        ...input.body === undefined ? {} : { body: input.body },
      })
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel()
        throw new WebError('redirects are not followed for credentialed API requests', 'WEB_REDIRECT_BLOCKED')
      }
      const { bytes } = await readCappedResponse(response, this.limits.maxResponseBytes, d.signal)
      const body = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(body).set(bytes)
      this.emitAudit({
        phase: 'complete',
        decision: 'allow',
        url: redactUrlForAudit(url.toString()),
        hostname,
        statusCode: response.status,
        responseBytes: bytes.byteLength,
        durationMs: elapsedMs(startedAt),
      })
      const fetchBody = response.status === 204 || response.status === 205 || response.status === 304 ? null : body
      return new Response(fetchBody, { status: response.status, statusText: response.statusText, headers: response.headers })
    } catch (error: unknown) {
      const translated = translateAbortOrNetwork(error, d.signal)
      this.emitAudit({
        phase: 'failure',
        decision: auditDecision(translated),
        url: redactUrlForAudit(url?.toString() ?? input.url),
        ...url === undefined ? {} : { hostname: stripIpv6Brackets(url.hostname) },
        ...response === undefined ? {} : { statusCode: response.status },
        reason: auditReason(translated),
        durationMs: elapsedMs(startedAt),
      })
      throw translated
    }
  }

  /** Send one redacted observation without making transport telemetry affect a request. */
  private emitAudit(event: HttpFetchAuditEvent): void {
    emitAuditSafely(this.auditSink, event)
  }
}

/**
 * Dependencies replaced only by deterministic package tests.
 * @internal
 */
export interface HttpFetchProviderOptions {
  /** Resolve all A/AAAA records for a hostname. Defaults to `dns.promises.lookup(..., all: true)`. */
  readonly resolveHost?: (hostname: string) => Promise<readonly LookupAddress[]>
  /** Make the request after validation. Defaults to the pinned Node HTTP(S) transport. */
  readonly transport?: HttpFetchTransport
  /** Capture audit events in deterministic tests; deployment wiring uses the constructor sink. */
  readonly audit?: HttpFetchAuditSink
}

const TEST_PROVIDER_OPTIONS = new WeakMap<HttpFetchProvider, HttpFetchProviderOptions>()

/** Stable id this provider registers under. */
export const LOCAL_FETCH_PROVIDER_ID = 'http'

/** The anonymous public HTTP(S) fetch provider. */
export class HttpFetchProvider implements WebFetchProvider {
  readonly id = LOCAL_FETCH_PROVIDER_ID

  private readonly limits: ResolvedHttpFetchLimits

  /**
   * Create a provider with resource limits. The plugin always uses the platform
   * resolver and the pinned Node transport; deterministic seams are available
   * only through the unbundled test factory below.
   *
   * @param limits - validated resource, redirect, and egress limits.
   * @param audit - optional structured observation sink; it receives redacted fields only.
   */
  constructor(limits: HttpFetchLimits, private readonly auditSink: HttpFetchAuditSink = () => {}) {
    this.limits = resolveHttpFetchLimits(limits)
  }

  /** No credentials to check — an anonymous public fetcher is always usable. */
  available(): boolean {
    return true
  }

  async fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult> {
    if (signal?.aborted) throw new WebError('web fetch aborted', 'WEB_ABORTED')

    // One signal stops both the request and body read. The deadline's TimeoutReason later
    // distinguishes this provider's timeout from caller or outer-deadline cancellation.
    using d = deadline(signal, this.limits.timeoutMs, 'WEB_FETCH_TIMEOUT')
    const startedAt = performance.now()
    this.emitAudit({ phase: 'start', decision: 'allow', url: redactUrlForAudit(request.url) })
    try {
      const outcome = await this.followAndRead(request.url, d.signal)
      this.emitAudit({
        phase: 'complete',
        decision: 'allow',
        url: redactUrlForAudit(outcome.result.url),
        statusCode: outcome.result.statusCode,
        responseBytes: outcome.responseBytes,
        durationMs: elapsedMs(startedAt),
      })
      return outcome.result
    } catch (error: unknown) {
      this.emitAudit({
        phase: 'failure',
        decision: error instanceof WebError && error.code === 'WEB_BLOCKED_URL' ? 'block' : 'error',
        url: redactUrlForAudit(request.url),
        reason: auditReason(error),
        durationMs: elapsedMs(startedAt),
      })
      throw error
    }
  }

  /** Follow same-origin redirects up to the hop cap, then read the final response. */
  private async followAndRead(initialUrl: string, signal: AbortSignal): Promise<HttpFetchReadResult> {
    let currentUrl = validateFetchUrl(initialUrl, this.limits.maxUrlLength, this.limits.egressPolicy)
    let addresses = await this.resolveDestination(currentUrl, signal)
    let redirectsFollowed = 0

    for (;;) {
      const response = await this.requestOnce(currentUrl, addresses, signal)

      if (isRedirectStatus(response.status)) {
        const sourceUrl = redactUrlForAudit(currentUrl.toString())
        const redirectHop = redirectsFollowed + 1
        // Enforce the redirect budget before resolving or validating the next hop.
        if (redirectsFollowed >= this.limits.maxRedirects) {
          await response.body?.cancel()
          this.emitAudit({
            phase: 'redirect',
            decision: 'block',
            url: sourceUrl,
            sourceUrl,
            redirectHop,
            redirectStatusCode: response.status,
            reason: 'WEB_REDIRECT_BLOCKED',
          })
          throw new WebError(`exceeded the maximum of ${this.limits.maxRedirects} redirects`, 'WEB_REDIRECT_BLOCKED')
        }
        const location = response.headers.get('location')
        if (location === null) {
          // A redirect status with no Location is not a usable resource. Cancel
          // the (possibly streaming) body before throwing so no socket leaks.
          await response.body?.cancel()
          this.emitAudit({
            phase: 'redirect',
            decision: 'error',
            url: sourceUrl,
            sourceUrl,
            redirectHop,
            redirectStatusCode: response.status,
            reason: 'WEB_PROVIDER_ERROR',
          })
          throw new WebError(`redirect response (HTTP ${response.status}) without a Location header`, 'WEB_PROVIDER_ERROR')
        }
        let target: URL
        try {
          target = resolveRedirect(location, currentUrl)
        } catch (error: unknown) {
          /* v8 ignore next 2 -- URL resolution against a valid current URL cannot throw. */
          await response.body?.cancel()
          /* v8 ignore next -- the preceding URL resolution guard is unreachable for a valid base. */
          throw error
        }
        // Re-validate the target against the same transport hygiene a direct request gets: a
        // redirect must not be a back door to a credentialed, non-http(s), or over-long URL
        // that validateFetchUrl would reject.
        let validatedTarget: URL
        try {
          validatedTarget = validateFetchUrl(target.toString(), this.limits.maxUrlLength, this.limits.egressPolicy)
          if (!isSameOrigin(validatedTarget, currentUrl)) {
            const targetUrl = redactUrlForAudit(validatedTarget.toString())
            this.emitAudit({
              phase: 'redirect',
              decision: 'block',
              url: targetUrl,
              sourceUrl,
              targetUrl,
              redirectHop,
              redirectStatusCode: response.status,
              reason: 'WEB_REDIRECT_BLOCKED',
            })
            throw new WebError(
              'cross-origin redirects are not followed automatically; retry against the target URL directly',
              'WEB_REDIRECT_BLOCKED',
            )
          }
          await response.body?.cancel()
          addresses = await this.resolveDestination(validatedTarget, signal)
          this.emitAudit({
            phase: 'redirect',
            decision: 'allow',
            url: redactUrlForAudit(validatedTarget.toString()),
            sourceUrl,
            targetUrl: redactUrlForAudit(validatedTarget.toString()),
            redirectHop,
            redirectStatusCode: response.status,
            hostname: validatedTarget.hostname,
            resolvedAddresses: addresses.map(address => address.address),
          })
        } catch (error: unknown) {
          await response.body?.cancel()
          throw error
        }
        currentUrl = validatedTarget
        redirectsFollowed++
        continue
      }

      return await this.readBody(response, currentUrl, signal)
    }
  }

  private async resolveDestination(url: URL, signal: AbortSignal): Promise<readonly ResolvedAddress[]> {
    const hostname = stripIpv6Brackets(url.hostname)
    try {
      const family = isIP(hostname)
      const rawAddresses: readonly LookupAddress[] = family === 4 || family === 6
        ? [{ address: hostname, family }]
        : await this.resolveHostWithAbort(hostname, signal)
      const addresses = validateResolvedAddresses(rawAddresses, this.limits.egressPolicy, hostname)
      this.emitAudit({
        phase: 'destination',
        decision: 'allow',
        url: redactUrlForAudit(url.toString()),
        hostname,
        resolvedAddresses: addresses.map(address => address.address),
      })
      return addresses
    } catch (error: unknown) {
      this.emitAudit({
        phase: 'destination',
        decision: error instanceof WebError && error.code === 'WEB_BLOCKED_URL' ? 'block' : 'error',
        url: redactUrlForAudit(url.toString()),
        hostname,
        reason: auditReason(error),
      })
      throw error
    }
  }

  private async resolveHostWithAbort(hostname: string, signal: AbortSignal): Promise<readonly LookupAddress[]> {
    const operation = Promise.resolve().then(() => this.resolveHost(hostname))
    // The platform resolver has no AbortSignal parameter. Attach a rejection
    // handler before racing it so a late DNS failure cannot become unhandled
    // after the request deadline has already settled.
    /* v8 ignore next -- this handler only runs for a late DNS rejection after the caller has timed out. */
    void operation.catch(() => {})
    try {
      return await withAbort(operation, signal)
    } catch (error: unknown) {
      throw translateAbortOrNetwork(error, signal)
    }
  }

  private async requestOnce(url: URL, addresses: readonly ResolvedAddress[], signal: AbortSignal): Promise<Response> {
    try {
      return await this.getTransport().request({
        url,
        addresses,
        headers: {
          'user-agent': this.limits.userAgent,
          'accept': 'text/html,application/xhtml+xml,text/*;q=0.9,application/json;q=0.8',
        },
        egressPolicy: this.limits.egressPolicy,
        signal,
      })
    } catch (error: unknown) {
      throw translateAbortOrNetwork(error, signal)
    }
  }

  private async resolveHost(hostname: string): Promise<readonly LookupAddress[]> {
    const override = TEST_PROVIDER_OPTIONS.get(this)?.resolveHost
    return override === undefined
      ? await dnsLookup(hostname, { all: true, order: 'verbatim' })
      : await override(hostname)
  }

  private getTransport(): HttpFetchTransport {
    return TEST_PROVIDER_OPTIONS.get(this)?.transport ?? NODE_HTTP_TRANSPORT
  }

  /** Read, byte-cap, classify, and decode the final response body. */
  private async readBody(response: Response, finalUrl: URL, signal: AbortSignal): Promise<HttpFetchReadResult> {
    const contentType = response.headers.get('content-type')
    const kind = classifyContentType(contentType)
    if (kind === undefined) {
      await response.body?.cancel()
      throw new WebError(`unsupported content type "${contentType ?? 'unknown'}"`, 'WEB_UNSUPPORTED_CONTENT_TYPE')
    }

    // Resolve the decoder BEFORE reading the body so an unsupported charset
    // fails without consuming the stream — but cancel the body on that failure
    // so the socket does not leak (matching the unsupported-content-type path).
    let decoder: TextDecoder
    try {
      decoder = decoderForCharset(parseCharset(contentType))
    } catch (error: unknown) {
      await response.body?.cancel()
      throw error
    }
    const { bytes, truncatedByBytes } = await this.readCapped(response, signal)
    const decoded = decoder.decode(bytes)
    const truncatedByChars = decoded.length > this.limits.maxBodyChars
    const content = truncatedByChars ? decoded.slice(0, this.limits.maxBodyChars) : decoded
    const body: WebFetchBody = kind === 'html' ? { kind: 'html', content } : { kind: 'text', content }

    return {
      responseBytes: bytes.byteLength,
      result: {
        url: finalUrl.toString(),
        statusCode: response.status,
        body,
        truncated: truncatedByBytes || truncatedByChars,
      },
    }
  }

  /** Send one redacted observation without making telemetry failures affect retrieval. */
  private emitAudit(event: HttpFetchAuditEvent): void {
    emitAuditSafely(TEST_PROVIDER_OPTIONS.get(this)?.audit ?? this.auditSink, event)
  }

  /**
   * Read the response stream up to `maxResponseBytes`. A `Content-Length` over
   * the cap rejects immediately with `WEB_FETCH_TOO_LARGE`; a stream that grows
   * past the cap is cut short (`truncatedByBytes`) rather than rejected, so a
   * server that under-reports still yields a bounded usable body.
   */
  private async readCapped(response: Response, signal: AbortSignal): Promise<{ bytes: Uint8Array; truncatedByBytes: boolean }> {
    return await readCappedResponse(response, this.limits.maxResponseBytes, signal)
  }
}

/**
 * Create a provider with deterministic resolver or transport seams for package
 * tests. This helper is intentionally absent from the package barrel and is
 * not part of the deployed plugin API.
 * @internal
 * @param limits - validated resource and redirect limits.
 * @param options - deterministic test-only dependency replacements.
 * @returns a provider backed by the supplied test dependencies.
 */
export function createHttpFetchProviderForTests(
  limits: HttpFetchLimits,
  options: HttpFetchProviderOptions = {},
): HttpFetchProvider {
  const provider = new HttpFetchProvider(limits)
  TEST_PROVIDER_OPTIONS.set(provider, options)
  return provider
}

/** HTTP redirect status codes that carry a `Location`. */
function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

/** Resolve a (possibly relative) `Location` against the current URL. */
function resolveRedirect(location: string, base: URL): URL {
  try {
    return new URL(location, base)
  } catch (error: unknown) {
    /* v8 ignore next 2 -- URL resolution against a valid absolute base effectively never throws; defensive guard. */
    throw new WebError('invalid redirect Location', 'WEB_PROVIDER_ERROR', { cause: error })
  }
}

/**
 * Translate a thrown fetch/stream error into a `WebError`, classified by the
 * deadline signal rather than the thrown value (which differs by phase: the
 * request transport rejects with its abort reason, while the read-phase
 * stream can surface a bare abort error). `timeoutOf(signal, 'WEB_FETCH_TIMEOUT')`
 * recovering OUR reason means our timeout fired (`WEB_FETCH_TIMEOUT`); any other
 * abort — an upstream cancel, or a foreign/outer deadline's timeout under
 * nesting — is `WEB_ABORTED`; a throw with the signal NOT aborted is a
 * transport/network failure (`WEB_PROVIDER_ERROR`).
 */
function translateAbortOrNetwork(error: unknown, signal: AbortSignal): WebError {
  if (error instanceof WebError) return error
  const timeout = timeoutOf(signal, 'WEB_FETCH_TIMEOUT')
  if (timeout !== undefined) return new WebError('web fetch timed out', 'WEB_FETCH_TIMEOUT')
  if (signal.aborted) return new WebError('web fetch aborted', 'WEB_ABORTED')
  // Do not attach arbitrary resolver/socket errors: their messages can echo a
  // request path, credentials, or query values supplied by the caller.
  return new WebError('web fetch failed', 'WEB_PROVIDER_ERROR')
}

/** Redact URL credentials, query values, and fragments before audit emission. */
function redactUrlForAudit(input: string): string {
  try {
    const url = new URL(input)
    if (url.username.length > 0 || url.password.length > 0) {
      url.username = 'REDACTED'
      url.password = 'REDACTED'
    }
    for (const key of url.searchParams.keys()) url.searchParams.set(key, 'REDACTED')
    if (url.hash.length > 0) url.hash = '#REDACTED'
    return url.toString()
  } catch {
    return '[invalid URL]'
  }
}

/** Expose elapsed time without leaking request-specific transport details. */
function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt))
}

/** Keep audit failure reasons on the stable provider error vocabulary. */
function auditReason(error: unknown): string {
  /* v8 ignore next -- every provider failure is normalized to WebError before audit emission. */
  return error instanceof WebError ? error.code : 'WEB_PROVIDER_ERROR'
}

/** Classify only policy failures as blocks; all other failures are transport errors. */
function auditDecision(error: unknown): 'block' | 'error' {
  return error instanceof WebError && (error.code === 'WEB_BLOCKED_URL' || error.code === 'WEB_REDIRECT_BLOCKED')
    ? 'block'
    : 'error'
}

/** Keep audit sinks observational: a logging failure cannot change a request result. */
function emitAuditSafely(sink: HttpFetchAuditSink, event: HttpFetchAuditEvent): void {
  try {
    sink(event)
  } catch {
    // Observability extensions are best effort and must not alter the network decision.
  }
}

/** Resolve every address before a credentialed request and fail closed on policy errors. */
async function resolveHardenedDestination(
  url: URL,
  egressPolicy: EgressPolicy,
  signal: AbortSignal,
): Promise<readonly ResolvedAddress[]> {
  const hostname = stripIpv6Brackets(url.hostname)
  const family = isIP(hostname)
  const operation = family === 4 || family === 6
    ? Promise.resolve<readonly LookupAddress[]>([{ address: hostname, family }])
    : dnsLookup(hostname, { all: true, order: 'verbatim' })
  // DNS promises cannot be cancelled; consume a late rejection after the
  // caller's deadline has already settled so it cannot become unhandled.
  void operation.catch(() => {})
  try {
    const rawAddresses = await withAbort(operation, signal)
    return validateResolvedAddresses(rawAddresses, egressPolicy, hostname)
  } catch (error: unknown) {
    throw translateAbortOrNetwork(error, signal)
  }
}

/** Read one API response with the same declared-length and streaming byte cap as page fetches. */
async function readCappedResponse(
  response: Response,
  maxResponseBytes: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; truncatedByBytes: boolean }> {
  const declared = response.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (Number.isFinite(length) && length > maxResponseBytes) {
      await response.body?.cancel()
      throw new WebError(`response exceeds the maximum of ${maxResponseBytes} bytes`, 'WEB_FETCH_TOO_LARGE')
    }
  }
  if (response.body === null) return { bytes: new Uint8Array(0), truncatedByBytes: false }
  const chunks: Uint8Array[] = []
  let total = 0
  let truncatedByBytes = false
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const remaining = maxResponseBytes - total
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining))
        total += remaining
        truncatedByBytes = true
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } catch (error: unknown) {
    throw translateAbortOrNetwork(error, signal)
  } finally {
    await reader.cancel().catch(() => {
      // The response is already bounded and no further consumer can use it.
    })
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { bytes, truncatedByBytes }
}

/** Default transport: connect to one literal address from the validated destination set. */
const NODE_HTTP_TRANSPORT: HttpFetchTransport = { request: requestWithNodeHttp }

/** Make one HTTP or HTTPS request without allowing the platform to resolve the hostname again. */
async function requestWithNodeHttp(input: HttpFetchTransportRequest): Promise<Response> {
  const address = input.addresses[0]
  /* v8 ignore next -- resolveDestination validates a non-empty address set before every request. */
  if (address === undefined) throw new WebError('destination did not resolve to an address', 'WEB_PROVIDER_ERROR')
  const hostname = stripIpv6Brackets(input.url.hostname)
  const port = Number(input.url.port || (input.url.protocol === 'https:' ? 443 : 80))
  const path = `${input.url.pathname}${input.url.search}`
  if (input.url.protocol === 'https:') {
    return await requestHttps(input, address, hostname, port, path)
  }
  return await requestHttp(input, address, hostname, port, path)
}

type PinnedResponseCallback = (response: IncomingMessage) => void

type PinnedRequestFunction<Options> = (options: Options, callback: PinnedResponseCallback) => ClientRequest

/** Issue one request with a peer-validated pinned agent. */
async function requestHttp(
  input: HttpFetchTransportRequest,
  address: ResolvedAddress,
  hostname: string,
  port: number,
  path: string,
): Promise<Response> {
  const agent = new PinnedHttpAgent(address, port, input.egressPolicy, hostname)
  const request = (options: ClientRequestArgs, callback: PinnedResponseCallback): ClientRequest => httpRequest(options, callback)
  return await requestPinned(input, agent, request, {
    hostname,
    port,
    path,
    method: input.method ?? 'GET',
    headers: input.headers,
    agent,
    signal: input.signal,
  })
}

/** Issue one HTTPS request while retaining the URL hostname for certificate/SNI checks. */
async function requestHttps(
  input: HttpFetchTransportRequest,
  address: ResolvedAddress,
  hostname: string,
  port: number,
  path: string,
): Promise<Response> {
  const agent = new PinnedHttpsAgent(address, port, input.egressPolicy, hostname)
  const request = (options: HttpsRequestOptions, callback: PinnedResponseCallback): ClientRequest => httpsRequest(options, callback)
  return await requestPinned(input, agent, request, {
    hostname,
    servername: hostname,
    port,
    path,
    method: input.method ?? 'GET',
    headers: input.headers,
    agent,
    signal: input.signal,
  })
}

async function requestPinned<Options>(
  input: HttpFetchTransportRequest,
  agent: { destroy(): void },
  request: PinnedRequestFunction<Options>,
  options: Options,
): Promise<Response> {
  return await new Promise<Response>((resolve, reject) => {
    const state = { settled: false }
    try {
      const nodeRequest = request(options, (response) => {
        state.settled = true
        try {
          resolve(responseToFetch(response))
        } catch (error: unknown) {
          /* v8 ignore next 2 -- Node only invokes this callback with a parsed response. */
          response.destroy()
          /* v8 ignore next -- Node only invokes this callback with a parsed response. */
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      })
      nodeRequest.once('error', (error) => {
        agent.destroy()
        /* v8 ignore next -- a request error after its response is settled cannot change the result. */
        if (!state.settled) reject(error instanceof Error ? error : new Error(String(error)))
      })
      nodeRequest.end(input.body)
    } catch (error: unknown) {
      /* v8 ignore next 2 -- validated URL fields and the Node agent make this synchronous call safe. */
      agent.destroy()
      /* v8 ignore next -- validated URL fields and the Node agent make this synchronous call safe. */
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

interface PinnedConnectionState {
  settled: boolean
}

type PinnedConnectionCallback = (error: Error | null, socket: Duplex) => void

/** Fail one pinned socket exactly once before handing it to the request writer. */
function failPinnedConnection(
  state: PinnedConnectionState,
  socket: Duplex,
  callback: PinnedConnectionCallback,
  error: Error,
): void {
  /* v8 ignore next -- a pinned socket reports at most one terminal error before settlement. */
  if (state.settled) return
  state.settled = true
  socket.destroy()
  callback(error, socket)
}

/** HTTP agent that validates the TCP peer before handing the socket to Node's request writer. */
class PinnedHttpAgent extends HttpAgent {
  constructor(
    private readonly address: ResolvedAddress,
    private readonly port: number,
    private readonly egressPolicy: EgressPolicy,
    private readonly hostname: string,
  ) {
    super({ keepAlive: false, maxSockets: 1 })
  }

  override createConnection(
    _options: ClientRequestArgs,
    callback?: (error: Error | null, socket: Duplex) => void,
  ): Duplex | null | undefined {
    return createPinnedSocket(this.address, this.port, this.egressPolicy, this.hostname, callback)
  }
}

/** HTTPS agent that performs the same peer check before starting TLS. */
class PinnedHttpsAgent extends HttpsAgent {
  constructor(
    private readonly address: ResolvedAddress,
    private readonly port: number,
    private readonly egressPolicy: EgressPolicy,
    private readonly hostname: string,
  ) {
    super({ keepAlive: false, maxSockets: 1 })
  }

  override createConnection(
    options: HttpsRequestOptions,
    callback?: (error: Error | null, socket: Duplex) => void,
  ): Duplex | null | undefined {
    /* v8 ignore next -- Node's https.Agent always supplies its connection callback. */
    if (callback === undefined) throw new Error('pinned connection callback is required')
    const socket = netConnect({ host: this.address.address, port: this.port, family: this.address.family })
    const state = { settled: false }
    const fail = failPinnedConnection.bind(undefined, state, socket, callback)
    socket.once('error', fail)
    socket.once('connect', () => {
      if (!isAllowedPeerAddress(this.address, socket.remoteAddress, this.egressPolicy, this.hostname)) {
        fail(new WebError('connection peer is blocked by the egress policy', 'WEB_BLOCKED_URL'))
        return
      }
      socket.off('error', fail)
      try {
        /* v8 ignore next -- the provider always supplies servername, so the fallback fields are not used. */
        const tlsOptions = { socket, servername: stripIpv6Brackets(options.servername ?? options.hostname ?? options.host ?? '') }
        const secureSocket = tlsConnect(tlsOptions)
        state.settled = true
        callback(null, secureSocket)
      } catch (error: unknown) {
        /* v8 ignore next -- node:tls reports Error instances for setup failures. */
        fail(error instanceof Error ? error : new Error('TLS connection failed'))
      }
    })
    return undefined
  }
}

/** Create a TCP socket that cannot be handed to the request writer before peer validation. */
function createPinnedSocket(
  address: ResolvedAddress,
  port: number,
  egressPolicy: EgressPolicy,
  hostname: string,
  callback?: (error: Error | null, socket: Duplex) => void,
): Duplex | null | undefined {
  /* v8 ignore next -- Node's http.Agent always supplies its connection callback. */
  if (callback === undefined) throw new Error('pinned connection callback is required')
  const socket = netConnect({ host: address.address, port, family: address.family })
  const state = { settled: false }
  const fail = failPinnedConnection.bind(undefined, state, socket, callback)
  socket.once('error', fail)
  socket.once('connect', () => {
    if (!isAllowedPeerAddress(address, socket.remoteAddress, egressPolicy, hostname)) {
      fail(new WebError('connection peer is blocked by the egress policy', 'WEB_BLOCKED_URL'))
      return
    }
    state.settled = true
    socket.off('error', fail)
    callback(null, socket)
  })
  return undefined
}

/** Convert a Node response into the Fetch response used by the existing body pipeline. */
function responseToFetch(response: IncomingMessage): Response {
  const status = response.statusCode
  /* v8 ignore next 2 -- Node's HTTP parser supplies a defined status in this callback. */
  if (status === undefined || status < 200 || status > 599) {
    response.destroy()
    throw new WebError('invalid HTTP response status', 'WEB_PROVIDER_ERROR')
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(response.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item)
    /* v8 ignore start -- Node's response headers expose string or string[] values here. */
    } else if (value !== undefined) {
      headers.set(name, value)
    }
    /* v8 ignore stop */
  }
  if (status === 204 || status === 205 || status === 304) {
    response.resume()
    return new Response(null, { status, headers })
  }
  return new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers })
}

/** Remove URL brackets before passing a hostname or address to Node's socket APIs. */
function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

/** Race a non-cancellable DNS operation against the provider signal. */
async function withAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  /* v8 ignore next -- the provider's initial signal check handles caller cancellation before DNS starts. */
  if (signal.aborted) throw signal.reason ?? new Error('operation aborted')
  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      /* v8 ignore next -- native AbortSignal always supplies a reason after abort. */
      reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason ?? 'operation aborted')))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([operation, aborted])
  } finally {
    /* v8 ignore next -- the Promise executor assigns onAbort synchronously. */
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort)
  }
}
