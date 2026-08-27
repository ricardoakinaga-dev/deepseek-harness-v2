# CLI 当前状态

[English](cli-current-state.md) | 中文

产品 CLI 是 `dsh`，由 `apps/cli` 和根 `package.json` 启动。当前命令包括 profile 选择、web 命令、plugin 操作、config dump、version 输出、无需启动的 profile status 和无需启动的 doctor 诊断。Profile 由 Cordis 配置组合，并按照选定 launcher 运行源码或打包路径。

运行时已经通过 `PluginInventoryGateway`、`ctx.agents`、`ctx.sessionPersistence`、`ctx.sessionQuery`、`ctx.agentPresets` 和 `ctx.skills` 暴露 inventory 原语。除了 `dsh status --profile <name>` 之外，启动器现在通过只读的 `agent`、`session`、`skill`、`plugin` 和 `workflow` command 投影这些 owner。

`dsh doctor [--profile <name>] [--format json|--json]` 与 status 位于同一个静态平面：它检查运行时前置条件、可选的包管理器、产物存在性和 profile 组合，不创建文件也不挂载服务。Inventory command 使用 durable JSONL 或 static composition，并 dispose 临时 context；它们不会启动 provider、执行 skill 或 workflow、安装 plugin、改变 session，也不会报告 live Fiber 状态。Session `export` 和 `replay` 是 presentation read，不是 execution。每条未来的 live 或 mutating command 仍需要在 boot-time composition、live service、durable state 和 output channel 之间建立明确的所有权边界。
