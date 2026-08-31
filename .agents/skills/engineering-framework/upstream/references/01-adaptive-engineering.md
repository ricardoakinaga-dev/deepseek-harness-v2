# Adaptive Engineering Depth

## Load when

Load when the request is more than an obviously local low-risk edit, when the repository is unfamiliar, or when scope, reversibility, operational exposure, or required ceremony is uncertain.

## Purpose

Choose the minimum defensible engineering depth without confusing process tier with risk, project profile, work mode, or blast radius. [contracts.json](contracts.json) owns the exact tier identifiers and base obligations.

## Questions answered

- Which T0–T4 depth fits this work?
- What analysis, records, planning, tests, review, gates, and persistence are required?
- Which conditions force stronger controls despite a small diff?
- When must the classification be revisited?

## Do not load when

Do not load for a clearly bounded T0/T1 change after applicable instructions, target, and focused verification are already known. Do not use tier selection to accept risk; [Risk](15-risk-engine.md) owns risk treatment and authority.

## Assess the work

Inspect evidence for:

- scope and the number of behaviors or systems affected;
- implementation complexity and architectural impact;
- probability and impact of failure;
- reversibility and rollback cost;
- blast radius;
- material unknowns and confidence;
- internal and external dependencies;
- data sensitivity and migration exposure;
- security and privilege exposure;
- financial, operational, regulatory, and availability impact.

Use [Project Detection](02-project-detection.md) to establish the repository and change surface. Choose the lowest tier whose obligations safely cover the largest credible concern. Do not average away a severe dimension. Record evidence and confidence, not a fabricated precision score.

## Apply T0–T4

The exact identifiers and mandatory baseline are in the tier obligations of [contracts.json](contracts.json).

### T0 Micro

Use for one local, reversible change with no material contract, data, security, deployment, or cross-component effect. Inspect target and instructions, make the direct edit, and verify the changed artifact or diff. Do not create a new controller, ExecPlan, PRD, or SPEC.

### T1 Small

Use for one bounded behavior or module whose largest supported floor is T1, including `MEDIUM` risk or `MODULE` blast radius. Define a short task contract, affected boundary, expected result, focused check, and local regression. Reuse existing state if the project already maintains it; do not create governance solely for ceremony. A missing runner or other verification capability changes evidence, degradation, and possibly status; it does not by itself promote the work to T2.

### T2 Feature

Use for a user flow, several coordinated steps, a cross-boundary change, or work likely to survive a session. Build a Project Context Pack, objective acceptance criteria, change-surface map, public-boundary verification, and relevant regression. Persist state and use an ExecPlan when continuity or cross-boundary coordination requires them. Obtain independent review when risk warrants it.

### T3 System

Use for multiple boundaries or milestones, architectural change, material data or integrations, significant operational behavior, or substantial uncertainty. Require persistent state, one backlog, append-only history, a living ExecPlan, applicable product/technical gates, risk-shaped tests, adversarial review, and recovery or rollback evidence.

### T4 Critical

Use when plausible failure can cause severe security, data, financial, regulatory, availability, life-safety, or irreversible harm. Add explicit authority for the high-risk action, failure-first analysis, containment, recovery, residual-risk decision, strongest available independent review, release verification, and re-audit. Missing authority blocks only the dependent action; safe investigation may continue.

## Required depth dimensions

For the selected tier, make an explicit decision about:

- minimum analysis and Context Pack depth;
- product and technical documentation;
- test scope and public-boundary evidence;
- self-review and independent/adversarial review;
- applicable gates and revalidation triggers;
- ExecPlan and work decomposition;
- human authority;
- persistence of state, backlog, history, and verification.

Use the contract baseline as a floor. Add controls when risk or project instructions require them. Never lower a project-mandated control merely because the framework selected a smaller tier.

The canonical runtime classification rules make that floor executable. HIGH risk or SYSTEM blast radius requires at least T3; CRITICAL risk or CROSS_SYSTEM blast radius requires T4. Lower levels also have proportional floors. These mappings choose engineering depth; they do not replace the independent risk controls, authority, or residual-risk decision.

## Non-aggregable escalators

Escalate controls immediately for a destructive or irreversible action, production mutation, credential handling, sensitive security decision, uncertain deletion, material financial commitment, regulatory decision, or residual high/critical risk. A five-line migration can require T4 controls; line count is not safety.

Unknowns also escalate depth when they affect architecture, contracts, authorization, data integrity, or the ability to verify. Reduce the tier only after direct evidence removes the escalation and record why obligations are no longer needed.

## Classification record

Record the selected tier, evidence, confidence, dominant factors, required artifacts, applicable gates, review level, persistence decision, and triggers for reclassification. Reassess when scope, change surface, requirements, architecture, data, environment, incident status, or risk changes.
