# U2 semantic base audit

[English](u2-base-audit.md) | 中文

此 reference 审计 proposed first upstream base 与 clean isolated custom source 及 exact live upstream target 的关系。它将 ancestry 和 semantic evidence 与之后的 explicit initialization operation 分开记录。

## DISPOSITION

Proposed base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e` 对于在 custom-origin ledger refinement 之后从 isolated source 执行 explicit base initialization 的 disposition 是 `ACCEPT`。它不是对 candidate merge 或 semantic conflict 的批准。

机器可读审计见 [`u2-base-audit.json`](../../../.upstream/evidence/u2-base-audit.json)。

## OBJECT IDENTITY

配置的 upstream URL 是 [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness)，ref 为 `refs/heads/master`，live target 是 `0a53fb55bea101816fa226bb964ae2bed71c343b`。clean isolated source 是 `u2/foundation`，位于 `597e71472371ad3082997eacdf9d78b6f3de4f43`，tree 为 `423387193a5130e8fe12149aabeb96f5ffd7ca9f`。

Proposed base 的 parents 是 `272ffffddd1efd541b7f5f5f16dfb2762dec69e5` 和 `aa6c361a972c8369148dea7380bb5c21c24e07ec`。其 tree 是 `53915efe4e2126cc7779b73dfc8a3bcec5318c44`，与 second-parent tree 相同；first-parent tree 是 `250af22971bc6d02926eb549f3c22adb9aa2fb11`。

## ANCESTRY

`git merge-base` 对 custom source 和 fetched target 都返回 proposed base。该 base 是两者的 ancestor。Repository 不是 shallow，任何 source 都不依赖 replace ref，base 和 target 都解析为 commit objects。

因此该 base 是有效的 analytical common ancestor。Explicit acceptance 基于这些 object facts 及下方的 source-origin review，而不是只根据 merge-base 推断。

## UPSTREAM CHRONOLOGY

Target 有两个 proposed base 的 direct children：merge commit `060070203f1686592a69a2f2e5b139793203a596` 修改 195 个 files，`f47b1ecac271a74a82ed0b055f1e06f8cd173b6c` 修改 113 个 files。之后 first-parent chronology 到达 webworker、subprocess、documentation、CI、session、webhook 等 upstream areas，完整记录在 JSON artifact 中。

该 topology 说明 target 是一个在 base 之后立即包含 parallel work 的 large release lineage，而不是 small linear patch set。

## PATH AND PATCH COMPARISON

关闭 rename detection 后，current custom source 相对于 proposed base 修改 1,641 个 paths，upstream target 修改 7,202 个 paths，其中 743 个 path names 共享。这些 counts 用于确定 review scope，不决定 behavioral equivalence。

Base 之后有 21 个 custom commits，其中 20 个是 non-merge commits；upstream 有 1,313 个 commits，其中 953 个是 non-merge commits。`git rev-list --cherry-pick --no-merges` 标记 0 个 equivalent patches。因此 custom changes 被明确视为 origin material，而不是假定已存在于 upstream。

## CUSTOM ORIGIN

Custom origin inventory 覆盖 security 和 CLI policy、runtime audit controls、session 和 durable data、compaction 和 replay、workflow、credentials 和 OAuth、readiness、persistent bash、updater state 以及 U2 evidence。JSON artifact 的每个 commit record 都包含 changed-file counts、path groups、semantic area、related invariant 或 evidence references、risk 和 classification。

首批 custom commits `6454e327…` 和 `bd45b8dc…` 是 base 的 parallel direct children。Commit `87eae4ba…` merge 了两条 branches；之后 first-parent chain 携带 phase controls、provider credentials、compaction、runtime diagnostics、persistent bash、updater fixes 以及截至 `597e7147…` 的 U2 evidence。受保护的 security、durable-data、workflow 和 control-plane areas 仍需 manual reconciliation。

## POLICY INPUTS

Refined patch ledger 有 8 个 active entries，覆盖 compaction/session recovery、fail-closed security/CLI policy、durable session 和 replay data、workflow 和 jobs、readiness evidence、credentials 和 OAuth、persistent bash 以及 updater control plane。Custom invariant manifest 有 9 个 active entries，migration manifest 标识 durable session schema paths，protected-path policy 覆盖 critical agent-loop、session、compaction、workflow、sandbox、credential、CLI、package、lock 和 control-plane paths。

这些 documents 的 hashes 位于 audit artifact 中。Ledger refinement 记录在 `86a73d4d8e`，SHA-256 为 `6d2235a0e428e91cb7cee497235de385e1edaadb57ad8c2d69c4425fb01c18ce`；initialization 和 fresh analysis 必须使用该 policy change 之后的 clean source tuple。

## ACCEPTANCE FENCE

Base disposition 允许从 clean isolated branch 执行 explicit initialization command。它不允许导入 1,313 个 upstream commits、自动解决 protected paths、创建 verified candidate 或改变 `master`。

Custom-origin reconstruction、patch-ledger refinement、base initialization 和后续 evidence fixes 均已记录。Accepted base 仅限于 analytical initialization；后续 U2 risk 和 verification gates 仍阻止 candidate integration 与 promotion。
