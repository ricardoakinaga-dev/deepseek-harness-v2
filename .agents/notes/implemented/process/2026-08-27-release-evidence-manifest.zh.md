# Agent Note: Release evidence manifest

Status: implemented

[English](2026-08-27-release-evidence-manifest.md) | 中文

## Problem

发布打包 job 会生成 tarball 和发布顺序文件，然后将该目录传给独立的发布 job。现有 workflow 会在上传前检查文件，但不会携带记录生成 commit、完整文件集合或发布前检查的机器可读记录。因此，后续 job 可能在没有仓库内验证步骤的情况下消费不完整或已修改的目录。

## Decision

发布脚本为每个 npm 产物目录提供 `release:evidence write` 和 `release:evidence verify`。写入器记录发布 family、当前 checkout 的完整 Git commit、除 `evidence-manifest.json` 外的每个普通文件、文件字节数、SHA-256 摘要，以及打包前完成的命名检查。写入器要求 tracked checkout 干净，并且至少有一项检查和一个产物。

验证器要求 manifest 存在，将其中的 family 和 commit 与当前 checkout 比较，要求每项记录的检查状态都是 `passed`，重新计算每个记录文件的摘要，拒绝缺失或多出的文件，并拒绝字节数或摘要不一致。dsh 和 vendor 的打包 workflow 会在上传前生成并验证 manifest；发布 workflow 会在发布前验证下载的目录。

该 manifest 是完整性记录，而不是签名的 attestation。manifest 的真实性仍由 workflow 产物传输和 GitHub checkout 提供信任来源。

## Alternatives considered

**只保留 `SHA256SUMS`。** 校验和列表能够覆盖字节，但不能将文件集合绑定到发布 family、commit 或已完成的检查，因此无法验证整个交接过程。

**现在加入 Sigstore 或 SLSA。** 签名 attestation 可以加强外部真实性，但需要身份、权限和更大的 workflow 集成。当前本地 manifest 已经补上确定性的交接记录，且不引入这些外部依赖。

**让 `release:pack` 运行所有检查。** 这会把产物生成与仓库完整 gate 图耦合，并重复 workflow 的调度。workflow 在现有发布边界记录检查结果即可。

## Consequences

发布目录现在会多出一个 JSON 文件；上传目录与打包 job 的 evidence 不一致时，发布会失败并停止。写入器会在计算 artifact 目录 hash 前，在干净 checkout 中执行每个声明的 workflow check；验证器会核对记录的状态和命令元数据，但发布 job 不会重新运行这些 check。未来修改格式时必须增加 manifest 版本并提供验证器支持。

## Testing

`scripts/release/evidence.spec.ts` 覆盖规范化生成、未修改时的验证、文件缺失和多出、字节变化、commit 与 family 不一致、执行检查、失败检查以及空目录。
