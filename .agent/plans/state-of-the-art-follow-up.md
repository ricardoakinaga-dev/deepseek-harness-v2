# DeepSeek Harness V2 State-of-the-Art Follow-up — ExecPlan

## Purpose / Big Picture

Close the highest-confidence evidence and reliability gaps found after SAT-000 without changing the Cordis composition model or representing unavailable provider and platform work as passed. This task starts with evidence-gate integrity, then adds a keyless AgentLoop long-run path only if the existing seams support it cleanly. Every completed slice must have focused tests, paired current documentation where its public contract changes, an Agent Note when the decision is non-trivial, and fresh evidence bound to the complete non-ignored worktree.

## Status

- [x] SAT-001-READINESS-CEILING — reject every classification above MVP when any scorecard category is not proven.
- [x] SAT-001-HOST-BINDING — reject recorded evidence from a different OS, architecture, or Node major/minor runtime.
- [x] SAT-001-SOAK-AGENTLOOP — add a keyless real AgentLoop long-run workload with explicit turn and lifecycle counters; retain the existing persistence soak as a separate signal.
- [x] SAT-001-CRITIQUE — obtain fresh independent criticism of the changed surfaces and remediate material findings.
- [x] SAT-001-VERIFY — rerun the relevant source, artifact, documentation, and static gates; regenerate the evidence pair only from current command results.

## Frozen acceptance bar

The task passes only when the checker cannot accept `Release Candidate` or `Production Candidate` with failed, unavailable, or not-run claims; a record created on another host identity cannot pass the current-host check; the long-run report labels actual AgentLoop/model-replay work separately from synthetic persistence work; changed public contracts remain paired and typed; and all available checks pass on the verified Node 22 Linux toolchain. Provider credentials, native Windows/macOS execution, signing services, publication, and production claims remain explicitly unavailable unless separately authorized and evidenced.

## Workstreams and ownership

| Workstream | Owner | Write scope | Current dependency |
| --- | --- | --- | --- |
| Readiness ceiling | implementation worker | `scripts/engineering/state-of-the-art-check.ts`, focused spec | none |
| Host binding and ledger tests | lead | same checker only after worker result | ceiling design |
| AgentLoop soak | lead | `scripts/quality/agent-loop-soak.ts`, quality tests, package scripts/docs | existing AgentLoop and replay seams |
| Independent criticism | read-only scouts/critic | no product writes | implementation result |
| Control plane and evidence | lead | `.agent/`, final audit, ignored artifacts | all other streams |

## Validation

1. Run the focused checker tests and typecheck the changed source.
2. Run a small real AgentLoop soak and then the configured long-run workload; confirm turn completion, model-call count, event count, persistence flush, disposal, and zero retained resources.
3. Run the relevant package tests, `pnpm run typecheck`, `pnpm run lint`, `pnpm run hygiene`, and the documentation/static gates selected by the diff.
4. Run a fresh independent read-only critique, fix material findings, and repeat the affected checks.
5. Regenerate `artifacts/engineering/evidence.json` and `readiness.json` from current command outputs; `pnpm run state-of-the-art:check` must pass before the task can close. This requirement is satisfied by the final writer/check pair recorded in SAT-001 verification.

## Limits and recovery

The repository remains a dirty user worktree; no unrelated edits may be reset or discarded. SAT-000 is historical and SAT-001 owns the current local evidence. Do not invoke real providers, external publication, signing, native non-Linux lanes, or irreversible retention/deletion policy changes in this task. The AgentLoop seam supports a bounded keyless workload through a deterministic adapter; the report keeps that signal separate from the synthetic persistence soak and does not claim provider behavior.

## Completion record

SAT-001 closes at local MVP scope on Linux x64 with Node 22.19.0 and pnpm 11.7.0. The readiness checker rejects overclaiming, binds the records to the current host and worktree, the real AgentLoop and persistence soaks complete without retained sessions, and the source, artifact, documentation, E2E, snapshot, coverage, release, and hygiene gates pass. Provider, non-Linux, operating-system isolation, retention, generic live-control, signing, publication, and independent semantic attestation remain explicit follow-up lanes.
