/**
 * Provider-neutral outbound HTTP capability used by credentialed web
 * providers. Implementations own DNS, egress, peer, timeout, redirect, and
 * response-byte policy; API adapters own credentials and wire formats.
 *
 * @module @deepseek-ai/dsh-web-transport
 */

import type { Context } from '@deepseek-ai/cordis'

/** One bounded request offered to the mounted transport provider. */
export interface WebTransportRequest {
  /** Absolute HTTP(S) endpoint. */
  readonly url: string
  /** Method supported by the API adapter. */
  readonly method: 'GET' | 'POST'
  /** Provider-owned headers. Secrets must never enter diagnostics. */
  readonly headers: Readonly<Record<string, string>>
  /** Optional UTF-8 JSON body. */
  readonly body?: string
}

/**
 * Transport capability. A request must be validated, bounded, and complete
 * before this promise resolves; a redirect response is an error for
 * credential-bearing calls and is never followed automatically.
 */
export interface WebTransport {
  /**
   * Execute one request through the mounted egress policy.
   * @param input - bounded request fields and provider-owned headers.
   * @param signal - optional cancellation signal for the request.
   * @returns the complete response returned by the transport.
   */
  request(input: WebTransportRequest, signal?: AbortSignal): Promise<Response>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Mounted provider-neutral outbound transport. */
    webTransport: WebTransport
  }
}

export type { Context }
