# Agent Note: Fail-closed admission for untrusted executable extensions

Status: implemented

English | [中文](2026-08-28-untrusted-extension-isolation-admission.zh.md)

## Problem

The extension security vocabulary distinguishes `system`, `user`, and `untrusted` trust from `in-process`, `process`, and `data-only` isolation. The loader already rejects an unimplemented process provider, but the metadata parser did not reject an executable extension that explicitly declared `untrusted` and `in-process`, leaving a dangerous combination available to a caller that assembled a permissive policy.

## Decision

`@deepseek-ai/dsh-extension-security` rejects `untrusted` plus `in-process` while parsing the security envelope. Untrusted instruction data may use `data-only`; executable untrusted code must use an enforcing process or operating-system provider. The existing `user` in-process path remains available as an explicit cooperative trust decision, the direct Linux host-runner consumer supplies one process path, and the profile loader continues to reject `process` until a profile provider owns that path; see the [Phase 5 Linux evidence note](2026-08-29-phase5-linux-evidence.md).

## Alternatives considered

**Reject the combination only in the profile loader.** Rejected because other consumers could parse and admit the same unsafe metadata without going through profile loading.

**Treat the trust label as documentation.** Rejected because an explicit trust/isolation contradiction must be mechanically rejected at the parser that owns the closed vocabulary.

**Allow the combination until process isolation ships.** Rejected because an unavailable stronger provider cannot justify admitting untrusted executable code into the host process.

## Consequences

The fail-closed rule applies consistently to every consumer of the shared manifest parser. It does not provide process isolation, reduce the authority of `user` code, or qualify native platforms; those remain separate acceptance paths and limitations.

## Verification

- `pnpm exec vitest run packages/util/extension-security/tests/extension-security.spec.ts packages/util/extension-security/tests/invariant.spec.ts`
- `pnpm run typecheck`
