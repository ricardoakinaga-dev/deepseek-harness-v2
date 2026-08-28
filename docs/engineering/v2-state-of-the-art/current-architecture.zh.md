# 当前架构

[English](current-architecture.md) | 中文

本文档记录当前检出版本中的可执行架构。内容以当前源代码和包文档为证据，并把缺少证明与已实现行为分开记录。

## 组合

产品是 Cordis 插件树。[`apps/cli/src/bin.ts`](../../../apps/cli/src/bin.ts) 中的启动器解析启动器自有参数，并分派 profile、plugin、运维或配置转储模式。[`apps/cli/src/profile-boot.ts`](../../../apps/cli/src/profile-boot.ts) 解析 profile，组合 bundle 和用户补丁层，挂载根上下文，并负责进程信号处理。

[`packages/boot/app-boot`](../../../packages/boot/app-boot/README.zh.md) 加载 profile 元数据和补丁层。[`packages/bundle/base`](../../../packages/bundle/base/README.zh.md) 提供通用模型、会话、工具、持久化、策略、凭据、遥测和执行能力。Web 与 headless bundle 在同一插件组合模型上添加不同的消费者。

组合顺序是 bundle 层、profile 补丁、home 补丁、命令行覆盖层和启动器开关。profile 根文件是 loader 的锚点，不是产品核心。注册都属于 effect，并随所属 Cordis fiber 一起释放。

## 运行时契约

会话日志是模型历史的持久化来源。[`packages/core/session`](../../../packages/core/session/README.zh.md) 负责事件和投影，[`packages/core/agent-loop`](../../../packages/core/agent-loop/README.zh.md) 通过 agent 与工具扩展点驱动回合。发送给模型请求的任何内容都必须能够从会话日志重建。

能力接缝遵循 Service Definition、Service Provider 和 Consumer 三个角色。LLM 适配器、文件系统与子进程执行、shell、Web 搜索、凭据、审批、工作流和子 agent 都属于这类接缝。其归属分布在 [`packages/README.zh.md`](../../../packages/README.zh.md) 列出的包组中。

## 具体缺口

启动器现在提供无启动的 status/doctor、profile、session、agent-preset、workflow projection、plugin inventory 和 local-skill 命令。这些命令消费现有服务或文件元数据，不另造一个 agent runtime。通用实时 agent resume/fork/follow/stop、workflow 执行、backup/restore 以及签名 plugin/skill 生命周期仍不支持，并会明确拒绝。

规范安全假设和剩余风险记录在[威胁模型](../../security/threat-model.zh.md)中。当前安全和 final-audit 证据由 [security-boundaries](security-boundaries.zh.md) 和 [state-of-the-art final audit](../state-of-the-art-final-audit.zh.md) 建立；其结论仍限定在证据范围内，不构成普遍声明。

因此，当前架构必须通过已有的插件服务、命令、事件和投影进行扩展。单体 `AgentPlatform` 服务违反已记录的架构，不是有效的实现方向。

## 仍需证明的事项

在经过验证的 Node 22.19.0 和 pnpm 11.7.0 工具链下，静态仓库 gate 通过了 37 项，失败 0 项，跳过 0 项。这证明了一个 Linux 环境中的仓库检查，但不能证明带凭据的 provider、Windows/macOS 行为、长时间资源预算、插件隔离或发布来源证明。
