# Upstream integration operations

English | [中文](operations.zh.md)

This reference defines the safe command sequence and stop conditions for `dsh update-v2`. Commands default to the current repository unless `--root` is supplied.

## Inspect and analyze

`dsh update-v2 --status` reads local state without fetching or writing. It reports the branch, custom head, accepted base, candidate identity, evidence identity, and dirty state.

When an exact upstream target has previously been fetched, status also reports that latest known target, the commit count when the histories are directly comparable, update availability, and the custom invariant manifest version and active-entry count. It never refreshes the target; use `--check` for that.

`dsh update-v2 --check` fetches the configured full ref and persists exact analysis. It does not create a branch, worktree, merge commit, or accepted base.

`dsh update-v2 --dry-run` performs the same exact analysis and adds a non-mutating `merge-tree` simulation. `dsh update-v2 --report` renders the latest persisted report.

Use `--upstream <url>` and `--ref <full-ref>` only with `--check` or `--dry-run` when comparing an explicitly selected source. The updater does not rewrite the configured `origin` remote.

## Initialize the base

Initialization is required when `.upstream/base.json` has no accepted commit. Review the proposed common ancestor, exact source tuple, delta, risk, and worktree state before running `dsh update-v2 --initialize --yes`.

Initialization records a reviewed base and does not create a candidate. If the source tuple changes, the base must be reviewed again; the engine does not silently reuse a base from another source.

## Create and verify a candidate

Run `dsh update-v2` only from a clean custom checkout with an accepted base and approved risk. The updater acquires its lock, creates an owned branch and worktree, simulates the merge, and preserves a conflict bundle when the merge cannot be completed.

Use `dsh update-v2 --resume <id>` for an existing integration and `dsh update-v2 --verify-candidate <id>` after candidate changes or a long pause. Verification refuses moved refs, changed policy inputs, dirty candidate state, missing evidence, and tampered gate records.

A failed gate is evidence, not permission to promote. Review the gate output and the candidate state, then use `--abort` or an explicitly authorized repair workflow.

## Promote

Run `dsh update-v2 --promote --yes` only after the candidate is `VERIFIED`. Promotion requires a clean root, the configured branch, unchanged custom and upstream identities, fresh validation, exact candidate ownership, and a generated rollback anchor.

Promotion fast-forwards the configured custom branch and advances `.upstream/base.json` only after the promoted candidate contains the prospective base metadata. If post-merge record writing fails, the state remains recoverable and the command reports the rollback anchor.

## Abort and rollback

Run `dsh update-v2 --abort` for an unpromoted candidate after checking the recorded branch and worktree ownership. Evidence remains for review.

Run `dsh update-v2 --rollback <generated-anchor> --yes` for a promoted integration. The ref must be the generated `refs/dsh/pre-upstream-update/<integration-id>` anchor; rollback creates ordinary revert commits and refuses a moved or unrelated anchor.

## Stop conditions

Stop on a dirty worktree, absent base, critical or high residual risk, textual conflict, semantic overlap requiring review, missing gate, stale evidence, moved ref, lock ownership mismatch, protected-path change, or unexpected source identity.

Do not delete `.upstream/` records, edit generated evidence to make it pass, use `git reset`, use `ours` or `theirs`, stash unrelated work, or continue after a critical error without a new explicit decision.
