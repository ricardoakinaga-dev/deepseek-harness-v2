# PRD Engine

## Load when

Load when the problem and desired outcome are sufficiently established but product behavior, users, scope, rules, permissions, acceptance, or quality expectations still need definition.

## Purpose

Define WHAT the product or change must accomplish without prematurely selecting HOW it will be implemented.

## Questions answered

- Which users, outcomes, workflows, rules, and behaviors are in scope?
- What must happen on success, error, edge, state, and permission paths?
- Which functional and non-functional requirements are testable?
- What evidence makes the product defined enough for technical design?

## Do not load when

Do not load for an objective local T0/T1 change, a purely technical implementation of an already approved requirement, or a problem that still needs Discovery. Do not place architecture, modules, schemas, or implementation steps in the PRD.

## Entry and ownership

Enter with DISCOVERY_READY or equivalent current evidence for the exact scope. Carry its conditions, constraints, users, outcome, risks, and unknowns forward. Reopen [Discovery](04-discovery-engine.md) if product definition exposes a materially different problem.

Use ../assets/templates/prd.md when persistence is proportional. Stable requirement relationships belong to [Traceability](21-traceability.md); do not require IDs for trivial work.

## Define the product

Cover only applicable sections, but never omit a material risk merely for brevity:

- product vision and problem linkage;
- actors, personas when evidence-backed, and affected users;
- goals, measurable outcomes, and explicit non-goals;
- in-scope, out-of-scope, priorities, phases, and change control;
- use cases and end-to-end workflows;
- business rules and domain invariants visible to the product;
- functional requirements;
- non-functional requirements;
- states, transitions, and lifecycle behavior visible to actors;
- authentication assumptions and resource-level permissions;
- validation, error semantics, recovery paths, and user-visible side effects;
- boundary, abuse, accessibility, and other edge cases;
- success, adoption, quality, operational, and guardrail metrics;
- analytics events or measurement requirements when decisions depend on them;
- acceptance criteria;
- constraints, dependencies, risks, assumptions, and open questions.

State why a section is inapplicable when its absence would otherwise be ambiguous.

## Use cases and workflows

For each material use case, identify actor, goal, trigger, preconditions, main flow, alternate/error paths, authorization, state and side effects, observable result, and related rules. Model domain interaction rather than speculative screen clicks.

Ensure that every material goal has a path, high-risk errors leave a defined state, and postconditions can become acceptance evidence. Include denial and recovery behavior where permission or partial failure matters.

## Rules and requirements

A business rule must be deterministic: condition, required or forbidden outcome, scope, exceptions, authority, examples when useful, and verification intent. Do not hide a rule only in prose, UI, or implementation.

A functional requirement states one observable capability with origin, priority, conditions, errors or side effects, dependencies, and acceptance. A non-functional requirement names context/workload, measurable behavior or threshold, environment, verification method, priority, consequence of failure, and source. If no baseline exists, mark it unknown and define measurement; do not invent an SLO.

Security and privacy requirements identify actor/threat, asset or data, expected control, and evidence. “Secure,” “fast,” “scalable,” and “intuitive” are not requirements without an observable criterion.

## Acceptance and metrics

Freeze acceptance before implementation when possible. Prefer precondition/action/result language at a public boundary and include material failure behavior, authorization, persisted effects, and contracts. Acceptance must be specific enough that an agent can determine PASS or FAIL without guessing product intent.

For each material metric, define meaning or formula, source, baseline, target or decision threshold, segment, window, owner, guardrails, and the decision it drives. Distinguish shipping output from user/business outcome and avoid vanity metrics.

## Scope and change control

Make non-goals and exclusions visible. Do not call every item mandatory. When scope changes after approval, record the request, reason, impact on outcomes/rules/requirements/risk, authority state, and affected version. Reopen PRODUCT_DEFINED when the change can alter technical drivers or acceptance.

## Product critique

Before the gate, attack:

- solution language disguised as a requirement;
- goals without non-goals;
- happy paths without errors or denial;
- actors without resource-level permissions;
- nondeterministic rules and adjective-only quality requirements;
- requirements without origin or acceptance;
- states with impossible or undefined transitions;
- metrics without measurement or actionable decision;
- contradictory requirements and unconfirmed dependencies.

## Exit and gate

PRODUCT_DEFINED requires traceable problem/outcome, explicit scope, sufficient workflows and use cases, deterministic central rules, testable functional and applicable non-functional requirements, permissions/errors/states proportionate to risk, measurable acceptance, classified dependencies/unknowns, and no blocking contradiction.

A condition cannot defer a central rule, critical permission, architecture-driving quality attribute, or requirement whose absence would make technical design speculative. The next action should enter [SPEC](06-spec-engine.md) with only the needed product context.
