# Technical Specification — {{SYSTEM_OR_PHASE}}

<!-- Scaffold instruction — delete after copying: use for a material HOW decision; replace every {{...}} token; consult 06-spec-engine.md in the installed engineering-framework skill and load security or migration guidance only when applicable. -->

## Record and readiness

- Document ID: `SPEC-{{ID}}`
- Version: `{{VERSION}}`
- Owner: `{{OWNER}}`
- PRD/requirement origin: `{{REFS_AND_VERSIONS}}`
- Conditions inherited: `{{IDS_OR_NONE}}`
- Updated at: `{{ISO_8601_TIMESTAMP}}`

## Outcome and architecture drivers

`{{TECHNICAL_OUTCOME_RF_NFR_CONSTRAINTS_AND_RISK_DRIVERS}}`

## Current and target architecture

Current (`{{EVIDENCE_STATUS_AND_CONFIDENCE}}`): `{{OBSERVED_COMPONENTS_BOUNDARIES_DATA_DEPLOYMENT}}`

Target (`PROPOSED` until approved):

- Style/reason: `{{STYLE_AND_TRADEOFF}}`
- Boundaries/components: `{{OWNERSHIP_AND_RESPONSIBILITIES}}`
- Data ownership: `{{OWNER_PER_ENTITY_OR_STORE}}`
- Integration model: `{{PROTOCOL_DIRECTION_AND_FAILURE}}`
- Deployment/infrastructure: `{{TOPOLOGY_CONFIG_AND_ENVIRONMENTS}}`
- Trust/failure boundaries: `{{BOUNDARIES}}`
- Observability/recovery: `{{DETECTION_DIAGNOSIS_RESTORE}}`

## Modules and dependencies

| Module/component | Responsibility | Inputs/outputs | Owned state | Dependencies | Public contract |
| --- | --- | --- | --- | --- | --- |
| `{{MODULE}}` | `{{RESPONSIBILITY}}` | `{{IO}}` | `{{STATE}}` | `{{DEPENDENCIES}}` | `{{CONTRACT}}` |

## Domain, invariants, and states

| Element/state | Meaning/owner | Invariant or guard | Transition/side effect | Requirement |
| --- | --- | --- | --- | --- |
| `{{ELEMENT}}` | `{{MEANING}}` | `{{INVARIANT}}` | `{{TRANSITION}}` | `{{ID}}` |

## Application and API contracts

### {{METHOD_OR_COMMAND}} {{PATH_OR_NAME}}

- Purpose and origin: `{{UC_FR_AC_IDS}}`
- Caller/authentication: `{{CALLER_AND_IDENTITY}}`
- Authorization: `{{ACTOR_ACTION_RESOURCE_CONDITION}}`
- Input/schema/limits: `{{INPUT}}`
- Output/status/headers: `{{OUTPUT}}`
- Errors and recovery: `{{STABLE_ERRORS}}`
- Side effects/transaction: `{{SIDE_EFFECTS}}`
- Idempotency/concurrency: `{{RULE}}`
- Compatibility/versioning: `{{POLICY}}`
- Telemetry: `{{SIGNALS_AND_REDACTION}}`

## Events, queues, and cache

| Contract | Producer/consumer | Payload/version | Delivery/order/dedupe | Retry/DLQ/recovery | Privacy/retention |
| --- | --- | --- | --- | --- | --- |
| `{{EVENT_OR_CACHE_CONTRACT}}` | `{{PARTIES}}` | `{{SCHEMA}}` | `{{SEMANTICS}}` | `{{FAILURE_HANDLING}}` | `{{POLICY}}` |

## Data model and migrations

| Entity/store | Keys/constraints/indexes | Sensitivity/retention | Query/write pattern | Integrity/concurrency |
| --- | --- | --- | --- | --- |
| `{{ENTITY}}` | `{{CONTROLS}}` | `{{DATA_POLICY}}` | `{{PATTERN}}` | `{{INVARIANTS}}` |

Migration/compatibility/rollback summary: `{{LINK_TO_MIGRATION_PLAN_OR_NOT_APPLICABLE_REASON}}`

## Security and permissions

- Assets/trust boundaries: `{{ASSETS_AND_BOUNDARIES}}`
- Actor/action/resource conditions: `{{MATRIX_REF}}`
- Threats/controls/evidence: `{{RISK_AND_CONTROL_REFS}}`
- Secrets/PII/logging: `{{HANDLING_AND_REDACTION}}`

## Failure-first behavior

| Failure/abuse | Detection | Prevention/containment | User/system behavior | Recovery/rollback | Test |
| --- | --- | --- | --- | --- | --- |
| `{{SCENARIO}}` | `{{SIGNAL}}` | `{{CONTROL}}` | `{{BEHAVIOR}}` | `{{RECOVERY}}` | `{{TEST_CONTRACT}}` |

## Testing architecture and verification

- Public boundaries: `{{BOUNDARIES}}`
- Harness/fixtures/isolation: `{{HARNESS}}`
- Required test types by risk: `{{TESTS}}`
- Known-bad validation: `{{HOW_HARNESS_REJECTS_BAD}}`
- NFR measurement: `{{WORKLOAD_ENVIRONMENT_THRESHOLD}}`
- Evidence/limitations: `{{RECORDING_PLAN}}`

## Deployment, rollout, and operation

- Order and compatibility: `{{ROLLOUT_SEQUENCE}}`
- Config/feature control: `{{CONFIG}}`
- Health/alerts/runbook: `{{OBSERVABILITY}}`
- Rollback/roll-forward: `{{RECOVERY}}`
- Human decisions: `{{TRIGGERS_OR_NONE}}`

## ADRs, plan boundary, and traceability

| Decision/requirement | ADR or section | Component/contract | Verification |
| --- | --- | --- | --- |
| `{{ID}}` | `{{REF}}` | `{{TARGET}}` | `{{EVIDENCE_METHOD}}` |

Execution planning belongs in the separate ExecPlan governed by `07-execplan-engine.md`, not in this SPEC.

- Next gate: `TECHNICALLY_SPECIFIED`
- Next action: `{{ONE_EXECUTABLE_ACTION}}`
