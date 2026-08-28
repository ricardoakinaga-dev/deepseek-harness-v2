# Final engineering audit

English | [中文](final-audit.zh.md)

This audit covers the Linux x64 source and artifact planes of the DeepSeek Harness pre-release tree on 2026-08-27, using Node 22.23.2 and pnpm 11.7.0. The keyless path is the reproducible baseline; credentialed provider behavior and Windows execution remain separate validation surfaces.

The current readiness decision is conditional: the keyless Linux release path has no known failing repository gate after the evidence below, while the residual limitations in this document prevent a claim of zero-risk production readiness.

## Evidence

| Surface | Command or artifact | Result |
| --- | --- | --- |
| Dependency graph | `pnpm install --frozen-lockfile` | Passed; lockfile includes compatible security overrides. |
| Unit behavior and coverage | `release:check` coverage gate plus its uninstrumented heavy-suite correctness lane | The configured source-plane coverage gate passed with 100% statements, branches, functions, and lines on every instrumented file it selects; excluded compiler/process suites passed in their separate correctness lane. |
| Coverage-exempt correctness | The release CI primary lane's uninstrumented compiler, subprocess, and merge-heavy filters | Passed in the final CI primary run; this lane remains outside the instrumented threshold report. |
| Deterministic snapshots | `pnpm run test:snapshot` | Passed in the final replay run: 13 files, 126 tests, 2 skipped. |
| Provider-independent E2E | The `release:check` e2e step, which sets `DSH_E2E_MAX_WORKERS=1` | Passed in the final keyless run: 35 files, 144 tests, 26 files and 61 tests skipped by platform or missing provider credentials. |
| Static and publication gates | `release:check` CI primary and consumer lanes, plus `pnpm run typecheck`, `pnpm run lint`, and `pnpm run hygiene` | CI primary passed 54/54 and the consumer lane passed 11/11; typecheck, lint, build, hygiene, publint, NodeNext, built invariants, built-bin smoke, browser consumers, and packed consumers passed. |
| Documentation | `pnpm run doc-sync` and translation pairing | Passed after the final audit and Agent Note updates: 28/28 doc-sync gates. |
| Security | `pnpm run security:check` | 5 focused files and 112 tests passed; secret scan, configuration ownership, 230 package invariants, and production dependency audit reported no known vulnerabilities. |
| Performance | [`artifacts/engineering/performance/latest.json`](../../artifacts/engineering/performance/latest.json) | Deterministic 20,000-iteration microbench artifact recorded from Node 22.23.2 on Linux x64; all three conservative budgets passed. |
| Release orchestration | `pnpm run release:check` with serial gate execution and bounded coverage runners | The final evidence set covers frozen install, both release-family checks, security, performance budgets, CI primary (54/54 after pairing repair), artifact/browser consumers (11/11), npm packing, native Landlock rebuild and launcher tests, native packed-install world-proof, packed-install smoke (241 tarballs), and serial provider-independent E2E; no publish operation is requested. |

## Before and after

Before this pass, durable diagnostic projections had no shared secret policy, credentialed search could bypass the generic web egress controls, extension and skill metadata did not provide fail-closed admission facts, release validation stopped before packed consumers, and the launcher exposed only profile status and doctor. After this pass, those paths share a redactor, authenticated search uses `webTransport`, bundles and skills carry validated trust/integrity metadata, release validation consumes packed artifacts, and the launcher exposes read-only agent/session/skill/plugin/workflow inventory with stable JSON projections.

| Dimension | Before | After | Evidence |
| --- | --- | --- | --- |
| Architecture | Existing plugin/capability seams were mature, but authenticated web egress and extension admission were separate concerns. | Seams remain intact; authenticated web calls use `webTransport`, and extension/skill admission has an explicit security package. | [architecture](../architecture.md), [security packages](../../packages/util/extension-security/README.md) |
| Security | No shared diagnostic redactor; credentialed search could bypass generic egress validation; bundle trust facts were incomplete. | DNS-set and peer validation, redirect rejection, shared projection/telemetry redaction, schema-1 admission metadata, integrity pins, and dependency audit. | `security:check`, [threat model](../security/threat-model.md) |
| Tests | Baseline hygiene, unit, snapshot, e2e, and four-part coverage runs had failures or timeouts. | CI primary 54/54, 100% on instrumented files, 14,547 tests passed, snapshots 13/13 files, consumer lane 11/11, and keyless e2e 35/35 files. | [`artifacts/engineering/baseline`](../../artifacts/engineering/baseline/) and this audit's evidence table |
| Performance | Coverage used four partitions and failed before completion; no regression budget existed for the new security paths. | Two coverage partitions complete; three deterministic throughput floors pass in `perf:check`. | [`latest.json`](../../artifacts/engineering/performance/latest.json) |
| DX | Launcher diagnostics covered profile status and doctor only. | Read-only agent, session, skill, plugin, and workflow inventory supports stable human and JSON output. | [CLI inventory](../../apps/cli/src/inventory.ts) |
| Release | Release validation did not consume packed DSH, vendored, and native consumer artifacts together. | Frozen install, release-family checks, browser/artifact consumers, npm packs, native world-proof, 241-tarball packed install, and serial e2e are represented in `release:check`. | [`release-check.ts`](../../scripts/release-check.ts) |

## Timing and resource evidence

| Metric | Baseline artifact | Final evidence | Qualification |
| --- | --- | --- | --- |
| Documentation gates | 6:02.92, passed | 3:13.62, 28/28 passed | Same local host/toolchain; workload changed with the documentation set. |
| Build | 1:33.84, passed | 32.47s build gate, passed | Final value is the build phase inside CI primary. |
| Coverage | 46:39.92, exit 1 with four partitions | 19:52.79 merged coverage plus 1:58.90 exempt correctness, passed | Final run used two partitions and bounded workers. |
| Peak memory | Baseline recorded up to 2.42 GiB for doc-sync and 1.23 GiB for coverage | Not captured in the final evidence run | No post-change memory improvement is claimed. |
| Fast path and CLI startup | Not captured | Not captured | Startup and session/loop/memory budgets remain follow-up work. |

## Security posture

Web fetch and authenticated search use one hardened transport. It restricts methods and schemes, rejects URL credentials and redirects, resolves every DNS answer, rejects private, loopback, metadata, multicast, mapped, and reserved destinations, pins the validated peer, applies deadlines and byte limits, and emits redacted decision telemetry without request headers or bodies.

Durable tool arguments, streamed tool-call fragments, assistant projections, telemetry, and OpenTelemetry exports use the shared redaction utility. Web display projections also serialize a canonical safe argument object, which prevents duplicate-key bypasses. Model-facing external content carries an explicit untrusted-content marker and metadata that replay validates.

Bundle admission requires schema-1 security metadata, package-tree SHA-256 integrity, source-derived trust, an explicit capability and permission set, and in-process isolation. User sources and deny-by-default profiles require an external digest pin. Skills are data-only, restricted to their declared capability, default local content to untrusted and user-only invocation, and revalidate bundled directory hashes before loading.

The controls classify and admit extensions; they do not sandbox arbitrary in-process plugin JavaScript. Canonical model-visible session records retain the original tool and result content for replay, so unlabeled secrets in that content remain a deployment and provider responsibility. The threat model and package contracts are in [docs/security/threat-model.md](../security/threat-model.md).

## Reliability posture

Gate children have separate startup, execution, and teardown budgets with owned process-tree cleanup and diagnostics. Coverage partitions wait for every child before merge and remove only their owned report paths. The subprocess provider uses one process-level exit listener for live runtimes, and ACP stdio adapters are cached to avoid listener accumulation during reloads.

The release e2e step forces one worker because the assembled PTY shutdown regression competes with other real-process fixtures for host resources; the direct `test:e2e` command remains configurable through `DSH_E2E_MAX_WORKERS`.

Snapshot harness waiters preserve the last domain failure and do not replace it with a polling-library timeout. Source and built-library fixtures use deterministic normalization, and expected stderr cases remain visible rather than being globally suppressed. Warning classification is explicit: FIXED covers the baseline listener-count and duplicate-key causes addressed in the implementation and fixtures; UPSTREAM covers SQLite's experimental warning and Vite's tsconfig-paths recommendation; NON-ACTIONABLE covers the Vitest DateTimeFormat mock, LaTeX strict-mode fixture messages, and Codex test-harness PATH/approval diagnostics; JUSTIFIED covers optional architecture packages and the existing large `vendor` and `cpp` chunks. No dedicated warning-only transcript was retained for the final run.

## Performance posture

The latest deterministic artifact records these 20,000-iteration Linux x64 measurements: redaction JSON-object text 110.44 ms / 181,097 ops/s; public URL egress validation 28.97 ms / 690,367 ops/s; extension security manifest parsing 19.57 ms / 1,021,980 ops/s. Each result passed its conservative regression floor; these are not latency claims for remote providers.

The production client build still reports approximately 744.87 KB for `vendor` and 637.59 KB for `cpp`, above the existing warning threshold. Splitting and lazy-loading those chunks remains follow-up optimization work.

## CLI and developer experience

The source launcher prints help without a profile, and the CLI now provides `plugin`, read-only `status`, `doctor`, and inventory paths with human and JSON output. Inventory covers durable agent/session records, local and shipped skills, static plugin rows, and workflow capability rows; session export/replay remains a read-only projection. `test:affected`, `lint:affected`, `typecheck:affected`, `security:check`, `perf:check`, and `release:check` are first-class commands. The affected selector deliberately escalates dirty root, lockfile, vendor, native, and configuration changes to full validation.

The CLI status and doctor surfaces report validated profile composition. Live Fiber state, process control, workflow execution, plugin installation/removal, and provider-specific management remain owned by application-specific command plugins and are not duplicated in the bootstrap CLI.

## Architecture and migration

The changes preserve the Service Definition / Service Provider / Consumer capability seams and add `webTransport` as the authenticated egress seam. Source-plane tests continue to resolve workspace imports to `src`; artifact-plane checks consume built `lib` through explicit smoke paths. Model-visible values remain tied to durable session events.

Every installable bundle must declare the schema-1 security envelope in `package.json`. Profile-local or deny-by-default bundles need a matching `sha256:` pin; a request for process isolation fails closed until a real process provider exists. Existing session format version remains 0; no session-log migration is required by these changes. Lockfile security overrides must be retained until the dependency graph no longer requires them.

## Known limitations

Real provider calls were not part of this keyless run because no `DEEPSEEK_API_KEY` was supplied. Windows and Wine gates were not run on this Linux host. The extension policy is admission and integrity metadata, not a JavaScript sandbox. Canonical model-visible logs are intentionally not rewritten by the redactor. Live and mutating operational controls remain application-plugin work. Startup, session, loop, and memory benchmarks are not yet budgeted. The client chunk warnings remain open.

The complete release sequence is `pnpm run release:check`; it verifies frozen dependencies, both release families, security, performance budgets, CI primary and browser consumer gates, npm and native packed artifacts, native confinement through the installed launcher, packed consumer installation, and provider-independent E2E without publishing. The final evidence uses `DSH_GATE_CONCURRENCY=1`, two coverage partitions, bounded coverage timeouts, and a serial e2e worker pool.
