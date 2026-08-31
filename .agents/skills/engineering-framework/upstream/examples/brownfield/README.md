# Brownfield Example — Add CPF to an Existing Clinic System

## Request and detected reality

User request: “Adicione campo CPF neste sistema existente.”

Fixture observations for this example:

- the maintained application already stores guardians in a relational database;
- the public create/update APIs and two CSV exports expose guardian fields;
- mobile and web clients deploy independently;
- existing duplicate guardians have different punctuation in CPF-like notes;
- the root instructions forbid destructive migrations and a nested backend instruction requires the project migration tool;
- no approved rule yet defines whether CPF is optional, unique, normalized, encrypted, retained, or visible to every role.

```yaml
project_profile: BROWNFIELD
work_mode: MIGRATION
work_mode_overlays: []
active_stage: SPEC
active_activity: INSPECT
engineering_tier: T3_SYSTEM
risk_level: HIGH
blast_radius: SERVICE
next_gate: TECHNICALLY_SPECIFIED
next_action: obtain the product decision for CPF purpose, optionality, visibility, and duplicate handling
```

The diff might be one field, but privacy, schema, compatibility, exports, clients, and dirty historical data make it a system migration. [Operational Modes](../../references/14-operational-modes.md), [Security Engineering](../../references/16-security-engineering.md), and [Data Migrations](../../references/17-data-migrations.md) apply.

## Change-surface record

| Surface | Observed impact |
| --- | --- |
| Database | nullable field, normalization, possible uniqueness, backfill/reconciliation, indexes, backup/restore |
| API contracts | older clients must tolerate absence; new clients need stable validation/error semantics |
| Exports | visibility/redaction and consumer compatibility need a product/security decision |
| Permissions | reception, veterinarian, finance, and administrator may have different legitimate access |
| Logs/audit | raw CPF must not leak; sensitive read/change events may require audit evidence |
| Tests | validation, allow/deny, duplicate/concurrent writes, old/new clients, migration retry, export regression |
| Deployment | expand/migrate/switch/contract order; mixed application versions are expected |

## Decisions before implementation

Confirmed product input is still missing, so the agent must not invent Brazilian tax-ID policy. The blocked decisions are specific:

1. What business outcome requires CPF?
2. Is it optional, and for which guardian types?
3. Is uniqueness global, per clinic, or not a valid invariant?
4. Which roles and exports may view it, masked or unmasked?
5. What is the resolution rule for invalid or duplicate historical values?
6. What retention/deletion policy is confirmed?

Safe work can continue: inspect consumers, measure synthetic migration behavior, characterize current duplicate handling, and draft reversible alternatives. Schema mutation remains blocked until the material product/security decision exists.

## Proposed safe migration shape

`PROPOSED`, pending the decisions above:

1. Expand with a nullable normalized field and keep old clients compatible.
2. Add boundary validation and role-based output without making unverified historical values authoritative.
3. Backfill in checkpointed idempotent batches, quarantining invalid/ambiguous records.
4. Reconcile counts, duplicates, exports, logs, and application reads/writes.
5. Switch required reads/behavior only after coverage and authority are satisfied.
6. Add uniqueness or remove legacy representations only if the approved rule and evidence support it.

Rollback cannot simply drop the field after new writes begin. The ExecPlan must define roll-forward/reconciliation and the last safe point.

## Verification and exit

No PASS is recorded from a compile. Required evidence includes old/new client compatibility, isolated representative migration, retry after partial progress, invariant reconciliation, authorization allow/deny, log/export redaction, duration/locking within the frozen bar, and verified recovery. Production execution and residual HIGH-risk acceptance require real human authority.
