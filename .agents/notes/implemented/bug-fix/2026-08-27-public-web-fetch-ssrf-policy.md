# Agent Note: Public web fetch destination policy

Status: implemented

English | [中文](2026-08-27-public-web-fetch-ssrf-policy.zh.md)

## Problem

The local HTTP fetch provider accepted literal loopback/private addresses and host names without inspecting DNS answers. Same-origin redirect checks prevented origin changes but did not prevent a public-looking host from resolving to an internal service, and an ordinary DNS lookup followed by an unrelated connection lookup would still allow rebinding between validation and connection.

## Decision

The provider rejects special-use IPv4 and IPv6 destinations by default, including loopback, unspecified, link-local, unique-local, multicast, documentation, benchmarking, shared-address, and IPv4-mapped ranges. Host names are resolved with all address families and fail closed if any answer is non-public. The validated records are supplied to an Undici DNS interceptor for that request, which connects to the pinned address while retaining the original host for HTTP `Host` and TLS SNI. Each redirect is validated and resolved again because it is a separate request.

`allowPrivateNetworks` is an explicit configuration escape hatch for isolated loopback fixtures and trusted local deployments. It defaults to `false` and is set only by the deterministic web snapshot and integration fixtures. It is not a substitute for a deployment egress allowlist, proxy policy, or network namespace isolation.

## Alternatives considered

**Block only literal private IPs.** Rejected because a hostname can resolve to loopback, metadata, or a private address and because the policy would still be vulnerable to DNS rebinding.

**Resolve and validate, then use the global fetcher normally.** Rejected because the connection could perform a second DNS lookup and select a different address after validation.

**Rewrite the request URL to the validated IP.** Rejected because HTTPS certificate validation and SNI would use the IP instead of the requested host, while manually rebuilding those details would duplicate transport behavior owned by Undici.

**Permit private targets by default for compatibility.** Rejected because a model-facing web tool must fail closed when an overlay accidentally enables the HTTP provider. Local fixtures opt in explicitly and visibly.

## Consequences

Public fetches perform a DNS operation before opening the HTTP connection and create a short-lived dispatcher per request. This adds bounded setup work and makes DNS failures explicit. The policy is not a complete enterprise egress control: deployments that need domain allowlists, authenticated proxies, or OS-level network isolation must add those controls outside the provider. The package tests cover special-use literals, IPv4-mapped IPv6, loopback DNS, local fixture opt-in, and the existing redirect, cancellation, size, and decoding paths.
