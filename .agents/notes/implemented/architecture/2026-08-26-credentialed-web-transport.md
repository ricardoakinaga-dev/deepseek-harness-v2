# Agent Note: Shared hardened transport for credentialed web providers

Status: implemented

English | [中文](2026-08-26-credentialed-web-transport.zh.md)

## Problem

Credentialed search adapters previously owned their own HTTP calls, so the anonymous fetch provider's DNS pinning, egress policy, byte cap, and redirect behavior did not protect authenticated requests.

## Decision

`@deepseek-ai/dsh-web-transport` defines `ctx.webTransport`. The Node implementation mounted by `dsh-web-fetch-http` validates all DNS answers, blocks unsafe destinations, pins the connected peer, applies request and response limits, sends a fixed user agent, and rejects every redirect. DeepSeek, Exa, and Perplexity adapters inject this capability and no longer call platform `fetch()` directly. The interface accepts only bounded GET and POST requests; adapters retain credential resolution and response parsing.

The anonymous `ctx.web` fetch provider keeps its same-origin redirect-following behavior because it sends no ambient credentials. Authenticated providers use the no-redirect transport path and surface redirect responses as provider errors.

## Alternatives considered

**Keep one HTTP client in every search adapter.** Rejected because each adapter would need to reproduce DNS, peer, redirect, timeout, and response limits, and one missed path would reopen SSRF.

**Reuse platform `fetch()` after validating DNS.** Rejected because the platform may resolve the hostname again after validation, leaving a rebinding window.

**Make the transport a web-runtime method.** Rejected because provider-neutral egress is a separate capability with independent implementations, and the web provider registry should not own HTTP client details.

## Consequences

Authenticated search traffic shares the hardened egress policy and cannot forward credentials through redirects. A deployment must mount `web-fetch-http` before credentialed search providers; absent transport is a loud provider-unavailable error. The Node implementation is not a process sandbox and the configured API endpoint remains trusted deployment authority.
