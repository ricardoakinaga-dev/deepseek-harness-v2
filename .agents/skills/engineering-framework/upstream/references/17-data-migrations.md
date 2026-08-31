# Data Migrations

## Load when

Load when changing schema, stored representation, indexes/constraints, ownership, retention, backfilling, moving data between systems, or performing a rollout where old and new application/data versions coexist.

## Purpose

Design and verify migrations for compatibility, integrity, availability, idempotence, retry, rollback or roll-forward, cutover, and recovery rather than treating a successful compile or migration command as sufficient.

## Questions answered

- Can old and new code safely coexist with each data state?
- What can be lost, duplicated, corrupted, exposed, or locked?
- How are backfill, retry, partial failure, and restart handled?
- What is the rollback, roll-forward, backup, and recovery strategy?
- Which evidence and human authority are required before cutover?

## Do not load when

Do not load for ordinary in-memory model changes with no persisted-data or compatibility effect. Do not use this reference as a general database-design manual.

## Migration context

Before designing, confirm:

- source and target schema/representation and owning components;
- current application/data versions and deployment topology;
- volume, growth, skew, null/invalid/duplicate cases, and query patterns;
- invariants, constraints, relationships, sensitivity, retention, and backup implications;
- readers, writers, jobs, consumers, reports, caches, indexes, and integrations;
- allowed downtime, performance/lock budget, maintenance window, and recovery objective;
- existing migration tooling and project instructions;
- authorization for destructive, production, or externally material actions.

Unknown production volume, policy, backup state, or consumer behavior remains `UNKNOWN`; do not substitute a convenient estimate.

## Compatibility model

Analyze each transition, not only the final schema:

| Dimension | Required question |
| --- | --- |
| Forward compatibility | Can old code tolerate the new schema/data during rollout? |
| Backward compatibility | Can new code operate before all data or instances are upgraded? |
| Mixed version | What happens while old/new readers and writers coexist? |
| Contract compatibility | Are APIs, events, exports, reports, and downstream queries preserved or versioned? |
| Failure compatibility | Can retry/restart continue without duplicate or inconsistent effects? |

Prefer expand → migrate/backfill → switch reads/writes → verify → contract when it reduces irreversible coupling. Contract/removal happens only after observed consumers no longer depend on the old form and the applicable gate permits it.

## Failure-first migration plan

For every material step, document:

- preconditions and exact scope;
- command/procedure owned by the project;
- expected duration, resource use, and locks;
- transaction/batch boundary;
- idempotency key or restart rule;
- retry behavior and stop condition;
- verification query/checksum/count/invariant;
- monitoring and abort signal;
- rollback if safe, otherwise explicit roll-forward and last safe point;
- backup/restore dependency and evidence;
- owner, authority, communication, and recovery instruction.

Use a living [ExecPlan](07-execplan-engine.md) when tier/continuity requires it. Link migration tasks and evidence through [Traceability](21-traceability.md).

## Data integrity controls

Evaluate application validation and persistent enforcement separately. Consider uniqueness, referential integrity, check constraints, transaction boundaries, lost updates, concurrent writers, ordering, duplicate delivery, partial backfill, stale caches, and derived data.

For each invariant, identify prevention, detection, reconciliation, and test. UI validation alone does not protect stored data.

## Safe rollout

1. Capture a representative isolated baseline and verify the harness rejects a known-bad state.
2. Test schema/application compatibility in every required deployment order.
3. Apply the migration to isolated representative data, including empty, boundary, invalid, duplicate, skewed, and large cases relevant to risk.
4. Verify counts/checksums/invariants, indexes/constraints, application reads/writes, integrations, and observability.
5. Test retry/restart after partial progress and confirm idempotence.
6. Exercise rollback when it is genuinely safe; otherwise exercise the approved roll-forward/recovery path.
7. Measure duration, locks, load, and error behavior in a representative environment. State limitations honestly.
8. Define canary/batch/cutover and stop signals.
9. Obtain human authority before irreversible, destructive, uncertain-deletion, or production action.
10. After authorized execution, observe the real boundary and reconcile data before declaring completion.

Never run a destructive migration test against real data. Use synthetic or disposable copies and preserve sensitive-data controls from [Security Engineering](16-security-engineering.md).

## Backfill and partial migration

Backfills need stable selection, bounded batches, checkpointing, idempotent writes, concurrency policy, error quarantine, retry limits, progress metrics, and reconciliation. Define how new writes are handled during the backfill and how rows that change mid-process are detected.

A partial migration is an explicit state, not an accident. The application must either tolerate it or the rollout must prevent mixed operation. On interruption, recovery reads actual schema/data and job state before restarting; it never assumes the last logged batch committed.

## Rollback, roll-forward, and recovery

Rollback is not automatically safer. It may discard new writes or be impossible after destructive transformation. Choose and verify one of:

- reversible schema/application rollback with preserved data;
- forward repair from a known checkpoint;
- restore plus replay/reconciliation;
- coexistence until a corrected migration is ready.

Document recovery time, data-loss window, dependency, authority, and evidence. A backup name or policy statement does not prove restore works.

## Completion evidence

A migration reaches verified completion only when applicable evidence covers:

- expected schema and data invariants;
- old/new or final application compatibility;
- backfill completeness and reconciliation;
- retry/restart and partial-failure behavior;
- duration/locks/load within the approved bar;
- observability, errors, and operator recovery;
- rollback/roll-forward/restore evidence;
- downstream contracts and caches;
- no required regression;
- residual risk and authority state.

Record actual commands, environment, results, artifacts, and limitations through the verification ledger. “Migration ran” is not equivalent to “migration is safe.”
