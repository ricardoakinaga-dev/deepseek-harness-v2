# Framework Kernel

## Load when

Load for structured work that needs the framework's evidence model, operating contract, or canonical-policy map. It is useful at the start of T2–T4 work and when two references appear to conflict.

## Purpose

Provide the shared engineering contract without repeating stage procedures. The exact machine vocabulary, field lists, transitions, tier obligations, and manifests are owned by [contracts.json](contracts.json).

## Questions answered

- What must remain true across every engine?
- How are claims, evidence, and confidence separated?
- Which reference owns each decision?
- What is the minimum end-to-end operating sequence?

## Do not load when

Do not load merely to perform a self-contained T0 or T1 edit whose applicable instructions, scope, and focused verification are already clear. Do not use this file as a substitute for the active engine.

## Operating contract

For work that needs the framework:

1. Resolve the user outcome, authorization boundary, and instructions applicable to every target file. Load the [Codex instruction model](18-codex-instruction-model.md) when scope is non-trivial or nested guidance may exist.
2. Inspect the repository and observable behavior before classifying it. Use [Project Detection](02-project-detection.md) when the answer is not already evident.
3. Select proportional depth with [Adaptive Engineering](01-adaptive-engineering.md). Keep project profile, work mode, lifecycle stage, active activity, tier, risk, blast radius, and work status separate.
4. Reconstruct the minimum Project Context Pack and label material uncertainty. Do not fill a missing requirement, API, schema, credential, dependency, environment, or approval by invention.
5. Identify the active lifecycle stage and its applicable gate in [Lifecycle and Gates](03-lifecycle-gates.md). An existing file is not evidence that a gate passed.
6. Define an observable outcome and freeze applicable acceptance and quality criteria before significant implementation. Use [Verification and Quality](09-verification-quality.md).
7. Create or continue an [ExecPlan](07-execplan-engine.md) only when its trigger is met. Otherwise keep planning proportional.
8. Implement the smallest coherent slice through [Build](08-build-engine.md), then obtain current evidence using [Testing](10-testing-strategy.md) and Verification.
9. Persist task, backlog, verification, log, and state only when the selected tier or continuity risk requires them. State is updated last; [Runtime State](11-runtime-state.md) owns the transaction.
10. End with what changed, what was actually verified, current limitations and risk, current state, and one executable next action.

The core works without network, Git, subagents, a particular UI command, or an external service. Detect optional capabilities and degrade safely instead of blocking unrelated work.

## Evidence model

Use three independent axes from [contracts.json](contracts.json): claim type describes what kind of statement it is; evidence status describes how it is supported; confidence describes uncertainty in the assessment. Do not overload one axis to stand in for another.

- A fact may be confirmed by direct, current evidence or remain inferred when observation is incomplete.
- An assumption is a dependency on an unproven statement; give it a falsification method or decision trigger.
- A hypothesis is intentionally testable and must name the observation that would support or reject it.
- A decision records a chosen course, context, alternatives, reason, consequences, authority state, and revalidation trigger when material.
- Unknown evidence stays unknown. Continue safe inspection, infer only when impact is low, propose design choices explicitly, and ask only when the missing fact materially changes product meaning, risk, authorization, or irreversible work.

Evidence should be direct enough to support the claim: observed behavior, current command output, a public-boundary test, an inspected artifact or diff, a reproducible metric, or a traceable approved decision. Explanation alone is not proof. A planned inspection, mapping, test, or remediation proves only that work is needed; it does not prove the result or the current state that work is meant to discover.

When sources disagree, preserve both observations, distinguish actual behavior from approved expectation, and route the difference to recovery, audit, or the relevant gate. Never rewrite history to make the sources appear consistent.

## Boundaries inherited from the router

The skill router owns the always-loaded invariants and authorization boundary. This kernel operationalizes them but does not restate them. Actions matching the human-stop triggers in [contracts.json](contracts.json) require the authority defined by [Risk](15-risk-engine.md). Framework use never grants that authority.

## Canonical policy registry

Use the active policy instead of copying it:

| Decision | Canonical home |
| --- | --- |
| exact machine vocabulary and required fields | [contracts.json](contracts.json) |
| depth and tier obligations | [Adaptive Engineering](01-adaptive-engineering.md) |
| inspection, classification, Context Pack, change surface | [Project Detection](02-project-detection.md) |
| stages, activities, gates, conditions, overrides | [Lifecycle and Gates](03-lifecycle-gates.md) |
| problem definition | [Discovery](04-discovery-engine.md) |
| product definition | [PRD](05-prd-engine.md) |
| technical design | [SPEC](06-spec-engine.md) |
| work hierarchy and living plans | [ExecPlan](07-execplan-engine.md) |
| implementation and failure diagnosis | [Build](08-build-engine.md) |
| quality bar, proof, dynamic DoD, critique and loop control | [Verification and Quality](09-verification-quality.md) |
| test selection and sufficiency | [Testing](10-testing-strategy.md) |
| state ownership and mutation order | [Runtime State](11-runtime-state.md) |
| deterministic continuation and drift recovery | [Session Recovery](12-session-recovery.md) |
| expected-versus-actual audit and evolution | [Audit and Evolution](13-audit-evolution.md) |
| brownfield, legacy, experiments, hotfixes and incidents | [Operational Modes](14-operational-modes.md) |
| risk, residual risk and human authority | [Risk](15-risk-engine.md) |
| contextual security controls | [Security](16-security-engineering.md) |
| migration safety | [Data Migrations](17-data-migrations.md) |
| Codex instruction scope | [Codex Instruction Model](18-codex-instruction-model.md) |
| reference packs and token discipline | [Context Engineering](19-context-engineering.md) |
| optional multi-agent coordination | [Agent Orchestration](20-agent-orchestration.md) |
| proportional traceability and drift relationships | [Traceability](21-traceability.md) |

If a downstream reference summarizes another policy, the linked canonical home wins. If [contracts.json](contracts.json) and prose disagree on a machine contract, stop using the conflicting prose, record the inconsistency, and follow the JSON contract until the architecture is deliberately revised.
