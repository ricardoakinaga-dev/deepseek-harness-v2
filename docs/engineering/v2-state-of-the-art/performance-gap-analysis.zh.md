# 性能缺口分析

[English](performance-gap-analysis.md) | 中文

代码库已有有用的局部测量，keyless 运维路径现在也有针对 persistence 和 assembled AgentLoop 的可复现报告生成器。但 agent、持久化、workflow、CLI 和 Web 路径的完整产品性能预算仍未建立。

## 已有测量

[`packages/session/session-stats`](../../../packages/session/session-stats/README.zh.md) 的 session statistics 记录 turn、step、LLM、tool、首 token 时间、decode 和 token 值。SQLite 测试测量 rows、WAL bytes、insert、rewrite 和 removal。Web 诊断在 [`apps/web/tests/complex-history.perf.ts`](../../../apps/web/tests/complex-history.perf.ts) 测量 wall time、task/script/layout 时间、节点、监听器、heap、平均值和 p95。

Workflow 和 agent-loop 测试覆盖有界并发、取消、worker 启动和 teardown。[`scripts/quality/agent-benchmark.ts`](../../../scripts/quality/agent-benchmark.ts) 为已发布的 `apps/cli/lib/bin.js` 启动 fresh process，以及 10、100、1,000、10,000、100,000 event 的 JSONL append/load 生成 version-4 报告，并记录 child process 的 duration distribution、CPU time、maximum RSS 和 filesystem counter，以及 orchestrator 的 heap、event-loop delay 和 active-resource。其历史比较要求 workload、host、configuration 和 toolchain input 一致，拒绝不完整 report，并把配置的 budget 应用于 wall time、CPU、maximum RSS、I/O counter 和 distribution percentile。[`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) 通过确定性 adapter 驱动真实 AgentLoop，并记录 create/resume/dispose/delete 生命周期计数、持久化事件结果、100 ms memory sample、endpoint slope 和未完成 teardown 的 quarantine。这些检查支持明确提供的同环境 baseline；本次审计没有提交 baseline。这里仍未测量 bundle parse/eval 和 model/tool latency。

## 保留风险

Local job registry 会保留 terminal record，直到 owner 或 service 释放。Session persistence 现在有 durable delete API 和跨进程 mutation fence，但仍没有 retention policy。如果 provider promise 永不 settle，workflow provider start 可能一直 pending。因此，在作出完整 long-run 声明前，仍需要明确的计数器和 slope 测试覆盖重复 session load、profile generation、agent 和 workflow。

## 所需预算

为 CLI 冷/热启动、首个模型请求、session append/load、workflow child admission、取消到 settle、shutdown、Web history rendering 和 built artifact 大小定义带环境标签的预算。记录 p50/p95/p99、峰值 RSS/heap、event-loop delay、监听器、活跃 worker、持久化字节数和错误率。相对回归应与同环境保存的基线比较，而不是使用通用常数。

Keyless benchmark 已包含所需的 1,000、10,000 和 100,000 event fixture。[`scripts/quality/agent-soak.ts`](../../../scripts/quality/agent-soak.ts) 增加了可重复的 100 session × 500 turn JSONL 生命周期，并包含删除和资源阈值；[`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) 测量带确定性 adapter 的 assembled AgentLoop。现在，[`scripts/quality/web-asset-budget.ts`](../../../scripts/quality/web-asset-budget.ts) 会清点 built Web 输出，并执行与 hash 无关的初始 JavaScript 和 CSS 原始/gzip/Brotli 上限。重复 subagent、workflow、Web parse/evaluation 和 live provider 测量仍是计划中的后续工作；这些 schema 与命令可执行，但不把这些类别宣称为已通过。
