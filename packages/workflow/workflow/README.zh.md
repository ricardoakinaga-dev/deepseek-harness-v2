# @deepseek-ai/dsh-workflow

[English](README.md) | 中文

工作流 seam（扩展点，`ctx.workflowEngine`）执行由模型编写、可扇出 subagent 的编排脚本。该 seam 定义脚本、运行、结果、错误和事件契约；引擎负责决定如何隔离并执行脚本。

`@deepseek-ai/dsh-workflow-worker-thread` 是当前引擎，`@deepseek-ai/dsh-tool-workflow` 是面向模型的消费方。仅限 Host 的 `WorkflowControlRegistry` 可以在不改变 engine seam 的情况下增加 durable owner control；未来的进程或沙箱引擎也可以在不改变工具的情况下替换实现。

包根是 Host face。浏览器安全的 `@deepseek-ai/dsh-workflow/types` 子路径包含运行身份、元数据、结果和仅供观察的生命周期 payload，不导入 `Agent`、Cordis service 或 Host Context 声明；Host 专用的 `WorkflowStartRequest` 与 `WorkflowRun` 只从包根提供。

## 服务与运行契约

`WorkflowEngine.start(request): WorkflowRun` 会同步完成足够多的校验，在运行创建前拒绝格式错误的 meta 块、无法解析的脚本、不可用的提供方路由或不受支持的单次运行限制。返回后，`WorkflowRun.result` 绝不拒绝：执行失败以 `stopReason: 'error'` 兑现，取消则在引擎有限的宽限时间内以 `cancelled` 兑现。

运行由持有方负责。引擎插件卸载会阻止新的启动，但不会撤销已接受的运行。持有方必须在每条路径上调用 `dispose()`；dispose（资源释放）会取消剩余工作，并在文档规定的期限内达到或放弃完全停稳。

`WorkflowStartRequest` 包含 `{ meta, script, args?, subagentProvider?, maxTotalAgents?, runId?, parent, signal? }`。`parent` 把每个子 agent（智能体）归属于调用 agent。`subagentProvider` 可以为该次运行的所有子 agent 指定路由，同时不向脚本公开提供方选择；省略时使用引擎配置的提供方。`maxTotalAgents` 可以为一次运行降低引擎的部署上限，同样对脚本不可见。`runId` 是用于 durable control 的可选 Host 分配身份；实现会同步拒绝无效路由和限制。`meta` 与 `args` 是普通数据，不是脚本片段。

`WorkflowRun` 公开 `{ id, meta, result, cancel(reason?), dispose() }`。`WorkflowResult` 包含 `{ value, stopReason, error?, agentsStarted }`；`value` 是普通 JSON 数据或 `null`。

## Durable control 基础

`WorkflowController` 是面向 durable provider 的 host-side control seam。其 version-2 record 会保存 executable request（`script`、metadata、arguments、provider 与 limit options 以及 parent identity）的 SHA-256 fingerprint，因此不同 request 不能重新打开同一条 persisted workflow。它只保存 serializable state，并把 live `WorkflowRun` 保留在 `WorkflowEngine` 后面；其 record 包含 single owner lease、generation fencing、heartbeat 过期、cancellation state、有界 attempts、side-effect identity 和 checkpoint。只有 recorded side effect 已 settlement 后才能写入 checkpoint。Resume 要求 checkpoint，并会拒绝尚未 settlement 的 non-idempotent side effect；owner 过期后会先变为 `interrupted`，之后新的 generation 才能获取 run。Provider 必须把每个 controller mutation 保持在 exclusive transaction 内；无法重建 run 的 consumer 可以显式选择 `resumePolicy: 'refuse'`，workflow tool 使用此策略，在 cold recovery provider 能重建 script 和 worker state 前拒绝 interrupted run 以及 admission 期间过期的 lease。

Host-only controller 应从公开的 `@deepseek-ai/dsh-workflow/control` 子路径导入。包根仍是组装后的 workflow service 与 engine face。

当前 controller 会在同一进程内为一个 persistence adapter 串行化操作，并要求 provider 为每个 durable mutation 提供 exclusive transaction。lease 过期后，controller 持有的 live run 会先 cancel 并 dispose，record 才能被复用；如果清理失败，controller 会先把过期 record fence 为 `unsafe-resume` 再传播失败，因此其他 owner 不能重新执行它。engine startup cleanup 失败时也会使用同样的 fence。另一台已崩溃 host 持有的 run 仍需要 provider 层 recovery。Cancellation request 会优先于之后的 successful settlement，因此只有不带 result 的 cancellation settlement 才能关闭 `cancelling` record。`WorkflowControlPersistence.save(record, expected)` 是条件替换操作：首次发布时 `expected` 为 `null`，provider 必须在存储 record 与它不同时拒绝写入。多进程使用时，adapter 必须原子地实现这项操作，provider 也必须真正执行 idempotency key，而不能只信任 caller 的声明。它不提供 distributed consensus、exactly-once external effect，或 worker 与 parent Agent 的 cold rehydration。

`WorkflowControlPersistence.withExclusive(operation)` 为需要跨进程保持串行的操作提供 provider 持有的 transaction。`start()` 使用它，让 conditional-write lock 一直覆盖 `running` 发布和同步 engine start。不能在 callback 期间保持该 lock 的 provider，不能声称提供跨进程 start fencing。

`@deepseek-ai/dsh-workflow-control-file` 是 sibling local JSON provider。它的 `FileWorkflowControlRegistry` 作为 `ctx.workflowControlRegistry` 提供，为每个 control id 枚举一个私有 JSON record，并发出不依赖 owner token 的 cancellation request；`open(id)` 返回单 record persistence adapter。它会在 cross-process writer lock 下重新读取，拒绝过期的 `expected`，通过 atomic rename 写入私有的 `0600` 文件，并拒绝 malformed、symlink 或 group-readable record。它证明本地 durable record fencing 和 process reopen；不提供跨主机 recovery、encryption 或 exactly-once effect。

Base composition 会把此 registry 连接到顶层 `dsh-tool-workflow` 调用。Consumer 根据 parent session 和 tool call 派生稳定的 control id，向 engine 传递由 Host 分配的 run id，在 `tool-workflow/run-start` 中记录 control id，并在 run settle 前保持 owner lease。`dsh workflow status` 将 session projection 与 control record 合并，`dsh workflow cancel` 写入 cancellation intent，由 live owner 的 heartbeat 观察。这些 CLI 操作不会 rehydrate cold worker，也不会声称仅凭 session history 证明 live process；`workflow run` 和通用 resume 仍然拒绝。

## 事件

工作流事件只供观察。它们携带 `WorkflowRunInfo`（`id` 加 `meta`），而不是活动运行，因此监听器无法取得取消或 dispose 权限。

- `workflow/start` / `workflow/end` 为运行配对；
- `workflow/phase` 和 `workflow/log` 公开脚本叙述；
- `workflow/agent-start` / `workflow/agent-end` 按 `seq` 为每次子 agent 调用配对；提供方的异步启动调用被拒绝时，该子 agent 不会发出其中任何一个事件。

同进程事件 payload 是以不可变方式借用的值。每个监听器都独立隔离：同步抛出异常或返回的 promise 被拒绝时，只会记录日志，不会阻塞同级监听器或改变执行。

## 失败纪律

`WorkflowError` 携带一个代码和 `fatal` 标志。致命错误总会逸出 `parallel()` 和 `pipeline()`，而不会变成普通的逐项 `null`：

- `SCRIPT_PARSE` / `META_INVALID`：工作流无法启动；
- `INVALID_ARGUMENT` / `UNSUPPORTED_OPTION` / `UNSUPPORTED_SCHEMA`：钩子调用违反引擎契约；
- `AGENT_CAP` / `ITEM_CAP`：超过已配置的安全上限；
- `AGENT_START`：提供方的异步启动调用被拒绝；
- `AGENT_RESULT`：已发布子 agent 的结果因基础设施故障而被拒绝；
- `RESULT_UNSERIALIZABLE`：脚本/worker 值不是普通 JSON 数据；
- `CANCELLED`：取消会接管该运行，待处理和未来的钩子都会拒绝。

子 agent 若以非完成的结束原因正常兑现，并不属于基础设施异常：`agent()` 返回 `null`，使脚本可以处理普通的子 agent 失败。

## 模型体验

通过 `dsh-tool-workflow` 和工作流引擎间接产生影响；两者创建子 agent 请求，并返回保留在父级的工具结果。

#### KV Cache 影响

不会直接导致 KV Cache 失效；请求前缀的任何变化均由上述消费方负责。

## 已知限制与暂缓事项

- **仅支持前台收集**：调用方负责一个活动运行并等待它；后台启动／轮询、spill 句柄和分离收集均暂缓处理。
- **没有 script replay 或 cold resume**：controller 保存 lease 和 checkpoint facts，但此 engine seam 和 workflow tool 不会序列化 script state、重建 parent Agent，或在 host restart 后继续运行。
- **没有已保存或嵌套工作流**：该 seam 只启动调用方提供的脚本，工作流脚本不会收到用于递归编排的 `workflow()` 钩子。
- **没有 token 预算词汇**：引擎会限制并发、条目和子 agent，但请求与结果都不会统计跨子 agent 的模型 token。
- **运行由持有方负责，不由服务跟踪**：卸载引擎不会发现独立的活动句柄；每个消费方都必须 dispose 自己启动的运行。

暂缓实现的工作流接口见[动态工作流 Agent Note（agent 决策记录）](../../../.agents/notes/implemented/feature/2026-07-05-dynamic-workflows.zh.md)。
