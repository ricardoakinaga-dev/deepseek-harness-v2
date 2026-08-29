# Agent Note: Phase 4 local production-boundary foundations

Status: implemented

English | [中文](2026-08-28-phase4-local-production-boundaries.zh.md)

## Problem

The Phase 3 MVP had evidence for cooperative extension execution, process-local workflow handles, and selected persistence soaks, but it could not support a production-candidate claim for hostile extensions, restart-safe workflow ownership, or durable data handling. Provider credentials, non-Linux hosts, signing identity, and publication remained external requirements.

## Decision

Keep the Cordis capability seams and add local foundations at their existing extension points. The host-runner process subpath owns a real child-process supervisor with explicit argv, scrubbed environment, bounded versioned JSON IPC, request cancellation, timeouts, redacted diagnostics, and best-effort process-tree teardown; over-limit diagnostics are omitted rather than retaining a possibly secret suffix, and explicit sensitive environment overrides are rejected. It does not silently replace the current cooperative runner. The workflow package exports a version-2 serializable lease and generation controller with a request fingerprint, durable checkpoints, bounded retry identity, cancellation state, and unsafe-resume refusal; its local JSON provider re-reads under a cross-process lock, performs conditional replacement, and drains a live engine run before publishing lease expiry. The persistence adapter remains responsible for atomic conditional replacement. Phase 4 evidence uses strict commit, worktree, configuration, host, artifact, category, and status bindings. Backup evidence is secret-free, integrity checked, staged for new or empty targets, and retention is report-only.

External evidence remains explicit. A configured credential is not provider proof, Wine is not native proof, and an unsigned provenance record is not attestation proof. The candidate checker forces a conservative `MVP` classification whenever any required category is not `PROVEN`. File-backed settings now reject existing POSIX documents readable by group or other users during boot, reload, and preparation; this is permission enforcement, not encryption or key storage. The web development watcher pins tsdown to its `tsx` config loader on Node 22.19 because the native loader path fails through `import-without-cache`; this fixes the immediate loader error, but the all-package watcher still exceeds the local HMR readiness budget.

The keyless benchmark report is version 4 and binds duration distributions to commit, worktree, configuration, host, toolchain, and the measured CLI artifact. It records child-process CPU time, maximum RSS, and filesystem counters for each CLI workload, alongside orchestrator heap and event-loop observations; it rejects incomplete or incomparable historical reports and applies the regression budget to wall time, CPU, maximum RSS, I/O counters, and distribution percentiles. The persistence and AgentLoop soaks are version 2 and emit 100 ms memory samples with endpoint slopes; these reports remain short-run evidence until the staged multi-hour workloads execute. Quality-workload teardown now returns at its deadline and quarantines resources whose disposer is still pending.

## Alternatives considered

**Treat `node:vm`, worker threads, or Cordis fibers as hostile-code isolation.** Rejected because they share the host process and do not establish an operating-system security boundary.

**Put workflow persistence and restart behavior into `agent-loop`.** Rejected because ownership, checkpoint, and retry policy belong to the workflow capability seam and must not duplicate the loop.

**Accept self-reported provider, platform, or signing status.** Rejected because production claims require current executable evidence bound to the candidate and its host; unavailable external lanes stay unavailable.

**Redact canonical session state or export secrets in backups.** Rejected because replay requires canonical model-visible facts and backup paths must not widen credential exposure.

## Consequences

Local tests now exercise real OS-process lifecycle and protocol failures, lease fencing and safe-resume decisions, provider-exclusive workflow startup, strict Phase 4 evidence validation that requires non-empty execution markers for `PROVEN` categories, non-destructive backup/restore behavior, descriptor-based owner-only settings-file access on POSIX, and historical benchmark/soak report rejection. The workflow persistence seam now requires an expected-record argument and an exclusive transaction for cross-process lifecycle fencing; its local JSON provider re-reads under a cross-process lock before atomic replacement and holds that lock through synchronous engine startup so stale records cannot be published between `running` and start. The process substrate is not yet an assembled hostile-extension provider, the workflow controller is not distributed consensus or exactly-once side-effect execution, and session-event integration, encryption, key storage, retention deletion, external provider traffic, native Windows/macOS evidence, and release signing remain open gates. The normal Web build and the corrected skill-row snapshot pass; the real all-package HMR path remains open because its watcher does not become ready within 60 seconds on the four-CPU Linux host.

## Verification

- `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow-control-file/tests/file-persistence.spec.ts`
- `pnpm exec vitest run scripts/engineering/phase4-qualification-evidence.spec.ts scripts/engineering/production-candidate-check.spec.ts scripts/engineering/phase4-data-evidence.spec.ts`
- `pnpm exec vitest run scripts/dev-web.spec.ts`
- `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts`
- `pnpm exec vitest run packages/settings/settings-file/tests/local.spec.ts packages/settings/settings-file/tests/concurrency.spec.ts packages/settings/settings-file/tests/lock-race.spec.ts packages/settings/settings-file/tests/loader-composition.spec.ts packages/settings/settings-file/tests/watcher.spec.ts`
- `pnpm exec tsc -b packages/workflow/workflow/tsconfig.json --pretty false`
- `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts scripts/quality/agent-loop-soak.spec.ts`
- `pnpm exec vitest run packages/settings/settings-file/tests/local.spec.ts`
- `pnpm run production-candidate:package-smoke`
- `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0 --sizes=2 --json`
- `pnpm run quality:agent-soak -- --sessions=1 --turns=1 --json`
- `pnpm run quality:agent-loop-soak -- --cycles=1 --turns-per-cycle=1 --json`
