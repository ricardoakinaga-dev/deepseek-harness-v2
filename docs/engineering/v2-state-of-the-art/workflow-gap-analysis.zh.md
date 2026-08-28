# Workflow 缺口分析

[English](workflow-gap-analysis.md) | 中文

Workflow 执行已经有 provider 接缝和很强的故障注入测试。缺少的部分是持久化运维控制，以及一次运行中的明确预算核算。

## 当前实现

[`packages/workflow/workflow`](../../../packages/workflow/workflow/README.zh.md) 定义 `WorkflowEngine`、请求限制、子 agent 归属、取消、结果包络和结构化 workflow 错误。[`packages/workflow/workflow-worker-thread`](../../../packages/workflow/workflow-worker-thread/README.zh.md) 在线程中运行脚本，并在取消或 worker 死亡时回收子 agent。[`packages/workflow/tool-workflow`](../../../packages/workflow/tool-workflow/README.zh.md) 是面向模型的消费者。

Worker 测试覆盖取消、有界终止、序列化结果、环境清理、延迟消息、子资源释放和 worker 死亡。Worker thread 是执行和生命周期机制，不是安全边界。

## 持久化缺口

Workflow engine 返回实时 run handle 并发出生命周期事件。CLI 现在从 session log 中投影现有 `tool-workflow/*` record，提供 list、inspect 和 validate，但这不是支持 resume、retry 或操作员 follow 的持久化 run store。通过面向模型工具启动的 run 不会自动成为操作员管理的 job。

请求限制覆盖并发、item 和子 agent。Token、价格、耗时、provider 速率和持久化输出预算不在 workflow 请求词汇中。Provider 的 `start()` promise 如果永不 settle，可能一直保留 pending start 状态直到服务释放；teardown 必须有界并可观测。

在实现持久化 resume 前，需要明确幂等 key、checkpoint schema、外部副作用策略、retry 分类，以及 exactly-once 和 at-least-once 语义。Ralph 工具文档说明，worker 报告不是独立的完成认证。

## 验收标准

持久化 workflow consumer 应在 session/job 所属事件流中保存 start、checkpoint、child、terminal、cancel 和 recovery 事实。Resume 必须拒绝不兼容的代码或 schema，只恢复安全 checkpoint，并保留稳定 run id。Retry 必须把确定性的验证失败与 provider/瞬时失败分开分类；没有幂等 key 时不能重复外部副作用。

CLI、API 和 SDK 应暴露相同的类型化终态和结构化错误。故障注入测试必须覆盖 provider start 挂起、worker 被杀、忽略取消、重复 resume、checkpoint 与副作用之间崩溃，以及进程重启后的干净恢复。
