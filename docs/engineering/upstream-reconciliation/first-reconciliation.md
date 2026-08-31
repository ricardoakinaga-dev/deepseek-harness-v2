# First upstream reconciliation

English | [中文](first-reconciliation.zh.md)

This reference records the first repository-level `dsh update-v2` analysis against the configured original upstream. It is an evidence summary, not approval to initialize a base or promote a candidate.

## EXECUTIVE SUMMARY

The analyzer inspected custom HEAD `0031f8902e21fa8cca8ff2b63c4aed44a7ee730a`, upstream target `0a53fb55bea101816fa226bb964ae2bed71c343b` at `refs/heads/master`, and analytical comparison base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`.

The integrated upstream base is uninitialized. The recorded result is `INITIALIZATION_REQUIRED` with aggregate risk `CRITICAL`; no candidate branch, candidate worktree, promotion, or base initialization was created.

The custom checkout remains on `master` with the unrelated SAT-003 worktree changes preserved. The dirty checkout and the scale of the upstream divergence make candidate creation in this checkout ineligible until an explicitly authorized clean source is available.

## Scope and method

The check fetched the configured source through the updater, bound the full ref to its exact commit, compared both histories, classified changed paths, calculated package and durable-schema impact, evaluated protected and semantic overlap, planned deterministic integration waves, and persisted hash-bound evidence with a reusable analysis cache identity.

The operation did not pull into `master`, change `origin`, infer an accepted base, create a worktree, run candidate code, or promote a ref. The analytical common ancestor is a comparison point only.

## Exact relationship

- Custom-only commits: 10.
- Upstream-only commits: 1,313.
- Custom changed files from the comparison base: 1,124.
- Upstream changed files from the comparison base: 7,202.
- Overlapping paths: 563.
- Integrated base: not initialized.

The configured source is the original upstream URL recorded in `.upstream/config.json`; the fetched object identity is recorded in the generated evidence manifest.

## Custom adaptation ledger

The reconciliation package preserves custom policy through an explicit integrated-base record, a patch ledger, protected-path policy, migration inventory, critical invariant manifest, and generated evidence. These documents are inputs to analysis and are not replaced by upstream content.

The local implementation adds package-impact analysis, exact source and candidate identity checks, merge-tree simulation, semantic-risk classification, candidate worktrees, durable locks, validation evidence, promotion fencing, ordinary rollback, and recovery-aware cleanup.

## Custom invariants and high-risk areas

The control plane under `.upstream/`, generated reconciliation evidence, session and durable-schema paths, security or isolation paths, critical invariant tests, and custom runtime integration paths are treated as custom-owned. Upstream changes touching these areas require review and can stop the candidate before mutation.

The first report classifies the relationship as critical because the accepted base is absent and the histories contain a large upstream-only delta with broad path overlap. Static classification does not establish behavioral equivalence.

## Evidence and references

The machine-readable report is [`delta.json`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.json); the detailed delta is [`delta.md`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.md); and the hash-binding record is [`manifest.json`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/manifest.json).

The package contract is [`@deepseek-ai/dsh-upstream-reconciliation`](../../../packages/runtime-diagnostics/upstream-reconciliation/README.md), the operator workflow is [`upstream-integration/README.md`](../../upstream-integration/README.md), and the security scope is [`upstream-reconciliation-threat-model.md`](../../security/upstream-reconciliation-threat-model.md).

## Outcome and next action

This first attempt is non-promoting and complete at the analysis stage only. A human with authority must review the proposed base and provide a clean, explicitly selected source before `--initialize` can be used.

The next safe action is to inspect the persisted evidence with `dsh update-v2 --status` or `dsh update-v2 --report`. Candidate creation, validation, promotion, and rollback remain unavailable for this uninitialized real relationship.
