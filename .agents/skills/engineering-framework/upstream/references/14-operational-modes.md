# Operational Modes

## Load when

Load when project detection identifies brownfield or legacy reality, or the work mode is small change, refactor, migration, experiment, POC, spike, hotfix, incident, or emergency. Load only the mode sections relevant to the active work.

## Purpose

Adapt the shared lifecycle to operational contexts that need different ordering, evidence, and safety without redefining tier, risk, gates, security, or migration policy.

## Questions answered

- Which mode overlay applies to the current project and request?
- What must be inspected before changing an existing system?
- How do experiments stay separate from production-ready work?
- How do hotfixes and incidents reduce ceremony without removing controls?
- When should ordinary feature work pause?

## Do not load when

Do not load every mode as a general checklist. Do not use a mode label to lower obligations from [Adaptive Engineering](01-adaptive-engineering.md), [Risk Engine](15-risk-engine.md), [Security Engineering](16-security-engineering.md), or [Data Migrations](17-data-migrations.md).

## Classification boundaries

Exact profile and mode values are owned by [contracts.json](contracts.json). A project profile describes the repository/product context. A work mode describes the active change. They are independent: a legacy system can have an incident, migration, refactor, or normal feature; an experiment can occur in a brownfield repository.

Modes are composable descriptors, not shortcuts around authorization. Follow `mode_composition` in `contracts.json`: choose one primary mode for the immediate outcome, persist additional applicable modes in `work_mode_overlays`, and load every overlay's controls only for its actual exposure. The primary mode does not erase an overlay during recovery.

## Existing-system baseline

Before material brownfield or legacy change:

```text
inspect instructions and workspace
  -> map entry points and public behavior
  -> recover architecture, data, dependencies, deployment, and tests
  -> characterize current behavior
  -> identify change surface and blast radius
  -> freeze expected change
  -> implement the smallest coherent slice
  -> run focused and regression evidence
```

Existing behavior is evidence, not automatic correctness. Preserve undocumented behavior until its role and legitimacy are understood. Unexpected workspace changes are potential user or peer work; do not discard them.

## Brownfield profile

Recover only the context required for the requested change: target boundary, callers/consumers, data, contracts, config, tests, runtime behavior, and current instructions. Reuse valid documents. Route missing WHAT to PRD, missing HOW to SPEC, uncertain behavior to Audit, and specified work to Build/Verify.

Do not recreate a greenfield document tree around a maintained system. Add characterization or contract tests before changing implicit high-risk behavior.

## Legacy profile

Start with stabilization, characterization, observability, dependency mapping, and seams for safe change. Treat missing tests, risky deployment, obsolete dependencies, lost knowledge, and tightly coupled data as risk signals.

A rewrite is not the default. First complete stabilization and characterization without inventing a rewrite decision. After `CHARACTERIZATION_COMPLETE`, compare evolution options using the observed evidence; a chosen rewrite then requires explicit outcome, comparative evidence, migration/coexistence plan, rollback or recovery, operational ownership, and an approved architecture/risk decision.

## Small change

Keep a truly local, reversible, low-risk change small:

1. inspect applicable instructions and target context;
2. confirm the requested outcome and blast radius;
3. apply a targeted change preserving unrelated work;
4. run the focused check and credible local regression;
5. inspect the final diff/artifact and report actual evidence.

Do not create a new controller or ExecPlan for T0. A small diff with destructive, privileged, sensitive-data, production, financial, regulatory, or irreversible exposure is not a low-control task.

## Refactor

A refactor preserves externally relevant behavior unless a separately approved requirement changes it. Establish characterization and acceptance evidence, map callers/consumers and performance/operational constraints, choose seams, work incrementally, and compare before/after behavior.

Do not combine an unapproved product change with a structural refactor. If the public contract changes, route through PRD/SPEC and trace it explicitly.

## Migration mode

Load [Data Migrations](17-data-migrations.md), [Risk Engine](15-risk-engine.md), and relevant testing/verification guidance. A migration is not complete because code compiles or a schema command exits zero. Compatibility, data integrity, mixed-version operation, rollout, recovery, and verification decide completion.

## Experiment, POC, and spike

Before implementation, define the hypothesis, evidence method, environment/data isolation, time or scope boundary, success/failure threshold, and decision options. Build only enough to reduce the named uncertainty.

The outcome is `ADOPT`, `ITERATE`, or `REJECT`, with evidence and limitations. Prototype code is not production-ready. Promotion requires reassessment of product, architecture, security, data, observability, testing, operations, and gates that the experiment intentionally omitted.

## Hotfix

Use a narrow path:

```text
impact and reproduction
  -> cause understood enough for safe action
  -> minimal reversible fix
  -> focused test
  -> critical regression/smoke
  -> deployment or runbook action if authorized
  -> follow-up debt and re-audit trigger
```

Record an override only when an otherwise applicable gate is reduced or skipped. Time pressure does not authorize destructive Git, unsafe data changes, production mutation, or fabricated approval.

## Incident and emergency

When active impact warrants it, pause unrelated feature development and prioritize:

```text
detect and declare scope
  -> protect people and data
  -> contain
  -> restore the smallest safe service
  -> observe and confirm recovery
  -> preserve evidence
  -> diagnose root cause
  -> remediate and regress
  -> post-incident actions and re-audit
```

The incident mode does not determine lifecycle stage. Use AUDIT while the bounded outcome is investigation or expected-versus-actual diagnosis, BUILD while it contains, fixes, and regresses a known implementation scope, and EVOLUTION only for intake/prioritization or later follow-up routing.

Maintain an incident timeline, current impact, owner/authority, containment status, recovery objective, communications dependency, risks, and next decision. Do not delay safe containment until complete root cause is known. Do not claim recovery from one healthy signal; verify the affected user/operational boundary.

Emergency mode shortens the decision path but never erases authorization or evidence. Production-destructive actions, credential handling, irreversible migration, uncertain deletion, and residual HIGH/CRITICAL acceptance still trigger human decision according to `contracts.json` and [Risk Engine](15-risk-engine.md).

## Mode exit

Exit an operational mode only when its outcome is evidenced:

- small change: focused behavior and local regression verified;
- refactor: intended behavior preserved and changed structure inspected;
- experiment: hypothesis decision recorded and prototype disposition explicit;
- migration: cutover/integrity/compatibility/recovery evidence complete;
- hotfix: symptom resolved, critical regression clean, follow-up owned;
- incident/emergency: service and data state stabilized, recovery confirmed, residual exposure owned, and follow-up routed.

Persist and recover mode work according to [Runtime State](11-runtime-state.md) and [Session Recovery](12-session-recovery.md) when tier or continuity requires it.
