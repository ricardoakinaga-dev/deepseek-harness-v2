# Risk Engine

## Load when

Load when a change has material uncertainty or exposure involving security, privacy, data, finance, availability, operations, integration, regulation, architecture, irreversibility, production, or a broad blast radius; when selecting controls/tier; or when residual risk needs disposition.

## Purpose

Assess risk by concrete scenarios, choose proportional prevention/detection/recovery controls, govern residual risk and human authority, and avoid false mathematical precision.

## Questions answered

- What can fail, harm which asset or outcome, and under what conditions?
- How likely, impactful, detectable, reversible, and broad is the scenario?
- Which controls exist, how are they verified, and what residual risk remains?
- Does risk raise the engineering tier or require a human stop?
- When may risk be monitored, accepted, or closed?

## Do not load when

Do not load a full risk register for a clearly local T0 edit without material escalators. Do not use risk level as a substitute for tier or blast radius; their exact values and obligations remain in [contracts.json](contracts.json) and [Adaptive Engineering](01-adaptive-engineering.md).

## Scenario model

For each material risk, record:

- stable ID, scope, asset or outcome;
- threat, hazard, failure event, and plausible cause;
- affected users, data, service, environment, and time window;
- evidence status, confidence, assumptions, and unknowns;
- probability and impact using coarse evidence-backed judgments;
- detectability: whether failure will be noticed before or after harm and by whom;
- reversibility: cost, time, data loss, and authority needed to undo or recover;
- blast radius using the canonical axis;
- existing controls and their observed effectiveness;
- treatment, owner, verification method, and monitoring trigger;
- residual risk and authority/acceptance state;
- linked requirement, ADR, task, test, alert, incident, or gap.

Risk is scenario-based. Do not average independent catastrophic and trivial scenarios into a reassuring project score.

## Assessment protocol

1. Identify the protected outcome or asset.
2. Ask how the change or existing system can fail, including partial failure and misuse.
3. Inspect existing controls and actual evidence; a planned control does not reduce current exposure.
4. Judge probability, impact, detectability, reversibility, and blast radius separately.
5. Record uncertainty. Low confidence with potentially severe impact is treated conservatively until discriminating evidence exists.
6. Assign the canonical coarse risk level without decimal precision.
7. Apply non-aggregable escalators and tier obligations.
8. Select controls in order: avoid/eliminate, prevent, constrain blast radius, detect, respond, recover.
9. Define a verification method that could demonstrate the control works and fails safely.
10. Reassess residual risk only after implemented controls have current evidence.

## Level interpretation

Use exact level values from `contracts.json`:

- the lowest level is local, reversible, readily detected, and has limited impact;
- the next level has material but bounded impact and needs an owned mitigation/test;
- the high level demands explicit treatment, rollback or containment, strong evidence, independent review where available, and correct authority before acceptance;
- the critical level blocks unsafe release/action, prioritizes containment/recovery, and requires human decision for residual acceptance.

These descriptions guide judgment; they are not a formula or a substitute for scenario evidence.

## Escalators and human stop

The authoritative stop triggers are in `human_stop_triggers` in `contracts.json`. Also elevate controls when a plausible scenario includes irreversible loss, privilege bypass, cross-tenant access, large sensitive-data exposure, life or physical safety, material fraud/financial impact, severe unavailability, or a confirmed critical regulatory obligation.

When a stop trigger applies:

1. state the decision required and the exact blocked action;
2. provide options, evidence/confidence, impact of acting/not acting, reversibility, controls, and recommended path;
3. block only dependent unsafe work;
4. continue useful read-only or reversible preparation;
5. record authority as pending until a real decision occurs.

Never infer acceptance from silence or invent `approved_by`.

## Controls and treatment

For each control, define objective, enforcement point, mechanism, failure mode, evidence/test, owner, monitoring, and recovery. Choose one or more treatments:

- avoid the exposure;
- reduce probability or impact;
- share/transfer only through a confirmed owner or agreement, without pretending responsibility disappears;
- monitor with a named signal, threshold, owner, and response;
- accept only with authorized residual-risk decision, scope, conditions, and revisit trigger.

Security controls route to [Security Engineering](16-security-engineering.md); schema/data rollout controls route to [Data Migrations](17-data-migrations.md); test selection routes to [Testing Strategy](10-testing-strategy.md).

## Failure-first design

For T3/T4 and any severe scenario, answer before implementation:

```text
How can this fail or be abused?
How will failure be detected and correlated?
What data or state can be lost, duplicated, exposed, or made inconsistent?
What happens on timeout, retry, cancellation, crash, or mixed version?
How is blast radius limited?
How do we contain, restore, roll back, or roll forward?
What evidence proves recovery?
Which action requires human authority?
```

Turn relevant answers into SPEC decisions, acceptance criteria, tests, observability, runbooks, and recovery steps rather than leaving them in a standalone risk narrative.

## Monitoring and closure

Reassess when scope, requirement, architecture, schema, dependency, threat, environment, volume, incident evidence, or a control changes. A risk remains open while its trigger exists and residual exposure is unverified. Closing a task does not automatically close linked risk.

At handoff, list new, changed, materialized, accepted, and residual risks with evidence and next triggers. Use [Traceability](21-traceability.md) to keep relationships proportional and inspectable.
