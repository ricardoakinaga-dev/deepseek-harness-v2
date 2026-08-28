# Agent 管理缺口分析

[English](agent-management-gap-analysis.md) | 中文

核心 agent 模型已经存在，但生命周期管理分散在实时进程服务、会话持久化、API 消费者和 profile 组合之间。

## 当前归属

[`packages/core/agent`](../../../packages/core/agent/README.zh.md) 定义实时 `Agent` 接口、registry 和 agent 事件。[`packages/core/agent-loop`](../../../packages/core/agent-loop/README.zh.md) 实现默认 driver。Agent 创建和 continuation 由 loop factory 与 subagent provider 负责；实时 registry 是进程内的。

[`packages/session`](../../../packages/session/README.zh.md) 和 [`packages/core/session`](../../../packages/core/session/README.zh.md) 负责持久化事件日志和投影。Session persistence 包负责存储协调，API session 路由在 [`packages/host/apiproxy`](../../../packages/host/apiproxy/README.zh.md) 暴露选定操作。

位于 [`packages/preset/agent-presets`](../../../packages/preset/agent-presets/README.zh.md) 的 agent preset 组合每个 agent 的能力。Preset 不等于 profile，也不提供持久化进程 supervisor。Web/API 和运维 CLI 提供 preset list、select/read 或 inspect、copy/clone、validate 和 remove；启动器仍没有通用进程 supervisor。

## 生命周期缺口

Headless 仍然为一个任务创建新 agent 和 session，等待 idle，刷新，打印结果，然后退出。CLI 现在可以列出和检查持久化 session、验证并投影 timeline、导出安全或明确确认的 raw 数据、使用 dry-run/确认策略删除，以及列出/检查/验证 agent preset。它可以 copy 或 clone preset 并运行现有 headless driver，但没有 live owner service 时，通用 resume、fork、实时 follow、消息注入和进程 stop 仍不可用。

持久化日志可以重建模型上下文。删除和秘密安全导出现在有明确的 service 与 CLI 路径，包括原子 backend 删除和默认安全的 export。Retention policy、fork provenance、resume 冲突策略和持久化管理审计记录仍未完成。实时 registry 条目不能证明持久化 session 健康或可恢复。

Subagent 和 team 包提供有界 delegation 与实验性协调，但 teams 不是稳定默认面。毕业为稳定能力需要限制、取消、归属、持久化任务状态和操作员可见性，同时不能让核心 loop 了解具体 team 实现。

## 验收标准

已实现的 manager 使用 session event 记录持久化事实，使用 preset registry 进行 authoring，并使用独立投影提供 list/inspect/timeline 输出。Storage-only 命令会验证 session 格式和 provider 选择，但不启动工作。通用 resume/stop manager 仍需要 live owner、幂等取消、资源 settle 和可观察的有界 orphan 状态。

每个新的模型可见管理动作都需要 session event 和无 key 的组装应用覆盖。功能完成前，SDK 必须投影相同的生命周期和错误结果。
