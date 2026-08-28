# Agent Note: Public HTTP egress policy

Status: implemented

English | [中文](2026-08-26-public-http-egress-policy.zh.md)

## Problem

The anonymous HTTP fetch provider had to prevent SSRF while remaining useful for public retrieval. The security decision covers destination classification, DNS rebinding, redirect revalidation, deployment-specific egress policy, and durable logging of model-supplied URLs.

## Decision

The provider validates direct literal destinations before any network operation and resolves every hostname to all A and AAAA results before each request. It rejects any blocked result, including a mixed public/private answer, and classifies IPv4, IPv6, IPv4-mapped, metadata, reserved, and special-use ranges. Same-origin redirect targets are parsed, checked, resolved, and classified again before the next request; each redirect emits a redacted audit event with source and target URLs, hop number, response status, and (when allowed) the validated hostname and addresses.

The resolved `egressPolicy` defaults to public internet only. It supports exact `allowedHosts` and `blockedHosts`, `allowedCidrs` and `blockedCidrs`, and separate `allowPublicInternet` and `allowPrivateNetworks` controls. Blocked CIDRs take precedence over allowed CIDRs; loopback, link-local, metadata, multicast, reserved, and other hard safety ranges remain blocked even when private networks are enabled or a CIDR is allowlisted. The same resolved policy is applied to DNS results and the connected peer.

The default Node transport connects to the selected validated literal address instead of resolving the URL hostname again. It checks the connected peer before handing the socket to the HTTP or HTTPS request, retains the URL hostname for the HTTP `Host` header and HTTPS SNI/certificate validation, and does not reuse the connection. The existing scheme, credential, response, cancellation, content-type, and redirect limits remain in force. Validation and transport errors do not echo the raw URL or query values.

The resolver and transport seams used by deterministic tests are separate from the Cordis plugin configuration. They receive the validated address set and are not part of the anonymous provider's deployment defaults; a deployment uses the pinned default transport. The public provider constructor accepts only limits; the custom-dependency factory is absent from the root package barrel and deployment config, and is available through the explicit `./testing` test subpath (or the source module for package tests). That subpath is built so plain-Node artifact fixtures do not import provider TypeScript. NAT64 well-known translation ranges are rejected alongside other IPv6 special-use ranges.

The `web_fetch` argument projector always serializes a canonical `{ url }` object after display redaction. It never preserves the model's raw JSON, so duplicate JSON keys cannot hide a secret in an earlier `url` member. The projection is used for native and Code Mode durable records while execution keeps the parsed request value.

## Alternatives considered

**Check URL strings only.** Rejected because encoded numeric addresses, DNS answers, IPv4-mapped IPv6, and redirect targets bypass a hostname-prefix check.

**Validate DNS and then use the platform `fetch()` transport.** Rejected because the platform may resolve the hostname again after validation, leaving a DNS rebinding window.

**Allow a public answer when another DNS result is private.** Rejected because resolver choice would become an implicit security decision and could select the private arm.

**Keep all allowlists outside the provider.** Rejected because deployments need a declarative, testable destination policy at the point where DNS results, redirects, and connected peers are checked; the provider still does not treat fetched content as trusted.

**Allow metadata through the general private-network switch or CIDR list.** Rejected because cloud metadata access is an SSRF target even when a deployment intentionally permits selected private services; hard safety ranges remain denied.

**Preserve raw JSON when the parsed URL is safe.** Rejected because JSON parsing keeps only the last duplicate key and can discard a secret that remains in the raw text.

## Consequences

The default provider no longer acts as a general SSRF primitive for private and special destinations. DNS rebinding and redirect re-resolution are covered by the provider-owned policy, while public addresses remain untrusted content and are not an application allowlist. Rejecting mixed answers and selecting one validated address can turn a transient DNS or connection failure into a fail-closed provider error instead of trying an unvalidated fallback.

The tool consumer projects query-bearing URLs through a display redactor before status text, cards, presentation metadata, and durable native or Code Mode argument records; the client row uses those display views rather than durable raw arguments. Incremental stream fragments for a tool with an argument projector are empty in the durable copy, and the closing assistant/tool-call records carry the complete safe projection; the current execution still receives the original parsed value. Deterministic default-socket coverage includes HTTP and HTTPS peer checks plus TLS setup failure. Every model-facing search or successful fetch result begins with `[UNTRUSTED_EXTERNAL_CONTENT]` and a fixed instruction to treat the following web content as untrusted data; its durable result metadata carries `untrustedExternalContent: true`, and replay rejects metadata without that marker. The assembled web-fetch snapshot covers that wording with a synthetic public fixture hostname and a test-only transport seam.

Focused verification covers the provider and tool integration suites, 100% per-file coverage for the web-fetch-http source, the web-fetch-http package typecheck, URL and DNS policy matrices, redirect re-resolution, mixed-answer rejection, and diagnostic redaction. The package README pair and the web capability note carry the current transport policy.
