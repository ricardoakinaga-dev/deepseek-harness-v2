# Agent Note: WebSocket carrier for browser downlinks

Status: implemented

English | [中文](2026-08-04-websocket-downlink-carrier.zh.md)

## Problem

The browser Web GUI has long used two SSE responses for `events.mux` and `events.host`. HTTP/1.1 browsers typically allow only about six concurrent connections per origin; each page permanently occupying two makes same-origin tabs, plugin resources, and ordinary RPCs contend for connection slots, and reaching the limit causes requests to queue rather than merely slowing them down. The RPC protocol itself is channel-independent: a constraint of the browser's physical carrier must not leak into the session/runtime object layer.

## Decision

The real browser carrier opens one independent WebSocket for each downlink stream class: `/api/events.mux` sends only `MuxFrame`, and `/api/events.host` sends only `HostFrame`. Each text message is one complete `ServerRequest` JSON document; the client continues to validate the envelope first, then the concrete frame union for that path, and passes the narrow `RpcRequest<Frame>` form to the existing `ConnectionController`. The streams retain independent lifecycles and provide no cross-stream ordering guarantee; either one ending still fails the entire connection generation and rebuilds it under the existing backoff policy.

The mux WebSocket carries only the host→browser downlink. Ordinary client→host unary calls and `respond` operations for server requests continue to use `POST /api/*`. The Host WebSocket has one narrow upstream vocabulary: capability-bound dynamic Remote requests and their cancellations, as defined by the [page-bound dynamic Remote capability decision](../bug-fix/2026-08-27-page-bound-dynamic-remote-capability.md). `WebApiClient` therefore holds HTTP `fetch` for ordinary uplink and WebSocket for event delivery plus that protected exception, while the explicit fixture and `InProcessApiClient(toFetchHandler(api))` retain their same-process trust path. The in-process fetch carrier retains SSE encoding and decoding, but network GET requests to `/api/events.*` answer only Upgrade Required and do not provide a browser compatibility fallback.

## Upgrade and lifecycle boundaries

`dsh-host-webserver` provides an exact upgrade-route registration point alongside ordinary routes, dispatches Node upgrade sockets by pathname only, contains raw-socket errors, and waits for surviving upgraded connections to close during server teardown; it knows nothing about Harness frames or WebSocket messages. `dsh-client-connection` owns the WebSocket handshake, frame output, and stream cancellation, and reuses the `/api` Host/Origin trust fence before upgrade. An untrusted authority or cross-origin Origin is rejected before `ctx.apiProxy.events.*` starts.

A browser abort or socket close cancels the corresponding host stream; closing the Host socket also revokes its dynamic Remote capability and aborts requests associated with that socket. Plugin teardown waits for source iterator cleanup. If a host stream throws midway, the carrier sends one existing `stream/error` frame and then closes the socket; the client treats that frame as connection loss rather than delivering it to a business sink. The mux socket reports readiness when it opens. The Host socket reports readiness only after its private capability frame arrives, and the connection handshake also waits for the `host.describe` HTTP call before publishing connected.

## Verification

Webserver contract tests pin upgrade-pathname dispatch, duplicate-registration rejection, disposal, and teardown; connection real-network tests pin each WebSocket's trust check, frame order, stream error, close cancellation, per-socket capability uniqueness, copied-token refusal, refusal of a second socket's own capability after the first socket binds an approval, and rejection of request-id-only approval. Client tests prove that downlinks create `ws:`/`wss:` URLs, ordinary unary calls and `respond` still use HTTP `fetch`, and protected dynamic Remote calls fail closed until the Host capability arrives.

## Alternatives considered

**Multiplex mux and host over one WebSocket.** This would add a channel tag, a multiplexing queue, and a single-connection backpressure policy, and would change the existing two-stream readiness semantics. Two WebSockets already avoid the HTTP/1.1 six-connection limit while keeping this change in the physical carrier layer.

**Move every unary call and respond operation to a full-duplex WebSocket.** This would rewrite timeout, HTTP-status, trust-fence, and request-correlation behavior for methods that need no page binding. HTTP remains the ordinary uplink; only the security-sensitive dynamic Remote namespace uses the Host socket.

**Keep a network SSE fallback.** Two carriers would let the production browser path silently fork because of proxy or handshake differences and would leave the connection-limit problem in a supported branch. During prerelease, only WebSocket downlink ships; the existing reconnect behavior and connection state expose failures explicitly.

**Rely on HTTP/2 for greater connection concurrency.** The built-in development server uses plaintext Node HTTP/1.1, and a deployment's fronting proxy is not a product invariant. The physical downlink directly uses a browser primitive outside that connection pool.

## Consequences

Each Web page still has two long-lived event connections, but they no longer consume the browser's six-connection HTTP/1.1 quota. The runtime continues to consume the original two streams and retains all reconnect, stream-repair, and cross-stream unordered semantics. The Host carrier also maintains request correlation and one capability lease per socket. The cost remains one upgrade-registration surface in the webserver, a WebSocket implementation dependency in the connection package's Host half, and separate maintenance of browser WebSocket and same-process SSE codecs.
