# 运行时图

[English](runtime-graph.md) | 中文

本文档跟踪一次调用从启动器到释放的路径，并标出必须保持一致的持久化路径和实时路径。

## 调用路径

`apps/cli/src/bin.ts` 调用 [`parseDshArgs`](../../../apps/cli/src/args.ts)，然后动态导入模式实现。profile 模式调用 [`runProfile`](../../../apps/cli/src/profile-boot.ts)，后者准备 profile 目录，组合各层，启动 loader，提供不可变的启动环境和命令行参数，并启动补丁监听。

启动路径进入 [`packages/boot/app-boot`](../../../packages/boot/app-boot/README.zh.md)，解析选定的 profile 和 bundle，并按 Cordis 顺序挂载 provider。base profile 的行连接模型、会话、工具、策略、持久化、遥测和执行包。消费者可以通过命令行服务请求有界的应用退出。

## 回合与持久化路径

agent 通过 inbox 接收输入，领取 step，组合提示词部分和工具 schema，发出持久化会话事件，请求 LLM 流，执行工具，然后关闭 step 和 turn。权威顺序和事件归属记录在 [`docs/architecture.md`](../../architecture.zh.md) 与 [`docs/agent-lifecycle.md`](../../agent-lifecycle.zh.md)。

会话事件同时供模型历史投影和 UI/API 投影使用。持久化与遥测观察事件流，但不是模型上下文的替代来源。会话查询和 resume 消费者读取已存储的日志，而不是从临时 agent 对象重建状态。

## 关闭路径

[`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts) 限制重复信号和应用退出处理。profile 启动代码释放根 fiber，基于 worker 的能力负责自己的子资源。工作流 worker 测试覆盖 worker 死亡、取消、延迟消息和子资源回收，位置在 [`packages/workflow/workflow-worker-thread/tests`](../../../packages/workflow/workflow-worker-thread/tests)。

## 缺少的运行时证明

当前图已经有无启动的 CLI 路径，用于列出、检查、验证、导出、删除和投影持久化会话，也可以检查 agent-preset 和持久化 workflow。Headless consumer 仍然是一次性路径；通用实时 resume、实时 follow 和 workflow recovery 仍没有 owner。除 JSONL soak 命令外，整个仓库也没有监听器、worker、SQLite 句柄和重复 profile generation 的统一长时间预算。

单元基线必须与运行时图分开解释：完整套件仍在运行时出现了 React 渲染错误和监听器警告，且一个 UI grammar 测试在套件结束前报告失败。最终结果必须来自进程退出状态，不能从部分输出推断。
