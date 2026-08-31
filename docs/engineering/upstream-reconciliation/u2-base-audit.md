# U2 semantic base audit

English | [中文](u2-base-audit.zh.md)

This reference audits the proposed first upstream base against the clean isolated custom source and the exact live upstream target. It records ancestry and semantic evidence separately from the later explicit initialization operation.

## DISPOSITION

The proposed base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e` is `ACCEPT` for explicit base initialization from the isolated source after custom-origin ledger refinement. It is not an approval of any candidate merge or semantic conflict.

The machine-readable audit is [`u2-base-audit.json`](../../../.upstream/evidence/u2-base-audit.json).

## OBJECT IDENTITY

The configured upstream URL is [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness), ref `refs/heads/master`, and the live target is `0a53fb55bea101816fa226bb964ae2bed71c343b`. The clean isolated source is `u2/foundation` at `597e71472371ad3082997eacdf9d78b6f3de4f43` with tree `423387193a5130e8fe12149aabeb96f5ffd7ca9f`.

The proposed base is a commit with parents `272ffffddd1efd541b7f5f5f16dfb2762dec69e5` and `aa6c361a972c8369148dea7380bb5c21c24e07ec`. Its tree is `53915efe4e2126cc7779b73dfc8a3bcec5318c44`, equal to the second-parent tree; the first-parent tree is `250af22971bc6d02926eb549f3c22adb9aa2fb11`.

## ANCESTRY

`git merge-base` returns the proposed base for the custom source and the fetched target. The base is an ancestor of both sources. The repository is not shallow, neither source depends on a replace ref, and both the base and target resolve to commit objects.

The base is therefore a valid analytical common ancestor. The explicit acceptance is based on these object facts plus the source-origin review below; it is not inferred from a merge-base result alone.

## UPSTREAM CHRONOLOGY

The target has two direct children of the proposed base: merge commit `060070203f1686592a69a2f2e5b139793203a596`, which changes 195 files, and `f47b1ecac271a74a82ed0b055f1e06f8cd173b6c`, which changes 113 files. The first-parent chronology then reaches webworker, subprocess, documentation, CI, session, webhook, and other upstream areas recorded in the JSON artifact.

This topology confirms that the target is a large release lineage with parallel work immediately after the base. It is not treated as a small linear patch set.

## PATH AND PATCH COMPARISON

With rename detection disabled, the current custom source changes 1,641 paths from the proposed base, the upstream target changes 7,202 paths, and 743 path names are shared. The counts select review scope; they do not decide behavioral equivalence.

The histories contain 21 custom commits after the base, including 20 non-merge commits, and 1,313 upstream commits, including 953 non-merge commits. `git rev-list --cherry-pick --no-merges` marks 0 equivalent patches. Custom changes therefore remain explicit origin material rather than being assumed to exist upstream.

## CUSTOM ORIGIN

The custom origin inventory covers security and CLI policy, runtime audit controls, session and durable data, compaction and replay, workflow, credentials and OAuth, readiness, persistent bash, updater state, and U2 evidence. Each commit record includes changed-file counts, path groups, semantic area, related invariant or evidence references, risk, and classification in the JSON artifact.

The first custom commits `6454e327…` and `bd45b8dc…` are parallel direct children of the base. Commit `87eae4ba…` merges those branches, and the later first-parent chain carries phase controls, provider credentials, compaction, runtime diagnostics, persistent bash, the updater fixes, and this U2 evidence through `597e7147…`. Protected security, durable-data, workflow, and control-plane areas remain manual-reconciliation material.

## POLICY INPUTS

The refined patch ledger contains eight active entries covering compaction/session recovery, fail-closed security/CLI policy, durable session and replay data, workflow and jobs, readiness evidence, credentials and OAuth, persistent bash, and the updater control plane. The custom invariant manifest has nine active entries, the migration manifest identifies the durable session schema paths, and the protected-path policy covers critical agent-loop, session, compaction, workflow, sandbox, credential, CLI, package, lock, and control-plane paths.

These documents are hashed in the audit artifact. The ledger refinement is recorded at `86a73d4d8e` with SHA-256 `6d2235a0e428e91cb7cee497235de385e1edaadb57ad8c2d69c4425fb01c18ce`; initialization and fresh analysis must use the clean source tuple after that policy change.

## ACCEPTANCE FENCE

The base disposition permits the explicit initialization command from the clean isolated branch. It does not permit importing the 1,313 upstream commits, resolving protected paths automatically, creating a verified candidate, or changing `master`.

Custom-origin reconstruction, patch-ledger refinement, base initialization, and the follow-up evidence fixes are recorded. The accepted base remains limited to analytical initialization; candidate integration and promotion remain blocked by the later U2 risk and verification gates.
