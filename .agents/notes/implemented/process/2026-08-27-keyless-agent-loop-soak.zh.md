# Agent Note: 在无凭据条件下测量真实 AgentLoop 生命周期

Status: implemented

[English](2026-08-27-keyless-agent-loop-soak.md) | 中文

## 问题

现有的 keyless soak 会执行 JSONL session persistence，但不会通过公开注册表创建 Agent、驱动 AgentLoop、恢复 Agent 或观察面向模型的生命周期事件。把这个 persistence workload 当作 agent-loop soak 会夸大证据。

## 决策

仓库提供独立的 `pnpm run quality:agent-loop-soak` keyless workload。它挂载 SessionStore、JSONL persistence、LlmRuntime、SystemPrompt、ToolRuntime、AgentRegistry 和 AgentLoop；注册确定性的进程内 adapter；通过新建和恢复的 agent 驱动配置的 follow-up turn；flush 并检查持久化事件；释放两个 handle；删除每个 transcript；报告准确的 model call、turn 结果、事件计数、生命周期计数、资源增量和失败。命令保留显式 teardown 与资源限制，并在请求时写入带版本 JSON 报告。teardown deadline 是终止性的质量失败：in-flight 操作必须先完成，之后 cycle 才会停止并进行 session 或临时根目录清理。

确定性 adapter 证明真实 AgentLoop 路径被调用，但不声称 provider 行为。现有的 `quality:agent-soak` 仍是带独立报告和阈值的 persistence-only workload。

## 验证

focused 套件覆盖选项验证和真实 create/resume/dispose/delete 周期。最终 runtime workload 在 Linux x64、Node 22.19.0 上运行十个周期、每个 create/resume 阶段十个 turn，观察到 200/200 个 turn 完成、200 次 model call、20 次 durable inspection 共读取 3,960 个 event record、每个 cycle 最后观察到的 snapshot 共 2,640 个 record、20 次 dispose、10 次删除、零残留 session 且没有报告失败。在该 runner 上，event-loop p95 为 28.328 ms，RSS 增量为 28.023 MiB，heap 增量为 5.593 MiB。

## 曾考虑的替代方案

**使用生产 model provider。** 否决，因为 keyless gate 需要不依赖凭据；网络行为和 provider 服务状态会使生命周期信号不可用且不可重现。

**直接追加合成 turn 事件。** 否决，因为直接 persistence 调用不能证明 AgentLoop admission、model request、turn 完成或 resume 行为。

**替换 persistence-only soak。** 否决，因为 persistence cardinality 和真实 AgentLoop 生命周期回答不同问题；两个报告继续保持独立。

## 后果

仓库现在有可执行、与 provider 无关的 assembled AgentLoop 生命周期测量，但该 workload 不证明 subagent 调度、workflow 执行、浏览器行为、操作系统隔离或 live provider compatibility。资源观测依赖主机，必须结合记录的主机、阈值和报告解释。
