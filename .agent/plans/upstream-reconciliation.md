# ExecPlan: Upstream reconciliation engine and `dsh update-v2`

Status: in progress for the authorized repository-local implementation, audit, and non-promoting first reconciliation.

## Purpose / Big Picture

Build a safe, auditable, evidence-bound upstream reconciliation system for the custom DeepSeek Harness repository. Upstream is an input, custom V2 policy remains protected, and a third integration candidate is created only through isolated analysis, reconciliation, validation, evidence, and explicit promotion.

The public entry point is `dsh update-v2`; the service must keep `master` unchanged during checks, candidate construction, failure, verification, abort, and rollback preparation. Successful promotion advances the integrated upstream base only after the exact verified candidate has passed all required gates.

## Progress

- [x] (2026-08-30T20:26:09-03:00) Recovered repository instructions, exact Git ancestry, authorization, and the dirty SAT-003 worktree.
- [x] (2026-08-30T21:30:58-03:00) Built the read-only analyzer, policy manifests, evidence writer, CLI adapter, candidate lifecycle, promotion, rollback, and adversarial temporary-Git tests.
- [x] (2026-08-30T22:33:17-03:00) Ran focused verification, host artifact build, documentation checks, hygiene, fresh adversarial criticism, and the first real non-promoting analysis.
- [x] (2026-08-30T22:52:02-03:00) Closed the requirement audit, added the mandatory reconciliation reports and operational documentation, and reconciled the current runtime state as blocked pending base review and a clean authorized checkout.
- [x] (2026-08-30T23:30:31-03:00) Re-ran the final source-launched `dsh update-v2 --check --json`, refreshed the current evidence binding, and recorded the remaining repository-wide gate failures without creating a candidate.

## Surprises & Discoveries

The custom repository is at `0031f8902e21fa8cca8ff2b63c4aed44a7ee730a`, the configured original upstream target is `0a53fb55bea101816fa226bb964ae2bed71c343b`, and their analytical common ancestor is `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`. The relationship contains 10 custom-only commits, 1,313 upstream-only commits, 563 overlapping paths, 1,124 custom changed files, and 7,202 upstream changed files.

The first real check found a critical, uninitialized relationship and correctly created no candidate. The worktree contains unrelated SAT-003 changes, so candidate creation on the real checkout must remain fail-closed until a clean, explicitly authorized source is available.

The initial handoff audit found that the implementation was missing the attachment's named `delta.md`, first-reconciliation report, final audit, and five operational documentation pages. It also found that the earlier durable UPR status used values outside the framework enums and claimed completion while blockers remained; those records are being corrected without rewriting history.

## Decision Log

Upstream is fetched by the configured URL and full ref, with the exact object ID recorded; the `origin` remote is never changed implicitly. The integrated base is nullable until explicit initialization and is never guessed from the common ancestor.

Analysis remains separate from mutation. Git receives argv rather than shell text, merge-tree is used before a controlled merge, protected and semantic critical paths stop the candidate, and no `ours`/`theirs` or merge-strategy override is available.

The candidate carries prospective base metadata and its evidence binds configuration, policy documents, source objects, candidate commits, toolchain, and validation. Promotion rechecks those bindings and creates a generated rollback anchor before a fast-forward merge; rollback creates ordinary revert commits and never resets the branch.

## Outcomes & Retrospective

The shipped local package provides typed configuration/state/report models, exact Git helpers, risk and package-impact analysis, custom invariant execution, durable locks, candidate worktrees, conflict evidence, validation layers, stale detection, promotion, abort, rollback, JSON output, and CLI exit mapping.

The first real target is deliberately not integrated. The correct next product action is an explicit review of the proposed base and the missing large-delta reconciliation artifacts, not a blind merge. Candidate validation remains a host process rather than an operating-system sandbox.

## Context and Orientation

The repository is `/home/ricardo/Área de trabalho/deepseek-harness-v2`. Applicable instructions are the root `AGENTS.md`, `packages/AGENTS.md`, `docs/AGENTS.md`, `docs/architecture.md`, `docs/testing.md`, `docs/development.md`, `docs/defensive-patterns.md`, and `.agents/notes/README.md`.

The implementation is a boot-free package under `packages/runtime-diagnostics/upstream-reconciliation`; `apps/cli` owns parsing and presentation. `.upstream/` owns the reconciliation control plane, generated evidence, history, configuration, base, invariant inventory, patch ledger, protected-path policy, and migration manifest. `master` and `origin` are custom-repository state and remain outside automatic mutation.

## Scope and Constraints

In scope are repository-local TypeScript, tests, temporary Git repositories, generated `.upstream/` evidence, paired documentation, Agent Notes, CLI integration, non-destructive source analysis, candidate lifecycle, and local Linux verification.

Out of scope are credentialed provider traffic, native Windows/macOS qualification, external signing or attestation, publication, deployment, production mutation, irreversible retention or deletion, and acceptance of a high or critical residual risk. Existing SAT-003 changes, evidence, and control records are preserved and not reinterpreted as UPR work.

## Architecture and Interfaces

`state.ts` validates versioned documents, repository-relative paths, source/base binding, symlink safety, lock ownership, and atomic persistence. `git.ts` owns bounded argv-only Git/process execution, exact ref resolution, ancestry, diff metadata, merge-tree simulation, worktrees, and compare-and-delete branch cleanup.

`analysis.ts` produces exact delta, package/downstream impact, public API and durable-schema indicators, path categories, semantic overlaps, protected-path findings, and deterministic risk. `evidence.ts` persists JSON/Markdown reports, conflict bundles, validation, history, and SHA-bound freshness manifests. `invariants.ts` validates and executes custom gates in a scrubbed environment.

`lifecycle.ts` exposes `runUpdateV2` and owns read-only status/check/report/dry-run, explicit initialization, candidate creation/resume/verification, promotion, abort, and rollback. `apps/cli/src/update-v2.ts` maps typed domain errors and result states to the existing CLI exit categories and emits one JSON object in JSON mode.

## Milestones

### M1 — Contract and control-plane foundation

Versioned config, base, invariant, patch, protected-path, migration, state, lock, and evidence models are present with exact source and path validation.

### M2 — Read-only analysis and public command

The configured upstream target is fetched by exact object ID; delta, overlap, impact, risk, report, status, check, dry-run, and JSON paths are exposed without changing `master`.

### M3 — Candidate and recovery lifecycle

Candidate creation, conflict retention, validation, stale detection, explicit promotion, rollback anchor, ordinary rollback, abort, cleanup, and ownership fencing are covered by temporary-Git tests.

### M4 — Requirement audit and final evidence

The named delta, first-reconciliation, final-audit, and operational documents are added; canonical agent state and ledgers are reconciled; a fresh final critic inspects the integrated artifact against the complete attachment.

## Plan of Work

First freeze the attachment's explicit definition of done and distinguish implementation proof from first-real integration eligibility. Then close missing artifacts and code/test gaps, repair the durable control-plane records using append-only corrections where necessary, run focused and integrated checks, and perform only the safe real analysis permitted by the dirty and uninitialized repository state.

The final assessment must separate the local machinery verdict from the first-real candidate verdict. A failed existing SAT-003 gate, uninitialized base, critical upstream delta, missing external sandbox authority, or unavailable full host matrix remains a named limitation and never becomes an implicit pass.

## Concrete Steps

1. Add generated `delta.md` output alongside each new `.upstream/evidence/<integration-id>/delta.json` artifact and cover it in the real check test.
2. Add the paired first-reconciliation and final-audit references under `docs/engineering/upstream-reconciliation/`.
3. Add paired user/operator references under `docs/upstream-integration/` for overview, architecture, operations, conflicts, and recovery.
4. Replace the incomplete plan structure with this canonical ExecPlan and record the requirement-by-requirement outcome.
5. Reconcile UPR backlog, verification, execution history, and runtime state with canonical enums and valid transition semantics, preserving the prior incorrect completion record and appending its correction.
6. Run the focused package/CLI tests, package typecheck, lint, artifact smoke, documentation pairing/wrap, hygiene, and durable-control validation.
7. Compare the real repository state with the recorded target, confirm `master`, `origin`, base, candidate, worktree, and lock identities, and do not initialize or promote without the required explicit decision.

## Validation and Acceptance

The frozen UPR bar is requirement-based: the public command and all requested modes must parse and run; the analyzer must bind exact source/base objects and explain delta, package impact, semantic overlap, schema/migration risk, and risk; candidate mutation must use an owned branch/worktree and preserve `master`; critical findings, missing gates, stale evidence, moved refs, and dirty state must fail closed; validation, evidence, promotion, abort, rollback, and 1,001-commit support must have executable coverage; required documentation, security review, and final reports must exist.

Current evidence is mixed. The focused lifecycle/reconciliation/CLI matrix passed 27 tests, package and CLI typecheck passed, focused lint passed, direct host artifact build passed, built-package invariants and documentation format gates passed, and the named changed-pair translation checks passed. The full hygiene gate fails on an unrelated client-package peer-dependency declaration; the full documentation gate retains six repository-wide baseline failures. The first real analysis is `INITIALIZATION_REQUIRED` and `CRITICAL`, so first-real candidate eligibility is `BLOCKED`; `pnpm run custom-invariants:check` has eight passes and one existing SAT-003 readiness timeout failure.

Known invalid or incomplete evidence remains visible: broad translation pairing reports pre-existing SAT-003 pairs, the full `build:lib:host` path retains the pre-existing SAT-003 quality-test type error, and no credentialed provider, non-Linux native, production sandbox, signing, publication, or promotion evidence exists.

## Risks and Human Decisions

Explicitly accepting a proposed integrated base changes the meaning of future deltas and requires review of the generated bootstrap evidence. Promotion or acceptance of a critical/high residual risk requires the appropriate human authority; this task does not grant it. Candidate validation must move to an enforcing operating-system or remote sandbox before hostile upstream code is evaluated in production.

The dirty SAT-003 worktree is an ownership constraint, not evidence that UPR may overwrite or auto-stash it. The custom-invariant readiness timeout and pre-existing repository gate failures are retained as failures until their own task changes them.

## Idempotence and Recovery

Read-only status does not fetch or write. Check and dry-run bind one fetched target and persist analysis evidence without creating branches. Candidate operations are serialized by a nonce-bearing lock and exact state identities; an interrupted post-merge operation preserves the candidate for inspection rather than deleting it blindly.

Promotion requires the exact verified candidate, unchanged custom head, unchanged upstream target, clean root, fresh evidence, and a compare-and-swap rollback anchor. Abort checks branch/worktree ownership before cleanup. Rollback checks the generated anchor and exact two-parent merge, then creates revert commits; it never resets or overwrites unrelated work.

## Artifacts and Evidence

The source of truth for the implementation is [the reconciliation package README](../../packages/runtime-diagnostics/upstream-reconciliation/README.md), [the current divergence report](../../docs/engineering/upstream-reconciliation/current-divergence.md), [the final audit](../../docs/engineering/upstream-reconciliation/final-audit.md), [the threat model](../../docs/security/upstream-reconciliation-threat-model.md), and the generated [analysis manifest](../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/manifest.json).

The durable process records are [.agent/state.json](../state.json), [.agent/backlog.json](../backlog.json), [.agent/verification.jsonl](../verification.jsonl), and [.agent/execution-log.jsonl](../execution-log.jsonl). The exact source target and original custom head are in `.upstream/state.json` and the current divergence artifact; no promotion, base initialization, candidate branch, candidate worktree, or updater lock exists for the first real attempt.
