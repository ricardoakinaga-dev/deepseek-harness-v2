# Agent Note: 无 key 的 agent 生命周期 soak

Status: implemented

[English](2026-08-27-keyless-agent-soak.md) | 中文

## Problem

延迟 benchmark 在多个 event cardinality 上测量一个 session，但不能证明重复 session 所有权、删除和 provider teardown 会释放资源。

## 决策

仓库现在提供 `pnpm run quality:agent-soak`，作为针对真实 JSONL session provider 的无 key 长时间检查。默认 workload 让 100 个独立 session 反复经过 create、append、load、artifact 检查和删除；每个 session 有 500 个平衡 turn。它记录操作计数、耗时、RSS 与 heap 增量、event-loop p95 延迟、活动资源，以及明确的保留或预算失败。

## Consequences

Soak 把生命周期操作放进一个可重现 workload；如果 durable 删除后仍有 session，或超过操作员提供的资源限制，就会失败。它针对特定 provider，并不测量 model 或操作系统隔离。

## Alternatives considered

**只重复 latency benchmark。** 重复 cardinality 测量不会覆盖删除和 teardown 保留，因此不足够。

**使用长时间运行的 production session。** 这会依赖 provider 行为和外部状态，因此选择无 key 的 JSONL workload。

**把空 store 视为零资源的证明。** 文件删除不能证明所有 runtime resource 都已释放，因此 soak 分别报告活动资源和内存增量。

## 验证

- `pnpm run quality:agent-soak -- --sessions=100 --turns=500 --json`

该检查无 key，并且只覆盖 provider。它不能证明 model provider、跨平台、workflow worker、浏览器 bundle 或操作系统隔离的 readiness。
