# @deepseek-ai/dsh-quality-local

[English](README.md) | 中文

面向 [`@deepseek-ai/dsh-quality`](../quality/README.zh.md) 的会话支持 provider。`LocalQualityRuntime` 将每个获准的质量变更追加到会话事件日志，并从日志重建 run，因此进程局部 cache 永远不会成为 source of truth。

## Provider 行为

通过 `LocalQualityRuntime` 加载 `dsh-quality` 的 Service Definition；它会注册 `ctx.quality`。`createRun()` 要求完整的 capability snapshot，且其 workspace revision 必须与 run 一致。Claim、observation、criterion、evidence、conflict、critic、round、artifact review、operational event、arbitration、stop reason 和 attestation 各自使用明确的事件类型。`artifactRoot` 配置默认 `FileArtifactVerifier` 用于解析相对 artifact 路径的 root。

Provider 会验证每次追加，拒绝重复 identity，将旧 revision 的 evidence 标记为 stale，要求提供的 claim 与 observation 引用在同一个 run 中解析，并在质量变更后使 arbitration 和 attestation 失效。只有完整记录未改变时，重复追加才会被幂等接受。

Snapshot 会 fold 会话事件，并从当前 evidence 而不是 criterion 保存的 status 派生 criterion 状态，检测 conflict，再重新计算持久化的 arbitration。因此，读取被篡改的 arbitration 或 attestation 会失败。签发 attestation 时会先持久化绑定 source hash 的结果，再追加匹配的正式 stop reason；阻塞或失败的 run 不能获得 attestation。

`nextAction()` 暴露与 goal-round consumer 使用的相同确定性 planner 信号。它选择当前 blocker、criterion 缺口、artifact 缺口、收敛变化或缺少 critic sign-off；它不会把该信号提升为 evidence 或 verdict。

`projectQualityEvents()` 是 operational consumer 使用的只读投影。它 fold 同一个事件日志，并在 consumer 获取 snapshot 前应用配置的 artifact verifier；随后 `projectQualitySnapshot()` 暴露明确的 `incomplete`、`inconclusive` 或 `complete` 状态，不会将未经验证的 attestation 显示为成功。

当测量的 round 历史超出配置的累计 convergence 预算时，`recordRound()` 会持久化触发限制的指标，并以 `RESOURCE_LIMIT` 关闭 run。其他 convergence 诊断仍提供给 planner，并需要调用方明确选择 stop reason。

Operational event 仍是持久化的恢复状态，但不会进入质量事实 hash，因此诊断 checkpoint 不会使有效 attestation 失效。Stop reason 也不进入该 hash，并在 attestation 验证期间单独检查。

## 模型体验

无。本地 provider 持久化质量诊断，并将任何面向模型的行为交给质量 consumer。

#### KV Cache 影响

无直接影响；consumer 负责从该 provider 派生的任何模型上下文变化。

## 已知限制与暂缓事项

- **进程局部 cache** — cache 只是会话事件日志之上的优化；要跨进程重启存活，必须提供 durable session persistence provider。
- **单会话 provider API** — 跨会话 dashboard 和分布式写入者需要独立服务，并保留事件顺序及 arbitration replay。
- **Artifact 保留在外部** — 本 provider 记录由 hash 绑定的引用，并在 arbitration 时验证可读取的本地文件，但不会复制或垃圾回收 artifact 字节。远程 artifact store 需要不同的 `ArtifactVerifier` provider。
