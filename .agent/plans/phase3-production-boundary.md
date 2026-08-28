# ExecPlan: Phase 3 production boundary completion

Status: in_progress

## Scope

Advance the six-workstream Phase 3 program through repository-local implementation and verification while preserving the Cordis plugin architecture, event-sourced session model, source/artifact separation, bilingual documentation, and explicit external-authority limits.

## Authority

`AUTH-SAT-002-LOCAL` authorizes local source changes, tests, documentation, Agent Notes, generated evidence, and non-destructive diagnostics. It does not authorize provider traffic, native-host claims, signing, publication, deployment, irreversible retention, or destructive migration.

## Quality bar

- A new capability uses the Service Definition / Provider / Consumer seam and existing effects/events.
- Any model-visible or durable input is logged and replayable.
- Security claims fail closed when the implementation or host cannot prove them.
- Every changed acceptance path has focused tests and the relevant assembled/build/documentation gate.
- Every claim names its owner, current behavior, evidence, limitation, and next acceptance step.
- Readiness remains `MVP` until all required evidence for a higher class is current and proven.

## Workstreams and order

1. Evidence and release trust: validate the Phase 3 baseline, integrate the Phase 3 references with the State-of-the-Art ledger, and repair stale generated evidence from current artifacts.
2. Isolation: implement only a bounded, fail-closed local extension admission/probe slice unless a real OS process supervisor can be proven; do not label the existing VM as hostile isolation.
3. Provider/platform qualification: add the explicit real-provider opt-in guard and platform evidence schema without making paid or unavailable lanes appear passed.
4. Workflow/session operations: implement the smallest durable status/control seam only if event and ownership semantics can be proved without guessing resume effects; otherwise document the refusal and add invariant tests.
5. Long-run and performance: strengthen keyless assembled workloads with time-series resource evidence, reproducible fault paths, and explicit host-specific baselines.
6. Release/data/knowledge: connect artifact evidence, data-class inventory, retention safety, performance reports, and decision navigation; leave signing and destructive retention at external-authority gates.

## Verification sequence

Run the smallest affected tests first, then the assembled source/build checks, documentation synchronization, evidence validators, and an independent criticism pass. Regenerate ignored evidence only after the final non-ignored worktree is stable. Record command duration, exit code, peak RSS, tests, skips, warnings, environment, commit, and host for each lane.

## Stop conditions

Pause a workstream at missing provider authority, unavailable native host, signing identity, production policy, destructive migration, publication, or a major architectural fork. Record the exact missing evidence and preserve all local progress; never substitute a mock, emulator, or checksum for the missing proof.
