# Greenfield Example — VetFlow

## Intent and classification

User intent: “Quero criar um sistema de gestão veterinária para cadastro de tutores, pacientes e agendamentos.”

```yaml
project: VetFlow
goal: validate and deliver the first usable appointment-management slice
problem: clinic staff duplicate tutor and animal data across paper agenda and spreadsheets
users: receptionists, veterinarians, clinic manager, pet guardians affected by errors
project_profile: GREENFIELD
work_mode: NORMAL
work_mode_overlays: []
active_stage: DISCOVERY
active_activity: DEFINE
engineering_tier: T3_SYSTEM
risk_level: MEDIUM
blast_radius: SYSTEM
repository_state: no executable product exists; only the approved project brief is present
next_gate: DISCOVERY_READY
next_action: observe and document one end-to-end appointment workflow including cancellation and no-show
```

The broad system requires durable discovery, product/technical definition, state, backlog, and an ExecPlan. It does **not** justify designing the full database before the workflow and constraints are understood. See [Adaptive Engineering](../../references/01-adaptive-engineering.md) and [Discovery Engine](../../references/04-discovery-engine.md).

## Filled Discovery slice

- Claim type/evidence/confidence: `FACT / CONFIRMED / HIGH` — the clinic manager supplied the current paper agenda and a one-week spreadsheet export showing repeated tutor phone numbers under multiple animals.
- Problem: receptionists re-enter tutor, patient, and appointment data, causing duplicate records and missed changes during handoff.
- Desired outcome: a receptionist records or changes one appointment once, and the veterinarian sees the same current appointment and patient identity.
- Baseline: 47 appointments in the supplied week; 9 required a manual correction and 3 cancellation changes were not reflected in the veterinarian's printed list.
- Guardrails: do not expose clinical notes to reception-only roles; do not require migrating historical clinical records in the first slice.
- Assumption: guardians can be identified reliably by a clinic-defined contact key. Evidence status `UNKNOWN`; validate before PRD because it changes duplicate handling.
- Value hypothesis: a shared appointment record will reduce correction handoffs while preserving role boundaries.
- Non-software alternative considered: one controlled spreadsheet. It improves sharing but does not provide reliable concurrent updates or role-based access.

Discovery cannot pass while guardian identity and reception/veterinarian permission boundaries remain unresolved. No human approval is fabricated.

## Product and technical route

After `DISCOVERY_READY`, the PRD defines the first vertical outcome:

```text
receptionist creates tutor and animal when absent
  -> schedules an appointment
  -> veterinarian reads the current schedule and patient identity
  -> receptionist cancels or reschedules
  -> both roles observe the same state and an audit event
```

The first SPEC must cover identity/deduplication, appointment states, actor/resource permissions, concurrent reschedule, audit event, public boundary, persistence integrity, and recovery. Billing, inventory, clinical record history, guardian self-service, and analytics are explicit later work.

## Living plan excerpt

Purpose: demonstrate the complete appointment slice through the actual public boundary before expanding modules.

Milestones:

1. Walking skeleton: application starts, isolated storage is reachable, and a receptionist can create/read one synthetic appointment through the public boundary.
2. Identity and state: tutor/patient invariants, reschedule/cancel transitions, duplicate/concurrent update behavior, and authorization are verified.
3. Operational slice: structured audit events, health behavior, failure recovery, and a role-based demonstration satisfy the frozen acceptance criteria.

Recovery: `.agent/state.json` points to the plan and active task; progress and decisions remain in the plan, evidence in the verification ledger, chronology in the execution log, and task status in the one backlog.

## Proportional evidence

Required evidence includes public-boundary behavior for the main and failure flows, relevant persistence/integration tests, permission allow/deny, state invariants, local operational smoke, and independent adversarial review. Performance, migration, or security checks expand only when a confirmed requirement or risk justifies them.

This example ends at a planned gate. It does not claim that unexecuted tests passed.
