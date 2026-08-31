# Lifecycle and Gates

## Load when

Load when selecting or changing lifecycle stage, deciding whether work is ready to implement, evaluating a semantic gate, granting a condition, recording an override, or reopening work after material change.

## Purpose

Define the only normative lifecycle and gate behavior. [contracts.json](contracts.json) owns exact stage, activity, gate, status, and required-field vocabulary.

## Questions answered

- Which stage owns the current outcome?
- How do PLAN and VERIFY interact with BUILD?
- What evidence permits transition?
- When are conditions or overrides legitimate?

## Do not load when

Do not load to perform an already-ready T0/T1 task with no stage transition. Do not use gates as a product, design, testing, or risk checklist; load the owning engine.

## Lifecycle

Operate toward this outcome flow:

    INTENT → DETECT AND CLASSIFY → DISCOVERY? → PRD? → SPEC?
           → PLAN → BUILD ↔ VERIFY → DELIVERY / OPERATE
           → AUDIT → EVOLUTION ↺

The exact lifecycle stages and activities are in [contracts.json](contracts.json). PLAN and VERIFY are explicit, persistible activities rather than primary lifecycle stages:

- planning may begin in SPEC, span BUILD, and be revised after evidence;
- verification occurs at task, milestone, gate, and release boundaries;
- a focused test does not move the project out of BUILD;
- delivery is an external/release operation, and operation describes the running system rather than a documentation stage.

Keep one primary stage for the current outcome. Secondary activities may occur without falsifying the stage.

## Stage contracts

| Stage purpose | Entry evidence | Exit evidence |
| --- | --- | --- |
| IDEA | human intent or detected opportunity | framed next path: Discovery or a justified proportional mode |
| DISCOVERY | unresolved problem, users, value, constraints, or important unknowns | [Discovery](04-discovery-engine.md) satisfies DISCOVERY_READY |
| PRD | problem sufficiently established; product behavior remains undefined | [PRD](05-prd-engine.md) satisfies PRODUCT_DEFINED |
| SPEC | product behavior is defined; technical contracts remain unresolved | [SPEC](06-spec-engine.md) satisfies TECHNICALLY_SPECIFIED |
| BUILD | IMPLEMENTATION_READY or a valid proportional route/override | scoped work reaches VERIFIED; release additionally needs RELEASE_READY |
| AUDIT | observable system and expected baseline | [Audit and Evolution](13-audit-evolution.md) resolves AUDIT_RESOLVED or routes gaps |
| EVOLUTION | feedback, operation, learning, or gaps require prioritization | work is routed to the earliest stage whose truth must change |

EVOLUTION owns intake, prioritization, and rerouting of feedback; it does not remain the primary stage after a bounded remediation route has begun. An active incident route that inspects or compares expected-versus-actual behavior is AUDIT, while one already containing, applying a reversible code fix, and running regression is BUILD. `OPERATE` may remain the activity without turning either route into EVOLUTION.

Optional stages are skipped only because sufficient current evidence already exists or the selected tier/mode does not need them. Record that reason; do not call an undocumented assumption a skip.

## Semantic gates

Use the exact gate identifiers and contract fields in [contracts.json](contracts.json):

- **DISCOVERY_READY:** the problem, affected users, desired outcome, constraints, evidence, and decisive unknowns support product definition.
- **PRODUCT_DEFINED:** WHAT, scope, rules, flows, permissions, errors, acceptance, and applicable quality attributes are sufficient for technical design.
- **TECHNICALLY_SPECIFIED:** HOW, contracts, data, failure behavior, security/operations, migration/compatibility, and test architecture are sufficient for planning.
- **IMPLEMENTATION_READY:** scope, applicable approvals, dependencies, acceptance, plan/task boundaries, risks, and verification approach are executable.
- **VERIFIED:** every required criterion has fresh evidence and no blocking gap or unacceptable residual risk remains.
- **RELEASE_READY:** the integrated artifact, configuration, migration, deployment, observability, rollback/recovery, and release authority are sufficient for the actual environment.
- **AUDIT_RESOLVED:** expected-versus-actual gaps are closed, accepted by proper authority, or routed with explicit state and next action.

For every gate, instantiate the nested criterion, condition, authority, history, and enum bindings in `contracts.json`. Bind the human-readable `scope` to one stable backlog/task `scope_ref`; a T3/T4 stage-entry or current verification gate must match the active task, and typed verification records must carry the same task binding. Every saved record names at least one concrete `revalidation_triggers` entry; an empty list cannot govern freshness. The `gate_required_criteria` manifest is mandatory semantic coverage: every canonical ID for the selected gate must appear exactly once with `required=true`, and an invented convenience criterion cannot replace a release, verification, authority, recovery, or migration family. Give each decision a unique record ID, zoned timestamp, and `supersedes` pointer when reopening a prior record. Rewording `scope` does not create a new identity: records with the same gate ID and `scope_ref` remain one append-only supersession chain. A PASS or PASS_WITH_CONDITIONS requires every required criterion to be PASS, non-empty explicit limitations for each criterion, and `gaps=[]`; bounded non-blocking follow-up belongs in typed conditions. Plain PASS forbids open conditions; PASS_WITH_CONDITIONS requires at least one typed, non-blocking open condition. Unknown residual risk cannot support a passing gate. An OPEN condition needs a zoned future `due_at`; when the current state reaches it unresolved, the gate is no longer current. An open UNKNOWN/HIGH/CRITICAL-risk condition or one with DENIED, EXPIRED, or UNKNOWN authority cannot be declared non-blocking. `SATISFIED` requires resolved `evidence_refs` and no pending authority; `EXPIRED` or `CANCELLED` cannot disappear inside a passing record and must be reopened or routed explicitly. A condition cannot claim `authority_state=CONFIRMED` unless it binds to the gate's required, confirmed authority record with a concrete actor and evidence. Every authority record must match the governed gate or override scope exactly; an approval for another target is inapplicable. The entire authority ledger is validated even when a record is not yet cited. `CONFIRMED` additionally requires an exact `.agent/authority.jsonl#AUTH-ID` record whose timestamp, actor, decision, scope, and `scope_ref` bind to the governed decision and whose `subject_type`/`subject_id` bind it to that exact gate record or override. The cited record must be the latest applicable decision for that subject and remain unexpired through current use; a later DENIED, EXPIRED, or replacement record invalidates the older confirmation. An arbitrary existing document is not approval evidence. Required authority, and every passing gate with residual HIGH/CRITICAL risk, must be CONFIRMED with a real actor and evidence. An ACTIVE override scope and `scope_ref` must match its gate, its type must be the current primary mode or an active overlay, and its zoned `expires_at` must remain after current state time. A required FAIL, BLOCKED, NOT_APPLICABLE, or NOT_EVALUATED cannot be averaged away, and missing evidence is not PASS.

For VERIFIED and RELEASE_READY, every PASS criterion must cite an exact typed verification-ledger record that is CURRENT, PASS, EXECUTED, scope-matched, observed before the gate, and not invalidated by a later applicable event. A normative file or gate-level evidence alone cannot prove criterion execution.

A gate becomes operational only when its exact relative path and `record_id` are bound by one later execution-log event whose task matches `scope_ref`, whose `gate_decision`, event type, result, and full-record fingerprint agree with the record. This binding is required for the gate named by `last_gate_record` and for any gate carrying the latest OPEN condition or ACTIVE override. Any bound `GATE_REOPENED` creates global ledger debt until a later bound superseding decision exists, even after the runtime pointer moves away. Imported legacy history may use one explicit `RECOVERY` event with `prehistory_state=UNKNOWN`; recovery exposes missing provenance and never invents a historical gate event.

Proportionality may mean a lower tier never creates an entry gate. Once a current non-superseded applicable gate exists for the active task, however, that decision governs every tier: the runtime pointer must identify it and cannot hide it behind another gate. A BLOCKED or failing IMPLEMENTATION_READY gate forbids material entry unless an exact valid reduced-entry override applies. Runtime `risk_level` must not understate the governing gate's residual risk for the same active scope.

## Conditions

A conditional pass is valid only when every condition:

- is demonstrably non-blocking for the current transition;
- has precise impact, owner, a human-readable trigger plus zoned future `due_at`, verification method, residual risk, and authority state;
- cannot conceal missing safety, data integrity, central product behavior, irreversible architecture, or required acceptance evidence;
- automatically reopens or blocks the later gate when its trigger is reached unresolved.

Condition IDs are stable within `scope_ref`. Carry an unresolved condition into later gate records or close the same ID with a typed terminal state and evidence; changing `last_gate_record` does not erase it. `EXPIRED` and `CANCELLED` are terminal descriptions, not resolution: the next update for that ID must be evidenced `SATISFIED`. Satisfaction closes the ID permanently; a new obligation uses a new ID. Close a condition with evidence, not by deleting or reopening it. Human approval must name the real authority and remain pending until actually provided.

## Overrides and proportional paths

A T0/T1 change that never required the full gated pipeline is proportional work, not an override. Use an override only when an otherwise applicable gate is deliberately reduced or bypassed for an eligible work mode from [contracts.json](contracts.json).

An override record must satisfy `override_required_fields` and its enum bindings in `contracts.json`, including a zoned future `expires_at`. Override IDs are stable within `scope_ref`; an ACTIVE override remains current across later gate pointers. `EXPIRED` and `REVOKED` create terminal debt, so the next same-ID update must be evidenced `SATISFIED`; satisfaction closes that ID permanently and any later exception needs a new ID, authority decision, and activation. Deleting the override or merely advancing the gate pointer does not close it. Its type must already be represented by the current primary work mode or overlays, and runtime revalidates expiry against `state.updated_at`. Unknown risk level or UNKNOWN/HIGH/CRITICAL residual risk cannot authorize ACTIVE. It reduces ceremony, never responsibility. It cannot authorize destructive production work, fabricate credentials, accept unresolved/high residual risk, or turn a large feature into a hotfix because of schedule pressure.

A reduced T3/T4 stage entry keeps two facts separate. The applicable gate remains `BLOCKED`; every required criterion remains honestly `PASS` or explicitly `NOT_EVALUATED`, and a known `FAIL` never becomes acceptable. A separately bound ACTIVE override may authorize only that stage entry when it is the latest durable status for that ID, names the reduced gate, uses an eligible active mode, has known acceptable risk, nonempty evidence and controls, carries current CONFIRMED authority, remains unexpired, and has one exact post-decision `OVERRIDE` event with `result=PASS`. Override activation is governance evidence: append a terminal record to close it; `CORRECTION` cannot retype it. This alternative does not satisfy VERIFIED, RELEASE_READY, backlog DONE, production authority, or any required criterion.

Hotfix, incident, emergency, experiment, POC, spike, migration, and small-change behavior belongs to [Operational Modes](14-operational-modes.md). Risk and human authority belong to [Risk](15-risk-engine.md).

## Reopen and route

Reopen the affected gate when material evidence changes the problem, scope, rule, quality attribute, architecture, contract, data/migration, threat, dependency, deployment, or acceptance method. Route to the earliest stage whose approved truth is invalid:

- problem or outcome change → Discovery;
- product behavior, scope, or rule change → PRD;
- technical contract or architecture change → SPEC;
- known implementation correction → BUILD;
- uncertain expected-versus-actual behavior → AUDIT.

Record the old decision, new evidence, reopened scope, impact, and next action. Never rewrite the prior gate to imply it was never passed.
