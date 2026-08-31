# Project Detection and Context

## Load when

Load for an unfamiliar or existing repository, ambiguous requests, continuation, broad features, refactors, migrations, incidents, or whenever profile, mode, stage, tier, or change surface is not already supported by direct evidence.

## Purpose

Inspect reality before applying methodology, classify independent axes, reconstruct the minimum Project Context Pack, and identify the actual change surface. [contracts.json](contracts.json) owns the exact enum values and Context Pack field list.

## Questions answered

- What kind of repository/product exists and what work is being requested?
- What lifecycle stage and activity are actually active?
- What tier, risk, and blast radius are justified?
- What context and files can change?

## Do not load when

Do not load when a local T0/T1 task is already unambiguous and inspected. Do not use this reference for mode-specific implementation; load [Operational Modes](14-operational-modes.md) after detection when needed.

## Inspection protocol

1. Parse the requested outcome, explicit constraints, authorization, urgency, and continuation language.
2. Locate the project root and resolve the instruction chain applicable to the current directory and every prospective target. Use [Codex Instruction Model](18-codex-instruction-model.md) when nested or override guidance may apply.
3. Inspect only enough repository evidence to classify safely. Prefer efficient searches and respect ignored/generated/vendor areas unless the task requires them.
4. Check, when present: Git status and relevant history; file layout and entry points; package managers and manifests; infrastructure and deployment configuration; documentation; tests and their commands; CI; branches; schemas and migrations; containers; runtime/control state; logs or observable behavior.
5. Distinguish an artifact's existence from its freshness, approval, execution, or runtime use.
6. Record each material observation with evidence status and confidence from [contracts.json](contracts.json). Preserve conflicts.
7. Select the smallest reference pack needed for the resulting stage, activity, mode, and risk.

If Git, network, runtime, or a test environment is absent, continue from available evidence and state the limitation. Do not convert missing capability into a fabricated fact.

## Classify independent axes

Use exact values from [contracts.json](contracts.json); never compress these into one project-type field.

- **Project profile:** GREENFIELD means no relevant executable system yet; BROWNFIELD means an existing maintained system and recoverable behavior; LEGACY means valuable operation with elevated change risk or lost knowledge; UNKNOWN remains valid while evidence is insufficient.
- **Work mode:** select one primary mode that owns the immediate outcome and persist every simultaneous `work_mode_overlays` value whose controls still apply. For example, an incident may overlay a migration and hotfix. Composition rules are canonical in `contracts.json`; modes never replace the project profile.
- **Lifecycle stage:** infer the current evidence-backed definition/build/audit state, not the stage requested by the user's verb. A request to implement does not prove implementation readiness.
- **Activity:** identify the dominant productive route the agent is taking now. PLAN and VERIFY are persistible activities, not lifecycle stages. A mandatory inspection prerequisite still appears in the action plan, but it does not force `INSPECT` when a fully specified, ready unit is already routed to immediate implementation; use `INSPECT` when inspection or diagnosis is itself the current outcome.
- **Tier:** apply [Adaptive Engineering](01-adaptive-engineering.md).
- **Risk and blast radius:** characterize the credible scenario and affected boundary; [Risk](15-risk-engine.md) owns treatment and acceptance.

Present the combined result so all prompt labels remain supported without an invalid shared enum.

## Detect stage and readiness

Use content and gate evidence:

- an idea or solution request without a framed problem remains at IDEA/DISCOVERY;
- an approved or otherwise sufficient problem can enter PRD;
- defined product behavior can enter SPEC;
- BUILD requires implementation readiness or a legitimate proportional path/override;
- observable expected-versus-actual comparison belongs to AUDIT;
- prioritized learning, gaps, or operational feedback route through EVOLUTION until routed to the earliest stage whose truth must change. Once an incident is already executing containment, diagnosis, a code fix, or regression, use AUDIT or BUILD for that bounded route; an `OPERATE` activity does not itself imply EVOLUTION.

Use [Lifecycle and Gates](03-lifecycle-gates.md) for transition rules. A folder, draft, backlog item, generated code, or stale state file is not a gate decision.

## Build the Project Context Pack

Construct exactly the applicable fields defined in [contracts.json](contracts.json). Populate it from references instead of copying whole documents. In particular:

- separate current and proposed architecture;
- distinguish requirements from assumptions;
- cite repository-state evidence and applicable instruction scopes;
- point to the active plan, task, and verification state rather than embedding them;
- keep one next gate and one executable next action;
- represent an applicable missing fact as UNKNOWN, and omit only what is genuinely inapplicable.

Persist unknown classification honestly with the canonical `UNKNOWN` values. Unknown risk or blast radius imposes the conservative T4 control floor on any selected known tier; a fully unresolved tier may remain `UNKNOWN` while the active work is limited to safe intake, inspection, recovery, research, definition, planning, or review. Unknown project profile, primary mode, mode-overlay discovery, stage, activity, tier, risk, or blast radius blocks a declared material implementation, run, test, verification, or operation until the applicable axes are resolved. `work_status=UNKNOWN` is an initial/recovery state with no active task and does not require an invented historical transition.

The pack may remain in working context for short work. Persist or reconstruct it through the state system when continuity obligations apply.

## Analyze change surface

Before a significant feature or refactor, identify:

- direct files and generated sources;
- callers and consumers;
- public and internal contracts;
- schemas, data, and migrations;
- tests, fixtures, and harnesses;
- configuration and feature controls;
- deployment and rollback paths;
- observability and operational ownership;
- documentation and traceability affected.

Assign blast radius from the machine contract and link each material surface to an acceptance criterion, test, risk, or explicit non-impact rationale. If the map is uncertain, inspect further or raise depth; do not assume a local diff has local consequences.

## Detection result

Return a compact record containing classifications, confidence, evidence, conflicts, Context Pack references, instruction scopes, applicable gate status, selected reference pack, and next action. Re-run detection when new evidence changes scope, stage, mode, risk, active instructions, or the safety of the next action.
