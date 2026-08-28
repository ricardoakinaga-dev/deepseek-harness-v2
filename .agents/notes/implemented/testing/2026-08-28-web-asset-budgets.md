# Agent Note: Deterministic built Web asset budgets

Status: implemented

English | [中文](2026-08-28-web-asset-budgets.zh.md)

## Problem

The Web build emitted hashed JavaScript and CSS files whose names changed independently of source review. The repository had no deterministic check that inventoried the emitted files or detected local initial-entry size regressions.

## Decision

`scripts/quality/web-asset-budget.ts` walks `apps/web/dist` in sorted order, rejects symbolic links and unsupported entries, records raw bytes plus gzip and Brotli bytes for compressible assets, and applies hash-independent budgets to `assets/index-*.js` and `assets/index-*.css`. `quality:web-assets` exposes the check. A missing build, missing initial entry, or exceeded limit fails closed; vendor, language, font, map, lazy, and other files remain in the inventory even when they have no targeted budget. The optional JSON report is deterministic and belongs under ignored engineering artifacts.

## Alternatives considered

**Budget the exact Vite filenames.** Rejected because content hashes are build output details and would turn every valid hash change into a gate edit.

**Use one total-dist ceiling.** Rejected because it hides which entry regressed and lets unrelated lazy or vendor output mask an initial-load change.

**Claim network, parse, or rendering performance from byte counts.** Rejected because compression settings and local bytes do not establish transfer, evaluation, or browser behavior on another host.

## Consequences

Keyless builds have a repeatable local byte-regression signal and a complete emitted-file inventory. The ceilings are repository-local starting values, not universal performance requirements; calibrated host-specific measurements and parse/evaluation checks remain separate work.

## Verification

`pnpm exec vitest run scripts/quality/web-asset-budget.spec.ts` covers deterministic inventory, compressed metrics, missing output, missing initial entries, and targeted failures. `pnpm run quality:web-assets` verifies the current built Web output without contacting a provider.
