# 发布缺口分析

[English](release-gap-analysis.md) | 中文

发布自动化会生成 artifact，但当前 workflow 不要求在发布前生成完整且绑定 commit 的 readiness 记录。

## 当前自动化

发布 workflow 位于 [`.github/workflows`](../../../.github/workflows)。[`release-publish.yml`](../../../.github/workflows/release-publish.yml) 发布打包后的 artifact。Python 打包和 executable 构建使用独立 workflow。[`scripts/release`](../../../scripts/release) 中的发布脚本验证包元数据和 checksum，third-party notices 记录依赖许可证。

## 证据缺口

发布依赖不是一个同时消费 Linux static/unit、带凭据 provider、原生 Windows、macOS、SDK、ACP 和 hook 证据的 readiness job。必需 aggregate 排除了 native Windows lane，macOS serial lane 已禁用，真实 DeepSeek Web search 被跳过。这些事实来自当前 workflow 和 provider 测试，不是发布批准。

发布 workflow 现在通过 [`scripts/release/evidence.ts`](../../../scripts/release/evidence.ts) 和 [`scripts/release/supply-chain.ts`](../../../scripts/release/supply-chain.ts) 生成并验证机器可读的 artifact evidence manifest、CycloneDX 1.5 SBOM 和 release provenance。记录绑定 package bytes、family、commit、lockfile digest、toolchain 和 artifact digest。它们不是加密签名：没有配置 signing key、Sigstore identity、Rekor record 或完整 SLSA/in-toto attestation，SBOM 是仓库生成的 inventory，而不是独立 attested build。

仓库仍然没有完整的 `release-readiness` job 来消费 Linux static/unit、带凭据 provider、原生平台、SDK/ACP/hook 和 keyless long-run 证据，并拒绝过期或不可用的类别。State-of-the-Art checker 为本计划提供本地、绑定 commit/worktree 的 ledger，但它还不是 publish authorization aggregate。Artifact retention 也是 workflow 策略，必须足够长以便审计 evidence record。

## 验收标准

创建以精确 commit 或 tag 为 key 的 release-readiness job。它必须消费命名的 workflow 结果，拒绝缺失或过期的 run id，记录环境和 artifact digest，附加 SBOM 与 provenance/signature 输出，并在必需平台或 provider lane 不可用时 fail closed。Publish workflow 必须依赖该 job，不能只由 package step 触发。

Evidence manifest 和 supply-chain pair 是机器可读的，在 packed artifact 旁生成，并在 publish job 上传 bytes 前验证。Provenance 明确记录 signing 未配置。Final audit 应把每个请求标准分类为 proven、failed、unavailable 或 intentional out of scope；不能把“production ready”当作绿色 package build 的同义词。
