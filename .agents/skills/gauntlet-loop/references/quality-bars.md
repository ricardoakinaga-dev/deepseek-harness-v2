# Designing the Quality Bar

## Contents

1. [Select evidence, not adjectives](#select-evidence-not-adjectives)
2. [Criterion schema](#criterion-schema)
3. [Cross-cutting gates](#cross-cutting-gates)
4. [Backend and API](#backend-and-api)
5. [Frontend and UX](#frontend-and-ux)
6. [Full-stack and integrations](#full-stack-and-integrations)
7. [Data and migrations](#data-and-migrations)
8. [Performance](#performance)
9. [Security](#security)
10. [Reliability and operations](#reliability-and-operations)
11. [Architecture and refactoring](#architecture-and-refactoring)
12. [Task-shaped starting bars](#task-shaped-starting-bars)
13. [Measurement validity](#measurement-validity)

Choose only criteria that discriminate success for the actual Goal. Do not turn these menus into a universal checklist.

## Select evidence, not adjectives

Prefer bar sources in this order:

1. Explicit user acceptance criteria and repository requirements.
2. Executable contracts, tests, schemas, accessibility rules, SLOs, or compatibility matrices already authoritative for the project.
3. User-supplied reference artifacts or known-correct behavior.
4. Representative production-like baselines that can be reproduced safely.
5. Current official standards, primary documentation, or reference implementations.
6. A locally defined measurable rubric with a one-sentence rationale when no stronger reference exists.

Search externally only when a current benchmark, specification, or comparison materially improves the bar and browsing is available. Prefer primary sources. Do not copy a reference's protected expression, branding, or implementation; compare outcome properties.

## Criterion schema

Define each criterion with:

| Field | Requirement |
| --- | --- |
| ID | Stable short identifier such as `API-1` or `UX-3` |
| Dimension | Correctness, reliability, security, UX, performance, maintainability, or another relevant concern |
| Target | Binary gate, numeric threshold, contract, or anchored qualitative reference |
| Evidence method | Exact test, request, render, inspection procedure, scan, or benchmark |
| Required | `yes` for a release-blocking gate; otherwise `no` |
| Priority | `critical`, `high`, `medium`, or `low`, based on user impact and risk rather than ease |
| Baseline | Pre-change result when measurable |
| Validity notes | Environment, workload, sample size, reproducibility, and known blind spots |

Write the target so a Critic can reject the artifact without negotiating with the Builder.

## Cross-cutting gates

Consider these for most software changes:

- The requested behavior works through its public entry point.
- A failing reproduction becomes a passing regression test when the task is a bug.
- Existing relevant tests, build, lint, and type checks do not regress.
- Errors are visible and actionable rather than swallowed.
- Documentation or contracts change when externally observable behavior changes.
- The change preserves unrelated behavior and existing repository conventions.

## Backend and API

Select from:

- response status, schema, headers, ordering, pagination, and backward compatibility;
- validation at trust boundaries and stable error semantics;
- authorization per actor/resource/action, not authentication alone;
- transaction integrity and invariants under partial failure;
- concurrency, duplicate delivery, idempotency, locking, and retry behavior;
- timeout, cancellation, circuit-breaking, and dependency failure recovery;
- representative latency distribution and throughput under realistic payloads;
- structured logs, correlation, metrics, and useful failure diagnostics.

Prefer requests against a running service or integration harness over direct calls that bypass middleware and persistence.

## Frontend and UX

Select from:

- screenshots or recordings at named viewport and state combinations;
- direct comparison with a supplied design, design system, or relevant category reference;
- real pointer, keyboard, touch, focus, form, loading, empty, error, and recovery interactions;
- responsive behavior at narrow, intermediate, and wide widths;
- semantic structure, accessible name, focus order, contrast, reduced motion, and screen-reader-relevant state;
- absence of actionable browser console and network errors;
- stable layout, readable hierarchy, consistent spacing, typography, color, and component states;
- performance under representative device, network, data volume, and cache conditions.

Inspect rendered pixels and interactions when browser tools exist. Source review alone cannot establish visual or responsive quality. Use blind A/B or unlabeled side-by-side review when a reference is available.

## Full-stack and integrations

Select vertical flows that cross the real boundaries:

- browser or client action reaches the API, persists correctly, and renders after reload;
- authentication and authorization hold at both UI and server boundaries;
- validation and error semantics remain coherent end to end;
- retries, duplicate events, webhook signatures, rate limits, and partial outages behave safely;
- time zones, locale, serialization, ordering, and eventual consistency are represented;
- loading, optimistic state, rollback, reconnect, and stale data behavior match the contract;
- integration tests use faithful substitutes or isolated real services for the boundary being judged.

Do not let passing frontend mocks substitute for the integrated criterion.

## Data and migrations

Select from:

- schema constraints encode required invariants;
- migrations apply from a representative prior version and produce the expected schema/data;
- rollback or roll-forward recovery is defined and safely tested when required;
- mixed-version compatibility holds during a rolling transition when relevant;
- transactions preserve invariants under concurrency and failure;
- seed, fixture, backup, restore, retention, and deletion behavior use isolated data;
- queries use representative data shape and volume, including skew and empty cases.

Never run destructive migration or recovery tests against real data.

## Performance

Define workload, environment, sample size, and threshold together. Select metrics that expose user impact:

- latency p50/p95/p99 and maximum relevant stall;
- throughput at a stated concurrency and error rate;
- CPU, memory, allocation, I/O, query count, bundle size, or frame time;
- cold start and warm steady-state behavior;
- cache-hit and cache-miss behavior;
- performance while the real interaction, data volume, animation, AI, or background work is active.

Run enough repetitions to expose variance. Compare equivalent before/after environments. Do not replace tail behavior with an attractive median.

## Security

Start with the Goal's trust boundaries and abuse cases. Select from:

- actor/resource/action authorization matrix;
- input validation, output encoding, file/path handling, and injection defenses;
- session, token, CSRF, CORS, cookie, redirect, and logout behavior;
- secret handling and absence of sensitive data in code, logs, errors, and client bundles;
- dependency and configuration checks using project-supported tools;
- rate limiting, replay protection, idempotency, and auditability;
- encryption and key handling requirements already authoritative for the project.

Use defensive, isolated checks. Do not claim broad security from a single scanner or from the absence of a known exploit.

## Reliability and operations

Select from:

- startup, shutdown, health, readiness, and graceful degradation behavior;
- timeout, retry, backoff, jitter, deduplication, and poison-message handling;
- restart and dependency-reconnection behavior;
- observability sufficient to locate and explain the tested failure;
- configuration validation and safe defaults;
- resource cleanup, leak checks, and bounded queues/caches;
- backup/restore, disaster recovery, and runbook checks when they are truly in scope.

Inject failures only in isolated environments and restore the environment after verification.

## Architecture and refactoring

Anchor structural goals to observable outcomes:

- public behavior and performance remain equivalent unless intentionally changed;
- dependency direction and ownership boundaries become testable and explicit;
- duplicated rules reduce without creating a new god abstraction;
- coupling metrics, import constraints, cycle checks, or change surface improve;
- the new seam supports a concrete test, extension, or failure isolation case;
- build time, test time, complexity, or cognitive load changes are measured where feasible.

Avoid using aesthetic preferences alone as release gates.

## Task-shaped starting bars

### Backend bug

- Reproduce the reported failure before editing.
- Encode the reproduction at the public boundary.
- Pass repeated or concurrent runs when timing is part of the bug.
- Run the affected regression suite and inspect data invariants.

### New feature

- Derive acceptance flows from the user outcome.
- Cover the happy path, important invalid input, authorization, failure recovery, and compatibility surface.
- Verify the real artifact, persistence, and observable errors.

### Existing project quality review

- Establish a runnable baseline first.
- Rank correctness, security, data-loss, and release blockers above cleanup.
- Select a bounded first wave and reassess the project after integrated verification.

### Visual improvement

- Freeze reference, content, state, viewport, theme, and browser conditions.
- Capture before/after artifacts across relevant widths and interactive states.
- Include keyboard, accessibility, console, and loading/error checks alongside aesthetics.

## Measurement validity

Challenge every proposed gate:

- Would a known-bad implementation fail it?
- Does it exercise the public path and real boundary at issue?
- Is the setup deterministic enough to compare rounds?
- Is the workload representative rather than merely convenient?
- Can mocks conceal the behavior being judged?
- Are environmental differences larger than the claimed gain?
- Does the metric omit tails, errors, recovery, or secondary regressions?
- Is the reference current and authoritative enough for the claim?

Repair the harness before optimizing against a broken bar. Record the correction as a bar revision; do not quietly swap measurements mid-run.
