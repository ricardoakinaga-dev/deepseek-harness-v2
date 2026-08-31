# TASK-{{ID}} — {{TITLE}}

<!-- Scaffold instruction — delete after copying: use for a bounded work item; replace every {{...}} token; consult contracts.json, 08-build-engine.md, and 09-verification-quality.md in the installed engineering-framework skill. -->

## Contract

- Status: `{{CANONICAL_WORK_STATUS}}`
- Stage/activity: `{{CANONICAL_STAGE}}` / `{{CANONICAL_ACTIVITY}}`
- Owner: `{{OWNER}}`
- Origin: `{{PROBLEM_REQUIREMENT_SPEC_ADR_EXECPLAN_OR_GAP_IDS}}`
- Dependencies: `{{IDS_OR_NONE}}`
- Tier/risk/blast radius: `{{CANONICAL_VALUES}}`

## Objective and expected outcome

`{{ONE_OBSERVABLE_RESULT}}`

## Confirmed context and baseline

- Current behavior/reproduction: `{{PROCEDURE_AND_RESULT}}`
- Relevant contracts/invariants: `{{REFS}}`
- Applicable instructions: `{{PATHS}}`
- Assumptions/unknowns: `{{ITEMS_WITH_EVIDENCE_AND_CONFIDENCE}}`

## Change surface

- Direct files/components: `{{TARGETS}}`
- Callers/consumers/contracts: `{{DEPENDENT_SURFACES}}`
- Data/config/deployment/observability/docs: `{{AFFECTED_OR_NOT_APPLICABLE_WITH_REASON}}`
- Boundaries that must not change: `{{CONTRACTS}}`

## Implementation approach

`{{SMALLEST_COHERENT_APPROACH_INVARIANTS_FAILURES_AND_RECOVERY}}`

## Verification contract

| Criterion | Procedure/environment | Expected observation | Regression surface |
| --- | --- | --- | --- |
| `{{AC_OR_QB_ID}}` | `{{PROCEDURE}}` | `{{TARGET}}` | `{{SURFACE}}` |

## Acceptance and dynamic DoD

- [ ] `{{OBSERVABLE_ACCEPTANCE_CRITERION}}`
- [ ] Applicable implementation, test, regression, security/data, documentation, state/evidence, and residual-risk obligations from the frozen Quality Bar are satisfied.

## Result and evidence

- Files/artifacts: `{{PATHS}}`
- Procedures/results: `{{VERIFICATION_REFS_OR_NOT_RUN_WITH_REASON}}`
- Remaining risks/limitations: `{{ITEMS_OR_NONE}}`
- Next action: `{{ONE_ACTION}}`
