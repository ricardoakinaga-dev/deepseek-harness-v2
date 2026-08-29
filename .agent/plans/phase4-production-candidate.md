# ExecPlan: Phase 4 production candidate

Status: completed for authorized local MVP scope; external qualification pending

## Scope

Advance the requested Phase 4 program from the verified Phase 3 Linux MVP. Preserve Cordis capability seams, the event-sourced session log, strict source/artifact separation, fail-closed behavior, and conservative readiness classification.

## Authority

`AUTH-P4-001-LOCAL` authorizes repository-local source changes, tests, documentation, Agent Notes, generated evidence, and non-destructive diagnostics. It does not authorize credentialed or paid provider traffic, native Windows or macOS execution, signing identity use, publication, deployment, production mutation, or irreversible retention.

## Frozen quality bar

- `P4-BASE`: the fresh Phase 4 baseline and gap matrix bind commit, non-ignored worktree, host, toolchain, configuration, timestamp, and artifact digests.
- `P4-ISO`: executable untrusted code has an explicit process mode, a real OS-process supervisor, bounded versioned IPC, environment filtering, tree cleanup, timeout/cancel/crash handling, and no fallback to VM, worker, or in-process execution. Native evidence is required before claiming proven isolation.
- `P4-PROVIDER`: real-provider checks require both `DSH_REAL_PROVIDER_TESTS=1` and a non-empty key; absent authority or credentials is `UNAVAILABLE`, never a pass.
- `P4-PLATFORM`: Linux, Windows, macOS Arm64, and macOS x64 carry independent `PROVEN`, `FAILED`, `PARTIAL`, `UNAVAILABLE`, `STALE`, or `NOT_RUN` records; emulation is not native evidence.
- `P4-LIFECYCLE`: durable workflow control records owner, lease, generation, heartbeat, fencing, cancellation, bounded retry, idempotency, checkpoint, and safe-resume refusal semantics without duplicating the workflow engine.
- `P4-ENDURANCE`: staged 30–60 minute, 4 hour, 8 hour, and 24 hour workloads can record resource time series, faults, restart behavior, orphan counts, slopes, and deterministic replay; short local runs cannot claim long-run qualification.
- `P4-DATA`: backup and restore validate schema and integrity, stage before mutation, support dry-run, use atomic publication where available, never export raw credentials, and retain data without automatic deletion by default.
- `P4-RELEASE`: release verification can consume established signing or attestation evidence and fails closed when required evidence is absent; hashes and unsigned provenance are not signatures.
- `P4-READY`: `pnpm run production-candidate:check` validates fresh evidence against the current candidate without rerunning multi-hour tests and refuses RC, PC, or Ready while required categories are unavailable, stale, failed, or not run.
- `P4-REG`: changed paths have focused negative and integration tests, relevant package/docs gates, and a current Agent Note; no provider, native, signing, publication, or destructive operation is inferred from local code.

## Work order

1. Reconcile the Phase 3 control plane, record the current baseline, and publish the Phase 4 gap matrix.
2. Implement and test the process supervisor and bounded IPC contract; integrate it only where the existing extension seam can preserve host ownership and fail closed.
3. Add provider qualification guards and independent platform/release evidence schemas; execute only keyless local lanes.
4. Add durable workflow control over the existing engine and session persistence seams, including fencing and safe resume refusal.
5. Add staged endurance and performance evidence collection, then safe backup/restore and data-policy checks.
6. Run focused checks, integrated source/artifact/docs gates, an independent adversarial review, and regenerate evidence after the final non-ignored tree stabilizes.

## Completion

The authorized local scope is complete at `MVP`: the process supervisor substrate, version-2 workflow controller, data-evidence validators, qualification records, candidate gate, bilingual gap matrix and final audit are implemented and covered by the final focused, source, artifact, security, hygiene, static, documentation, e2e, snapshot, coverage, and performance checks. The candidate remains below Release Candidate because provider credentials, native non-Linux hosts, approved OS isolation policy, multi-hour endurance, distributed durable control, encryption and keystore policy, signing, attestation, publication, and destructive retention evidence are not available under the confirmed authority.

Open those lanes as separately authorized follow-up tasks. Regenerate the Phase 4 records after every non-ignored change; do not treat this local gate as external evidence.

## Stop conditions

Pause only the affected lane at missing provider authority, unavailable native host, signing identity, publication, deployment, or destructive retention. Keep local validation and refusal paths progressing, and record the exact missing evidence.

## Recovery

The `.agent` state, backlog, append-only execution and verification logs, authority records, this plan, and the Phase 4 Gauntlet state are the recovery control plane. Update artifacts and task records before verification, append observations before the final state pointer, and never rewrite historical Phase 3 records.
