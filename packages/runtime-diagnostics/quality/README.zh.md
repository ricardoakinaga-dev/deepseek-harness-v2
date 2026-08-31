# @deepseek-ai/dsh-quality

[English](README.md) | 中文

宿主侧质量服务定义。它提供 capability preflight、质量契约、claim、observation、evidence、artifact review、独立批评、收敛分析、仲裁和完成 attestation 的词汇及确定性规则；会话支持的 provider 是 [`dsh-quality-local`](../quality-local/README.zh.md)。

## 服务契约

`QualityRuntime` 是 `ctx.quality` Service Definition。一个 run 以绑定到单个 workspace revision 的完整 `CapabilitySnapshot` 和包含必需及 advisory criterion 的 `QualityContract` 开始。缺少 capability 条目是无效状态，而不是默认可用。

如果存在，`QualityContract.requiredCriticRoles` 是持久化在 `quality/run-start` event 中的非空且不重复的 critic role 列表。Arbiter 要求每个列出的 role 都有一个针对当前 evidence 的、独立且通过的 critic；每个 review 必须引用当前 evidence，且其 producer 必须与当前 evidence producer 分离。省略此字段时，仍保留单个通用独立 sign-off 要求。

Claim 是断言，observation 是结构化事实；两者都不会自行成为 verdict。`EvidenceRecord` 携带 revision 绑定的 provenance、可选的完整执行事实、artifact 引用、结果、新鲜度和置信度。任何 execution identity、命令或退出码都必须同时携带匹配的完整 `ExecutionResult`；非进程 evidence 可以使用 claim、observation 或 artifact provenance。Provider 会校验执行 identity、退出码和语义结果是否与 evidence 记录一致。Conflict 标识过期、矛盾、超出范围或 artifact 不匹配的 evidence。

默认要求验证 artifact。`FinalArbiter` 接受由 host 拥有的 `ArtifactVerifier`，并在 arbitration 期间重新读取引用的字节并校验 SHA-256 digest；缺少 verifier、文件不可读、digest 不匹配或字节数变化都会阻止完成。只有当 artifact source 明确不在 verifier 范围内时，consumer 才应将 `artifactVerification` 设为 `'advisory'`。`FileArtifactVerifier` 覆盖本地文件，并将相对路径解析到配置的 root。

`ArtifactDirector` 记录多维 score 并找出影响最大的 gap。对于视觉 profile，arbiter 会将技术分数与 first-impression 和 delight 分数结合，并要求这两种 perceptual review。`FinalArbiter` 是唯一的权威 verdict 生产者：必需项失败产生 `FAIL`，缺少必需证明或存在阻塞 conflict 产生 `BLOCKED`，advisory gap 产生 `CONDITIONAL_PASS`，只有完整 evidence、artifact review 和配置的独立 sign-off 都满足时才能产生 `PASS`。

`analyzeConvergence()` 将测量的 round 转为 convergence、regression、plateau、oscillation、local optimum 和 runaway 使用量的 planner signal。`ContextBudgetController` 按类别预留输入容量；当 compactor 无法携带 image 内容时，多模态 fallback 会保留外部化 artifact 或 recovery checkpoint。

`QualityContract.convergence` 允许调用方设置每个 round 以及累计 tool、token 和 wall-clock 限制。local provider 会对完整的有序 round 历史应用这些限制，因此循环不能通过开始新的 round 来重置预算；runaway round 会先持久化测量值，再以 `RESOURCE_LIMIT` 关闭运行。plateau、regression、oscillation 和 local-optimum 诊断在调用方选择终止原因前仍是规划信号。

纯函数 `verifyCompletionAttestation()` 会从 fold 后的 snapshot 重新计算 arbiter，并比较 source hash、workspace 与 artifact revision、criterion set、evidence 引用、decision 字段、arbiter version 和正式 stop reason。Provider 必须持久化输入及生成的 attestation，使重启不能信任内存中的 verdict。

`projectQualitySnapshot()` 是只读 consumer 投影。开放运行报告为 `incomplete`，无法验证 attestation 的已停止运行报告为 `inconclusive`，只有 attestation 和可完成 stop 仍然有效时才报告 `complete`；其中 score、evidence coverage、blocker、过期 evidence 数量和开放 conflict 数量都从同一个 fold 状态派生。

## 扩展点

Provider 实现 `QualityRuntime`，并追加自己的 durable 或 transaction 记录。Consumer 创建 run，从真实执行边界记录 observation 和 evidence，提交独立 critic review，记录 round，审查最终 artifact，并在呈现完成前调用 arbiter。`requiredCriticRoles` 可以要求指定 role 都有当前且独立的通过 review，而不是接受一个通用 sign-off。

## 模型体验

无。本宿主侧服务记录质量状态，并将任何面向模型的行为交给 consumer。

#### KV Cache 影响

无直接影响；consumer 负责从质量状态派生的任何模型上下文变化。

## 已知限制与暂缓事项

- **服务不会运行检查** — command、browser、model 和 artifact producer 必须提供结构化 observation 或 execution result。
- **服务不会存储 artifact 字节** — `ArtifactReference` 指向外部化且由 hash 绑定的 artifact，其保留由所属 storage provider 负责。Local provider 可以在 arbitration 时验证可读取的文件；远程存储需要自己的 `ArtifactVerifier`。
- **仲裁规则在代码中版本化** — 规则变化必须使用新的 `ARBITER_VERSION` 和新的 attestation，而不能静默重新解释旧 decision。
