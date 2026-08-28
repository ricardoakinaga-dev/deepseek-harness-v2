# Agent Note：真实 provider 资格验证的明确 opt-in

Status: implemented

[English](2026-08-28-explicit-real-provider-opt-in.md) | 中文

## Problem

能够使用 DeepSeek 的 E2E 套件之前只检查 `DEEPSEEK_API_KEY` 是否存在。因此，凭证可能在调用方只想运行通用 e2e 套件时启用付费流量；配置错误的受信 CI job 也可能在所有真实 provider 测试自动跳过后显示绿色。

## Decision

每个能够使用 DeepSeek 的 E2E、Web 和 snapshot-record 测试进程都会在 discovery 前经过共同 guard。只有 key 非空白、不含空白字符且 `DSH_REAL_PROVIDER_TESTS=1` 精确匹配时，guard 才保留 `DEEPSEEK_API_KEY`；否则会从进程环境中移除它，包括子进程。受信 CI workflow 会预检两个条件，并在测试步骤设置相同的明确 flag。无 key 运行仍可安全跳过，并且不会打印或记录 key 值。

## Alternatives considered

**只使用 API key 作为 opt-in。** 否决，因为存在凭证不等于 operator 决定为测试花费费用。

**缺少 key 时让套件失败。** 否决，因为仓库的无 key unit 和 e2e lane 必须能够在没有外部凭证时运行。

**只 gate 两个 adapter 文件。** 否决，因为其他 package、workflow、example、Web 和 snapshot-record 套件也可能路由 DeepSeek model 或把其 credential 传给子进程。

**在每个套件中复制 opt-in 条件。** 否决，因为共享的 E2E/Web/snapshot configuration guard 可以覆盖整个进程及其子进程，不会让新加入的套件遗漏条件；单个套件仍保留自己的 provider-specific skip rule。

## Consequences

真实 provider 证据现在有明确且可审查的启用条件，CI 不能在 provider lane 被静默跳过时把结果报告为成功的资格验证。没有该 flag 的运行仍不是 provider 证据，不能用于提升 readiness。

## Verification

- `DEEPSEEK_API_KEY=guard-validation-key DSH_REAL_PROVIDER_TESTS=0 pnpm exec vitest run --config vitest.e2e.config.ts packages/llm/llm-deepseek/tests/adapter.e2e.ts packages/llm/llm-pi-ai/tests/adapter.e2e.ts`
- `DEEPSEEK_API_KEY='' DSH_REAL_PROVIDER_TESTS=1 pnpm exec vitest run --config vitest.e2e.config.ts packages/llm/llm-deepseek/tests/adapter.e2e.ts packages/llm/llm-pi-ai/tests/adapter.e2e.ts`
- `pnpm exec vitest run scripts/real-provider-opt-in.spec.ts scripts/ci-workflow.spec.ts`
- `vitest.snapshot.config.ts` 会在仅用于 record 的 `.env` 加载后应用相同的 guard。
