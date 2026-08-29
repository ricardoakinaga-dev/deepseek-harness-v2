# ExecPlan: Phase 5 Linux production completion

Status: completed for the authorized repository-local Linux implementation and evidence scope; universal and externally controlled lanes remain deferred.

## Purpose

Advance the Phase 4 MVP toward a Linux-scoped production candidate by assembling the existing extension process substrate into a fail-closed hostile-plugin path, proving cold workflow and session recovery with actual process restarts, building honest wall-clock endurance and web-performance evidence, adding non-destructive encrypted archive primitives, and publishing separate `LINUX_READINESS` and `UNIVERSAL_READINESS` classifications.

The supplied Phase 5 brief ends immediately after the words `Do` in section 52, `LEAK CRITERIA`. The missing tail is a specification gap. This plan uses every preceding requirement, records the gap explicitly, and does not invent acceptance criteria for the missing text.

## Authority

`AUTH-P5-001-LOCAL` authorizes repository-local source changes, tests, documentation, Agent Notes, generated evidence, and non-destructive Linux diagnostics for this plan. It does not authorize credentialed or paid provider traffic, native Windows or macOS execution, signing or attestation identity use, publication, deployment, production mutation, irreversible retention or deletion, or approval of a production data-security policy.

## Frozen quality bar

- `P5-BASE`: a reproducible baseline binds the current commit, non-ignored worktree, host, toolchain, filesystem and security capabilities, configuration fingerprint, command, timestamps, duration, exit status, resource samples, warnings, tests, skips, and known Phase 4 stale-artifact state.
- `P5-ISO`: an untrusted executable extension is admitted only through an explicit manifest, runs in a real Linux process with the existing versioned IPC and descendant cleanup, receives an explicit scrubbed environment and filesystem allowlist, has network denial and enforceable resource limits or is refused, and leaves no fallback to VM, Worker, or in-process execution. The complete assembled fixture path must pass before `LINUX_EXTENSION_ISOLATION` can be `PROVEN`.
- `P5-RECOVERY`: a real worker/control process can die and be restarted cold; the replacement validates durable identity, lease, generation, checkpoint, provider/capability/session references, fencing and settlement before reattaching or resuming. Unknown side effects produce `UNSAFE_RESUME`, duplicate operations are suppressed, and cancellation observed before death wins over resume.
- `P5-ENDURANCE`: 1h, 4h, 8h, and 24h modes use monotonic wall-clock measurement, periodic samples, fault/restart matrices, deterministic local workloads, replay checks, orphan checks, and resource/latency slopes. A short or concatenated run cannot satisfy a long-duration target.
- `P5-DATA`: backup and restore remain staged, integrity-checked, atomic where supported, secret-free by default, and non-destructive; encryption is opt-in and key material is supplied through an explicit resolver without persistence or a claim of approved key-management policy.
- `P5-PERF`: HMR and web feedback are measured as the real file-to-rebuild-to-client path with repeated latency/resource samples, bounded startup and recovery behavior, and artifacts tied to the current checkout.
- `P5-READY`: the checker validates fresh evidence and reports separate Linux and universal scopes. `DEFERRED` is explicit, has an owner and recheck trigger, never counts as proof, and does not block a Linux-scoped classification merely because it is outside that scope. Universal readiness remains conservative and cannot borrow Linux evidence for another target.
- `P5-REG`: each changed acceptance path has focused positive and negative tests, relevant source/artifact/docs gates, current bilingual documentation where required, and a current Agent Note; no external or production claim is inferred from local evidence.

## Non-goals

Do not rewrite the agent loop, Cordis, session persistence, workflow engine, profile system, bundles, SDK protocols, or UI architecture. Do not execute real provider traffic, add cloud or distributed infrastructure, run native non-Linux qualification, use signing identity, publish or deploy, or perform irreversible data retention or deletion.

## Workstreams and ownership

| Workstream | Task | Owner | Write set | Exit evidence |
| --- | --- | --- | --- | --- |
| P5.1 assembled hostile extension isolation | P5-101 | delegated worker, lead integration | `packages/extensions/cordis-host-runner/src/process/extension-*`, focused fixtures/tests | `artifacts/engineering/phase5/isolation.json` and assembled hostile fixtures |
| P5.2 cold workflow/session recovery | P5-102 | delegated worker, lead integration | workflow recovery seam and restart fixtures/tests | `artifacts/engineering/phase5/recovery/` and restart matrix |
| P5.3 endurance | P5-103 | delegated worker, lead integration | `scripts/quality/phase5-endurance.ts` and focused tests | `artifacts/engineering/phase5/endurance.json` |
| P5.4 backup, restore, encryption | P5-104 | delegated worker, lead integration | `scripts/engineering/phase5-data-security.ts` and focused tests | `artifacts/engineering/phase5/data-security.json` |
| P5.5 HMR and web feedback | P5-105 | delegated worker, lead integration | `scripts/quality/phase5-web-performance.ts`, web test instrumentation | `artifacts/engineering/phase5/web-performance.json` |
| P5.6 scoped readiness and CLI | P5-106 | lead | `scripts/engineering/phase5-*`, CLI/readiness docs and tests | `artifacts/engineering/phase5/readiness.json` and checker output |

Workers may report `IMPLEMENTED` only. The lead owns integration, control-plane updates, independent criticism, final checks, evidence freshness, and any shared documentation or Agent Note edits.

## Sequence

1. Reconcile the Phase 4 control plane, freeze this plan and the Phase 5 quality bar, record the Linux baseline, and create the six workstream tasks.
2. Implement P5.1 and P5.2 against disjoint seams; keep generic sandbox and workflow behavior unchanged unless an explicitly owned extension or recovery seam requires an additive integration.
3. Implement the P5.3, P5.4, and P5.5 evidence harnesses; they must emit `NOT_RUN`, `DEFERRED`, `FAILED`, or `PROVEN` honestly and never promote duration or simulated restarts.
4. Implement P5.6 readiness aggregation, validation, and read-only CLI output; prove that stale, missing, deferred, cross-target, and partial records cannot promote the wrong scope.
5. Run focused tests and built/source checks, inspect the assembled artifact, obtain fresh independent criticism, fix the largest material gap, and repeat until the quality bar has a justified stop decision.
6. Regenerate every Phase 5 artifact after the final non-ignored tree stabilizes, append verification and gate records, update the final bilingual audit and Agent Note, then run the repository pre-push checks before the authorized commit and push.

## Evidence and stop rules

Every Phase 5 artifact must include schema version, task, commit, non-ignored worktree fingerprint, host target, configuration fingerprint, command, start/end timestamps, monotonic duration, exit status, status, evidence references, limitations, and recheck command. A missing capability is recorded as `UNAVAILABLE` or `DEFERRED` with its reason; it is not simulated.

The local Linux result may stop below Production Candidate when an assembled security or recovery acceptance path is incomplete, when a required process restart is not observed, when endurance targets were not actually run, or when evidence is stale. External provider, non-Linux native, signing, publication, deployment, approved retention, and approved production key-management lanes remain blockers outside this authority.

## Recovery

Historical Phase 3 and Phase 4 plans, logs, gates, and artifacts are immutable evidence. The Phase 5 state file, plan, backlog entries, authority record, append-only execution and verification logs, generated evidence, and gate record form the active recovery control plane. Reconcile artifacts to the final checkout before changing the state pointer; never rewrite a historical result to make it current.

## Acceptance map

| Criterion | Required proof | Initial status |
| --- | --- | --- |
| P5-BASELINE | Fresh baseline and paired documentation | PROVEN |
| P5-ISOLATION | Real assembled untrusted extension process, network/filesystem/env/resource/IPC/cleanup fixtures | PARTIAL: CPU and memory enforcement unavailable |
| P5-RECOVERY | Actual process death, cold restart, validated reattach/refusal, durable session evidence | PROVEN for the local registered-step fixture |
| P5-ENDURANCE | Reproducible duration modes and qualification validator | PARTIAL: short run only |
| P5-DATA | Staged integrity restore and opt-in encryption/key resolver tests | PARTIAL: local non-destructive policy-free exercise |
| P5-PERF | Repeated HMR/web feedback evidence and bounded failure recovery | PARTIAL: local watcher only |
| P5-READINESS | Separate Linux/universal aggregation, freshness checks, DEFERRED semantics, read-only CLI | PROVEN checker; both scopes remain MVP |
| P5-REG | Focused negative tests, source/artifact/docs gates, note, and independent criticism | PASS |
