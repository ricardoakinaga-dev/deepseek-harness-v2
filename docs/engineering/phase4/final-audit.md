# Phase 4 production-candidate final audit

English | [中文](final-audit.zh.md)

Capture date: 2026-08-29. This audit records the evidence available in this checkout for the Phase 4 production-candidate program. It is not a production approval, and a local test result does not establish provider, platform, signing, deployment, or operational evidence that was not executed.

## EXECUTIVE SUMMARY

The repository has a tested local foundation for the remaining Phase 4 boundaries: a real child-process supervisor substrate, a serializable workflow-control seam with a locally integrated top-level live-control path, strict qualification and candidate-record validators, and non-destructive data-evidence helpers. The Cordis plugin architecture and the existing agent loop remain unchanged. Web snapshot coverage passes for the corrected skill-row golden, but the real HMR lane still cannot reach the watcher-ready signal within its 60-second test budget on this host.

The conservative classification is `MVP`. The current dynamic extension host still uses `node:vm` for its existing in-process path, the new process substrate is not yet the assembled hostile-extension path, no credentialed DeepSeek run was authorized, Windows and macOS were not available, no multi-hour endurance run was executed, and signing, attestation, encryption, key-store, and destructive retention evidence are unavailable.

No paid provider request, native-host claim, release publication, signing operation, deployment, irreversible migration, or destructive retention operation was performed. Qualification and candidate records are integrity-checked self-reports; they are not independent provider, platform, signer, or publication attestations.

## READINESS CLASSIFICATION

The machine-readable pair is [baseline.json](../../../artifacts/engineering/phase4/baseline.json) and [readiness.json](../../../artifacts/engineering/phase4/readiness.json). `pnpm run production-candidate:check -- check --json` is the promotion gate. It binds both records to the current commit, worktree, configuration files, host, and checksum-validated evidence files.

| Classification | Decision | Reason |
|---|---|---|
| `MVP` | Current | Local seams and keyless evidence are available, but required categories remain partial or unavailable. |
| `Release Candidate` | Not eligible | Provider, native matrix, hostile isolation, endurance, durable live control, and release proof are incomplete. |
| `Production Candidate` | Not eligible | The release and operational acceptance criteria are not met. |
| `Production Ready` | Not eligible | No production environment, operational recovery, signing, or deployment approval evidence exists. |

`PARTIAL`, `UNAVAILABLE`, `FAILED`, `STALE`, and `NOT_RUN` remain blocking states. They are not promoted by inference, mocks, historical artifacts, Wine, or a successful validator run. The checker currently hard-caps every classification at `MVP` until a trusted signed release receipt is integrated; checksum and worktree binding provide integrity/freshness checks, not authenticity.

## ARCHITECTURE PRESERVATION

The change preserves the capability-seam model and adds extension points beside the existing implementation: `@deepseek-ai/dsh-cordis-host-runner/process` exports the process substrate, `@deepseek-ai/dsh-workflow/control` exports serializable control state, `@deepseek-ai/dsh-workflow-control-file` supplies the local persistence provider and registry, and `scripts/engineering` owns evidence validation. The base bundle mounts that registry, and the top-level `tool-workflow` consumer uses stable control ids, host-assigned run ids, leases, heartbeats, cancellation, and settlement; the CLI exposes storage-only status and cancellation intent. No loop rewrite or compatibility format rewrite was introduced.

The process supervisor is deliberately not silently substituted into the current dynamic runner. The host loader continues to reject unsupported process mode until a security-approved provider composes the OS policy, IPC protocol, resource limits, and lifecycle into the assembled profile. The web development watcher pins tsdown to its `tsx` config loader on Node 22.19 because the native loader path fails through `import-without-cache`; its normal build remains green, while the all-package watch startup is still too slow for the HMR test budget.

## PLUGIN ISOLATION

Current status: `PARTIAL`.

The new supervisor starts an explicit executable and argument vector without a shell, scrubs ambient `KEY`/`PASSWORD`/`SECRET`/`TOKEN` and `DSH_*` variables, rejects the same sensitive explicit overrides, applies explicit limits, uses a bounded newline-delimited JSON protocol, correlates request ids, supports cancellation and timeouts, retains bounded redacted diagnostics, omits over-limit diagnostic tails, and tears down a process tree on a best-effort basis. Its focused test suite passed 21/21.

This is a real OS-process lifecycle substrate, not hostile-code containment. It currently lacks the assembled filesystem and network policy, OS sandbox enforcement, resource accounting, native adversarial fixtures, and product-host integration required by P4.1. The existing VM path must not be described as an isolation boundary.

## DEEPSEEK PROVIDER

Current status: `UNAVAILABLE`.

The real-provider lane requires the exact opt-in `DSH_REAL_PROVIDER_TESTS=1` and a nonblank, whitespace-free `DEEPSEEK_API_KEY`. No credential or paid-traffic authority was present for this run. Keyless transport and adapter tests do not prove streaming, tools, usage, cancellation, provider errors, replay, or sanitized request evidence against the real service.

The qualification validator and the generated provider record preserve this fact; they do not manufacture a pass from fixtures.

## WEB VALIDATION

The corrected `skill-tool-row` browser snapshot passes 2/2. The real HMR browser test remains failed: `pnpm run dev:web` starts tsc successfully but does not print `dev-web: watching` within 60 seconds on the four-CPU Linux host. A temporary 15-minute diagnostic run also exceeded its readiness budget, so the HMR path is not represented as proven.

## LINUX/WINDOWS/MACOS

| Target | Status | Evidence | Remaining proof |
|---|---|---|---|
| Linux x64 | `PARTIAL` | Local Linux host and focused repository checks; qualification record under `artifacts/engineering/phase4/qualifications/linux-x64.json`. | Native hostile fixtures, resource and filesystem denial checks, full candidate workload, and operational recovery. |
| Windows x64 | `UNAVAILABLE` | No native Windows runner was available. Wine is diagnostic only. | Native process, filesystem, teardown, CLI, and assembled-profile evidence. |
| macOS arm64 | `UNAVAILABLE` | No native macOS arm64 runner was available. | Native arm64 process, filesystem, teardown, CLI, and assembled-profile evidence. |
| macOS x64 | `UNAVAILABLE` | No native macOS x64 runner was available. | Native x64 process, filesystem, teardown, CLI, and assembled-profile evidence where supported. |

The records for the unavailable targets are explicit `UNAVAILABLE` qualifications, not skipped passes.

## WORKFLOW CONTROLLER

Current status: local control seam `PROVEN`; assembled product lifecycle `PARTIAL`.

`WorkflowController` stores version-2 JSON state, a SHA-256 request fingerprint, owner and lease identity, generation fencing, heartbeat expiry, bounded attempts, operation and idempotency identity, side-effect settlement, checkpoints only after settlement, cancellation state, and refusal of unsafe resume without a durable checkpoint or known-safe idempotency. It cancels and disposes a live run held by the same controller when its lease expires or the record settles; if expiry or engine-start cleanup fails, it fences the record as `unsafe-resume` before propagating the failure. `FileWorkflowControlPersistence` now provides a local JSON file implementation with lock-and-re-read conditional replacement, an exclusive transaction held through synchronous engine start, atomic rename, owner-only permissions, and reopen/stale-writer tests; `FileWorkflowControlRegistry` enumerates records and writes cancellation requests through the same provider. The controller is available through the public `@deepseek-ai/dsh-workflow/control` export, and the focused CLI/tool/provider integration command passed 67/67.

The controller and local file provider do not provide distributed consensus, exactly-once external effects, a durable worker provider, or recovery of a live run held by another crashed host. The top-level `tool-workflow` path now integrates local live control and the CLI can inspect records or write cancellation intent, but neither path reconstructs a worker, rehydrates a parent session, replays a script, or provides cross-host recovery. The provider trusts the caller's idempotency declaration until an external provider enforces it. P4.4 remains partial until an approved recovery provider proves restart, fencing, cancellation, and duplicate-execution behavior beyond this local live path.

## SESSION LIFECYCLE

Existing session persistence and projection remain available and model-visible state stays tied to the session log. A top-level `tool-workflow` call now correlates its session event with a durable local control record, and `workflow status`/`workflow cancel` inspect that record or write cancellation intent; a live owner's heartbeat observes the intent. These commands do not cold-rehydrate a worker or recover an arbitrary live workflow after process restart, and `workflow run`/`workflow resume` remain fail-closed. Session recovery and operational commands therefore remain `PARTIAL`.

## LONG-RUN

No 4-hour, 8-hour, or 24-hour run was executed. The version-2 keyless persistence and AgentLoop runners now capture 100 ms memory samples and endpoint slopes during short lifecycle workloads, but there is no current time series for multi-agent load, subagent churn, restart fault injection, orphan detection, deterministic replay, or the required multi-hour resource behavior. P4.5 remains `PARTIAL`.

## MULTI-AGENT

No fresh provider-backed multi-agent qualification was available. The controller tests cover one serializable record and its transitions; they do not establish cross-agent scheduling fairness, shared durable ownership, or duplicate suppression under concurrent hosts.

## SUBAGENTS

No fresh subagent endurance or crash-recovery lane was run. Existing subagent composition and delegation behavior remain outside the new local proof and must be included in the staged long-run matrix before promotion.

## CRASH RECOVERY

The process substrate tests exercise child exit, timeout, cancellation, malformed protocol, bounded diagnostics, and process-tree cleanup paths. The controller converts an expired active lease to an interrupted state and refuses unsafe resume when the side effect outcome cannot be made safe.

There is no assembled crash-recovery run proving that session persistence, workflow state, worker ownership, subprocess descendants, and external side effects agree after host termination. That gap blocks a stronger classification.

## MEMORY

The process substrate bounds protocol frames, pending requests, timer values, and retained diagnostics. The short keyless persistence and AgentLoop reports record RSS, heap, 100 ms memory samples, and endpoint slopes; no Phase 4 memory-slope or RSS budget is established for the assembled application, worker threads, multi-agent load, or long-run subprocesses. A bounded buffer is not a proof of bounded total process memory.

## PERFORMANCE

The version-4 keyless benchmark binds its captured duration distributions to the current commit, worktree, configuration, host, toolchain, and built CLI artifact, and records per-CLI-child CPU time, maximum RSS, and filesystem counters alongside orchestrator heap, event-loop delay, and active resources. Its strict comparator requires matching workload and host inputs, rejects empty, partial, old-schema, missing-metric, and zero-duration reports, and applies the regression budget to wall time, CPU, maximum RSS, I/O counters, and distribution percentiles. This is an executable local baseline mechanism, not a complete Phase 4 baseline for build, typecheck, lint, docs, tests, workflow control, session commands, or assembled runtime workloads; no historical baseline is committed and the candidate classification remains `MVP`.

## DURABLE DATA

The new data-evidence utility validates a versioned manifest, normalized repository-relative paths, regular files, byte counts, SHA-256 digests, secret-looking content, staged restore targets, and report-only retention decisions. Its focused suite passed 10/10.

Durable session data is not newly encrypted by this change, and no approved key-store, key rotation, backup confidentiality, access audit, or deletion policy was supplied. P4.7 remains `PARTIAL`.

## BACKUP/RESTORE

The local manifest and staged-restore checks passed 10/10 and do not delete source data. Retention reporting is explicitly dry-run/report-only. This proves utility behavior, not a production backup service, off-host recovery, key recovery, retention approval, or a destructive deletion drill.

## RELEASE SIGNING

Current status: `UNAVAILABLE`. No signing identity, verifier, signature, or attestation service was configured. A digest or checksum alone is not cryptographic release signing, and no publication was attempted.

## SUPPLY CHAIN

The repository retains its existing lockfile, package and release checks, and the Phase 4 checker binds evidence to source/configuration fingerprints. No current cryptographic attestation binds the source, builder, artifacts, SBOM, and provenance. Supply-chain readiness is therefore `PARTIAL`.

## SCORECARD

| Category | Status | Evidence-scoped conclusion |
|---|---|---|
| Architecture | `PARTIAL` | Plugin seams preserved; Phase 4 integrations are not complete. |
| Security | `PARTIAL` | Validators and local defensive paths pass; hostile and external security acceptance is open. |
| Extension isolation | `PARTIAL` | OS-process substrate passes focused tests; no assembled hostile boundary. |
| Provider | `UNAVAILABLE` | No authorized real DeepSeek run. |
| Linux | `PARTIAL` | Linux x64 local evidence only. |
| Windows | `UNAVAILABLE` | No native runner. |
| macOS arm64 | `UNAVAILABLE` | No native runner. |
| macOS x64 | `UNAVAILABLE` | No native runner. |
| Workflow lifecycle | `PARTIAL` | Local registry and top-level live control pass focused checks; cold worker/session recovery and cross-host ownership are unproven. |
| Session lifecycle | `PARTIAL` | Session correlation and storage-only status/cancel are present; restart recovery is open. |
| Long-run | `PARTIAL` | No required multi-hour matrix. |
| Memory | `PARTIAL` | No assembled slope or RSS budget. |
| Performance | `PARTIAL` | A fresh host-bound baseline pair exists; a complete Phase 4 regression budget is not established. |
| Data security | `PARTIAL` | Manifest validation is local; encryption/key-store policy is open. |
| Backup/restore | `PARTIAL` | Non-destructive local manifest and staged-restore utility tests pass; a production backup service, off-host restore, and key recovery are not proven. |
| Release signing | `UNAVAILABLE` | No signing identity or verifier. |
| Supply chain | `PARTIAL` | Existing checks and binding exist; no verified attestation. |
| DX | `PROVEN` | Candidate-record validator tests pass and the gate is executable; promotion remains MVP-capped. |

## TEST RESULTS

| Command or check | Result |
|---|---|
| `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts` | 21/21 passed |
| `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow/tests/workflow.spec.ts packages/workflow/workflow/tests/invariant.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts` | 42/42 passed |
| `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/loader-composition.spec.ts --maxWorkers=1 --no-file-parallelism` | 67/67 passed; top-level live control, cancellation races, heartbeat failure recovery, registry, and Loader composition |
| `pnpm exec vitest run scripts/engineering/phase4-qualification-evidence.spec.ts scripts/engineering/production-candidate-check.spec.ts scripts/engineering/phase4-data-evidence.spec.ts` | 30/30 passed, including the zero-byte evidence rejection regression |
| `pnpm exec vitest run packages/settings/settings-file/tests/*.spec.ts` | 51/51 passed, including regular-file, symlink, FIFO, concurrency, lock-race, loader, and watcher coverage |
| `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/runner.spec.ts packages/extensions/cordis-host-runner/tests/sandbox.spec.ts packages/extensions/cordis-host-runner/tests/composition.spec.ts` | 68/68 passed |
| `pnpm run build` | Passed; generated host, client, and Web artifacts (warnings only) |
| `pnpm run typecheck` | Passed |
| `pnpm exec vitest run --config vitest.e2e.config.ts apps/cli/tests/built-bin.e2e.ts` | 20/20 passed |
| `pnpm exec vitest run apps/cli/tests/source-launch.compat.spec.ts` | 2/2 passed |
| `pnpm run check:ci:coverage` | 2 gates passed, 0 failed |
| `pnpm run security:check` | 112/112 security tests passed; audit clean |
| `pnpm run hygiene` | 13/13 passed |
| `DSH_GATE_CONCURRENCY=1 pnpm run check:ci:static` | 37/37 passed |
| `DSH_GATE_CONCURRENCY=1 pnpm run check:ci:artifacts` | 5/5 passed |
| `pnpm run doc-sync` | 28/28 passed |
| `pnpm run duplication` | 0 clones found |
| `pnpm run perf:check` | Passed selected budgets; see `artifacts/engineering/performance/latest.json` |
| `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts scripts/quality/agent-loop-soak.spec.ts` | 15/15 passed; strict historical benchmark validation and short-run memory-slope checks |
| `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0 --sizes=2 --json` | Passed keyless real CLI/persistence workload; schema 4 report included child-process duration, CPU, RSS, and filesystem counters |
| `pnpm run production-candidate:package-smoke` | Passed packed-file-list check and built-artifact import of `@deepseek-ai/dsh-workflow/control` through the package export map |
| `pnpm run quality:agent-soak -- --sessions=1 --turns=1 --json` | Passed short keyless persistence lifecycle with memory samples and endpoint slopes |
| `pnpm run quality:agent-loop-soak -- --cycles=1 --turns-per-cycle=1 --json` | Passed short real AgentLoop create/resume lifecycle with memory samples and endpoint slopes |
| `pnpm run test:e2e` | 133 passed, 73 skipped; credentialed provider cases skipped by the keyless guard |
| `pnpm run test:snapshot` | 2 timeout failures under default parallel replay; not treated as a pass |
| `DSH_SNAPSHOT_MAX_CONCURRENCY=1 pnpm run test:snapshot` | 126/126 passed, 2 skipped across 13 files |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts` | 2/2 passed after correcting the stale golden |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/hmr-live.e2e.ts` | Failed 1/1; the watcher did not become ready within 60 seconds |
| `DSH_GATE_CONCURRENCY=1 DSH_SNAPSHOT_MAX_CONCURRENCY=1 pnpm run release:check` | Failed at the web browser snapshot gate: 81 files passed, 1 skipped, and 2 tests failed; no release approval |
| `pnpm run production-candidate:check -- check --json` | Passed; current pair is valid, classification is `MVP`, and 17 required categories remain blocked |

The complete final command matrix is intentionally maintained by the audit handoff and must be reported with the exact commands actually run. No skipped command is represented as a pass.

## SKIPPED/UNAVAILABLE

The following were not silently substituted: credentialed DeepSeek conformance, native Windows, native macOS arm64, native macOS x64, 4-hour/8-hour/24-hour endurance, assembled hostile-extension isolation, cold-recoverable durable workflow worker/session provider, cross-host multi-agent crash recovery, complete memory/performance budgets, cryptographic signing and attestation, encrypted backup/key-store validation, off-host restore, and destructive retention execution.

The missing inputs require explicit authority or external capacity: a disposable provider credential, native runners, a security-approved isolation policy, an owner for a durable recovery adapter, long-run capacity, release identity and verifier, and approved data-retention/key-store policy.

## SECURITY FINDINGS

| Finding | Severity | Status |
|---|---|---|
| The current dynamic host runner is in-process VM execution and is not hostile-code containment. | High | Open; the process substrate is not yet integrated. |
| Real provider request and credential handling remain unqualified in this checkout. | High | Open; no credentialed lane was authorized. |
| Native platform denial, teardown, and policy behavior are unqualified outside local Linux. | High | Open; native matrix unavailable. |
| Durable workflow state has only a local file provider; cold worker/session recovery and cross-host ownership are unproven. | High | Open; top-level local live control is integrated, but no recovery provider is assembled. |
| Durable-data encryption, key-store, backup confidentiality, and approved deletion policy are absent from this change. | Medium | Open; no destructive operation was attempted. |
| Release signing and attestation are not configured. | High | Open; checksums do not satisfy this requirement. |
| Qualification and candidate records are self-authored and do not prove execution or evidence authenticity. | High | Contained by the MVP hard cap; trusted signed receipts remain open. |

No generated Phase 4 record intentionally contains a credential. The validators reject credential-looking metadata and evidence, but that is not a substitute for secret-management and off-host backup review.

## KNOWN LIMITATIONS

The process supervisor has no platform sandbox policy by itself; its child inherits the host's ordinary OS permissions. It does not claim network denial, filesystem confinement, CPU/memory quotas, or native parity. The controller serializes local persistence operations per adapter and requires the provider's exclusive transaction for each durable mutation, but it does not create distributed consensus or exactly-once side effects; the integrated top-level workflow path does not provide cold worker/session recovery or cross-host ownership. The data utility validates manifests and staged restores but does not encrypt, provision keys, or delete retained data. The qualification and candidate writers validate supplied evidence; they do not independently re-run an external provider, native host, signing service, or release, and their checksums do not establish evidence authenticity. The web watcher has a supported Node 22 loader workaround, but its current all-package startup exceeds the HMR test budget on this host.

## MIGRATION NOTES

No existing session or SQLite on-disk format was changed, so no migration is required for current data. The new workflow-control record is version `2`; it is an additional record with a request fingerprint and has no automatic migration path from the earlier local draft. Its persistence adapter must provide an atomic conditional replacement before a multi-host deployment can use it.

The process substrate is available through the new `@deepseek-ai/dsh-cordis-host-runner/process` subpath, but no existing dynamic runner is switched to it. The Phase 4 evidence records are generated artifacts and must be regenerated whenever their commit, worktree, configuration, host, or evidence bytes change.

## FINAL READINESS

Phase 4 is locally auditable at `MVP`, not at Release Candidate, Production Candidate, or Production Ready. The next promotion order is: integrate and verify an approved hostile-process provider; run the authorized real-provider lane; execute the native platform matrix; add an approved cold-recovery workflow/session provider; run staged multi-agent endurance and crash recovery; establish memory/performance budgets; complete encrypted backup/key-store and retention policy; then verify signing, attestation, and publication in the release environment.

Until those records are current and independently reviewable, the correct operational decision is to keep the candidate at `MVP`.
