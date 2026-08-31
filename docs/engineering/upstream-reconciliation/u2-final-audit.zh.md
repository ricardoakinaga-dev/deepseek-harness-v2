# U2 upstream reconciliation final audit

[English](u2-final-audit.md) | 中文

此 reference 是 U2 的最终本地审计，覆盖 dirty-state isolation、base initialization、fresh analysis、deterministic wave review、candidate rejection 和 recovery evidence。

## FINAL VERDICT

U2 结论是 `BLOCKED`，source 状态是 `NOT_ELIGIBLE_FOR_PROMOTION`。Accepted analytical base 已记录，但真实 candidate operation 以 fail-closed 的 `REJECTED` 结束；不存在 candidate branch、candidate worktree、candidate merge commit、verification result 或 promotion。

机器可读最终记录见 [`u2-final-manifest.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/u2-final-manifest.json)。Wave record 见 [`u2-wave-review.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/u2-wave-review.json)。

各 wave 的记录保存在 `waves/W1.json` 至 `waves/W9.json`；其 SHA-256 值记录在 final manifest 中。被 blocked 的 behavior-differential record 和已完成的 adversarial findings 也保存在 final manifest 旁边。

任何 U2 evidence 都不授权 provider traffic、production execution、native-platform qualification、signing、publication、deployment、retention deletion 或 promotion。

## ISOLATION AND SOURCE

Original checkout `/home/ricardo/Área de trabalho/deepseek-harness-v2` 仍在 `master`，位于 `3a7f0ca778b606b484fe2961d2a6ff764d17d201`，tree 为 `d9f68b27aa7d4c53aaf5167c5a74f0e29dfc1d70`。Baseline snapshot 有 236 个 dirty paths，其中 187 个分类为 SAT-003 scoped，49 个为 generated paths；没有 U2 path 被归入该 dirty set。

Isolated source 是 `/tmp/dsh-u2-20260831-clean` 的 `u2/foundation`。Candidate-attempt source tuple 是 custom HEAD `597e71472371ad3082997eacdf9d78b6f3de4f43`、tree `423387193a5130e8fe12149aabeb96f5ffd7ca9f`、integrated base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e` 和 upstream target `0a53fb55bea101816fa226bb964ae2bed71c343b`。

没有对 original checkout 执行 reset、stash、cleanup、checkout 或其他修改。最终 master observation 仍是 branch `master`、HEAD `3a7f0ca778b606b484fe2961d2a6ff764d17d201`，观察时有 240 个 dirty paths；该 count 可能随独立 SAT-003 activity 改变，但 master object identity 未改变。

Baseline closure 是 [`u2-baseline-closure.zh.md`](u2-baseline-closure.zh.md)。它记录 clean control results，并将 SAT-003 build、hygiene、documentation 和 dirty-readiness findings 归还给其 owner，而不是将它们作为 candidate passes。

## BASE ACCEPTANCE

配置的 upstream 是 [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness) 的 `refs/heads/master`，fetch 得到 `0a53fb55bea101816fa226bb964ae2bed71c343b`。Semantic base audit 是 [`u2-base-audit.zh.md`](u2-base-audit.zh.md)。

Accepted base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e` 是 isolated custom source 与 fetched target 的 exact common ancestor。它是 full commit，没有 replace-ref 或 shallow-history condition；其 tree 是 `53915efe4e2126cc7779b73dfc8a3bcec5318c44`，等于 second-parent tree，而 first-parent tree 是 `250af22971bc6d02926eb549f3c22adb9aa2fb11`。

Custom-origin review 在 candidate-attempt source 中发现 21 个 custom-only commits、20 个 non-merge custom commits、1,313 个 upstream-only commits 和 953 个 upstream non-merge commits。Git patch equivalence 将 0 个 non-merge patches 标为 equivalent。Refined ledger 有 8 个 active custom entries，覆盖 compaction、security、session、workflow、release evidence、credentials、persistent bash 和 updater control-plane decisions。

Initialization 使用 explicit command `pnpm exec tsx apps/cli/src/bin.ts update-v2 --initialize --yes --json --root /tmp/dsh-u2-20260831-clean` 完成。[`base.json`](../../../.upstream/base.json) 记录 accepted base 和 initialization 使用的 source HEAD；它没有创建 candidate。

## FRESH ANALYSIS

Post-initialization dry-run 位于 integration `upstream-20260831142353-0a53fb55-b1b3456b`。它绑定 integrated base 和 exact target，并报告 17 个 custom-only commits、1,313 个 upstream-only commits、7,202 个 upstream changed files、743 个 overlapping paths、1,102 个 durable-schema paths、407 个 public API paths 和 232 个 affected packages。

Candidate-attempt analysis 位于 integration `upstream-20260831145210-0a53fb55-6a9b510b`。Aggregate risk 是 `CRITICAL`，包含 1,780 个 critical paths、746 个 high-risk paths 和 506 个需要 semantic review 的 paths。Merge simulation non-clean，因为 translation-pairing command 报告 58 个 conflict paths；Git 报告 0 个 unresolved index paths，因为没有尝试 candidate merge。

Analysis artifacts 是 [`delta.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/delta.json)、[`risk.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/risk.json)、[`impact.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/impact.json) 和 [`conflicts.json`](../../../.upstream/evidence/upstream-20260831145210-0a53fb55-6a9b510b/conflicts/conflicts.json)。

## DETERMINISTIC WAVES

Analyzer 将全部 6,942 个 path entries 分配到 W1 至 W9 的 deterministic order。Refreshed wave record 绑定 current source tuple、category counts、custom-overlap counts、protected-path counts、全部 58 个 merge-driver conflict paths、planned tests、evidence locations、dependency edges、per-wave hashes，以及每个 wave 的 blocked decision。

| Wave | Scope | Path entries | Custom overlap | Critical | Status |
|---|---|---:|---:|---:|---|
| W1 | tooling、build、dependencies | 412 | 69 | 58 | `BLOCKED` |
| W2 | types、contracts、schema | 221 | 32 | 72 | `BLOCKED` |
| W3 | providers、LLM | 58 | 7 | 52 | `BLOCKED` |
| W4 | session、persistence | 1,057 | 184 | 1,000 | `BLOCKED` |
| W5 | agent、tool runtime、security | 169 | 26 | 157 | `BLOCKED` |
| W6 | compaction | 46 | 19 | 46 | `BLOCKED` |
| W7 | workflow、subagents | 54 | 13 | 27 | `BLOCKED` |
| W8 | CLI、web | 1,529 | 102 | 161 | `BLOCKED` |
| W9 | docs、tests、release、other | 3,396 | 291 | 207 | `BLOCKED` |

没有 wave 获得 implicit `ours`、`theirs`、strategy override、semantic approval 或 verification result。W4、W5、W6、W7、W8 和 W9 含有报告的 translation-pair conflict paths；其余 waves 在 candidate construction 之前因 protected 或 high-risk findings 被 blocked。

## CANDIDATE RESULT

真实 candidate command 是 `pnpm exec tsx apps/cli/src/bin.ts update-v2 --json --root /tmp/dsh-u2-20260831-clean`，其中默认 `update-v2` operation 是 `run`。CLI exit code 是 8，durable status 是 `REJECTED`，message 为 `critical or above-policy risk prevents automatic candidate creation`。

Rejected integration 是 `upstream-20260831145210-0a53fb55-6a9b510b`。[`state.json`](../../../.upstream/state.json) 的 `status` 是 `REJECTED`，并且有该 integration 的 evidence directory；candidate branch、candidate worktree、candidate merge commit 和 candidate commit 都是 null。没有创建 candidate resources，`master` 也未被触碰。

Source launcher 通过 `--status` 和 `--report` 返回相同的 durable rejection；两个 command 都以 blocked-domain code 8 退出，并且 `--report` 加载了确切 integration evidence，而不是返回 `NO_STATE`。

Updater 因此在 candidate verification 之前停止。Configured full profile 有 22 个 gates；没有任何 gate 被记录为 candidate pass。真实 source controls 是独立的：focused updater test 通过 12 个 tests，lifecycle matrix 通过 6 个 tests，clean control source 通过 9/9 custom invariants，clean readiness control 通过 5/5 tests。

SAT-003 build、hygiene、doc-sync、missing-artifact、translation-pairing 和 dirty-readiness findings 仍是 scoped blockers。其 classification 不会使 base object 或 clean UPR control evidence 失效，但会阻止声称 candidate profile 是 green。

## RECOVERY AND ROLLBACK

Temporary-repository lifecycle run 通过 6 个 tests。它覆盖 verified candidate promotion 和 exact rollback、failed-gate evidence retention 和 abort、lock ownership、control-plane replacement rejection、configured-source reinitialization 以及 large-history counting。

没有创建 real candidate，因此 real U2 rollback 不适用。Rollback drill 证明 temporary repository 中的 local recovery mechanism，但不证明 promoted U2 integration。

## ADVERSARIAL REVIEW

Independent read-only review 发现没有 candidate 被 reconciliation 或 verification，并初步识别 rejected-state evidence binding 缺失、merge-driver conflict persistence 不完整、custom-origin inventory 过时、final manifest 不完整、real-candidate rollback 不适用以及 base-audit tuple 过时。Evidence binding 和 conflict persistence fixes 位于 commits `f86b1755be` 和 `597e714723`；base audit 和 final manifest 现在记录 current tuple、exact hashes、baseline classifications、behavior-differential status、individual wave artifacts、source-launcher evidence、candidate self-hosting 未运行以及每个 finding 的 disposition。未解决的 Critical finding 是不存在可验证的 candidate，因此 final verdict 仍为 blocked。

## PROMOTION FENCE

没有尝试 promotion。没有执行 `--promote` operation、provider call、signing step、publication step、deployment step 或 destructive cleanup。`u2/foundation` 与保留的 `master` checkout 分离。

`ELIGIBLE_FOR_PROMOTION` 被有意省略。Durable decision 是 `NOT_ELIGIBLE_FOR_PROMOTION`，final manifest 中有 `noPromotion: true` 和 explicit blockers。

## REQUIRED NEXT ACTION

Authorized follow-up 必须解决记录的 58 个 merge-driver conflicts 和 SAT-003 findings，逐 wave review protected session、security、workflow、credential、provider 和 control-plane changes，从 resulting clean source 重新执行 fresh analysis，在 owned worktree 中构建 candidate，运行全部 22 个 validation gates，并取得新的 adversarial review。

在这些 evidence 形成之前，保留 accepted base 作为 local control-plane state，保留 original dirty `master` checkout，不执行 promotion。
