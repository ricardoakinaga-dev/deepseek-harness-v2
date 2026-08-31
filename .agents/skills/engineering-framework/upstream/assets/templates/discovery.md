# Discovery — {{PROJECT_OR_OUTCOME}}

<!-- Scaffold instruction — delete after copying: use only when Discovery is justified; replace every {{...}} token; delete inapplicable sections with a reason; consult 04-discovery-engine.md and contracts.json in the installed engineering-framework skill. -->

## Record

- Document ID: `DISCOVERY-{{ID}}`
- Version: `{{VERSION}}`
- Owner: `{{OWNER}}`
- Updated at: `{{ISO_8601_TIMESTAMP}}`
- Scope/evidence window: `{{SCOPE_AND_PERIOD}}`
- Engineering tier: `{{CANONICAL_TIER}}`

## Trigger and original intent

`{{WHO_OR_WHAT_TRIGGERED_THE_WORK_AND_THE_REQUESTED_OUTCOME}}`

## Problem

`{{WHO_IN_WHAT_CONTEXT_EXPERIENCES_WHAT_OBSERVABLE_PROBLEM_AND_IMPACT}}`

| Claim type | Evidence status | Confidence | Evidence |
| --- | --- | --- | --- |
| `{{CANONICAL_CLAIM_TYPE}}` | `{{CANONICAL_EVIDENCE_STATUS}}` | `{{CANONICAL_CONFIDENCE}}` | `{{SOURCE_OR_OBSERVATION}}` |

## Users and stakeholders

| Group/role | Job or outcome | Context/frequency | Impact/authority | Evidence |
| --- | --- | --- | --- | --- |
| `{{GROUP}}` | `{{OUTCOME}}` | `{{CONTEXT}}` | `{{IMPACT_OR_AUTHORITY}}` | `{{EVIDENCE_REF}}` |

## Current workflow

1. `{{TRIGGER_ACTOR_AND_INPUT}}`
2. `{{STEP_DECISION_OR_HANDOFF}}`
3. `{{OUTPUT_ERROR_OR_WORKAROUND}}`

### Exceptions and failure paths

- `{{CONDITION}}` → `{{OBSERVED_BEHAVIOR}}` → `{{IMPACT}}`

## Desired outcome and value hypothesis

- Baseline: `{{OBSERVED_VALUE_OR_UNKNOWN_WITH_MEASUREMENT_ACTION}}`
- Desired outcome: `{{MEASURABLE_CHANGE}}`
- Target/decision window: `{{TARGET_AND_WINDOW}}`
- Guardrails: `{{WHAT_MUST_NOT_WORSEN}}`
- Hypothesis: If `{{CAPABILITY_OR_PROCESS_CHANGE}}`, then `{{OUTCOME}}`, because `{{MECHANISM}}`.
- Falsification: `{{OBSERVATION_THAT_WOULD_REJECT_THE_HYPOTHESIS}}`

## Constraints and dependencies

| ID | Constraint/dependency | Source | Evidence status | Consequence |
| --- | --- | --- | --- | --- |
| `CON-{{ID}}` | `{{CONSTRAINT}}` | `{{SOURCE}}` | `{{CANONICAL_EVIDENCE_STATUS}}` | `{{CONSEQUENCE}}` |

## Assumptions, unknowns, and risks

| ID | Claim type | Statement | Evidence/confidence | Validation or mitigation | Owner/trigger |
| --- | --- | --- | --- | --- | --- |
| `ASM-{{ID}}` | `ASSUMPTION` | `{{STATEMENT}}` | `{{STATUS_AND_CONFIDENCE}}` | `{{DISCRIMINATING_ACTION}}` | `{{OWNER_AND_TRIGGER}}` |

## Alternatives

- Software path: `{{OPTION_AND_TRADEOFF}}`
- Process/non-software path: `{{OPTION_AND_TRADEOFF}}`
- Do nothing/defer: `{{CONSEQUENCE}}`

## Recommendation and exit

- Decision: `{{ADVANCE_DEFER_INVESTIGATE_OR_REJECT}}`
- Rationale: `{{EVIDENCE_LINKED_REASON}}`
- Conditions: `{{CONDITION_IDS_OR_NONE}}`
- Residual risk: `{{CANONICAL_RISK_LEVEL_AND_REASON}}`
- Next gate: `DISCOVERY_READY`
- Next action: `{{ONE_EXECUTABLE_ACTION}}`
