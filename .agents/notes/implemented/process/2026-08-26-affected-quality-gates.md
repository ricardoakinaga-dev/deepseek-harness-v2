# Agent Note: Deterministic affected checks and release orchestration

Status: implemented

English | [中文](2026-08-26-affected-quality-gates.zh.md)

## Problem

The repository needs a quick local response to package-scoped edits without weakening the complete validation required for merge and release. It also needs named security, performance, and release checks whose outputs can be run and reviewed independently of the individual implementation packages.

## Decision

The repository exposes `test:affected`, `lint:affected`, and `typecheck:affected` as local fast paths. The selector reads tracked and untracked worktree paths, maps changed workspace packages through reverse package dependencies, and chooses package-owned tests and TypeScript projects without changing the full CI gates. Root compiler, lockfile, vendor, and test-configuration changes select the complete validation face.

`security:check` runs the high-confidence repository secret scan, focused redaction, extension-admission, skill, and HTTP policy tests, configuration ownership, package invariants, and a production dependency audit. `perf:check` records deterministic redaction, URL-policy, and extension-manifest microbenchmarks in `artifacts/engineering/performance/latest.json`. `release:check` composes release-family verification, security, performance, CI primary, packed-artifact consumers, a native Landlock rebuild, launcher tests, the native packed-install confinement proof on an enforcing kernel, and e2e checks without publishing. Its consumer graph rebuilds official artifacts after the Node compatibility lane, so the client build record and every consumer describe the same final tree. The packed-install steps use the native `pack-release.mjs --current-platform-only` path and keep npm optional dependencies enabled, so the host prebuilt `koffi` and Landlock packages are selected from the packed consumer.

## Consequences

The affected selectors reduce local feedback for scoped changes, while their conservative root-change rules avoid presenting a partial result as complete validation. The named security and performance commands leave reviewable artifacts, and the release command provides one non-publishing composition of the publication prerequisites. The final consumer rebuild adds a bounded serial phase but prevents compatibility checks from leaving stale or mixed artifacts for later checks.

Full CI, coverage, platform gates, and release workflows remain authoritative for merge and publication decisions. `release:check` is intentionally expensive because it includes the CI primary path; it does not replace provider-specific or platform-specific release jobs.

## Alternatives considered

**Run the full suite for every local edit.** Rejected because package-scoped feedback would wait for unrelated packages; the complete suite remains available and authoritative through the ordinary commands.

**Infer affected work only from staged files.** Rejected because local development frequently includes unstaged and untracked files; the selector reads the complete worktree state and falls back to the full face for root-level changes.

**Make affected checks authoritative CI gates.** Rejected because reverse dependency selection cannot replace platform, coverage, integration, or release-family validation; affected commands are explicitly advisory fast paths.

**Publish from `release:check`.** Rejected because the check must be safe to run repeatedly during review and must not mutate registries or release state.
