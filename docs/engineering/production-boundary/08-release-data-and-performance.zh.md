# Phase 3 发布信任、持久数据与性能

[English](08-release-data-and-performance.md) | 中文

发布就绪性结合字节身份、供应链证据、持久数据处理和经过测量的运行时预算。Checksum 记录是有用的完整性证据，但不是签名，也不能建立发布者身份。

## 发布信任

现有 release tool 负责 package family、packed artifact manifest、SBOM、provenance 和 verification。下一项扩展必须在 promotion 前绑定相同的 commit、lockfile、build profile、平台 artifact、Web 输出和 verification 运行。签名应使用带有已记录 trust root 的 Sigstore 或 repository signing 集成；自定义密码学不在范围内。

## 持久数据类别

| 类别 | 示例 | 所需控制 |
|---|---|---|
| Canonical session 数据 | Prompt、tool argument、model result、event envelope | Access policy、完整性验证、export 警告和有意的 deletion。 |
| 运营 projection | List、timeline、index、telemetry、workflow view | 可以从 canonical data 重建，或明确标记为 derived。 |
| Credential 和 authorization | Key、token、provider reference、approval fact | 不能隐式进入 child environment 或模型可见输出；使用 credential seam。 |
| 发布证据 | Checksum、SBOM、provenance、attestation | 绑定 commit 和 artifact 字节；发布前验证。 |

静态加密、key storage、rotation、backup、restore、RPO、RTO 和法律 deletion 需要明确的部署 policy 以及成熟的 key-management 选择。在该 policy 建立前，审计不能暗示 plaintext canonical log 具有机密性。

## 性能门槛

测量 CLI 冷启动和热启动、首次 provider request、session append/load、workflow admission、取消到 settlement、shutdown、Web history rendering、bundle raw/gzip/Brotli、parse/evaluation 以及长时间资源斜率。Report 包含 p50/p95/p99、RSS、heap、event-loop delay、active resource、持久化字节和 error rate。使用参数和 commit 都经过验证的同主机历史 baseline 进行比较，不能发明通用阈值。

## 构建 Web 证据

构建后，[`scripts/quality/web-asset-budget.ts`](../../../scripts/quality/web-asset-budget.ts) 会清点 `apps/web/dist` 下的每个文件，并为选定的文本产物记录原始字节数以及 gzip 和 Brotli 大小。

```sh
pnpm run build
pnpm run quality:web-assets --write artifacts/engineering/performance/web-assets.json
```

本地预算只针对初始的 `assets/index-*.js` 和 `assets/index-*.css`，因此 Vite hash 变化不需要修改脚本。Vendor、language、font、map 和其他发出的文件仍会出现在按路径排序的清单中，即使它们不在这两个预算内。缺少 build 或缺少初始 entry 时会 fail closed；超过预算的 diagnostic 会列出 selector、文件、指标、实际字节数和上限。

在相同输出和压缩设置下，Report 是确定性的；传入 `--write` 时会写入被忽略的 artifact 目录。这些上限用于发现此本地 build lane 的回归，不保证其他主机上的网络传输、parse time、rendering time 或性能。

## Promotion 规则

只有当 artifact 字节、证据、provenance、平台 lane 和 verification command 都指向同一个不可变输出时，release artifact 才可 promotion。当前本地 build 可以修复新鲜度证据，但不能产生签名、原生平台证明或生产数据 policy。
