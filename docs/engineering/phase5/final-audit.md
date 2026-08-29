# Phase 5 Linux production completion

English | [中文](final-audit.zh.md)

This audit records the authorized Phase 5 Linux implementation and its current evidence. The supplied brief is truncated immediately after section 52 begins its `LEAK CRITERIA` text; the missing tail is not inferred.

## Result

The authorized local implementation and evidence harness are complete for this change, but the readiness outcome is not Production Candidate or Production Ready. The readiness ledger separates Linux from universal scope and treats `PARTIAL`, `NOT_RUN`, `STALE`, `FAILED`, and `UNAVAILABLE` required evidence as blockers.

The ignored JSON records under `artifacts/engineering/phase5/` are generated from the clean checkout after this change. Their commit and worktree fingerprint are authoritative for the exact evidence instance; a record with another identity is stale.

## Evidence matrix

| Area | Assembled evidence | Recheck command | Current classification |
| --- | --- | --- | --- |
| Baseline | Git, host, configuration, toolchain, and credential-scrub probes | `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json` | `PROVEN` after clean regeneration |
| Extension isolation | Real host-service path through manifest admission, bwrap, explicit roots, denied network and PID namespaces, bounded JSONL, hostile fixtures, and tree cleanup | `pnpm run phase5:isolation -- --json` | `PARTIAL`: CPU and memory enforcement are unavailable and refused |
| Workflow recovery | A writer process exits, a cold process reopens the durable record, reacquires ownership, reconstructs a registered step, and settles generation two | `pnpm run phase5:recovery -- --output artifacts/engineering/phase5/recovery/restart.json` | `PROVEN` for the local registered-step fixture |
| Endurance | Keyless local workload with sessions, turns, forks, workflow, subagent, tool, filesystem, data-URL web, compaction, cancellation, isolated extension, restart, replay, and cleanup dimensions | `pnpm run quality:phase5-endurance -- --profile=small --target=test --write artifacts/engineering/phase5/endurance.json` | `PARTIAL`: short mechanism evidence is not a one-, four-, eight-, or twenty-four-hour qualification |
| Data security | AES-256-GCM archive, authenticated metadata, in-memory key resolver, tamper refusal, dry-run validation, and atomic restore into a new target | `pnpm run phase5:data-security -- --output artifacts/engineering/phase5/data-security.json` | `PARTIAL`: key custody, rotation, revocation, off-host recovery, and retention deletion are absent |
| Web performance | Real local tsdown watcher startup and edit-to-bundle measurements with memory, resource, CPU, I/O, and event-loop observations | `pnpm run quality:phase5-web -- --json` | `PARTIAL`: browser, SSE, DOM paint, and all-package HMR evidence are absent |
| Readiness | Current-identity validation, Linux/universal summaries, blockers, deferred scope, and boot-free CLI projection | `pnpm run phase5:readiness -- --write`; `pnpm dsh readiness --json` | Linux remains `MVP`; universal readiness remains deferred and blocked |

## Enforced local guarantees

- Untrusted executable extensions use the assembled process consumer only; admission fails closed when Linux bwrap, explicit roots, denied network, private PID namespace, process-tree cleanup, or bounded JSONL is unavailable, and no VM, worker, or unconfined fallback is selected.
- Extension environment construction excludes sensitive ambient variables and rejects sensitive explicit names; the namespace exposes only caller-supplied roots and the direct executable argv.
- Workflow recovery persists versioned JSON data, registered step references, operation identity, lease ownership, generation fencing, cancellation state, and safe or unsafe resume decisions; executable closures and unresolved non-idempotent effects are not replayed.
- Evidence reports bind their conclusions to the current commit and non-ignored worktree fingerprint; `PROVEN` classifications require the corresponding executed path, while deferred external scope never counts as proof.

## Known limits

- The process consumer is a Linux bwrap implementation, while the profile loader still has no process-isolation provider. Windows, macOS, credentialed providers, signing, attestation, publication, and deployment remain outside this local authority.
- CPU and memory limits are rejected when requested because this consumer cannot enforce them. The endurance harness measures the harness process RSS; it counts the owned extension child but does not sample a process-tree RSS breakdown, and it has no owned worker-thread registry.
- The endurance targets `P5_SOAK_1H`, `P5_SOAK_4H`, `P5_SOAK_8H`, and `P5_SOAK_24H` require their real wall-clock durations. A short test, injected clock, or repeated report cannot promote itself to a qualification.
- Data security uses an in-memory resolver and does not establish key storage, rotation, revocation, custody, off-host restore, or destructive retention policy.
- Web evidence measures the local watcher path and does not establish browser SSE delivery, DOM paint budgets, or cross-machine performance.
- The missing tail of the supplied brief remains an explicit information gap and is not represented as passed evidence.

## Recheck

Run `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json`, all evidence commands in the matrix, and `pnpm run phase5:readiness -- --check` from a clean checkout. Run a named soak target only when its full wall-clock window is authorized and available; inspect the generated report before changing a readiness classification.
