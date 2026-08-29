# Phase 4 gap matrix

English | [中文](00-gap-matrix.zh.md)

This matrix is the starting point for the Phase 4 production-candidate program. It records the current repository evidence, the acceptance proof still required, and the local or external action needed for each blocker.

| ID | Area | Current evidence | Required proof | Status | Next action |
|---|---|---|---|---|---|
| P4.1 | Hostile extension isolation | Trust metadata rejects untrusted in-process execution; the dynamic host runner still executes approved host code through `node:vm`; the new process supervisor is a tested lifecycle substrate; the existing native helper is filesystem-focused. | A release-composed untrusted extension must run in a separate OS process with bounded IPC, enforced filesystem and network policy, tree teardown, and native adversarial evidence. | PARTIAL | Select and verify the OS policy provider, then integrate it into the assembled host path while keeping unsupported process mode fail-closed. |
| P4.2 | Real DeepSeek provider | The test guard requires `DSH_REAL_PROVIDER_TESTS=1` and a nonblank `DEEPSEEK_API_KEY`; keyless tests and transport fixtures exist. | Current-commit credentialed conformance covering streaming, tools, usage, cancellation, errors, replay, and sanitized request evidence. | UNAVAILABLE | Run only on an explicitly authorized credentialed runner and write sanitized evidence. |
| P4.3 | Native platforms | Local evidence is Linux x64 only; Wine is diagnostic and no Windows or macOS host evidence is present. | Native Linux, Windows, macOS arm64, and applicable macOS x64 records bound to commit, host, toolchain, and artifact digests. | PARTIAL | Execute the missing native lanes on their hosts and attach independently reviewable records. |
| P4.4 | Workflow and session live control | The top-level workflow consumer now uses the optional `ctx.workflowControlRegistry` in the base composition: stable session/tool-call control ids, host-assigned run ids, owner heartbeat, durable cancellation observation, and settlement are correlated to `tool-workflow/run-start`; storage-only `workflow status` and `workflow cancel` are available. Cold worker rehydration, safe script replay, and cross-host recovery remain unsupported. | Durable state, owner lease, generation fencing, heartbeat expiry, cancellation settlement, bounded retry, idempotency declaration, and safe-resume refusal integrated with the product provider, with restart and duplicate-execution evidence. | PARTIAL | Add an approved durable worker/session recovery provider and execute restart, fencing, cancellation, and duplicate-execution qualification; keep `run` and generic resume refused until the parent Agent and script state can be reconstructed safely. |
| P4.5 | Long-run reliability | Keyless persistence and AgentLoop lifecycle soaks provide short local evidence with 100 ms memory samples and endpoint slopes; no 4h, 8h, or 24h time series exists. | Multi-agent and subagent runs with restarts, fault injection, resource slopes, deterministic replay, and no orphaned work. | PARTIAL | Define staged workloads and run them on a capacity-appropriate host. |
| P4.6 | Release signing and attestation | SBOM, provenance, and digest-bound release evidence exist; signing is explicitly not configured and no verifier is installed locally. | Cryptographically verifiable signature or attestation binding source, builder, artifacts, SBOM, and provenance. | UNAVAILABLE | Configure an approved signing identity and verifier in release automation. |
| P4.7 | Durable data security | Canonical session data remains replayable; credentials are represented by references; no backup/restore or retention drill is current. | Secret-free backup manifest, integrity-checked staged restore, dry-run retention, key-store/encryption policy, and audit trail. | IN_PROGRESS | Add non-destructive manifest, restore validation, and retention planning; defer deletion and key provisioning. |
| P4.8 | Performance baselines | Version-3 keyless benchmark evidence binds duration distributions to commit, worktree, configuration, host, toolchain, and the built CLI artifact, records CPU, RSS, heap, filesystem, event-loop, and active-resource metrics, and compares its measured wall-time/resource metrics and percentiles against an explicit same-host budget; no Phase 4 host-normalized gate covers all major commands. | Commit-bound build, typecheck, lint, docs, test, coverage, web, release, and runtime baselines with regression budgets. | PARTIAL | Define and run budgets for the remaining command and assembled-runtime workloads. |

## Classification rule

The current candidate remains `MVP` until every required production-candidate category has fresh evidence. `PARTIAL`, `UNAVAILABLE`, `FAILED`, `STALE`, and `NOT_RUN` are never promoted to `PROVEN` by inference, mocks, Wine, or historical artifacts.

The local authority permits repository changes, tests, documentation, non-destructive diagnostics, and evidence generation. It does not permit provider traffic, native Windows or macOS execution, signing identity use, publication, deployment, or irreversible retention operations.

## Evidence anchors

- [Phase 3 final audit](../production-boundary/final-audit.md) records the preceding Linux x64 MVP and its limitations.
- [Phase 4 execution plan](../../../.agent/plans/phase4-production-candidate.md) defines the frozen quality bar and work order.
- [Phase 3 testing policy](../../testing.md) governs keyless, provider, snapshot, and artifact evidence.
