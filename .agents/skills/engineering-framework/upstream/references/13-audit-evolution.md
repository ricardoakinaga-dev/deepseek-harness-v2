# Audit and Evolution

## Load when

Load when comparing an expected system with its actual implementation or operation, investigating documentation/implementation drift, re-auditing remediation, prioritizing observed gaps, or routing operational learning back into product, technical, or build work.

## Purpose

Provide an evidence-driven Audit Engine and a closed Evolution loop that produces stable gaps, chooses the correct remediation stage, verifies closure, and preserves historical findings.

## Questions answered

- What expectation and actual system are being compared?
- Which methods and evidence justify a finding?
- How is a gap described, prioritized, routed, and closed?
- When does new learning return to Discovery, PRD, SPEC, BUILD, or another audit?
- What proves `AUDIT_RESOLVED`?

## Do not load when

Do not load for ordinary self-review inside implementation unless there is an explicit expected-versus-actual investigation. Do not use Audit to skip root-cause diagnosis or implement the auditor's suggested fix blindly.

## Audit contract

Audit compares:

```text
EXPECTED: approved problem, requirement, acceptance, SPEC, ADR, gate, and operational objective
ACTUAL: connected code, current tests, safe runtime observation, data evidence, configuration, logs, metrics, and operator/user behavior
```

Observed behavior defines present reality; approved artifacts define legitimate expectation. Preserve both when they conflict. [Traceability](21-traceability.md) owns the relationship model and drift kinds.

Use [audit.md](../assets/templates/audit.md) for the report. Exact shared enums and gate fields come from [contracts.json](contracts.json).

## Scope and frozen bar

Before drawing a verdict, identify:

- goal and trigger;
- system, version/revision, environment, and observation window;
- included and excluded boundaries;
- expected artifacts with versions/status;
- users, operators, data, integrations, and failure modes affected;
- methods, safety constraints, limitations, and blind spots;
- required Quality Bar criteria and severity method;
- stop conditions and authority boundaries.

Freeze required criteria before inspecting results. Do not lower an acceptance target because the system fails it. If the requirement or measurement method is invalid, record a separate decision and revalidation trigger.

## Evidence methods

Prefer, in order appropriate to the criterion:

1. safe observation of the real public boundary or operational behavior;
2. deterministic test that would reject a known-bad case;
3. reproducible metric/query or state inspection;
4. static analysis tied to a rule or contract;
5. structured inspection with cited paths/sections;
6. explanation, which can support a hypothesis but does not prove compliance.

Record procedure, environment, scope, result, artifacts, limitations, sample/window, and freshness through the verification ledger. Missing access or an invalid harness yields a limited or blocked conclusion, never an automatic pass.

## Finding and gap model

For each criterion, use a clear local assessment such as `COMPLIANT`, `PARTIALLY_COMPLIANT`, `NON_COMPLIANT`, `NOT_IMPLEMENTED`, or `NOT_APPLICABLE` with justification. These labels describe audit comparison; they do not replace canonical gate or verification statuses.

Every material gap has a stable ID and records:

- expected source, version, and criterion;
- observed behavior and environment;
- impact, affected users/assets, and blast radius;
- risk level and priority as separate decisions;
- evidence, reproducibility, confidence, and limitations;
- probable cause explicitly marked hypothesis until discriminating evidence confirms it;
- containment when immediate exposure exists;
- recommended remediation route;
- owner/status, acceptance for closure, regression surface, residual risk, and re-audit trigger.

Do not renumber a gap during remediation. Do not convert a security, correctness, or required-product failure into “technical debt” merely to close a gate.

## Audit procedure

1. Confirm instruction scope and authorization for every inspected boundary.
2. Freeze scope, baseline, criteria, versions, methods, and safety controls.
3. Build a traceability view from expectation to implementation, test, runtime result, and known gaps.
4. Inspect the connected artifact; code that is unreachable does not prove implementation.
5. Exercise relevant public boundaries and material failures with isolated data/environment.
6. Audit operation where applicable: startup/shutdown, deployment, health, logs, metrics, queues/jobs, dependencies, recovery, and operator experience.
7. Load [Security Engineering](16-security-engineering.md) or [Data Migrations](17-data-migrations.md) only when exposure justifies it.
8. Create and prioritize gaps by safety, correctness, data integrity, unusable flows, observability/recovery, and then maintainability/cosmetic impact.
9. Emit the honest audit verdict, limitations, residual risk, next route, and gate action.

An auditor remains read-only when possible. A builder may supply evidence but does not independently approve material work.

## Remediation routing

Route by what is wrong:

- **Discovery:** the problem, affected population, evidence of value, or desired outcome is wrong or unknown.
- **PRD:** scope, workflow, rule, permission, requirement, acceptance, metric, or product error is wrong or absent.
- **SPEC:** architecture, contract, schema, state, data ownership, security control, migration, failure handling, or operational design must change.
- **BUILD:** the approved design is sufficient and implementation/remediation is defined.
- **AUDIT:** evidence/harness is invalid or closure needs independent reproduction.

Suggested code is never the gap itself. The builder confirms root cause and the smallest coherent remediation before changing the system.

## Evolution loop

Evolution accepts audit gaps, incidents, telemetry, user feedback, support patterns, changed dependencies, operational learning, risk changes, and new opportunities. For each input:

1. preserve source, timestamp/window, evidence status, claim type, and confidence;
2. deduplicate without erasing independent observations;
3. assess impact, urgency, risk, blast radius, and whether containment is needed;
4. decide `REJECT`, `DEFER`, `MONITOR`, `ACCEPT_RISK`, or route to the appropriate lifecycle stage;
5. create or update one backlog item with origin and acceptance summary;
6. re-open affected gates when a premise, requirement, architecture, threat, or evidence method materially changed;
7. after implementation, repeat the original reproduction and credible regression surface;
8. close only with fresh evidence, residual-risk disposition, and updated traceability.

Accepted risk requires the authority and triggers described by [Risk Engine](15-risk-engine.md); an agent never fabricates acceptance.

## Audit resolution

`AUDIT_RESOLVED` may pass only when the gate contract in `contracts.json` is complete, every required audit criterion has current evidence, blocking gaps are closed or correctly routed, required re-tests and re-audits pass, residual risk has the correct authority state, and the next action is explicit.

Preserve earlier reports and failed reproductions. A new audit supersedes their verdict; it does not rewrite history.
