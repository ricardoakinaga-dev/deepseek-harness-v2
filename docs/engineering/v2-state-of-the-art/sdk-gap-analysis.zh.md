# SDK 缺口分析

[English](sdk-gap-analysis.md) | 中文

TypeScript 和 Python SDK 都暴露远程 runtime，但当前没有通过共享 parity test 强制其 wire model 和进程选项一致。

## 当前接口

TypeScript protocol type 和 transport 位于 [`packages/sdk/protocol`](../../../packages/sdk/protocol/README.zh.md)；TypeScript client 位于 [`packages/sdk/client`](../../../packages/sdk/client/README.zh.md)；server 位于 [`packages/sdk/server`](../../../packages/sdk/server/README.zh.md)。Python client 和 model 位于 [`python/sdk`](../../../python/sdk/README.zh.md)。

Protocol 定义 server identity、session 操作、agent result、错误和 JSON-RPC transport。两个 SDK 都能启动或连接 runtime，并提供模型交互。仓库有针对性的 TypeScript 与 Python 测试，但两个套件没有消费同一个规范 schema 或共享 transcript。

## 已确认的 parity 风险

TypeScript protocol 要求 `serverInfo.name` 和 `serverInfo.version`，而 Python model 允许 server identity 字段可选。Python result model 暴露 `finish_reason` 和 `session_root` 等字段，而 TypeScript client type 没有相同表示。根据独立审计，环境处理也不同：Python 叠加环境值，TypeScript client 替换父环境。

这些是 wire 契约风险，因为一个 client 可能接受另一个 client 拒绝的响应，或静默丢失生命周期信息。它们必须在 protocol owner 处解决，而不能在各语言 binding 中独立修补。

## 验收标准

生成或手工维护一套有版本的 protocol fixture，包含 server identity、session list/read/resume、agent result、结构化错误、取消、分页和环境选项。通过 TypeScript 和 Python parser 重放每个 fixture，并比较类型化值；不能删除只对一个 SDK 有意义的字段。

增加 Node 与 Python 版本、source 与 bundled runtime 启动、错误 wire 数据、未知字段、缺少必填字段、取消、超时和进程退出的兼容矩阵。任何有意差异都必须在 protocol 文档中命名，并在两个 client 中测试。

SDK 生命周期变更必须同时更新 TypeScript 和 Python 预期输出。单个包测试通过不足以证明跨 SDK 契约。
