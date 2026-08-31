# SPEC Engine

## Load when

Load when product behavior is defined but technical architecture, contracts, data, failure behavior, security, operations, compatibility, migration, or testing architecture must be decided before implementation.

## Purpose

Define HOW the approved product behavior will be implemented and operated, at the minimum depth required by architecture drivers and risk.

## Questions answered

- Which boundaries, components, contracts, states, and data ownership satisfy the requirements?
- How does the design behave under failure, concurrency, migration, and recovery?
- Which decisions need ADRs, compatibility plans, or human authority?
- Is the design technically specified enough to create an executable plan?

## Do not load when

Do not load for a T0/T1 edit with no material technical decision, for unresolved product behavior, or merely to produce architecture ceremony. Do not use SPEC as the living execution plan or final verification verdict.

## Readiness

Enter with PRODUCT_DEFINED or equivalent current product evidence for the exact scope. Confirm that central workflows, rules, permissions, acceptance, applicable quality attributes, constraints, and architecture-changing unknowns are resolved or explicitly blocking.

In an existing system, inspect current architecture and behavior before proposing target design. Separate CURRENT, TARGET, and PROPOSED statements using the [Kernel evidence model](00-framework-kernel.md). Map the change surface with [Project Detection](02-project-detection.md).

Use ../assets/templates/spec.md when persistence is proportional. Use ../assets/templates/adr.md only for a material, durable technical choice.

## Design from drivers

Identify requirements and risks that actually constrain architecture. Then define applicable technical decisions:

- system boundaries, architecture style, bounded contexts when justified, modules, components, ownership, and dependency direction;
- domain entities, value semantics, invariants, and state machines where lifecycle matters;
- application, API, event, queue, and integration contracts;
- request/response schemas, validation, errors, versioning, idempotency, ordering, retries, and compatibility;
- data model, ownership, sensitivity, retention, indexes/query patterns, transactions, constraints, concurrency, and consistency;
- caching semantics, invalidation, staleness, and failure behavior;
- authentication assumptions and authorization by actor, action, resource, and condition;
- trust boundaries, audit events, secrets, privacy, and contextual security controls;
- logs, metrics, traces, health, alerts, error reporting, and operational ownership;
- infrastructure, deployment topology, configuration, rollout, feature control, rollback or roll-forward, and recovery;
- performance workload, thresholds, capacity assumptions, and measurement method;
- testing architecture, fixtures, environments, public boundaries, and observability needed to prove acceptance.

Do not introduce a bounded context, service, event, queue, cache, abstraction, or layer unless a demonstrated responsibility, driver, failure boundary, ownership need, or variation justifies it. Prefer the simplest design that satisfies the frozen criteria.

## Contracts and state

For every public or cross-boundary contract, define caller/producer, consumer, purpose, input and limits, validation, authorization, output, stable errors, side effects, transaction boundary, compatibility, idempotency, telemetry, and failure behavior. Mark proposed contracts as proposed; never describe an unimplemented endpoint as current.

For important state machines, define initial and terminal states, allowed and forbidden transitions, actor/trigger, guards, side effects, retries, duplicates, timeout/cancellation, audit event, and behavior for out-of-order input. Align API, persisted state, events, and user-visible behavior.

## Failure-first design

For each critical path, ask:

- How can this fail and how will the failure be detected?
- What data can be lost, duplicated, leaked, or made inconsistent?
- What happens after partial write, timeout, retry, crash, or concurrent action?
- How is the affected blast radius contained?
- How does an operator recover and confirm recovery?
- Is rollback safe; if not, what roll-forward and stop point exist?

Convert material answers into design controls, tests, observability, and recovery steps. Load [Security](16-security-engineering.md), [Data Migrations](17-data-migrations.md), and [Risk](15-risk-engine.md) only when their triggers apply.

## ADR policy

Create an ADR for a consequential, durable choice with meaningful alternatives or future cost. Record context and drivers, selected option, alternatives, reason, consequences, authority/status, related requirements, and supersession conditions. Do not create an ADR for a routine implementation detail or mark it accepted without the required authority.

## Planning handoff

SPEC owns technical contracts and constraints, not task progress. Define build dependencies, risky seams, rollout constraints, proof needs, and candidate slice boundaries; then hand detailed milestones and progress to [ExecPlan](07-execplan-engine.md). Apply the canonical [vertical-slice policy](08-build-engine.md#implement-a-coherent-slice) during decomposition. Before `TECHNICALLY_SPECIFIED`, a cross-service or cross-system replacement must already identify at least one coherent vertical migration slice; the downstream ExecPlan then names and schedules the first end-to-end slice with its compatibility/recovery evidence. Deferring every slice decision to planning does not satisfy SPEC, and creating a plan without a bounded slice is not sufficient.

## Technical critique

Before the gate, attack requirement coverage, circular dependencies, unclear ownership, implicit invariants, impossible states, contract errors, unauthorized paths, race/duplicate/retry behavior, partial failure, migration mixed versions, rollback, operational diagnosis, scale assumptions, and untestable boundaries.

## Exit and gate

TECHNICALLY_SPECIFIED requires an evidence-backed current/target design; requirement coverage; coherent boundaries and ownership; sufficient contracts, data, states, integrity and failure behavior; proportional security and observability; deploy/migration/compatibility/recovery decisions; testing architecture; material decisions recorded; and no blocking unknown disguised as design.

The next action is an [ExecPlan](07-execplan-engine.md) or proportionate task that can satisfy IMPLEMENTATION_READY. A technically attractive document without executable acceptance, risk controls, or validation strategy does not pass.
