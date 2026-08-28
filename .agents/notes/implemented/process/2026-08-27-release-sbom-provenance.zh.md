# Agent Note: Release SBOM 与 provenance 证据

Status: implemented

[English](2026-08-27-release-sbom-provenance.md) | 中文

## Problem

Release artifact 已有 checksum 证据，但没有生成的组件目录或 provenance 记录来把 packed file 绑定到 source revision 和 release family。

## 决策

Release workflow 现在在 artifact evidence manifest 之后生成并验证 CycloneDX 1.5 SBOM 与版本化 provenance 记录。该记录把 release family 和 commit 绑定到 `pnpm-lock.yaml`、精确的 artifact manifest、生成的 SBOM 字节、Node 与 pnpm 版本、平台、架构以及每个 packed artifact digest。记录与 npm tarball 分开上传，并在 publish job 中再次验证。

## Consequences

Provenance 记录明确报告 `signing.status: not-configured`。Checksum 和 provenance 是完整性证据，不是加密签名。仓库不自制签名；未来 release 环境可以增加受维护的 Sigstore 或平台签名 action，同时保留该验证步骤。

## Alternatives considered

**把 checksum 当作签名。** Checksum 不能认证生成者，因此 release 路径报告这一限制而不做该声明。

**从工作树生成目录。** Release evidence 必须描述 packed artifact 及其 lockfile，因此 SBOM 从选定 release-family manifest 推导。

**加入无人维护的签名实现。** 没有受管理的 key 或验证集成时进行签名会制造虚假保证，因此加密签名保留为 release 环境能力。

## 验证

- `pnpm exec vitest run scripts/release/supply-chain.spec.ts`
- `pnpm run release:supply-chain -- write --family <dsh|vendor> --root <packed-artifacts> --out <evidence-dir>`
- `pnpm run release:supply-chain -- verify --family <dsh|vendor> --root <packed-artifacts> --out <evidence-dir>`

SBOM 从 release-family manifest 和固定的 pnpm lockfile 推导。它记录组件目录与身份；它不能证明未签名 package 安全，也不能证明 build 能在不同主机上可重现。
