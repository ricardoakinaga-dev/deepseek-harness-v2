# Runtime State and Control Plane

## Load when

Load this reference when work needs durable continuity, an existing `.agent/` control plane must be updated, or a task changes backlog, verification, log, or current-state records. The tier obligations in [the canonical contract](contracts.json) decide when persistence is required.

## Purpose

Define ownership and transaction rules for the current state, authoritative backlog, append-only history, verification evidence, and living ExecPlan without turning any one file into a second source of truth.

## Questions answered

- Which artifact owns each kind of state?
- When should a project initialize persistent control files?
- In what order are related records changed?
- What must be true before a work item becomes `DONE`?
- How are concurrent writers and partial writes handled?

## Do not load when

Do not load for an isolated T0 change in a project with no existing controller. Do not use this reference for recovery ordering; use [Session Recovery](12-session-recovery.md). Do not copy enum lists from prose; `contracts.json` is authoritative.

## Canonical contracts

[contracts.json](contracts.json) owns exact enums, supported state/backlog schema versions, allowed work-status transitions, required runtime fields, required backlog-item fields, verification/authority-record fields, tier obligations, gates, and event types. Safe bootstrap files are [runtime-state.json](../assets/templates/runtime-state.json) and [backlog.json](../assets/templates/backlog.json). The non-empty [execution-event.json](../assets/templates/execution-event.json), [verification-record.json](../assets/templates/verification-record.json), and [authority-record.json](../assets/templates/authority-record.json) are templates for one record, not ledgers to copy verbatim.

This reference owns persistence semantics. [ExecPlan Engine](07-execplan-engine.md) owns living-plan content, [Verification and Quality](09-verification-quality.md) owns verdict rules, and [Session Recovery](12-session-recovery.md) owns reconciliation.

## Control-plane ownership

| Artifact | Owns | Must not own |
| --- | --- | --- |
| `.agent/state.json` | Compact current pointer, current classification, active plan/task, next gate/action, blockers, revision, and last event | Chronology, full plan, test transcript, or duplicated requirements |
| `.agent/backlog.json` | Work-item intent, priority, dependency, owner, status, acceptance summary, and evidence links | Detailed implementation narrative or event history |
| `.agent/execution-log.jsonl` | Append-only chronology of material actions, decisions, failures, gates, and transitions | Current truth by itself or large raw outputs |
| `.agent/verification.jsonl` | Fresh procedures, environment, result, artifacts, limitations, and freshness | Predicted tests or an unearned final verdict |
| `.agent/authority.jsonl` | Append-ordered, typed, timestamped decisions bound to one exact gate/override subject and cited by CONFIRMED authority | Inferred, fabricated, expired, superseded, reusable, or cross-scope approval |
| `.agent/plans/<name>.md` | Purpose, milestones, progress, discoveries, decisions, recovery, and outcomes | Canonical status enums or a duplicate backlog |
| Task or product artifact | The detailed contract and result of that unit of work | Global current pointer or unrelated history |
| Code/runtime | Observable reality | Product legitimacy when it conflicts with an approved expectation |

One authoritative backlog is allowed. Derived summaries may link to it but must not maintain independent mutable statuses.

## When to initialize

Use the tier obligations from `contracts.json`:

- T0 does not create persistent state merely because this skill is active.
- T1 normally uses a short task contract and existing control files if already present.
- T2 persists when work crosses boundaries, spans sessions, or has recovery risk.
- T3 and T4 require the control plane and a living ExecPlan.

Also initialize or repair the controller when the user explicitly requests structured continuity. If control files already exist, never overwrite them as initialization; run recovery first.

## Runtime state invariants

Every required field comes from `runtime_state_required_fields` in `contracts.json`. Apply these semantics:

- `project` and `goal` identify the active outcome, not the repository in general.
- Classification fields describe independent axes and must not encode one another.
- `active_execplan` and `active_task` are paths or stable IDs, or `null` when no unit is active.
- `verification_state` summarizes the latest applicable evidence; the verification ledger remains authoritative for detail.
- `repository_state` is a compact, current observation such as revision, dirty-tree status, or `NO_GIT`; it is not a Git requirement.
- `instruction_scope_refs` identifies guidance actually inspected for the active targets. It does not redefine native instruction precedence.
- `last_gate_record` is a relative path to the latest applicable append-only gate record, or `null` before a gate is due. Whenever both pointers are non-null, its stable `scope_ref` equals `active_task`, even outside an entry-gate stage. T3/T4 entry into BUILD implementation requires the canonical stage-entry gate defined in `runtime_gate_rules` or the separately authorized reduced-entry override path.
- `last_event_id` resolves to the latest applicable log event.
- `state_revision` increases on every state mutation.
- `next_action` is one concrete, safe action, not a paragraph or a future roadmap.
- `schema_version` must equal the supported `runtime_state_schema_version`; a newer unknown version fails closed until an explicit migration exists.
- `updated_at` includes timezone and is not earlier than any execution, verification, authority, or gate control record in the snapshot.

Use `null` and empty arrays rather than invented values. Never store credentials, secret values, unnecessary personal data, or raw sensitive logs.

The reusable control-plane template is a fail-safe bootstrap, not a worked state: all unobserved classification axes remain `UNKNOWN`, active pointers are `null`, and the backlog begins empty. Create the target's three JSONL ledgers with zero records only during initialization; use the separate JSON record templates when appending observed facts, replacing every `REPLACE` marker. The runtime state's year-0001 `updated_at` is an explicit sentinel that inspection must replace before material work. Use filled examples only to understand record shape; never copy their facts into a target.

## Backlog invariants

Every item contains the fields listed in `backlog_item_required_fields`. IDs are stable; a title change does not create a new identity. Entries in `dependencies` refer only to existing backlog IDs. Represent an external blocker in the item's status, next action, and the runtime state's `blocked_by` list; do not invent an external dependency ID. `evidence_refs` are empty until evidence exists.

Only transitions in `status_transitions` are valid. In particular:

- selection requires a `READY` item with satisfied dependencies;
- implementation completion moves to `VERIFY`, not directly to `DONE`;
- every non-initial status requires a declared execution-log transition whose latest `status_to` equals the backlog;
- `DONE` requires applicable typed CURRENT PASS evidence followed by a PASS `COMPLETE` transition from `VERIFY` to `DONE`;
- `DONE` also requires empty `blocked_by` and `human_approval_required`; an unresolved blocker or approval boundary is incompatible with terminal success;
- reopening `DONE` requires a new log event and reason;
- `BLOCKED`, `CANCELLED`, and `DEFERRED` require a reason and a next action or trigger where one exists.

## Event and verification records

Execution history is JSON Lines: one complete JSON object per physical line. A material event records at least a stable event ID, timestamp, canonical event type, task or scope, actual action, result, verification reference or explicit absence, decision, and next state/action. Every move out of initial `TODO` declares `status_from` and `status_to`; declared transitions form one continuous per-task chain. Corrections append a superseding event; they do not edit history to hide a failure.

Authority history is also append-only. Every present ledger is validated globally for required typed fields, enums, unique IDs, append order, strictly increasing per-subject decisions, and valid expiry—even when no gate currently cites a record. A CONFIRMED record identifies exactly one `GATE` record ID or `OVERRIDE` ID with `subject_type` and `subject_id`; timestamps for one subject strictly increase. The cited confirmation must be the latest applicable subject decision at the gate timestamp and again at `state.updated_at`, and `expires_at` must still be in the future. Append a new DENIED, EXPIRED, or replacement record to change authority; never silently reuse or rewrite an older approval.

OPEN conditions and ACTIVE overrides are durable obligations keyed by `(scope_ref, id)`, not properties of the current gate pointer. Later gates either carry them or append the same ID with a valid terminal status; their update timestamp must strictly increase. Recovery rechecks every latest applicable obligation through `state.updated_at`, so advancing `last_gate_record` cannot hide an overdue condition or expired override.

A verification record uses every field in `verification_record_required_fields`. Records without a stable `task` binding may remain immutable legacy history, but cannot satisfy an applicable backlog or gate claim. A result of `PASS` requires an executed procedure and current observation. `COMMAND` PASS requires the actual integer exit status `0`; observational evidence kinds may use `null` when no process exit exists. `freshness=CURRENT` is not self-authenticating: freshness starts at `observed_at`, so a recovery, start, checkpoint, decision, failure, unblock, reopened gate, override, or other contract-declared invalidating event after observation requires new verification before `DONE`, even if the verification line was written later. Any later same-task execution event whose result is not `PASS` also invalidates it regardless of event type. Within each `(task, scope)` stream, the latest record owns effective freshness; append a corrected PASS after a FAIL rather than rewriting either record. `NOT_RUN` is honest evidence of absence, not success. Keep large outputs in an artifact and summarize them in the ledger.

The gate event is also typed evidence. Every gate referenced by current state, and every gate carrying a latest OPEN/EXPIRED/CANCELLED condition or ACTIVE/EXPIRED/REVOKED override, must have exactly one later decision event with matching `gate_ref`, `gate_record_id`, `gate_decision`, canonical `result`, full-record `gate_fingerprint`, and task/`scope_ref`. Normal decisions use `GATE_REQUESTED`, `GATE_PASSED`, or `GATE_FAILED`. `GATE_REOPENED` binds the same exact identity and makes that decision unusable until a later bound superseding record exists. When importing a historical gate whose event cannot be proven, append one `RECOVERY` binding with `prehistory_state=UNKNOWN`; do not edit history or fabricate the missing event.

## Canonical mutation order

The general transaction is:

```text
artifact or task
  -> backlog
  -> append verification and/or execution event
  -> runtime state last
```

Apply it to common changes:

1. **Start:** validate a `READY` item and dependencies; update its detailed task/plan; move backlog to `IN_PROGRESS`; append `START`; update state last.
2. **Checkpoint:** update plan/task progress; append evidence or `CHECKPOINT`; update state only if the active pointer, risk, blocker, or next action changed.
3. **Verify:** append the fresh verification record; move backlog from `IN_PROGRESS` to `VERIFY`; append `TEST` or `REVIEW`; update state last. After all required criteria pass, move to `DONE`, append `COMPLETE`, then update state again.
4. **Block:** preserve partial artifacts; move backlog to `BLOCKED`; append `BLOCK` with evidence; update blockers and safe next action in state last.
5. **Gate:** write the gate decision in its canonical artifact; append the corresponding canonical gate event; change lifecycle/activity and state last.
6. **Recovery:** reconcile first, append `RECOVERY`, update affected backlog records, then update state last.

If an append-only event declared a transition that did not occur, preserve it and append one typed `CORRECTION` naming the latest affected task transition with `corrects_event_id`, `corrected_event_type`, and a concrete reason. Reconciliation substitutes that corrected transition semantically while retaining both records. Corrections cannot rewrite gate lifecycle or override-activation evidence; reopen/supersede the gate or append a terminal override record instead.

If a write fails mid-transaction, do not guess completion. The surviving artifacts are evidence for [Session Recovery](12-session-recovery.md).

## Concurrency and ownership

Assign one writer to each mutable control-plane file during a work interval. Parallel builders may own disjoint code or documents, but they return evidence to the integrator instead of racing to update shared state. The integrator applies the canonical transaction after inspecting the combined result.

When a repository uses worktrees or another isolation method, record which revision and worktree produced evidence. Git and worktrees are optional; absence degrades to explicit `NO_GIT` repository state, not failure of the framework.

## Integrity checks

Before handoff, verify:

- JSON parses and JSONL has one object per non-empty line;
- enums, required fields, and status transitions match `contracts.json`;
- active plan/task and evidence references resolve;
- state revision and last event are coherent;
- no two records claim incompatible ownership of the same item;
- no `DONE` item lacks proportional evidence;
- no secret or unnecessary sensitive value was persisted.

Use deterministic checking when available. A checker failure is evidence to diagnose, not permission to rewrite contradictory records silently.
