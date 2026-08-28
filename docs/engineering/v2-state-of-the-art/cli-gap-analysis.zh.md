# CLI 缺口分析

[English](cli-gap-analysis.md) | 中文

已发布的启动器刻意保持很小，现在已经为安全子集提供无启动的运维命令面。本页区分已实现的命令与仍需要实时 owner 或更强信任服务的生命周期操作。

## 已发布命令

[`apps/cli/src/args.ts`](../../../apps/cli/src/args.ts) 负责启动器 flags、version 和 doctor 模式、profile/session/agent/workflow inventory、plugin 和 skill 检查，以及明确的变更或拒绝模式。`web` 别名选择 web profile。受保护的 `plugin` escape hatch 只允许明确的包管理器子集：只读动词在 allowlist 中，修改必须带 `--yes`，root/global 覆盖和任意执行动词会在 profile 初始化前被拒绝。其余参数通过 `ctx.cmdlineArgs` 原样交给已挂载的 profile 应用。

Profile 启动和有界关闭位于 [`apps/cli/src/profile-boot.ts`](../../../apps/cli/src/profile-boot.ts) 与 [`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts)。Headless bundle 执行一个任务后退出；`agent run` 明确暴露该 driver，但它不是持久化进程 supervisor。

## 其他位置的能力

API 包提供会话和 agent-preset 操作，面向模型的工具提供 workflow、jobs、subagent、skill 和 profile 能力。这些消费者证明可复用服务存在，但没有为 shell 操作员提供带机器可读退出语义的稳定控制面。

## 运维缺口

CLI 现在有一等的 `agent`、`session`、`workflow`、`skill`、`profile`、`doctor`、`status`、`version` 和 plugin inventory 命令，并提供带版本的 JSON 报告和稳定的运维退出类别。隔离 JSONL CLI 上下文中的 session 删除会被明确拒绝，因为它无法阻止另一个进程的 writer；dry-run 仍然可用。剩余缺口是通用实时 agent resume/fork/follow/注入/stop、workflow 执行、profile backup/restore 与 config explain/diff；没有安全 owner 时这些操作会明确拒绝。

`--dump-config` 会调用 profile preparation，因此打印前可能创建或修复 profile 文件。只读诊断必须与会初始化的路径分开，或者必须明确要求并记录这种变更。

Plugin inventory 会在不导入包代码的情况下验证 manifest 和 bundle patch 文件。由于没有签名且 allowlisted 的生命周期 provider、lockfile 审查、回滚机制或真正的进程隔离决定，plugin install/enable/disable 和 skill install/enable/disable/remove 仍然拒绝执行。旧版 pnpm escape hatch 现在只允许只读的 `why`、`list`、`outdated`、`view`、`info`、`which`、`licenses` 和 `root`，要求修改带明确确认，并且在初始化前拒绝 profile-root/global 覆盖和任意执行动词；它仍是操作员信任的安装路径，而不是 production supply-chain control。

## 实现标准

已实现的命令消费现有服务并保留 profile 组合：session 操作使用 storage-only Loader tree，agent preset copy/remove 使用 preset service，workflow 报告投影持久化事件。变更操作需要确认或提供 `--dry-run`，可用时使用服务拥有的原子写入，并从类型化报告生成 human 与 JSON 输出。CLI-only 管理动作的持久化审计事件和通用实时 agent owner 仍是后续工作。

命令解析器需要覆盖 source 与 built bin、帮助、错误输入、信号和退出码的兼容测试。跨命令状态必须使用 branded identifier 和现有 session/profile store，而不能解析展示文本。
