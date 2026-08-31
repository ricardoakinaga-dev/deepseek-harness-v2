# Audit — {{SYSTEM_SCOPE_AND_VERSION}}

<!-- Scaffold instruction — delete after copying: use for an expected-versus-actual audit; replace every {{...}} token; consult 13-audit-evolution.md and contracts.json in the installed engineering-framework skill. -->

## Record and scope

- Audit ID: `AUDIT-{{ID}}`
- Trigger/goal: `{{TRIGGER_AND_DECISION}}`
- System/revision/environment/window: `{{BASELINE}}`
- Included boundaries: `{{IN_SCOPE}}`
- Excluded boundaries/limitations: `{{OUT_OF_SCOPE_AND_BLIND_SPOTS}}`
- Reviewer/independence: `{{REVIEWER_AND_LIMITATION}}`

## Expected baseline

| Criterion | Source/version/status | Required | Target |
| --- | --- | --- | --- |
| `{{ID}}` | `{{PRD_SPEC_ADR_GATE_REF}}` | `{{YES_OR_NO}}` | `{{EXPECTED_BEHAVIOR}}` |

## Methods and safety

| Criterion | Procedure | Environment/data | Safety constraint | Evidence |
| --- | --- | --- | --- | --- |
| `{{ID}}` | `{{PROCEDURE}}` | `{{ENVIRONMENT}}` | `{{CONSTRAINT}}` | `{{ARTIFACT}}` |

## Findings

| Criterion | Assessment | Actual observation | Evidence/confidence | Gap |
| --- | --- | --- | --- | --- |
| `{{ID}}` | `{{COMPLIANT_PARTIAL_NONCOMPLIANT_NOTIMPLEMENTED_OR_NA}}` | `{{OBSERVED}}` | `{{EVIDENCE}}` | `{{GAP_ID_OR_NONE}}` |

## GAP-{{ID}} — {{DESCRIPTION}}

- Expected: `{{SOURCE_AND_BEHAVIOR}}`
- Observed: `{{BEHAVIOR_ENVIRONMENT_AND_REPRODUCTION}}`
- Impact/assets/users: `{{IMPACT}}`
- Risk/priority/blast radius: `{{SEPARATE_VALUES_AND_REASON}}`
- Evidence/confidence/limitations: `{{DETAIL}}`
- Probable cause: `{{HYPOTHESIS_OR_CONFIRMED_CAUSE_WITH_EVIDENCE}}`
- Containment: `{{ACTION_OR_NOT_REQUIRED}}`
- Remediation route: `{{DISCOVERY_PRD_SPEC_BUILD_OR_AUDIT}}`
- Closure acceptance/regression: `{{PROOF_REQUIRED}}`
- Owner/status/re-audit trigger: `{{OWNERSHIP}}`

## Verdict, residual risk, and evolution

- Verification/gate decision: `{{CANONICAL_STATUS}}`
- Rationale: `{{REQUIRED_CRITERIA_AND_EVIDENCE}}`
- Residual risk/authority: `{{STATE}}`
- Evolution routing: `{{BACKLOG_ITEM_AND_STAGE}}`
- Next gate: `AUDIT_RESOLVED`
- Next action: `{{ONE_EXECUTABLE_ACTION}}`
