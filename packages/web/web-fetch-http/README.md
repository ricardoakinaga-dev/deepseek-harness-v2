# @deepseek-ai/dsh-web-fetch-http

English | [中文](README.zh.md)

An anonymous public HTTP(S) `WebFetchProvider` for the harness [web capability seam](../web/README.md) (`ctx.web`). It retrieves a concrete URL and returns a status code plus bounded decoded content.

This is an **implementation** package: it registers a provider into `ctx.web`, it does not own the key and it does not register a model-facing tool. It is a function/namespace plugin (`inject: ['web']`).

## Responsibility split

The provider owns **safe resource retrieval**: URL validation, configurable egress policy, HTTP transport, redirect policy, a resource-backstop timeout, abort propagation, byte caps, charset decoding, content-type classification, and binary rejection. `@deepseek-ai/dsh-tool-web` owns **presentation** (HTML→markdown, truncation formatting). A non-2xx HTTP response is a *result* (status code + decoded body), not an error; `WebError` is reserved for failures to safely retrieve or represent the resource.

The provider's `timeoutMs` is a resource backstop for direct `ctx.web.fetch()` callers and misconfigured deployments, not the model-facing tool-call budget. [`dsh-tool-call-timeout-policy`](../../guard/timeout-policy/README.md) owns the `web_fetch` tool-call budget by arming `exec.signal`.

The same plugin also provides `ctx.webTransport`, the provider-neutral HTTP capability consumed by authenticated search adapters. Those adapters send bounded method, headers, and body values through the Node implementation here; they never call the platform `fetch()` directly. Credentialed requests use the same DNS/egress/peer validation, timeout, response-byte cap, and no-redirect policy, while provider packages retain ownership of credentials and response decoding.

A shipping web-tool deployment sets the provider backstop above the tool budget, so model calls normally return `TOOL_TIMEOUT`. If the outer deadline reaches the provider first, the provider reports `WEB_ABORTED` and the outer policy replaces it with `TOOL_TIMEOUT`. `WEB_FETCH_TIMEOUT` therefore identifies a direct service caller whose provider budget elapsed.

## Transport hygiene

- Accepts only `http:` and `https:` URLs; rejects credentials in URLs (`WEB_BLOCKED_URL`) and over-long/malformed URLs (`WEB_INVALID_URL`).
- The default egress policy rejects local and special destinations before contact: loopback, private, link-local, multicast, unspecified, reserved, IPv4-mapped private, and known cloud metadata addresses such as `169.254.169.254`, `168.63.129.16`, and `100.100.100.200`. `allowPrivateNetworks` can explicitly admit RFC1918, CGNAT, or IPv6 ULA ranges, but loopback, link-local, metadata, multicast, and reserved ranges remain blocked.
- Resolves every hostname to all A/AAAA results before each request. Any blocked result rejects the complete answer, so a mixed public/private response fails closed. Redirect targets are parsed, checked for same origin, resolved, and classified again before the next contact.
- Supports exact `allowedHosts`/`blockedHosts` lists and `allowedCidrs`/`blockedCidrs` lists. Host entries are normalized exact matches; blocked CIDRs take precedence over allowed CIDRs, and hard safety ranges cannot be allowlisted.
- The default Node transport connects to a validated literal address, checks the connected peer, and does not reuse the connection. It retains the URL hostname for the HTTP `Host` header and HTTPS SNI/certificate validation, preventing DNS rebinding from selecting a different peer.
- Enforces a max URL length, response byte cap (`WEB_FETCH_TOO_LARGE`), decoded body character cap, timeout (`WEB_FETCH_TIMEOUT`), and redirect hop cap.
- Propagates the caller's abort signal (`WEB_ABORTED`) into the network request and the streaming read.
- Follows only **same-origin** redirects; a cross-origin redirect fails with `WEB_REDIRECT_BLOCKED`, requiring a fresh tool call (the model of Claude Code's WebFetch).
- Sends an explicit product `User-Agent`, never a browser disguise.
- Rejects unsupported (e.g. binary) content types with `WEB_UNSUPPORTED_CONTENT_TYPE`.
- Emits structured `fetch/audit` logger records with redacted URL, destination decision, resolved addresses, duration, status, and retained response bytes; redirect records also include redacted source and target URLs, hop number, and redirect status, and an audit sink failure does not change retrieval behavior.
- The explicit `./testing` package subpath is reserved for deterministic fixtures; it is not part of the root provider barrel or Cordis deployment surface.

## Config

| Key | Default | Meaning |
|---|---|---|
| `maxUrlLength` | `2048` | Maximum accepted request URL length. |
| `maxResponseBytes` | `5_000_000` | Maximum response body size in bytes. |
| `maxBodyChars` | `100_000` | Maximum decoded body length in characters. |
| `timeoutMs` | `30_000` | Fetch timeout within Node's timer range — a resource backstop for direct `ctx.web.fetch()` callers, not the model-facing tool-call budget (that is `dsh-tool-call-timeout-policy`). |
| `maxRedirects` | `5` | Maximum same-origin redirect hops (`0` follows none). |
| `userAgent` | `deepseek-harness/…` | `User-Agent` header. |
| `egressPolicy` | public internet only | Nested `allowPublicInternet`, `allowPrivateNetworks`, exact host lists, and CIDR lists. Metadata and other hard safety ranges remain blocked. |

The numeric limits are validated at plugin construction: every cap except `maxRedirects` must be a positive finite number, and `maxRedirects` must be a non-negative integer. An invalid value throws rather than silently constructing a provider with nonsensical limits.

## Model Experience

Indirectly, through [`dsh-tool-web`](../tool-web/README.md), which places this provider's `maxBodyChars`-bounded decoded text or markdown-shaped HTML under its fetch-result wrapper and retains provider failures while redirects, headers, and transport mechanics remain hidden.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

- **Destination policy does not establish content trust** — host and CIDR lists control where the provider may connect, while public responses remain untrusted data and can contain prompt-injection instructions.
- **Only textual content decodes** — html/xhtml and `text/*`-plus-JSON/XML families; a missing `Content-Type` or any binary type throws `WEB_UNSUPPORTED_CONTENT_TYPE`, and text-extractable PDF decoding is named deferred work.
- **Charset comes only from the `Content-Type` header** (UTF-8 default) — an HTML `<meta charset>` declaration is ignored, and a declared-but-unrecognized charset label throws rather than falling back.
