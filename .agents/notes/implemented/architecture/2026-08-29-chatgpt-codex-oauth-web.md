# Agent Note: ChatGPT/Codex OAuth in the Web Harness

Status: implemented

English | [中文](2026-08-29-chatgpt-codex-oauth-web.zh.md)

## Problem

The installed `openai-codex` provider already knew how to speak the Codex Responses API, but the Harness Web configuration plane had no complete way to obtain its ChatGPT grant. A browser login needs a Host-owned loopback callback, a device-code option for headless use, durable refresh state, and a page that can render a human-paced prompt without putting tokens or answers into generic events.

## Decision

`dsh-llm-pi-ai` registers the `llm-pi-ai/openai-codex` authorization flow before a provider profile exists. Its browser method uses the Codex OAuth client id, PKCE, a fresh state, and the fixed `http://localhost:1455/auth/callback` redirect. The Host callback listener accepts only GET requests for the expected path, loopback host, matching state, and a bounded URL; the alternate prompt accepts only a complete redirect URL with the same origin and state. The device method uses the Codex user-code and polling endpoints, with bounded responses, cancellation, and the provider's pending/slow-down statuses.

The authorization controller keeps attempts in Host memory. `authorization.start` returns a redacted starting view, and notices/prompts travel as private `host/authorization-updated` frames to the socket that started the attempt. `authorization.list` is also socket-bound and filters the baseline by lease. Responses require the current prompt id, selected option, and a non-empty answer; the answer is never logged or copied into a view. Closing the socket cancels its attempts, and logout removes only the provider-owned local record.

Successful token exchanges must include the ChatGPT account id claim and are written through the existing pi-ai credential store. The Codex provider route uses the same bounded refresh function, and login/refresh writes remain inside the record provider's cross-process mutation lock. `credentials-local` stores grant payloads as authenticated AES-256-GCM envelopes with an owner-only sidecar key, migrates legacy clear grants once at boot, and fails closed on a missing or tampered key or envelope.

The Models page renders a dedicated ChatGPT/Codex card. It supports browser and device notices, select/text/secret prompts, cancellation, retry, and local logout. After authorization it materializes the dormant catalog profile through a revision-checked settings mutation, so a successful sign-in is immediately selectable without a second configuration pass.

## Alternatives considered

**Expose pi-ai's login through the ordinary HTTP API.** Rejected: a long-lived browser callback and prompt would be disconnected from the issuing page, and another local page could read or answer its transient state.

**Persist attempts and prompt answers.** Rejected: only the provider grant needs durability; attempt state is recoverable by starting again, while persisting an answer would enlarge the secret surface without helping token refresh.

**Keep grants in clear YAML or use a new token store.** Rejected: the existing credential seam already owns record writes and refresh serialization. Encrypting only provider-owned grant payloads preserves that API while protecting an exposed YAML copy; an OS keychain remains a separate future provider for stronger same-UID isolation.

## Consequences

The browser path depends on local port `1455` while a login is active and requires the Host WebSocket to remain connected. A browser reload or Host restart abandons the transient attempt but never leaves a pending prompt in the durable session log. The local credentials document now has a sibling key file that must be backed up and protected together. The OAuth client id and provider endpoints follow the installed Codex protocol; if that upstream protocol changes, this adapter must be updated with it.

## Verification

- Codex OAuth tests cover PKCE callback completion, state validation, callback response headers, device-code pending polling, token refresh, and cancellation.
- Credential-local tests cover encrypted writes, owner-only permissions, legacy migration, missing sidecars, tampered envelopes, and all existing watcher/lock behavior.
- Host API and Connection tests cover asynchronous start, prompt response, logout, per-socket list filtering, private frames, foreign-attempt rejection, and disconnect cancellation.
- Existing Models UI, authorization, LLM, API, and Connection suites remain green after the new flow and protected transport are composed.
