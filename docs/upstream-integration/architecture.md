# Upstream integration architecture

English | [中文](architecture.zh.md)

This reference describes the ownership and data flow of the `dsh update-v2` updater. Package-level API details live in [`@deepseek-ai/dsh-upstream-reconciliation`](../../packages/runtime-diagnostics/upstream-reconciliation/README.md).

## Ownership

The custom repository owns its branch, policy files, accepted base, patch ledger, migration inventory, critical invariant manifest, validation commands, and promotion decision. Upstream supplies source commits and is never an authority over those custom records.

`apps/cli` owns command parsing and terminal or JSON presentation. The boot-free reconciliation package owns validation, Git operations, durable state, evidence, and lifecycle rules.

## Control-plane records

`.upstream/config.json` is validated configuration. `.upstream/base.json` is the explicit accepted-base record. `.upstream/state.json` records one integration lifecycle. `.upstream/invariants.json`, `.upstream/patch-ledger.json`, `.upstream/protected-paths.json`, and `.upstream/migrations.json` define custom review inputs.

`.upstream/evidence/` stores immutable analysis and validation artifacts. `.upstream/history/` stores lifecycle history. `.upstream/lock.json` serializes updater mutations, and `.worktrees/upstream-v2/` contains owned candidate worktrees.

## Analysis flow

The updater validates the source URL and full ref, fetches the target object, records its exact commit, resolves the analytical comparison base, and computes commit, path, package, schema, semantic, and risk reports.

The comparison base is a common ancestor only when the accepted base is absent. Once a base is initialized, both compared heads must descend from that exact accepted commit. Analysis writes evidence but does not change custom Git refs.

## Candidate flow

Candidate creation acquires a nonce-bearing lock, checks root cleanliness and identity, creates an owned branch and worktree, simulates the merge, and stops on critical policy or conflict findings. A successful merge records prospective base metadata in the candidate before validation.

Validation runs the custom gate definitions with bounded processes, a temporary credential-free home, a scrubbed environment, and disabled package-manager install scripts. The candidate becomes eligible for promotion only when all required gates and evidence freshness checks pass.

## Promotion and rollback

Promotion rechecks the exact source, custom head, candidate commit, validation manifest, root branch, and clean worktree, creates a compare-and-swap rollback anchor, then fast-forwards the custom branch. The accepted base is advanced only after the promoted candidate is verified.

Rollback checks the generated anchor and exact two-parent merge, then creates ordinary revert commits. It does not reset, force-move, or overwrite the custom branch. See the [recovery reference](recovery.md) for interrupted-operation handling.

## Security boundary

The updater provides repository evidence and lifecycle fencing, not hostile-code isolation. Candidate validation can access host resources allowed to its process; production use requires a separately approved operating-system or remote sandbox. The complete threat scope is in the [upstream reconciliation threat model](../security/upstream-reconciliation-threat-model.md).
