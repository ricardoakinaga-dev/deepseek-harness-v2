# Phase 4 缺口矩阵

[English](00-gap-matrix.md) | 中文

此矩阵是 Phase 4 production-candidate 计划的起点。它记录当前仓库证据、每个阻塞项仍需的验收证明，以及所需的本地或外部行动。

| ID | 区域 | 当前证据 | 所需证明 | 状态 | 下一步 |
|---|---|---|---|---|---|
| P4.1 | Hostile extension 隔离 | Trust 元数据会拒绝 untrusted 的 in-process 执行；动态 host runner 仍通过 `node:vm` 执行获准的 host code；新的 process supervisor 是经过测试的 lifecycle substrate；现有 native helper 主要面向文件系统。 | release 组装的 untrusted extension 必须运行在独立 OS process 中，并具有有界 IPC、强制文件系统和网络 policy、进程树清理以及 native 对抗性证据。 | PARTIAL | 选择并验证 OS policy provider，然后接入 assembled host path；在此之前保持不支持的 process mode 为 fail-closed。 |
| P4.2 | 真实 DeepSeek provider | 测试 guard 要求 `DSH_REAL_PROVIDER_TESTS=1` 和非空 `DEEPSEEK_API_KEY`；keyless 测试和 transport fixture 已存在。 | 对当前 commit 执行带凭据 conformance，覆盖 streaming、tools、usage、cancellation、errors、replay 和已清理的 request evidence。 | UNAVAILABLE | 只在获得明确授权的 credentialed runner 上执行，并写入已清理的证据。 |
| P4.3 | Native 平台 | 本地证据仅覆盖 Linux x64；Wine 只用于诊断，没有 Windows 或 macOS 主机证据。 | 写入与 commit、主机、toolchain 和 artifact digest 绑定的 Linux、Windows、macOS arm64 以及适用的 macOS x64 native 记录。 | PARTIAL | 在对应主机上执行缺少的 native lane，并附上可独立审查的记录。 |
| P4.4 | Workflow 与 session live control | 顶层 workflow consumer 已在 base composition 中使用可选的 `ctx.workflowControlRegistry`：稳定的 session/tool-call control id、Host 分配的 run id、owner heartbeat、durable cancellation observation 和 settlement 会与 `tool-workflow/run-start` 关联；storage-only 的 `workflow status` 和 `workflow cancel` 已可用。Cold worker rehydration、safe script replay 和跨主机 recovery 仍不支持。 | Durable state、owner lease、generation fencing、heartbeat 过期、cancellation settlement、有界 retry、idempotency 声明和安全 resume 拒绝与 product provider 集成，并具备 restart 和 duplicate-execution evidence。 | PARTIAL | 增加获批准的 durable worker/session recovery provider，并执行 restart、fencing、cancellation 和 duplicate-execution qualification；在无法安全重建 parent Agent 和 script state 前，继续拒绝 `run` 和通用 resume。 |
| P4.5 | 长时间可靠性 | Keyless persistence 和 AgentLoop lifecycle soak 提供短时本地证据，含 100 ms memory sample 和 endpoint slope；没有 4h、8h 或 24h time series。 | 在 restart 和 fault injection 下运行 multi-agent 与 subagent，记录 resource slope、确定性 replay，并证明没有 orphan work。 | PARTIAL | 定义分阶段 workload，并在容量合适的主机上执行。 |
| P4.6 | Release signing 与 attestation | SBOM、provenance 和 digest-bound release evidence 已存在；signing 明确未配置，本机也没有 verifier。 | 以可验证的密码学 signature 或 attestation 绑定 source、builder、artifacts、SBOM 和 provenance。 | UNAVAILABLE | 在 release automation 中配置获准的 signing identity 和 verifier。 |
| P4.7 | Durable data 安全 | Canonical session data 仍可 replay；凭据使用 reference 表示；没有当前的 backup/restore 或 retention drill。 | 不含 secret 的 backup manifest、完整性校验的 staged restore、retention dry-run、keystore/encryption policy 和 audit trail。 | IN_PROGRESS | 添加非破坏性的 manifest、restore validation 和 retention 计划；推迟删除与 key provisioning。 |
| P4.8 | Performance baseline | Version-3 keyless benchmark evidence 把 duration distribution 绑定到 commit、worktree、configuration、host、toolchain 和 built CLI artifact，记录 CPU、RSS、heap、filesystem、event-loop 与 active-resource metric，并把测得的 wall-time/resource metric 和 percentile 与明确的同主机 budget 比较；没有覆盖所有主要 command 的 Phase 4 host-normalized gate。 | 以 commit 绑定的 build、typecheck、lint、docs、test、coverage、web、release 和 runtime baseline 及 regression budget。 | PARTIAL | 为其余 command 和 assembled-runtime workload 定义并执行 budget。 |

## 分类规则

在所有必需的 production-candidate 类别都有新鲜证据前，当前 candidate 保持 `MVP`。`PARTIAL`、`UNAVAILABLE`、`FAILED`、`STALE` 和 `NOT_RUN` 不能通过推断、mock、Wine 或历史 artifact 转换为 `PROVEN`。

当前 authority 允许仓库变更、测试、文档、非破坏性诊断和证据生成。不允许 provider 流量、Windows 或 macOS native 执行、signing identity 使用、发布、部署或不可逆 retention 操作。

## 证据锚点

- [Phase 3 final audit](../production-boundary/final-audit.zh.md) 记录此前的 Linux x64 MVP 及其限制。
- [Phase 4 执行计划](../../../.agent/plans/phase4-production-candidate.md) 定义冻结的 quality bar 和工作顺序。
- [Phase 3 testing policy](../../testing.zh.md) 规定 keyless、provider、snapshot 和 artifact 证据。
