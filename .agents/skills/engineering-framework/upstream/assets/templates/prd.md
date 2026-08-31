# Product Requirements — {{PRODUCT_OR_PHASE}}

<!-- Scaffold instruction — delete after copying: use only for a durable WHAT contract; replace every {{...}} token; consult 05-prd-engine.md and contracts.json in the installed engineering-framework skill. -->

## Record

- Document ID: `PRD-{{ID}}`
- Version: `{{VERSION}}`
- Owner: `{{OWNER}}`
- Discovery origin: `{{DISCOVERY_REF_AND_VERSION}}`
- Updated at: `{{ISO_8601_TIMESTAMP}}`

## Product overview

`{{PROBLEM_USERS_VALUE_AND_PHASE_IN_PLAIN_LANGUAGE}}`

## Goals and non-goals

| ID | Goal | Observable outcome/metric | Origin |
| --- | --- | --- | --- |
| `GOAL-{{ID}}` | `{{GOAL}}` | `{{OUTCOME}}` | `{{DISCOVERY_REF}}` |

Non-goals:

- `{{EXPLICITLY_EXCLUDED_OUTCOME_AND_REASON}}`

## Actors and permissions

| Actor | Need | Can do | Resource/conditions | Must not do |
| --- | --- | --- | --- | --- |
| `{{ACTOR}}` | `{{NEED}}` | `{{ACTION}}` | `{{RESOURCE_AND_CONDITION}}` | `{{DENIED_ACTION}}` |

## Workflow and states

1. `{{TRIGGER_AND_PRECONDITION}}`
2. `{{MAIN_DECISION_OR_ACTION}}`
3. `{{OBSERVABLE_RESULT_AND_POSTCONDITION}}`

| State | Meaning | Allowed next state/trigger | Forbidden transition |
| --- | --- | --- | --- |
| `{{STATE}}` | `{{MEANING}}` | `{{TRANSITION}}` | `{{FORBIDDEN}}` |

## Use cases

### UC-{{ID}} — {{OUTCOME_NAME}}

- Actor: `{{ROLE}}`
- Goal: `{{ACTOR_OUTCOME}}`
- Preconditions: `{{PRECONDITIONS}}`
- Trigger: `{{TRIGGER}}`
- Main flow: `{{NUMBERED_OBSERVABLE_FLOW}}`
- Alternate flow: `{{CONDITION_AND_RESULT}}`
- Error/recovery: `{{ERROR_AND_EXPECTED_RECOVERY}}`
- Postconditions: `{{SUCCESS_AND_FAILURE_STATE}}`
- Related rules/requirements: `{{IDS}}`

## Scope and priority

| Item/ID | In this phase | Priority | Cut/defer rule |
| --- | --- | --- | --- |
| `{{ITEM}}` | `{{YES_OR_NO}}` | `{{PRODUCT_PRIORITY}}` | `{{DECISION_RULE}}` |

## Business rules

### BR-{{ID}} — {{RULE_NAME}}

- Rule: `{{WHEN_CONDITION_THE_PRODUCT_MUST_BEHAVIOR_OTHERWISE_BEHAVIOR}}`
- Origin: `{{SOURCE}}`
- Exceptions/authority: `{{EXCEPTION_OR_NONE}}`
- Valid/invalid examples: `{{EXAMPLES}}`
- Test criterion: `{{OBSERVABLE_PROOF}}`

## Functional and non-functional requirements

### FR-{{ID}} — {{CAPABILITY}}

- Behavior: `{{ACTOR_ACTION_OBJECT_CONDITIONS}}`
- Origin/dependencies: `{{IDS}}`
- Failure behavior: `{{ERROR_AND_SIDE_EFFECTS}}`

### NFR-{{ID}} — {{QUALITY_ATTRIBUTE}}

- Context/workload: `{{CONTEXT}}`
- Measure and target: `{{MEASURE_TARGET_TOLERANCE_WINDOW}}`
- Environment/method: `{{ENVIRONMENT_AND_PROCEDURE}}`
- Consequence of failure: `{{IMPACT}}`

## Acceptance criteria

- `AC-{{ID}}`: Given `{{PRECONDITION}}`, when `{{ACTION}}`, then `{{OBSERVABLE_RESULT_AND_SIDE_EFFECT}}`.

## Errors and edge cases

| Condition | User-visible behavior | State/side effects | Recovery |
| --- | --- | --- | --- |
| `{{ERROR_OR_EDGE}}` | `{{RESPONSE}}` | `{{STATE}}` | `{{RECOVERY}}` |

## Metrics and analytics

| ID | Type | Definition/formula | Baseline | Target/window | Source/owner | Guardrail |
| --- | --- | --- | --- | --- | --- | --- |
| `MET-{{ID}}` | `{{OUTCOME_ADOPTION_QUALITY_OPERATIONAL_OR_GUARDRAIL}}` | `{{FORMULA}}` | `{{VALUE_OR_UNKNOWN_ACTION}}` | `{{TARGET}}` | `{{SOURCE_OWNER}}` | `{{GUARDRAIL}}` |

## Dependencies, risks, and open questions

| ID | Item | Evidence/confidence | Impact | Owner | Gate/trigger |
| --- | --- | --- | --- | --- | --- |
| `{{ID}}` | `{{ITEM}}` | `{{STATUS_AND_CONFIDENCE}}` | `{{IMPACT}}` | `{{OWNER}}` | `{{LIMIT}}` |

## Traceability and exit

| Discovery/problem | UC/workflow | BR/FR/NFR/AC | Metric |
| --- | --- | --- | --- |
| `{{SOURCE}}` | `{{UC}}` | `{{REQUIREMENTS}}` | `{{METRIC}}` |

- Next gate: `PRODUCT_DEFINED`
- Next action: `{{ONE_EXECUTABLE_ACTION}}`
