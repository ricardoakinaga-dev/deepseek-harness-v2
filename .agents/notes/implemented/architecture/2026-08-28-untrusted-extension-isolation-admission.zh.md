# Agent Note：不受信任可执行扩展的 fail-closed 准入

Status: implemented

[English](2026-08-28-untrusted-extension-isolation-admission.md) | 中文

## Problem

扩展安全词汇把 `system`、`user` 和 `untrusted` 信任与 `in-process`、`process` 和 `data-only` 隔离区分开。loader 已经会拒绝尚未实现的 process provider，但 metadata parser 不会拒绝明确声明 `untrusted` 和 `in-process` 的可执行扩展，因此 permissive policy 的调用方仍可能获得这个危险组合。

## Decision

`@deepseek-ai/dsh-extension-security` 在解析 security envelope 时拒绝 `untrusted` 与 `in-process` 的组合。不受信任的 instruction data 可以使用 `data-only`；不受信任的可执行代码必须使用强制执行的 process 或 operating-system provider。现有的 user in-process 路径仍作为明确的协作式信任决定保留，direct Linux host-runner consumer 提供一个 process path，而 profile loader 继续拒绝 `process`，直到 profile provider 负责该路径；见 [Phase 5 Linux evidence note](2026-08-29-phase5-linux-evidence.zh.md)。

## Alternatives considered

**只在 profile loader 中拒绝该组合。** 否决，因为其他 consumer 可能不经过 profile loading 就解析并准入同样不安全的 metadata。

**把 trust label 当作文档。** 否决，因为明确的 trust/isolation 矛盾必须在负责封闭词汇的 parser 处机械拒绝。

**在 process isolation 发布前允许该组合。** 否决，因为不可用的更强 provider 不能成为把不受信任可执行代码准入宿主进程的依据。

## Consequences

该 fail-closed 规则一致应用于共享 manifest parser 的每个 consumer。它不提供 process isolation，不降低 user code 的权限，也不代表原生平台通过；这些仍是独立的验收路径和限制。

## Verification

- `pnpm exec vitest run packages/util/extension-security/tests/extension-security.spec.ts packages/util/extension-security/tests/invariant.spec.ts`
- `pnpm run typecheck`
