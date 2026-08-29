# Agent Note: Phase 5 uses scope-bound Linux evidence

Status: implemented

English | [中文](2026-08-29-phase5-linux-evidence.zh.md)

## Problem

The process substrate and workflow recovery foundations existed without an assembled hostile-extension execution path, a cold restart proof, or a readiness record that separated local Linux evidence from universal production claims.

## Decision

The host-runner process consumer is the assembled path for untrusted executable extensions. It parses a detached security manifest, requires Linux bwrap, mounts only explicit roots, denies network access and creates a private PID namespace, delegates bounded versioned JSONL requests and process-tree cleanup to the supervisor, and refuses CPU or memory requirements that it cannot enforce. The existing VM path remains the cooperative model-facing path, and the profile loader continues to reject process bundle layers because no profile provider owns this consumer.

The workflow package owns cold recovery through versioned JSON data, registered step references, durable operation identity, lease and generation fencing, cancellation state, and safe-resume decisions. A cold host may reconstruct a registered step from its durable reference; it does not serialize executable closures, replay an unresolved non-idempotent effect, or claim distributed consensus or exactly-once external effects.

Phase 5 scripts are evidence producers, not readiness overrides. Every report binds to the current commit and non-ignored worktree fingerprint. The readiness ledger keeps Linux and universal scopes independent, treats partial or unavailable required evidence as blocked, and records provider, platform, signing, browser, key-management, and missing-brief work as explicit limits or deferred dimensions.

This note extends the [extension and skill admission metadata](2026-08-26-extension-admission.md) and [fail-closed extension admission](2026-08-28-untrusted-extension-isolation-admission.md) decisions. Those notes remain authoritative for shared manifest vocabulary and profile-loader refusal; this note owns the direct Linux process consumer and the evidence classification around it.

## Alternatives considered

**Promote a short local run or a partial isolation report to production readiness.** Rejected because wall-clock duration and enforced resource limits are acceptance conditions, not labels that a report can supply.

**Make the direct bwrap consumer the profile default immediately.** Rejected because profile composition still lacks the provider, integrity publication, and cross-platform ownership needed to admit process bundle layers.

**Recover a workflow by serializing its live closure or replaying an unknown effect.** Rejected because a closure is not a durable reference and an unresolved non-idempotent effect cannot be repeated safely.

**Use deferred provider and platform lanes as universal proof.** Rejected because a deferred lane records scope and trigger, but it cannot establish an executed capability.

## Consequences

Linux callers can execute a real hostile fixture through the assembled service and can inspect a cold registered-step recovery artifact. The local evidence remains `PARTIAL` where CPU or memory enforcement, child RSS sampling, multi-hour wall-clock qualification, key custody, browser delivery, provider traffic, native platforms, or signing are absent. Readiness therefore remains a conservative operational ledger rather than a production approval.

## Verification

- `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/extension-runner.spec.ts packages/extensions/cordis-host-runner/tests/assembled-process.spec.ts packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts packages/workflow/workflow/tests/recovery.spec.ts scripts/engineering/phase5-recovery.spec.ts scripts/quality/phase5-endurance.spec.ts scripts/engineering/phase5-data-security.spec.ts scripts/engineering/phase5-readiness.spec.ts scripts/quality/phase5-web-performance.spec.ts apps/cli/tests/args.spec.ts --maxWorkers=1 --no-file-parallelism`
- `pnpm exec tsc -b tsconfig.host.json --pretty false`
- `pnpm run phase5:isolation -- --json`
- `pnpm run phase5:recovery -- --output artifacts/engineering/phase5/recovery/restart.json`
- `pnpm exec tsx scripts/quality/phase5-endurance.ts --duration-ms=80 --sample-interval-ms=20 --tick-interval-ms=10 --profile=small --restart-every-ms=none --write artifacts/engineering/phase5/endurance.json --json`
- `pnpm run verify-translation-pairing --write docs/engineering/phase5/final-audit.md`
