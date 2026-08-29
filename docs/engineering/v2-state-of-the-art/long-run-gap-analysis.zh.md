# 长时间运行缺口分析

[English](long-run-gap-analysis.md) | 中文

生命周期代码有很强的确定性故障测试，当前检出版本也有分别针对 JSONL persistence 和 assembled AgentLoop 的 keyless 运维 soak。两份报告只覆盖各自命名的 workload，不能证明所有 subagent、workflow、Web 或 provider 周期都会回到基线。

## 当前控制

Jobs 在 [`packages/jobs/jobs-local`](../../../packages/jobs/jobs-local/README.zh.md) 中跟踪归属、限制活跃工作并尝试清理。Workflow worker 在 [`packages/workflow/workflow-worker-thread`](../../../packages/workflow/workflow-worker-thread/README.zh.md) 中限制终止时间、清理环境并回收子资源。Subagent 释放、agent-loop 取消、ACP 进程终止和 session write-behind 都有针对性测试。

CLI shutdown controller 在 [`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts) 中合并信号，并在重复中断时升级。Session persistence 有显式 flush barrier、跨进程 mutation fence、有界删除，SQLite 测试覆盖大型 event batch。[`scripts/quality/agent-soak.ts`](../../../scripts/quality/agent-soak.ts) 运行 100 session × 500 turn，追加 100,000 event，加载每个 session，删除每个 artifact，并检查 RSS、event-loop delay、active resources、剩余 session、100 ms memory sample 和 endpoint slope。[`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) 创建并恢复真实 agent，通过确定性 adapter 驱动 AgentLoop，检查持久化事件，释放两个 handle，删除每个 transcript，并记录同样的短时 memory series。这些控制很有价值，但不能证明要求时长内的资源行为，也不覆盖实时 subagent/workflow owner。

## 保留与 teardown 缺口

Local job registry 会保留 terminal record，直到 owner 或 service 释放。Session persistence 现在有带 backend-specific commit/teardown 行为和跨进程 mutation fence 的 durable delete API，CLI 也提供需要确认的 delete 和 dry-run。Retention policy 仍然缺失，因此 raw log 仍可能没有自动生命周期地增长。Detached session load 可能一直保留 ownerless state，直到 service 释放。永不 settle 的 workflow provider start 可能保留 pending state 和闭包。

Teardown 也可能依赖 cooperative job 的 `done` promise。如果 cancel 返回但 `done` 永不 settle，需要有界 abandonment 结果、可观察的 orphan record 和之后回收的策略。进程带着活跃 worker 或 socket 退出时，必须留下诊断记录，而不是静默声明成功。

## Soak 协议

运行重复的 session append/load/fork/resume、agent turn、subagent continuation、workflow child、job start/cancel、profile reload 和 CLI start/stop 周期。每个周期前后捕获活跃服务、监听器、worker、timer、子进程、打开文件、RSS、heap、event-loop delay、pending promise、SQLite rows/WAL 和保留的 terminal record。

第一道可执行 gate 包括 100 session × 500 turn persistence fixture 和真实 AgentLoop 生命周期命令。Persistence run 要求没有剩余 session 且 RSS/event-loop 阈值通过；AgentLoop run 要求 create/resume turn 完成、确定性 adapter 收到 model call、持久化事件存在、handle 释放、transcript 删除且没有报告失败。通过结果必须包含主机、运行时、commit、fixture、阈值和原始报告；干净的单元测试套件不是 soak 结果。计划中的后续工作包括 1,000 和 10,000 周期 scheduled run、live provider/workflow 周期及跨平台运行。
