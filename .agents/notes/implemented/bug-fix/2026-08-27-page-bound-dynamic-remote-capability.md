# Agent Note: Page-bound dynamic Remote capability

Status: implemented

English | [中文](2026-08-27-page-bound-dynamic-remote-capability.zh.md)

## Problem

Dynamic Cordis Client operations can evaluate a Host half, fetch browser source, invoke a live Host handler, and settle a pending run approval. The browser previously sent these Remote calls through ordinary HTTP. A request id correlated a pending approval but did not prove which page answered it, so another same-origin page could reuse observed approval data. The Host/Origin fence established deployment reachability, not page identity.

## Decision

Connection mints 32 random bytes after accepting each `/api/events.host` WebSocket and sends the base64url capability as that socket's first private frame. The browser carrier retains it outside business sinks and envelope observers. Every `dynamicCordisRunner/*` Remote request, including `runHostHalf` and `resolveRequestRun`, travels upstream on the same Host socket with that capability; HTTP rejects the namespace before Remote dispatch.

`HostConnectionService` stores an object-identity lease for each accepted Host socket and admits a protected request only when both the lease and echoed capability belong to that live socket. Closing the socket revokes the lease and aborts its in-flight requests. A missing or malformed capability, a token from another page, an unprotected endpoint on this uplink, or a request id without the capability fails before the dynamic Remote handler runs. The mux socket remains downlink-only, and the Host socket accepts no other Client message vocabulary.

For a model-driven run, the first valid `runHostHalf` call atomically binds its non-null approval request id to the calling lease before dispatch. A direct refusal through `resolveRequestRun` establishes the same binding when no Host start is needed. Once bound, `runHostHalf` and `resolveRequestRun` from a different lease fail before gateway dispatch even if that page uses its own valid capability and the broadcast request id. A failed first Host start releases its claim, while a successful resolution or owner-socket close releases the binding.

The dynamic Remote method signatures remain transport-independent. Direct service calls and `WebSocketDownlinks.trustedFixture(...)` are explicit same-process trust paths, so unit fixtures do not manufacture browser authority. Custom browser transport hooks without an equivalent page-bound channel fail closed for the protected namespace.

This decision extends the [dynamic package approval and ownership controls](2026-08-27-dynamic-package-capability-approval.md) and narrows the upstream exception recorded by the [WebSocket carrier decision](../architecture/2026-08-04-websocket-downlink-carrier.md).

## Alternatives considered

**Send a bearer token through an HTTP header.** Rejected because HTTP requests do not identify a browser page. A token obtained by page A could be replayed by page B, which is the failure this decision must prevent.

**Treat a request id, page-supplied id, or any valid page capability as approval authority.** Rejected because a correlation id can be observed or copied, and page B's own capability proves only that page B has a Host socket. The approval sequence instead binds the request id to the first socket that starts or refuses it.

**Add the capability to every dynamic Remote method signature.** Rejected because transport authority would leak into the runner's business API and same-process callers. Connection owns the physical socket and validates the capability before the generated Remote gateway runs.

## Consequences

A dynamic browser operation proves possession of one currently connected Host socket, not user identity or user presence. Any script executing in that page can use its own capability. Each connected page still receives run announcements and may race to become the first owner, but after one page starts or refuses an approval, other pages cannot continue that request with their own capabilities. Deployments that require user authentication need an authentication layer in addition to this page binding.

The Host event socket now carries a narrow bidirectional protocol and must retain request correlation until each response, cancellation, or disconnect. A handler that ignores its `AbortSignal` may finish work after socket loss even though its response is discarded. Custom transports cannot invoke the protected namespace until they implement equivalent page binding.

## Verification

Real WebSocket tests create two pages, prove their capabilities differ, bind a run through page A, reject page A's capability on page B, reject page B's own valid capability with the same request id for both `runHostHalf` and `resolveRequestRun`, accept page A's resolution, reject a request-id-only Host message, and return HTTP 403 for the same protected endpoint. Every adverse case asserts that the Remote handler did not run. Browser carrier tests prove the namespace does not fall back to fetch, fails before the capability frame, uses the capability-bearing socket after readiness, and keeps the capability out of envelope observers.
