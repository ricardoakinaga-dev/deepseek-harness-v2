/**
 * downloads domain contract: host-only download surfaces — the GET-download
 * channel family, the mirror of the SSE-stream `events` domain. No wire
 * envelope: the carrier's GET routes answer these directly, and the browser
 * `IApiClient` never exposes them.
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Request fields shared by the host-only session-log download implementation. */
export interface SessionLogRequest {
  /** Root session whose artifact and descendants may be exported. */
  readonly sessionId: SessionId
  /** Whether the archive includes every descendant in the session lineage. */
  readonly includeDescendants?: boolean
}

/**
 * Caller and carrier facts supplied by the HTTP fetch handler.
 * `agentId` is the shared Agent/Session identity resolved by the Host.
 */
export interface SessionLogExportCaller {
  /** Shared Agent/Session identity of the caller. */
  readonly agentId: SessionId
  /** The only carrier that exposes the session export route. */
  readonly transport: 'http'
  /** Validated Host authority from the HTTP request. */
  readonly host: string
}

/** Host-only download surfaces (no wire envelope; absent from IApiClient). */
export interface DownloadsApi {
  /**
   * Stream one session-log ZIP — the root artifact verbatim plus each subagent
   * descendant's — as an attachment response. The carrier's GET route answers
   * this directly; the browser never calls it.
   * @param request - the root session id and whether to include descendants.
   * @param signal - cancellation for the underlying reads.
   * @param caller - HTTP caller identity and carrier facts. The fetch handler
   * always supplies this value; trusted same-process callers may omit it for
   * pre-release compatibility.
   * @returns the ZIP attachment response; unauthorized HTTP callers answer
   * 403, missing services answer 500, and a missing root session 404 before any
   * byte is produced.
   */
  sessionLog(
    request: SessionLogRequest,
    signal: AbortSignal,
    caller?: SessionLogExportCaller,
  ): Promise<Response>
}
