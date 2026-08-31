# Traceability and Drift

## Load when

Load when work must connect problem, requirement, design, plan, implementation, test, result, or gap; when auditing drift; when a material change crosses boundaries; or when deterministic checks need relationship data.

## Purpose

Maintain enough bidirectional traceability to explain why work exists and prove what satisfies it, while keeping T0/T1 changes free from ceremonial matrices.

## Questions answered

- How much traceability does this tier and risk require?
- Which engineering artifacts should be related?
- How are orphan requirements, unexplained code, missing tests, and drift represented?
- What can a deterministic checker prove, and what still requires judgment?
- When may a trace or gap be closed?

## Do not load when

Do not create a traceability matrix for a T0 edit whose request, diff, and focused check already form a complete evidence chain. Do not mistake a link or matching ID for proof of behavior.

## Canonical chain

For material work, maintain the applicable path:

```text
PROBLEM
  -> USE CASE / WORKFLOW
  -> REQUIREMENT / RULE / ACCEPTANCE
  -> SPEC / ADR
  -> EXECPLAN / MILESTONE
  -> TASK
  -> CODE / CONFIG / MIGRATION / DOCUMENT
  -> TEST / PROCEDURE
  -> RESULT
  -> GAP / EVOLUTION INPUT
```

Not every element applies. Omit with a clear reason rather than inventing an artifact.

## Proportional depth

- **T0:** user request/target, diff or artifact, and focused check are enough; no persistent matrix.
- **T1:** task outcome links to changed surface and focused/local regression evidence.
- **T2:** important acceptance and rules link to components/contracts, tasks, and public-boundary/regression evidence.
- **T3:** maintain bidirectional links through requirements, SPEC/ADR, ExecPlan/milestones, tasks, implementation, tests/results, risks, and gaps.
- **T4:** T3 plus control ownership, authority decisions, containment/recovery, release evidence, and re-audit linkage.

Escalate detail for security, data migration, regulation, externally shared contracts, or a broad blast radius even when the change is small.

## Relationship record

When a matrix or machine-readable index is justified, each relationship records:

```text
source_id and source_ref
target_id and target_ref
relationship meaning
status
evidence_ref
confidence or limitation
```

Relationship meanings should be explicit verbs such as `defines`, `constrains`, `implements`, `verifies`, `supersedes`, `depends_on`, `observes`, `contradicts`, or `remediates`. They are descriptive, not another shared enum in `contracts.json`.

Prefer links in the artifact that owns the relationship. Avoid copying requirement prose into SPEC, task, or tests. Keep stable IDs where they reduce ambiguity; trivial work does not need synthetic IDs.

## Coverage questions

Inspect both directions:

- Does every required product behavior have a technical/implementation and evidence path?
- Does every material code/config/schema change have an approved origin or an explicit gap/maintenance reason?
- Does every required acceptance criterion have a current verification result?
- Do ADR and SPEC decisions still match the connected architecture and deployment?
- Do tests exercise the boundary they claim, and would a known-bad case fail?
- Do open gaps, risks, conditions, and follow-up debt have an owner/route/trigger?

An orphan is a signal to investigate, not automatic proof of a defect. Generated code, framework plumbing, defensive maintenance, or exploratory work may have legitimate origins outside a product requirement; record the actual reason.

## Drift semantics

Use the following meanings consistently:

- `documented_not_implemented`: expected capability has no connected implementation evidence;
- `implemented_not_documented`: material observed behavior has no current approved/maintenance origin;
- `behavior_differs_from_spec`: public or runtime behavior contradicts the technical expectation;
- `tests_missing`: a required behavior, invariant, failure, or regression surface lacks adequate evidence;
- `obsolete_requirement`: current evidence challenges the legitimacy of the expectation and requires product decision;
- `architecture_drift`: connected boundaries, dependencies, data ownership, contracts, deployment, or ADR state diverge;
- `state_drift`: plan, task, backlog, ledgers, and runtime pointer disagree;
- `gate_drift`: stage/activity advancement lacks current gate evidence;
- `scope_drift`: implementation or request exceeds the approved goal;
- `instruction_drift`: target scope was handled without current applicable guidance;
- `behavior_drift`: runtime differs from the behavior represented by current code/tests;
- `ambiguous_drift`: evidence is insufficient to classify safely.

[Session Recovery](12-session-recovery.md) applies drift to continuation; [Audit and Evolution](13-audit-evolution.md) owns formal gap and remediation routing.

## Deterministic checking

A traceability checker may prove structural facts:

- IDs and referenced paths exist and are unique where required;
- relationship endpoints resolve;
- required fields are present;
- no forbidden status transition occurred;
- every required acceptance ID has at least one evidence reference;
- no closed gap points only to missing/stale evidence.

For project-level requirement reviews, `evals/requirements.json` uses schema v2 review checks that cite one exact `evals/reviews.jsonl#RECORD-ID`. The review ledger is append-only and typed: observation/record times, scope, procedure and execution status, result/freshness, reviewer and producer identities, independence class, subject IDs, exact source refs, evidence, limitations, and supersession. A qualifying review is both the latest record in its stream and the latest review naming that subject across every stream; it is `EXECUTED/PASS/CURRENT`, meets the check's required independence, names the requirement, and covers exactly its evidence targets. A later negative re-audit therefore invalidates an older PASS even if it uses another review ID. `INDEPENDENT` is rejected when reviewer and producer identities overlap.

The source revision is not a free-form Git SHA. It hashes a canonical projection of the requirement semantics (omitting only the circular review-record locator) plus a deterministic manifest of the reviewed files. Generated caches and repository metadata are excluded. Changing the requirement, check semantics, or any reviewed artifact invalidates the prior PASS and requires an appended superseding review; a label, old PASS, or arbitrary existing file never qualifies.

It cannot prove that a requirement is correct, code truly implements it, a test is behaviorally adequate, or risk is acceptable. Those require inspection and verification. Keyword presence is never a behavioral oracle.

## Change and closure

When a requirement, ADR, schema, contract, task, or test changes, update links in the owning artifacts and mark affected evidence stale until reverified. Do not silently point an old PASS at a new version.

Close a gap or relationship obligation only when the expected source is current, implementation is connected, the applicable public boundary and regression evidence pass, residual risk is correctly dispositioned, and audit/revalidation triggers are satisfied. Preserve superseded links and results in history rather than erasing them.
