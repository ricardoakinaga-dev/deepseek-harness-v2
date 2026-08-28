# Gauntlet State

## Goal

Evolve the existing DeepSeek Harness V2 into a reliable, secure, extensible, and operationally polished agent platform while preserving its Cordis plugin architecture, durable session behavior, strict typing, and verified baseline.

## Quality Bar Control

- Current version: v2-final
- Frozen: yes; the final bar covers the requested local implementation, risk-shaped verification, evidence integrity, and explicit unavailable lanes.
- Revision log: v1 discovery-only criteria were expanded after independent criticism to require bounded teardown, durable deletion, carrier-bound approval/export, SSRF validation, guarded CLI mutation, executable release checks, and keyless performance evidence.

## Quality Bar

| ID | Dimension | Criterion | Target | Evidence method | Required | Priority | Baseline | Validity notes | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SAT-ARCH | architecture | Phase 0 documents describe current runtime/package relationships with concrete references | Thirteen paired docs, generated graphs, build, static checks, E2E, and snapshots pass | Current source and artifact inspection | yes | critical | Reconnaissance was absent | Provider/platform limits are explicit | PASS |
| SAT-DOC | documentation | Documentation remains complete and gated | English/Chinese/sidecar pairs, links, wrapping, and doc-sync pass | `pnpm run doc-sync` plus focused docs checks | yes | high | New docs and pairs were required | Pairing records are regenerated after each final edit | PASS |
| SAT-BASE | regression | Available regression evidence does not regress | Unit, E2E, snapshot, static, type, lint, hygiene, and focused checks pass | Node 22.19.0/pnpm 11.7.0 on Linux x64 | yes | critical | Static and unit baselines were reconciled | Non-Linux and live-provider lanes are unavailable | PASS |
| SAT-PLAN | process | Program has a recoverable executable route | Plan, backlog, state, log, verification, gate, and evidence ledger agree | Control-plane inspection and current ledger check | yes | high | Control plane initialized during discovery | New work must open a new task | PASS |

## Gauntlet Score

| Dimension | Status | Actual evidence | Target | Confidence | Trend |
| --- | --- | --- | --- | --- | --- |
| correctness | PASS | Unit, E2E, snapshot, static, type, lint, hygiene, documentation, and focused suites pass | Keep all available acceptance evidence current | high | improved |
| security | PASS WITH LIMITATIONS | Approval, export, Web egress, telemetry, plugin forwarding, credentials, and CLI hostile paths are tested | Preserve fail-closed public boundaries | high | improved |
| reliability | PASS WITH LIMITATIONS | Bounded teardown, durable deletion, lifecycle tests, and a 100-session/100,000-event soak pass | Add cross-process ownership and retention before production claims | high | improved |
| maintainability | PASS | Strict TypeScript, package invariants, docs, generated catalogs, and Agent Notes are gated | Preserve these gates | high | unchanged |

## Workstreams

| Workstream | Bar IDs | Owner/boundary | Order | Status |
| --- | --- | --- | --- | --- |
| Phase 0 reconnaissance | SAT-ARCH, SAT-DOC, SAT-PLAN | Lead; `docs/engineering/v2-state-of-the-art/` | first | COMPLETE |
| Baseline reconciliation | SAT-BASE | Lead; Node 22.19.0/pnpm 11.7.0 | first | COMPLETE |
| Security, lifecycle, and operational slices | SAT-SEC, SAT-REL, SAT-CLI | Disjoint package owners with lead integration | after reconnaissance and critique | COMPLETE WITH LIMITATIONS |
| Performance and release evidence | SAT-PERF, SAT-RELEASE | `scripts/quality/`, `scripts/release/`, ignored artifacts | after implementation | COMPLETE WITH LIMITATIONS |
| Independent criticism and final audit | all bars | Delegated critics plus lead integration | final | COMPLETE |

## Rounds

### Round 01 — discovery and baseline

The requested reconnaissance and operational evidence layer were absent. The repository was inspected under its Cordis/plugin architecture, the supplied program was read in full, and a checksum-verified Node 22/pnpm toolchain established the executable baseline.

### Round 02 — vertical implementation and criticism

The highest-impact local slices were implemented: guarded operational CLI, bounded jobs, durable session deletion, page-bound approval, identity-bound export, public-destination Web policy, telemetry scrubbing, release evidence execution, and keyless soak/benchmark tooling. Independent criticism identified approval impersonation, plugin forwarding, stale release evidence, session deletion races, and benchmark/soak evidence gaps; each was fixed or retained as an explicit limitation.

### Round 03 — integrated verification

The available verification set passed: 876 unit files passed with 9 skipped, 14,811 unit tests passed with 114 skipped, 133 E2E tests passed with 73 skipped, 126 snapshots passed with 2 skipped, 37/37 static gates passed, and 28/28 documentation gates passed. Coverage passed both CI-like partitions; the MPA build passed from a clean generated output directory and the repository cleaner now owns its generated website output.

## Open Gaps

- Live DeepSeek provider behavior is unavailable without operator credentials and provider authority.
- Windows and macOS execution, native ACL behavior, and platform-specific provider behavior are unavailable on this host.
- Plugin isolation remains cooperative; it is not an OS-level hostile-code sandbox.
- Cross-process JSONL writer locking, retention policy, generic live resume/fork/workflow execution, signing, Sigstore/Rekor, and complete SLSA attestation remain follow-up work.
- Benchmark allocation deltas have no historical hardware-normalized baseline.

## Stop Decision

- State: COMPLETE FOR THE REQUESTED LOCAL MVP SCOPE
- Reason: All available implementation and evidence criteria pass, the independent criticism loop is closed, unavailable environments are recorded explicitly, and the readiness ledger refuses stale or overclaimed results.
- Classification: MVP; not Release Candidate, Production Candidate, or Production Ready.
- Revalidation: Regenerate `artifacts/engineering/evidence.json` and `readiness.json` after any non-ignored change; open a new authorized task for provider, platform, signing, retention, or generic live-control work.
