# 依赖地图

[English](dependency-map.md) | 中文

仓库是 pnpm workspace。Harness 包使用 `@deepseek-ai/dsh-*` scope，并将 `@deepseek-ai/cordis` 声明为 peer 和开发依赖。Vendored Cordis 源码位于 `vendor/`，通过规定的同步流程固定和更新。

| 层 | 主要组 | 职责 |
| --- | --- | --- |
| 产品主干 | `core`、`session`、`system-prompt`、`agent`、`agent-loop` | 会话、提示词、工具、执行和生命周期 |
| 能力提供方 | `llm`、`shell`、`subprocess`、`terminal`、`fs`、`lsp`、`web`、`e2b`、`compaction`、`subagent`、`workflow`、`skill` | 提供方定义和 Consumer |
| 组合与策略 | `preset`、`context`、`guard`、`interaction`、`settings`、`credentials`、`identity`、`plan`、`todo` | 每会话组合、策略和持久状态 |
| 主机与传输 | `api`、`host`、`boot`、`acp`、`sdk`、`hooks` | bin、RPC、自动化和外部投影 |
| 支持 | `test-support`、`support`、`util`、`typert` | 测试 harness、生成器和零依赖工具 |

静态程序使用显式 compiler face。构建后的子进程和包消费者必须保持 ESM 并解析生成的产物。源代码／产物分离是发布不变式；如果测试只有通过未声明的源码路径才能通过，它就不能作为已发布包的证据。
