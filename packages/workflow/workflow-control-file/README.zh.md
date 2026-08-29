# @deepseek-ai/dsh-workflow-control-file

[English](README.md) | 中文

`@deepseek-ai/dsh-workflow-control-file` 是 host-side `WorkflowController` 的本地 JSON persistence provider 和 registry，所属接口由 [`@deepseek-ai/dsh-workflow`](../workflow/README.zh.md) 提供。它作为 sibling provider 存在，因此 workflow Service Definition 不依赖 Node filesystem API。

## Provider contract

`FileWorkflowControlPersistence` 每个文件保存一个 versioned workflow-control record。只有文件不存在时，`load()` 才返回 `null`；否则返回 parsed record。`save(record, expected)` 会获取 repository 的 cross-process writer lock，重新读取文件，并在发布下一个 JSON 文档前用 `WORKFLOW_FENCED` 拒绝过期的 expectation，同时使用 atomic rename。`withExclusive(operation)` 会在 transaction callback 期间保持同一个 lock；workflow controller 用它让竞争 owner 在 `running` 发布和同步 engine start 期间受到 fencing。

`FileWorkflowControlRegistry` 是 `ctx.workflowControlRegistry` 的 Cordis provider。它的 `open(id)` 将一个 branded control id 映射到私有 JSON 文件，`list()` 校验并按确定顺序返回 canonical record，`requestCancel(id, reason?)` 不使用 live owner token 就记录 operator cancellation。Base bundle 将该 registry 挂载在 `$DSH_HOME/workflow-controls`。

新文件和创建的 parent directory 分别请求 `0600` 和 `0700` 权限。现有 POSIX record 如果包含 group 或其他用户权限位、是 symbolic link、不是 regular file、JSON malformed，或 JSON 顶层不是 object，都会被拒绝。provider 不会把不可读取或 malformed 的现有文件当作空 workflow。

provider 证明本地 durable record reopen、conditional replacement、registry discovery 和不依赖 owner 的 cancellation intent。不提供 fsync-backed power-loss durability、distributed consensus、lock orphan recovery、session-event integration、live-run rehydration、encryption、key management 或 exactly-once external effect。产品 composition 在暴露 workflow resume 或声称 restart recovery 前，必须提供这些策略；storage-only 的 `workflow status` 和 `workflow cancel` 不会 rehydrate worker。

## Model Experience

### Host workflow control

#### 模型看到什么

本 provider 只有通过 host-side `WorkflowController` 才会间接影响模型；它不发起 model request。

#### Token 影响

没有直接 token effect；controller 及其 consumer 负责 model request assembly。

#### KV Cache 影响

没有直接 invalidation；workflow controller 负责 request identity 和 persistence semantics。

## Known Limitations and Deferred Work

- **Local registry** — `FileWorkflowControlPersistence` 负责单个文件，registry 会枚举 control record，但不会发现 session lineage 或重建 workflow run。
- **Local coordination** — file lock 只保护在同一 shared filesystem 上使用此 provider 的 writers；它不是跨主机 consensus protocol。
- **Crash recovery** — record 可以 reopen，但 live worker 及其 parent Agent 不会从该文件重建。

参阅 [workflow service definition](../workflow/README.zh.md) 了解 controller record 和 lifecycle contract。
