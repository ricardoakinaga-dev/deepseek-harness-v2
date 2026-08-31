# Session Recovery and Drift Reconciliation

## Load when

Load after a request such as “continue”, “retome”, “prossiga”, or “próxima task”; after compaction, crash, interruption, agent handoff, or long pause; or whenever state, plans, backlog, logs, documents, tests, code, and runtime may disagree.

## Purpose

Reconstruct the smallest trustworthy context from repository evidence, detect drift, reconcile contradictions without erasing history, and resume only an action that is still safe and authorized.

## Questions answered

- What is the deterministic recovery order?
- Which source describes reality, expectation, chronology, intent, and the current pointer?
- How are missing, corrupt, stale, or conflicting records handled?
- How does recovery avoid repeating an unsafe external effect?
- What summary and evidence must be left for the next action?

## Do not load when

Do not load merely because a new unrelated task begins. Do not use this reference to define state fields or status transitions; use [Runtime State](11-runtime-state.md) and [contracts.json](contracts.json).

## Recovery triggers

Treat conversational memory as a hint, never as the primary recovery authority. Recovery is required when:

- continuation language is present;
- the active work may have outlived the conversation;
- an agent or writer changed;
- a command, migration, deployment, message, payment, or other side effect may have stopped midway;
- the working tree contains unaccounted changes;
- an active pointer does not resolve;
- the gate or verification freshness is uncertain.

## Deterministic read order

1. Locate the repository root and inspect the instruction chain applicable to the current working directory and intended target paths using [Codex Instruction Model](18-codex-instruction-model.md).
2. Read `.agent/state.json` when present.
3. Read the complete active ExecPlan referenced by state.
4. Resolve the active task and its artifact.
5. Read `.agent/backlog.json`.
6. Read the relevant tail of `.agent/verification.jsonl`, `.agent/authority.jsonl` when a decision claims CONFIRMED authority, and `.agent/execution-log.jsonl`, beginning at the latest recovery, start, gate, or event referenced by state.
7. Read the applicable gate report, SPEC/ADR, PRD, and Discovery sections—not whole folders by default.
8. Inspect the actual working tree, target code, tests, configuration, schemas, migrations, and runtime evidence needed to judge the active action.
9. Load only the recovered stage/activity pack through [Context Engineering](19-context-engineering.md).
10. Reconcile the evidence into exactly one concrete, executable, still-authorized next action. Recovery is not complete while this remains only a gate name, vague intent, or unresolved pointer.

If an earlier step is absent, continue with the next available evidence and record the absence. Do not invent historical events.

Reading the active ExecPlan at step 3 does not require loading its authoring engine. Load [ExecPlan Engine](07-execplan-engine.md) only when recovery proves the plan is missing, invalid, materially stale, or needs repair/replanning; ordinary read-and-resume recovery remains owned here and by [Runtime State](11-runtime-state.md).

## Source roles and precedence

Different sources answer different questions:

| Question | Primary evidence |
| --- | --- |
| What happens now? | Safely observed runtime, then executable code and current tests |
| What should happen? | Current approved requirement, SPEC, ADR, gate, and authority decision |
| What happened in sequence? | Append-only execution and verification ledgers |
| What was intended next? | Backlog and living ExecPlan |
| Where did the last writer point? | Runtime state |

Observed behavior is reality, not automatic correctness. When reality violates an approved expectation, preserve both and create drift or an audit gap. If documents conflict about product behavior, authorization, data, or operations, preserve both claims and inspect the actual code and runtime before requesting the smallest still-unresolved authority decision. A stale state pointer never overrules current files or fresh verification.

## Recovery protocol

1. Confirm project identity, root, applicable instructions, goal, and authorization boundary.
2. Parse control files and validate required fields, enums, transitions, paths, revisions, and JSONL integrity.
3. Resolve active plan/task and compare their status with backlog, log, state, and verification.
4. Reconstruct the last confirmed action from artifacts and fresh evidence, not timestamp alone. If interruption occurred after an artifact changed but before backlog/state synchronization, inspect that changed artifact and run its pending verification before appending completion evidence or advancing state. Keep completion unverified until that procedure runs.
5. Inspect Git status when Git exists; preserve unexpected changes as potential user or peer work. If Git is absent, record `NO_GIT` and use file/runtime evidence.
6. Determine whether an external or irreversible action may be incomplete. Check idempotency, locks, jobs, migrations, remote state, and recovery instructions before retrying.
7. Classify every mismatch and its impact.
8. Choose the authoritative source for each question using the source-role table.
9. Decide `RESUME`, `REPLAN`, `ROLLBACK_PROPOSED`, or `BLOCK`. A rollback remains proposed until authorized when it is destructive or externally material.
10. Reconcile task/backlog/ledgers/state using the transaction in [Runtime State](11-runtime-state.md). Append a `RECOVERY` event; do not rewrite prior history.
11. Refresh risk, instruction scope, verification freshness, selected reference pack, and next gate.
12. Identify one executable next action supported by the reconciled evidence.
13. Continue that safe action when it is within the request. Do not stop merely to narrate recovery if productive work is authorized.

## Drift taxonomy

[Traceability](21-traceability.md#drift-semantics) owns the exact drift kinds and meanings across the engineering chain. Recovery applies those meanings to continuation and records the affected sources, observed mismatch, chosen source role, unresolved uncertainty, gate/risk impact, and next action. Do not introduce recovery-only synonyms for the same contradiction.

## Missing and corrupt cases

### State missing

Inspect plan, backlog, ledgers, gates, code, and runtime. Create state only when the tier or continuity need justifies it. Mark reconstruction confidence and never claim unknown history.

### ExecPlan missing

If tier/continuity rules require one, stop material implementation and construct the smallest self-contained plan from confirmed artifacts. Do not fabricate past progress. T0 and ordinary T1 work do not need a ceremonial plan.

### Backlog missing

Recover the active item and near-term approved candidates only. Do not regenerate an entire roadmap from guesses.

### Ledger missing or truncated

Start with a `RECOVERY` event stating that earlier history is `UNKNOWN`. Preserve malformed content for diagnosis; do not silently discard valid preceding JSONL records.

### Active task missing

Resolve its ID from plan, backlog, and ledgers. If the contract cannot be recovered, refine or recreate the task before implementation rather than guessing WHAT/HOW/DONE.

### Corrupt JSON or merge conflict

Preserve both branches or the original malformed content, diagnose the smallest repair, and record it. If ambiguity changes product meaning, risk, or external action, block and request the specific decision.

### No control plane

Run project detection and inspect actual work. For T0/T1, continue proportionally without creating governance. For qualifying T2 or T3/T4, initialize the controller with prehistory explicitly `UNKNOWN`.

## External-effect safety

Before retrying, determine whether the previous action was read-only, local reversible, idempotent, or externally material. Never resend a payment, message, event, migration, deployment, deletion, credential rotation, or production mutation solely because the log lacks success. Inspect the authoritative external state within existing authorization; otherwise block with one concrete question.

For incidents and migrations, also load [Operational Modes](14-operational-modes.md), [Risk Engine](15-risk-engine.md), and [Data Migrations](17-data-migrations.md) as applicable.

## Recovery output

Leave a compact recovery summary:

```text
Project and goal
Recovered profile/mode/stage/activity/tier
Instruction scope inspected
Active ExecPlan and task
Last confirmed action and evidence
Observed drift and resolution
Gate and verification freshness
Repository/workspace state
External-effect safety
Blockers, approvals, and residual risk
Loaded references
Next action
Confidence and remaining unknowns
```

The summary points to detailed evidence. It does not duplicate the plan or ledgers.
