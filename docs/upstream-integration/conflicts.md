# Upstream integration conflicts

English | [中文](conflicts.zh.md)

This reference classifies the conflict findings produced by `dsh update-v2` and defines the required operator response. A clean Git result does not prove that custom behavior remains intact.

## Textual conflicts

Git merge conflicts are retained in the candidate worktree and recorded under the integration evidence directory. The updater does not choose `ours`, `theirs`, a merge strategy, or an automatic textual resolution.

Inspect the conflict paths, source and custom commits, protected-path findings, and generated delta before making any manual change. Keep the candidate isolated while resolving an approved conflict.

## Semantic conflicts

Semantic findings cover custom/upstream overlap in session or durable data, security or isolation, providers, workflows, public APIs, migrations, control-plane records, and critical invariant tests. They can stop a candidate without a textual conflict.

Resolve a semantic finding by updating the custom patch ledger, policy, migration plan, or source code in the candidate and recording the decision in review evidence. The updater does not infer behavioral equivalence from a passing merge.

## Protected paths

`.upstream/`, generated evidence, configured policy records, critical invariant tests, and other custom-owned paths are protected. An upstream replacement is a critical finding and prevents candidate creation until the custom owner explicitly reviews the source.

Do not copy upstream control-plane files over custom records or delete a finding to unblock the lifecycle.

## Supply-chain findings

Package metadata, lockfiles, lifecycle scripts, security paths, and validation definitions are treated as supply-chain-sensitive. Candidate validation disables package-manager install scripts and does not install dependencies as part of reconciliation.

Candidate execution remains a host-process activity rather than an operating-system sandbox. Hostile or untrusted upstream code requires a separately approved sandbox before production evaluation.

## Resolution and evidence

After an approved manual resolution, rerun the candidate analysis and validation so the evidence binds the resulting candidate commit. If the conflict cannot be reviewed safely, run `dsh update-v2 --abort`; the evidence is retained.

The [threat model](../security/upstream-reconciliation-threat-model.md) defines residual risks, and the [operations reference](operations.md) defines promotion prerequisites.
