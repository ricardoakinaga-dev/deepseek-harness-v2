# Agent Note: 无密钥 Agent 性能基准

Status: implemented

[English](2026-08-27-keyless-agent-performance-benchmark.md) | 中文

## Problem

普通单元测试证明行为，却不提供启动、持久化规模或资源保留的可重复运行信号。把固定延迟阈值提交到仓库会把主机速度误当成产品行为。

## 决策

仓库现在提供可选的 `pnpm run quality:agent-benchmark`。它在无密钥条件下测量全新 CLI 进程和真实 JSONL 会话持久化提供方，记录 10、100、1,000、10,000 和 100,000 个事件会话的 p50、p95、p99、最小值、平均值、最大值、RSS／堆内存差值、事件循环延迟和活动资源名称。`--write-baseline` 写入明确的机器本地报告；`--baseline` 必须同时指定 `--max-regression-percent`，只有测得的数值字段超过操作者指定的容差时才失败。

## Consequences

基准保持工作负载确定，不调用提供方，输出分布，并把比较策略作为显式的运行参数。测量结果仍然依赖主机，只能用于调查或操作员指定的比较，不能作为普遍的性能保证。

## Alternatives considered

**提交固定延迟阈值。** 主机速度和调度条件会变化，固定阈值会产生错误失败，因此被拒绝。

**使用 provider 调用。** 带凭据调用会加入网络和服务波动，并且无法在无 key 时重现，因此不包含 provider 调用。

**只测量一种 session 大小。** 单一 cardinality 会隐藏扩展行为，因此保留五种明确的 event size。

## 验证

- `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts`
- `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0`

基准本身不能证明跨平台或真实提供方已经达到发布条件。
