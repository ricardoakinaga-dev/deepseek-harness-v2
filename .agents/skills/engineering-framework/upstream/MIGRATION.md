# Migration from CVG Engineering Framework

This guide covers migration from the [`cvg-engineering-framework` repository at audited baseline commit `ed96e6cbc528b0a7340a5148b47fbd093a41fec1`](https://github.com/ricardoakinaga-dev/cvg-engineering-framework/tree/ed96e6cbc528b0a7340a5148b47fbd093a41fec1) to `engineering-framework` 1.0.0.

The new package is not a directory rename. Preserve durable project facts and useful evidence, but reclassify them through the new contracts rather than copying old controller files blindly.

## What is preserved

- Understand the problem before proposing a solution.
- Separate product intent (PRD) from technical design (SPEC).
- Inspect real brownfield and legacy behavior before changing it.
- Build through bounded implementation, execution, testing, inspection, and correction.
- Use semantic gates backed by evidence, conditions, authority, and residual risk.
- Keep an append-only execution history and recover from repository reality.
- Prefer characterization and stabilization over automatic rewrites.
- Treat experiments as hypotheses, not as automatic production candidates.
- Keep the essential skill usable offline.

## What changed

| CVG concept | 1.0 destination | Migration effect |
| --- | --- | --- |
| One combined project classification | profile + work mode + stage + activity + tier + risk + blast radius | Reclassify instead of translating a single label literally. |
| LOW–CRITICAL process scale | T0–T4 engineering depth plus independent risk | A small diff can still have critical risk; the two no longer overwrite each other. |
| Lifecycle with planning mixed into stages | product lifecycle plus PLAN and VERIFY activities | Plans and verification may span several stages without corrupting lifecycle state. |
| SPEC build plan and PHASE/SPRINT/TASK hierarchy | living ExecPlan in `references/07-execplan-engine.md` | Convert active long work to one self-contained plan; hierarchy is optional and outcome-driven. |
| Quality, agent loop, gates, and DoD spread across files | Verification/Quality Engine plus lifecycle gate contract | Move each verdict and proof to one canonical record; do not retain duplicate checklists. |
| Several backlog-like surfaces | one authoritative backlog | Choose one item ID and status as truth; derived views must link back to it. |
| Four-state evidence vocabulary | claim type + evidence status + confidence | Translate each old claim deliberately; never infer certainty from the old label alone. |
| Generic instruction discovery | Codex AGENTS/override/nesting model | Recompute applicable instructions from the actual project path. |
| Embedded document templates | `assets/templates/` | Start new artifacts from individually loadable templates. |
| Exact-tree and phrase validator | structural, contract, state, traceability, eval, and known-bad checks | Do not carry the old validator forward. Repository metadata is not a package error. |
| Mandatory-looking agent loop | conditional orchestration with full single-agent path | Use delegation only for independent work with clear ownership and integration. |

## Renamed or split engines

- `00-framework.md` becomes the compact router in `SKILL.md`, the canonical kernel in `references/00-framework-kernel.md`, and machine contracts in `references/contracts.json`.
- Project detection splits into `references/01-adaptive-engineering.md` and `references/02-project-detection.md`.
- Discovery, PRD, and SPEC remain recognizable but use the new claim/evidence model and gate contract.
- Build splits into ExecPlan, Build, Verification/Quality, and Testing Strategy engines.
- Runtime and recovery remain separate: one owns schemas and mutations; the other owns reconciliation.
- Audit now includes explicit evolution intake and routing.
- Security, data migration, instruction handling, context engineering, orchestration, and traceability have conditional references rather than being dispersed everywhere.

## Removed behavior

- No exact repository tree is required; unrelated `.git` metadata must not fail validation.
- No phrase or keyword proves behavioral correctness.
- No average score can conceal a required failed criterion.
- No second mutable backlog, expected-behavior file, or copied enum list is authoritative.
- No absent subagent, network, Git repository, or UI command blocks the core workflow.
- No framework state grants permission for a destructive or externally consequential action.

## Migrate an active project

1. Preserve the existing project and commit/worktree state. Do not delete CVG artifacts yet.
2. Install `engineering-framework` and inspect the target's applicable `AGENTS.md` hierarchy.
3. Run project detection against current repository and runtime evidence.
4. Record the independent profile, work mode, stage, activity, tier, risk, and blast radius.
5. Reconstruct the Context Pack. Label facts, assumptions, proposals, unknowns, evidence status, and confidence separately.
6. Select one authoritative backlog. Map active work IDs and dependencies; retain old IDs as provenance when useful.
7. For T2 cross-boundary/multi-session or all T3–T4 work, create a living ExecPlan from `assets/templates/execplan.md`.
8. Convert only current verification evidence. Mark commands or observations without reproducible records as `NOT_RUN` or limited, not PASS.
9. Reconcile contradictions among docs, code, tests, runtime, and old state as drift.
10. Run the relevant gate and the framework doctor, then archive old controller files only after the new state is demonstrably recoverable.

The complete source audit and component-by-component disposition are in [docs/current-framework-audit.md](docs/current-framework-audit.md).
