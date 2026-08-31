# Upstream Reconciliation Threat Model

English | [中文](upstream-reconciliation-threat-model.zh.md)

This reference scopes the security claims for `dsh update-v2`. The updater treats upstream content as untrusted source code and never treats an upstream commit as authority over custom policy, durable records, or promotion decisions.

## Scope and trust assumptions

The protected assets are the custom branch, the accepted upstream base, reconciliation configuration and policy, custom invariant tests, candidate worktrees and branches, evidence, credentials available to the host, and the Git history used for promotion and rollback.

The Git executable, the host kernel, the authenticated operator, and the repository root selected by the operator are trusted prerequisites. Upstream commits, fetched refs, candidate source files, package scripts, test configuration, subprocess output, and mutable evidence files are untrusted. A Git worktree, Node process, temporary home, or environment scrub is not an operating-system security boundary.

## Threats and controls

| Threat | Control | Residual risk | Evidence |
| --- | --- | --- | --- |
| A source URL or ref selects an unexpected history. | Configuration accepts only approved URL protocols and full heads/tags refs; every fetch records the exact object ID; an initialized base is bound to the configured source tuple and must be an ancestor of both compared heads. | A trusted operator can still approve an unwanted source or repository. | Source-validation, exact-fetch, ancestry, and changed-source tests. |
| Upstream replaces the updater's control plane or weakens an invariant. | `.upstream` and generated divergence records are protected paths; candidate checks compare custom-owned manifests and critical invariant tests byte-for-byte; protected changes stop before candidate creation. | A new policy file not covered by the configured document set requires policy review. | Control-plane replacement and missing-invariant tests. |
| Textual or semantic overlap silently changes custom behavior. | `merge-tree` simulation, package and durable-schema impact, protected-path risk, semantic-overlap classification, and manual conflict handling stop critical changes. | Static path analysis cannot prove behavioral equivalence. | Merge simulation and protected session-overlap tests. |
| Upstream weakens validation or executes an unexpected install action. | Gate command definitions come from the custom manifest; package metadata, lockfiles, security paths, critical invariant tests, and canonical control files are protected; the updater does not install dependencies or run package lifecycle installation. | Validation executes candidate source and existing package scripts; it is not a full hostile-code sandbox. | Gate evidence, control-plane comparison, and package-risk classification. |
| A candidate or evidence record becomes stale or is substituted. | Evidence binds custom/base/upstream/candidate IDs, policy digests, analysis and validation digests, toolchain identity, branch/worktree identity, and clean state; verification recomputes these facts. | An operator who controls both the repository and evidence can replace both records. | Stale candidate, tampered gates, and exact-candidate tests. |
| Concurrent or suspended operations delete or overwrite another operation's resources. | An exclusive nonce-bearing lock is checked before durable mutations; promotion fast-forwards the exact candidate; candidate branch deletion uses an expected-object compare; rollback refuses branch movement. | Filesystem lock checks still have a small check-to-write race without an `openat`-style transaction. | Lock contention, candidate ownership, and rollback movement tests. |
| Rollback discards unrelated custom work or reverts the wrong merge. | Rollback requires the generated anchor, exact promoted candidate, exact metadata parent, and a two-parent merge whose first parent is the recorded custom head; it creates a revert commit and never resets the branch. | Runtime or external durable data migrations need separate rollback procedures. | Full promotion/rollback lifecycle and arbitrary-anchor refusal tests. |
| A configured path escapes the repository or redirects writes through a symlink. | Relative-path validation rejects traversal and Git metadata paths; existing root, parent, leaf, state, evidence, history, worktree, and candidate components are checked for symlinks before use. | A symlink can be introduced after a check and before a filesystem operation on platforms without no-follow descriptor APIs. | Path traversal, worktree symlink, and candidate path checks. |
| Validation exposes host credentials or user configuration to candidate code. | Gate processes use argv-only execution, bounded output and time, a temporary home, scrubbed credential-shaped variables, isolated package-manager configuration, disabled install scripts, and disabled Git prompts/config injection. | Candidate code can still access any host filesystem or network resource permitted to the process; OS-level confinement remains a deployment requirement. | Environment-scrubbing and bounded-process tests; Linux sandbox gates remain separate evidence. |

## Operator rules

An absent base requires an explicit initialization proposal and confirmation. `check` and `dry-run` fetch and analyze without creating a candidate. Candidate creation requires a clean custom worktree, an accepted base, a fixed target SHA, and policy-compatible risk. Promotion requires explicit confirmation and a passing validation record. The first real reconciliation records divergence evidence and remains blocked until the base is initialized; it does not promote the custom branch.

The updater does not add or rewrite the configured `origin` remote, perform an implicit pull, reset, rebase, stash, force-push, `ours`/`theirs` resolution, or merge strategy override. A conflict or missing required gate is a durable stop requiring operator review.

## Security boundary

This model supports evidence-scoped repository reconciliation, not arbitrary upstream-code execution against a hostile host. Production use of candidate validation requires an operating-system or remote sandbox that limits filesystem, network, process, and credential access. The updater records whether repository gates pass, but it does not turn a passing candidate into a signed release or establish upstream authenticity.
