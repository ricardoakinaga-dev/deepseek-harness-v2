# Agent Note: Deterministic built Web asset budgets

Status: implemented

[English](2026-08-28-web-asset-budgets.md) | 中文

## Problem

Web build 会生成与 source review 相互独立变化的带 hash JavaScript 和 CSS 文件。代码库没有确定性的检查来清点生成文件，或检测初始 entry 的局部大小回归。

## Decision

`scripts/quality/web-asset-budget.ts` 按排序顺序遍历 `apps/web/dist`，拒绝 symbolic link 和不支持的 entry，为可压缩资产记录原始字节数、gzip 字节数以及 Brotli 字节数，并对 `assets/index-*.js` 和 `assets/index-*.css` 执行与 hash 无关的预算。`quality:web-assets` 暴露该检查。缺少 build、缺少初始 entry 或超过上限时都会 fail closed；vendor、language、font、map、lazy 和其他文件即使没有针对性的预算，也仍会保留在 inventory 中。可选的 JSON report 是确定性的，并放在被忽略的 engineering artifact 目录下。

## Alternatives considered

**为确切的 Vite 文件名设置预算。** 否决，因为内容 hash 属于 build 输出细节，会把每次有效的 hash 变化变成 gate 编辑。

**使用整个 dist 的单一总大小上限。** 否决，因为它无法指出哪个 entry 发生回归，并允许无关的 lazy 或 vendor 输出掩盖初始加载变化。

**从字节数推断网络、parse 或 rendering 性能。** 否决，因为压缩设置和本地字节数无法证明其他主机上的传输、evaluation 或 browser 行为。

## Consequences

Keyless build 获得了可重复的局部字节回归信号和完整的生成文件 inventory。这些上限是仓库本地的初始值，不是通用性能要求；经过校准的、带 host 标记的测量以及 parse/evaluation 检查仍是独立工作。

## Verification

`pnpm exec vitest run scripts/quality/web-asset-budget.spec.ts` 覆盖确定性 inventory、压缩指标、缺少输出、缺少初始 entry 以及针对性失败。`pnpm run quality:web-assets` 在不连接 provider 的情况下验证当前的 built Web 输出。
