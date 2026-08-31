# Gauntlet Operating Protocol

## Contents

1. [Core invariants](#core-invariants)
2. [Execution state machine](#execution-state-machine)
3. [Quality-bar change control](#quality-bar-change-control)
4. [Decomposition and ownership](#decomposition-and-ownership)
5. [Round protocol](#round-protocol)
6. [Independent criticism](#independent-criticism)
7. [Evidence integrity](#evidence-integrity)
8. [Scoring and gap selection](#scoring-and-gap-selection)
9. [Regression and integration](#regression-and-integration)
10. [Stopping and resource limits](#stopping-and-resource-limits)
11. [Safety and anti-gaming](#safety-and-anti-gaming)
12. [Method lineage](#method-lineage)

## Core invariants

Enforce all of these:

1. Keep the Quality Bar independent of the implementation.
2. Prevent any Builder from issuing the acceptance verdict for its own change.
3. Judge a real artifact: executable behavior, requests, stored data, rendered pixels, traces, metrics, or code where code itself is the artifact.
4. Select the largest meaningful remaining gap, not the easiest visible task.
5. Retest after every material fix and run integrated regression checks before approval.
6. Preserve honest failure. A high bar may legitimately produce `FAIL` after substantial improvement.

## Execution state machine

Move through these states. Return to an earlier state when evidence invalidates an assumption.

| State | Exit evidence |
| --- | --- |
| `DISCOVER` | Relevant system map, repository rules, dirty-worktree snapshot, runnable check inventory |
| `DEFINE_GOAL` | One outcome statement with scope and constraints |
| `DEFINE_BAR` | Frozen criteria with targets, evidence methods, priorities, and required flags |
| `DECOMPOSE` | Workstreams, coupling map, ownership, order, and integration contracts |
| `BUILD` | Implemented artifact plus Builder evidence |
| `RUN_INSPECT` | Direct observations from the real artifact and targeted checks |
| `CRITIQUE` | Independent gap report against bar IDs |
| `FIX_RETEST` | Root-cause change plus targeted and regression results |
| `INTEGRATE` | Cross-workstream review and integrated verification |
| `FINAL_GAUNTLET` | Fresh final judgment against the original bar |
| `STOP` | Recorded reason and honest verdict |

Do not manufacture a linear narrative. For example, return from `CRITIQUE` to `DEFINE_BAR` only when the measurement itself is proven invalid, not because the score is disappointing.

For a review-, audit-, diagnosis-, or report-only request, branch after `DEFINE_BAR` to `RUN_INSPECT → CRITIQUE → STOP`. Run safe read-only checks and independent review, but skip `BUILD` and `FIX` until the user authorizes changes. Keep continuity records outside the repository or in memory, and run checks that write caches or generated output in an isolated copy when practical. Compare repository or workspace state before and after, using `git status` when Git is present; never remove pre-existing artifacts as cleanup.

## Quality-bar change control

Freeze bar version `v1` before implementation. Permit a revision only when:

- the user changes the Goal or acceptance criteria;
- an authoritative external requirement changes;
- the measurement is shown to be non-reproducible, non-representative, unsafe, or incapable of distinguishing success from failure; or
- discovery reveals a missing mandatory constraint.

Record the old criterion, new criterion, reason, and evidence before grading against the revision. Keep stricter historical results visible. Never weaken a target merely to admit the current implementation.

## Decomposition and ownership

Choose workstreams from the discovered architecture rather than a fixed checklist.

For each candidate workstream, answer:

- Can it produce a useful artifact independently?
- Can a check isolate its behavior?
- Can a Critic judge it without unrelated context?
- Which files, schemas, interfaces, or runtime resources does it share?
- What must remain stable for other workstreams?

Parallelize only when ownership is disjoint and integration contracts are explicit. Prefer sequential work when changes touch shared state, schemas, global styles, authentication, rendering pipelines, transaction boundaries, configuration, or the same files.

Before delegation, snapshot repository or workspace state, using `git status` and relevant diffs when Git is present. Assign exact ownership. Tell Builders to preserve user changes and avoid files owned by another active workstream. Reconcile all changes as Lead; subagent completion is not integration.

## Round protocol

Run one useful hypothesis per round when possible:

1. **Select:** Choose the highest-priority failed gate or largest risk-weighted gap.
2. **Reproduce:** Capture the failure or baseline with a command, request, trace, screenshot, or deterministic manual procedure.
3. **Diagnose:** Separate the Critic's observed symptom from root cause. Gather discriminating evidence before selecting a fix.
4. **Build:** Apply the smallest coherent change that can close the gap.
5. **Run:** Exercise the changed path in its real execution environment where available.
6. **Verify locally:** Run targeted tests and inspect raw output.
7. **Critique independently:** Use a fresh, read-only Critic against the frozen criteria.
8. **Retest:** Run the credible regression surface, including already-passing required gates that the change could affect.
9. **Record:** Store the gap, evidence, change, result, regressions, and next gap concisely.
10. **Decide:** Continue only for another material, justified improvement.

Avoid batching unrelated fixes before critique; large batches make causal attribution and regression diagnosis weaker.

## Independent criticism

Use a newly spawned subagent or equivalent fresh context whenever the infrastructure permits. Do not use a transcript-inheriting fork as a blind Critic. Give the Critic only:

- the Goal and frozen Quality Bar;
- applicable repository rules;
- exact artifact, code, endpoint, screenshot, trace, or test locations;
- commands needed to reproduce the evidence;
- necessary environment facts and safety constraints.

Withhold Builder explanations, intended conclusions, prior scores, and suspected fixes. Randomize labels for A/B comparisons when practical. Ask the Critic to inspect rather than trust supplied claims.

Keep the Critic read-only. Treat this as prompt-level guidance unless the active Harness configuration or tool filter demonstrably prevents writes. When technical enforcement is unavailable, snapshot mutable workspace state before and after the review; reject the Critic's evidence if it edits the artifact, and disclose the isolation limitation. Require the Critic to return:

- criterion-by-criterion verdicts with observed evidence;
- the largest meaningful gap first;
- severity, confidence, and affected bar IDs;
- reproduction steps or artifact locations;
- missing evidence and possible measurement defects;
- `APPROVE`, `REJECT`, or `BLOCKED`, without editing the solution.

Do not equate Critic consensus with root-cause truth. A Critic is authoritative about a well-observed gap, not automatically about the implementation prescription.

When no fresh agent is available, or when neither fresh context nor artifact immutability can be demonstrated, strengthen executable and externally owned gates. Keep self-review separate in time and context, but label it non-independent. Cap the final verdict at `CONDITIONAL PASS` unless an independent acceptance mechanism itself fully determines the outcome and the user accepts that substitution.

## Evidence integrity

Prefer evidence in this order:

1. Direct observation of the real artifact under representative conditions.
2. Deterministic automated test of externally visible behavior.
3. Reproducible metric with environment, workload, sample size, and baseline.
4. Static analysis tied to a defined rule.
5. Structured manual inspection with named criteria.
6. Explanation or prediction, which never proves a pass alone.

For every check, retain:

- exact command or procedure;
- relevant environment and configuration;
- exit status and summarized raw result;
- artifact path when applicable;
- run count for flaky, concurrent, or performance behavior;
- whether the result predates the change.

Validate the harness. Confirm that a test fails on the known-bad case or otherwise distinguishes bad from good. Stabilize randomness, clocks, data, viewport, cache state, and ordering when they contaminate comparison. Never call a noisy measurement precise.

Use representative workloads. Measure distributions and worst relevant behavior when tails matter. Include warm and cold behavior when caching or compilation changes the result. Compare before and after in equivalent environments.

## Scoring and gap selection

Keep mandatory gates separate from scores. A good average cannot cancel a failed security, data-integrity, or correctness gate.

For each dimension, report:

| Field | Meaning |
| --- | --- |
| Status | `PASS`, `PARTIAL`, `FAIL`, or `BLOCKED` |
| Actual | Real measurement or concise observation |
| Target | Frozen threshold or anchored reference |
| Confidence | `high`, `medium`, or `low`, based on evidence quality |
| Trend | Better, unchanged, worse, or unknown versus baseline |

If a numeric score helps prioritization, use coarse anchored values and explain the anchors. Do not report decimals for subjective judgment.

Choose the next gap in this order:

1. Failed required gates with safety, security, data-loss, or correctness impact.
2. Failures that prevent valid measurement or use of the artifact.
3. Highest user-impact and likelihood combination.
4. Integration regressions and reliability tails.
5. Maintainability issues that materially block further safe improvement.
6. Cosmetic or marginal gains.

Consider tractability when two gaps have similar impact, but never use ease to outrank a mandatory gate.

## Regression and integration

Map every fix to its plausible blast radius. Run the focused reproduction first, then affected unit, integration, contract, end-to-end, build, lint, type, migration, security, performance, or visual checks.

After major parallel work, commission a fresh Integration Reviewer with the whole artifact and original bar. Ask it to find:

- inconsistent contracts, naming, state, errors, or visual language;
- duplicated or contradictory implementations;
- missing wiring and partial migrations;
- shared-resource conflicts and divergent patterns;
- regressions across workstream boundaries.

Authorize smoothing fixes, not an evidence-free redesign. Submit material smoothing changes through targeted criticism and regression again.

## Stopping and resource limits

Do not set a fixed round count. Stop when one of these is evidenced:

- all required criteria pass and the bar is reached;
- remaining improvements are marginal relative to cost and risk;
- a real external dependency, credential, environment, or user decision blocks progress;
- the next change would create unjustified safety or regression risk;
- the user interrupts;
- available time, context, compute, or agent capacity requires a handoff.

Treat a resource stop as a scheduling fact, not a quality claim. Run the safest useful final checks, preserve continuity state, list the next largest gap, and assign the verdict supported by current evidence.

## Safety and anti-gaming

- Use disposable databases, fixtures, accounts, queues, buckets, and credentials for tests.
- Inspect migration plans and backups; never test destructive recovery on real data.
- Do not deploy, rotate secrets, alter production state, or contact real users without explicit authority.
- Keep security controls intact. Never bypass authorization, TLS, validation, rate limits, or audit behavior merely to make a check pass.
- Never delete or weaken a test because it exposes a real requirement.
- Never tune a benchmark, threshold, dataset, viewport, or sample until the current result passes unless independent evidence proves the original measurement invalid.
- Never mock the boundary whose real behavior the criterion is intended to verify.
- Never catch, hide, or downgrade an error solely to improve output or metrics.
- Report warnings that affect correctness, security, compatibility, or future reliability.

## Method lineage

Adapt these principles rather than copying harness-specific prompt language:

- Matt Shumer, [How to Run a Gauntlet Loop](https://somethingbig.ai/gauntlet-loop)
- Matt Shumer, [Claude of Duty](https://github.com/mshumer/Claude-of-Duty)
- Matt Shumer, [original Claude of Duty prompt](https://github.com/mshumer/Claude-of-Duty/blob/main/prompt.md)

The transferable method is the independently judged evidence loop. Commands such as `/loop`, model-specific effort settings, and unlimited fan-out are not portable requirements.
