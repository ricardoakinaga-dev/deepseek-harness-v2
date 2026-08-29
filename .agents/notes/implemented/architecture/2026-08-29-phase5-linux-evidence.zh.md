# Agent Note: Phase 5 uses scope-bound Linux evidence

Status: implemented

[English](2026-08-29-phase5-linux-evidence.md) | 中文

## Problem

Process substrate 和 workflow recovery foundation 已存在，但还没有 assembled hostile-extension execution path、cold restart proof，或把本地 Linux evidence 与 universal production claim 分开的 readiness record。

## Decision

Host-runner process consumer 是不受信任可执行 extension 的 assembled path。它解析 detached security manifest，要求 Linux bwrap，只挂载显式 roots，拒绝 network access 并创建 private PID namespace，把有界 versioned JSONL request 和 process-tree cleanup 委托给 supervisor，并拒绝它无法 enforcement 的 CPU 或 memory requirement。现有 VM path 仍是 cooperative model-facing path，profile loader 继续拒绝 process bundle layer，因为没有 profile provider 负责这个 consumer。

Workflow package 通过 versioned JSON data、registered step reference、durable operation identity、lease 和 generation fencing、cancellation state 以及 safe-resume decision 负责 cold recovery。Cold host 可以从 durable reference 重建 registered step；它不会 serialize executable closure、replay unresolved non-idempotent effect，也不声称提供 distributed consensus 或 exactly-once external effect。

Phase 5 script 是 evidence producer，不是 readiness override。每个 report 都绑定当前 commit 和 non-ignored worktree fingerprint。Readiness ledger 保持 Linux 与 universal scope 独立，把 partial 或 unavailable 的 required evidence 标记为 blocked，并将 provider、platform、signing、browser、key-management 及 brief 缺失工作记录为显式限制或 deferred dimension。

此说明扩展了 [extension 与 skill admission metadata](2026-08-26-extension-admission.zh.md) 和 [fail-closed extension admission](2026-08-28-untrusted-extension-isolation-admission.zh.md) 决定。上述说明仍然是 shared manifest vocabulary 和 profile-loader refusal 的权威；此说明负责 direct Linux process consumer 及其周围的 evidence classification。

## Alternatives considered

**把短本地 run 或 partial isolation report 提升为 production readiness。** 否决，因为 wall-clock duration 和 enforced resource limit 是 acceptance condition，不是 report 可以补上的 label。

**立即把 direct bwrap consumer 作为 profile default。** 否决，因为 profile composition 仍缺少准入 process bundle layer 所需的 provider、integrity publication 和 cross-platform ownership。

**通过 serialize live closure 或 replay unknown effect 来恢复 workflow。** 否决，因为 closure 不是 durable reference，而 unresolved non-idempotent effect 不能安全重复。

**把 deferred provider 和 platform lane 当成 universal proof。** 否决，因为 deferred lane 记录 scope 和 trigger，但不能建立 executed capability。

## Consequences

Linux caller 可以通过 assembled service 执行真实 hostile fixture，也可以检查 cold registered-step recovery artifact。当 CPU 或 memory enforcement、child RSS sampling、多小时 wall-clock qualification、key custody、browser delivery、provider traffic、native platform 或 signing 缺失时，本地 evidence 保持 `PARTIAL`。因此 readiness 仍是保守的 operational ledger，而不是 production approval。

## Verification

- `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/extension-runner.spec.ts packages/extensions/cordis-host-runner/tests/assembled-process.spec.ts packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts packages/workflow/workflow/tests/recovery.spec.ts scripts/engineering/phase5-recovery.spec.ts scripts/quality/phase5-endurance.spec.ts scripts/engineering/phase5-data-security.spec.ts scripts/engineering/phase5-readiness.spec.ts scripts/quality/phase5-web-performance.spec.ts apps/cli/tests/args.spec.ts --maxWorkers=1 --no-file-parallelism`
- `pnpm exec tsc -b tsconfig.host.json --pretty false`
- `pnpm run phase5:isolation -- --json`
- `pnpm run phase5:recovery -- --output artifacts/engineering/phase5/recovery/restart.json`
- `pnpm exec tsx scripts/quality/phase5-endurance.ts --duration-ms=80 --sample-interval-ms=20 --tick-interval-ms=10 --profile=small --restart-every-ms=none --write artifacts/engineering/phase5/endurance.json --json`
- `pnpm run verify-translation-pairing --write docs/engineering/phase5/final-audit.md`
