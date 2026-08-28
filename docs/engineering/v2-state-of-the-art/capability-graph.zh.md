# 能力图

[English](capability-graph.md) | 中文

仓库把产品能力建模为可替换接缝。本文档把每个接缝读取为 Service Definition、Provider 和 Consumer；一个包可以拥有多个角色。

## 主要接缝

| 能力 | Definition 与 Provider 证据 | Consumer 证据 |
| --- | --- | --- |
| LLM | [`packages/llm/llm`](../../../packages/llm/llm/README.zh.md) 和 DeepSeek adapter | Agent-loop 模型请求 |
| 文件系统与子进程 | [`packages/fs`](../../../packages/fs/README.zh.md) 和 [`packages/subprocess`](../../../packages/subprocess/README.zh.md) | Shell、terminal、LSP、工具 |
| Shell 与 terminal | [`packages/shell`](../../../packages/shell/README.zh.md) 和 [`packages/terminal`](../../../packages/terminal/README.zh.md) | Shell/terminal 工具 |
| Web | [`packages/web`](../../../packages/web/README.zh.md) | Search 和 fetch 工具消费者 |
| Workflow 与 subagent | [`packages/workflow/workflow`](../../../packages/workflow/workflow/README.zh.md) 和 [`packages/subagent`](../../../packages/subagent/README.zh.md) | Workflow、jobs 和 delegation 工具 |
| Credentials 与 approval | [`packages/credentials`](../../../packages/credentials/README.zh.md) 和 [`packages/interaction`](../../../packages/interaction/README.zh.md) | Provider 和工具准入 |
| Session 与 telemetry | [`packages/session`](../../../packages/session/README.zh.md) 和 session telemetry 包 | Agent-loop、API、UI 和 export 投影 |

[`docs/capability-seams.md`](../../capability-seams.zh.md) 定义接缝规则，各包页面定义具体契约。Provider 选择在 profile 或 preset 中组合，而不是硬编码到 loop。

## 跨接缝不变量

模型可见值必须在投影到模型请求前写入日志。执行消费者必须在所属接缝应用文件系统、子进程、Web、审批和凭据策略。worker 和 wire 跨越验证序列化数据；对于 TypeScript 已保证的同进程类型调用，不添加敌意输入 fallback。

取消和释放必须穿过每个接缝。工作流子 agent、terminal 进程、Web 请求或凭据操作只要超出所属 fiber 生命周期，就是生命周期缺陷，即使服务仍然注册。

## 需要关闭的缺口

该图缺少统一的运维 introspection 契约，用于报告 provider 可用性、有效限制、所需凭据和资源归属。CLI、SDK、provider 与 workflow 消费者之间也缺少统一的结构化错误词汇。

计划中的改进应在现有接缝上增加消费者或投影。不应通过把 provider 内部导入中心控制服务来绕过 Service Definition。
