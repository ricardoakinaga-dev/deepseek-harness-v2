# Build Engine

## Load when

Load when a task is implementation-ready and the requested outcome requires changing code, configuration, generated sources through their generator, or another executable artifact.

## Purpose

Turn an approved or proportionally defined outcome into the smallest coherent, integrated implementation while preserving contracts and producing an artifact that can be verified.

## Questions answered

- What must be inspected before editing?
- How should implementation proceed and be sliced?
- How are failures diagnosed without random patching?
- When is the artifact ready to enter verification?

## Do not load when

Do not load while problem, product behavior, technical design, authority, or implementation readiness remains blocking. Do not use Build to issue the final quality verdict or to select every test type.

## Entry contract

Confirm the applicable gate in [Lifecycle and Gates](03-lifecycle-gates.md). A task is ready only when it has:

- an observable objective and expected outcome;
- input/current behavior or a reproducible baseline when applicable;
- bounded files, components, or change surface to inspect;
- product and technical contracts that must hold;
- dependencies and relevant instructions;
- acceptance criteria and expected proof;
- material risks, rollback/recovery needs, and authority state;
- a verification approach from [Verification](09-verification-quality.md) and [Testing](10-testing-strategy.md).

T3/T4 and triggered T2 work also require the living [ExecPlan](07-execplan-engine.md) and control-plane state. An override must be valid before implementation that depends on it.

## Build cycle

For each relevant task:

1. **Understand:** read the task, relevant requirement/SPEC/decision, constraints, Quality Bar, and only the needed references.
2. **Locate:** inspect applicable instructions, current working tree, entry points, public path, adjacent patterns, generated sources, callers/consumers, schemas, tests, configuration, deployment, and observability.
3. **Plan:** select the smallest coherent change and the order that preserves safety and gives early evidence. Update the ExecPlan when required.
4. **Implement:** change the source of truth with a targeted patch; preserve unrelated work and appropriate existing conventions.
5. **Run:** exercise the real artifact or closest faithful boundary available.
6. **Test:** execute the focused check, then regression proportional to the mapped blast radius.
7. **Inspect:** review outputs, persisted state, side effects, logs, diff, wiring, and generated artifacts.
8. **Critique:** compare against the frozen criteria and search for the largest material gap.
9. **Fix:** diagnose the gap and apply the smallest root-cause correction.
10. **Verify:** repeat affected checks and hand the evidence to the Verification Engine.

Do not skip from implementation to DONE. Successful Build produces a candidate artifact and evidence; [Verification](09-verification-quality.md) owns the verdict.

## Inspect before change

Use the [change-surface analysis](02-project-detection.md). Confirm:

- the actual public path and whether the code is connected;
- current behavior rather than behavior inferred from filenames;
- ownership and direction of dependencies;
- tests, fixtures, project commands, and environment assumptions;
- contracts, state transitions, schemas, and migrations;
- whether a file is generated and where its source/generator lives;
- dirty or unexpected changes that may belong to the user;
- expected blast radius, rollback, and external effects.

If evidence contradicts approved behavior, preserve the observation and route a gap instead of silently rewriting either side.

## Implement a coherent slice

Prefer a minimal vertical slice that crosses only necessary boundaries, produces an observable outcome, and can be validated before expansion. Avoid building an entire database layer, backend, frontend, and test layer in isolated batches unless a proven dependency makes that safer.

Keep rules and invariants in their owning boundary, validate at trust boundaries, enforce authorization on the resource/action, and make errors and side effects explicit. Add transactionality, idempotency, compatibility, observability, or configuration only when the design/risk requires them. Do not create a parallel implementation path or abstraction without a demonstrated need.

Preserve public contracts unless the task explicitly changes them through the appropriate gate. Update consumers, migration, documentation, and tests when an approved contract changes.

## Diagnose failures

Use one evidence-driven loop:

    OBSERVE → PRESERVE EVIDENCE → FORM DISCRIMINATING HYPOTHESES
            → TEST THE MOST USEFUL HYPOTHESIS → CHANGE → RETEST

Capture the failing input, environment, output, stack or state, and side effects. Distinguish symptom, cause, harness defect, pre-existing failure, and regression. When several causes fit, choose an experiment that separates them before editing.

Do not make random changes, swallow errors, weaken acceptance, remove a difficult test, lower a threshold, add arbitrary retry, or over-mock the failing boundary to manufacture success.

## Review the implementation candidate

Inspect for disconnected code, duplicate rules, partial state, swallowed errors, authorization only in UI, invalid states, retry/duplicate/race behavior, data exposure, incomplete integration, broken consumers, unrelated changes, missing operation signals, and tests that prove implementation details rather than requested behavior.

After several workstreams, perform an integration review for incompatible interfaces, missing wiring, duplicated ownership, inconsistent error/state semantics, partial migration, and regressions across boundaries.

## Handoff to verification

Provide changed artifacts, diff summary, commands/procedures actually run, raw result summary, environment, known limitations, pre-existing failures, remaining risks, and the exact acceptance/Quality Bar criteria addressed. Move work to the verification status defined by [contracts.json](contracts.json); mark DONE only after required evidence and dynamic DoD are satisfied.
