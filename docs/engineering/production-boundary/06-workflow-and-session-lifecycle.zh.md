# Phase 3 workflow 与 session 运营生命周期

[English](06-workflow-and-session-lifecycle.md) | 中文

当前 workflow seam 提供前台 `WorkflowRun` 句柄、worker-thread 执行、child-agent 事件、取消和持久化的观察记录。CLI 提供只读的 session 与 workflow inspect、export、verify 以及受保护的 delete。当所属的持久化 Turn 或 Step 已关闭但 workflow 缺少终止 event 时，workflow projection 会将打开的运行报告为 `interrupted`。通用实时控制和安全 resume 仍是需要明确 owner 的独立能力。

## 生命周期事实

| 操作 | 当前 owner | 所需的生产行为 |
|---|---|---|
| Start | `WorkflowEngine` 和 `tool-workflow` | 在 publication 前校验；分配 opaque run id 和 parent session。 |
| Observe | `workflow/*` event 和 session projection | 展示生命周期记录，但不在持久数据中暴露 live handle。 |
| Cancel | `WorkflowRun.cancel()` 和 child disposal | 首次取消获胜；disposal 返回前，descendant 达到有界的完全停稳。 |
| Recover | Session persistence 和未来的 live controller | 只重建持久事实；owner 或 checkpoint 有未知项时拒绝 resume。 |
| Delete 或 fork | Session service 和 CLI policy | 需要明确意图、writer fencing、来源证明和已验证的目标操作。 |

## 安全控制要求

Live controller 必须拥有 lease 或 generation、heartbeat 和过期策略、幂等 key、retry/backoff 预算、checkpoint 版本以及资源核算。它必须区分 queued、admitted、running、cancelling、settled、orphaned 和 unrecoverable 状态。进程重启后，不能仅因 acknowledgement 丢失就重新播放副作用；必须有 event 或 checkpoint 证明 commit 是否已经发生。

Session inspect、timeline、export、verify、delete、fork 和 resume 分别在各自的边界保持只读或明确 fencing。禁止自动 repair。在 policy、审计记录和可恢复 backup 路径建立前，retention 默认不删除数据。

## 验收证据

组装后的应用必须使用真实 persistence 和真实 child provider 启动、inspect、cancel、restart 并安全 resume workflow。故障必须覆盖 child admission 前后崩溃、响应丢失、重复 command、陈旧 lease、格式错误的 checkpoint 和 teardown 期间取消。最终 transcript 和 session log 必须证明没有重复执行。
