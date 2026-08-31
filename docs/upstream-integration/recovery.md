# Upstream integration recovery

English | [中文](recovery.zh.md)

This reference explains recovery for interrupted, stale, conflicted, or promoted `dsh update-v2` integrations. Recovery preserves evidence and avoids destructive Git ref changes.

## Inspect the recorded state

Start with `dsh update-v2 --status` and inspect `.upstream/state.json`, the integration history, and the evidence manifest named by the state. Confirm the custom branch, custom HEAD, upstream target, candidate branch, candidate worktree, lock owner, and evidence directory.

Do not remove a lock, branch, worktree, or evidence directory until ownership and the recorded operation have been checked. A stale-looking resource can belong to a live operation.

## Resume or verify

Use `dsh update-v2 --resume <id>` when the candidate resources still belong to the recorded integration and the operation can continue. Use `dsh update-v2 --verify-candidate <id>` to recompute identities and validation freshness.

Verification fails closed when the source moved, the custom head changed, the accepted base changed, a policy input changed, the candidate is dirty, or an evidence file was substituted. Repair the cause in the candidate and produce fresh evidence; do not edit the old manifest.

## Abort

Use `dsh update-v2 --abort` for an unpromoted candidate that should not continue. The updater checks branch and worktree ownership, removes only its candidate resources, writes an aborted state, and preserves analysis and gate evidence.

If cleanup itself fails, the state remains stale with the cleanup error so a human can inspect the exact path. Do not delete unrelated worktrees or branches to force cleanup.

## Promotion interruption

If promotion reaches the custom commit but cannot finish recording state, retain the reported rollback anchor and inspect the exact branch and base records. Rerun promotion only after identity and evidence checks pass; otherwise use the generated rollback path.

Promotion never overwrites the custom branch with a reset. The rollback anchor identifies the exact pre-promotion custom HEAD and is required for safe rollback.

## Rollback

Use `dsh update-v2 --rollback <generated-anchor> --yes` only for the exact promoted integration. The updater verifies the anchor, the two-parent merge, the metadata parent, the configured branch, and a clean root before creating ordinary revert commits.

Rollback can itself stop on a conflict or moved ref. Preserve the in-progress Git state for manual inspection and follow the repository's normal conflict recovery procedure; never reset the branch to the anchor.

## Stale locks and abandoned resources

A lock contains an integration identity, process identity, host, and timestamp. A different owner causes an immediate stop. Resource cleanup uses expected branch objects and recorded worktree paths, so a moved resource is preserved for review.

The [operations reference](operations.md) lists the normal command sequence, and the [conflict reference](conflicts.md) covers manual conflict handling.
