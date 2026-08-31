# upstream reconciliation 最终审计

[English](final-audit.md) | 中文

此参考文档是对 `dsh update-v2` reconciliation machinery 及其首次真实非 promotion analysis 的最终本地审计。它区分 implementation evidence 与 first-integration eligibility。

## 执行摘要

仓库本地 engine 已实现，其 focused lifecycle、evidence、security、recovery、CLI、wave-planning、cache 和 large-history tests 均通过。首次真实关系不可 promotion：integrated base 缺失，分析出的 delta 为 critical，checkout 含有无关的 SAT-003 changes。

本地结论是 `CONDITIONAL PASS`。首次 large reconciliation 结论是 `BLOCKED`，没有 candidate 或 promotion。此次审计不授权 base initialization、provider traffic、production execution、signing、publication、deployment 或 destructive retention。

## 架构

无 boot package [`@deepseek-ai/dsh-upstream-reconciliation`](../../../packages/runtime-diagnostics/upstream-reconciliation/README.zh.md) 负责 typed configuration、Git identity、analysis、evidence、lock、candidate state、validation、promotion、abort 和 rollback。`apps/cli` 负责 `dsh update-v2` 的 argument parsing、presentation 和 exit-code mapping。

control plane 存储在 `.upstream/` 下。Analysis 对 custom Git refs 是 read-only；candidate mutation 发生在 owned branch 和 worktree 中；promotion 使用 clean-root compare-and-swap，并且只有在 candidate 验证后才写入 accepted base。

## FIRST UPSTREAM BASE

配置的原始 upstream target 是 `0a53fb55bea101816fa226bb964ae2bed71c343b`；分析用 common ancestor 是 `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`；`.upstream/base.json` 没有 integrated commit。

common ancestor 不是 accepted base。Initialization 仍是需要 confirmation 的显式操作，并且要求 source tuple 在操作期间保持不变。

## CUSTOM PATCH LEDGER

patch ledger 记录 custom-only commits、类别、protected intent 和 future reconciliation 的 review status。当前 comparison 报告 10 个 custom-only commits，但不声称每个 custom commit 都可以安全移植。

ledger、configuration、migration manifest、invariant manifest 和 protected-path policy 都是 custom-owned inputs。替换这些 records 的 upstream change 会被分类为 critical，并在 candidate construction 之前拒绝。

## CUSTOM INVARIANTS

配置的 custom gates 覆盖 repository integrity、static type checking、focused tests、full suite 和 Linux-primary lane。Critical invariant files、control-plane files 和 generated evidence 受到保护，不能被 upstream 替换。

repository custom-invariant check 有八个通过项和一个失败项：`READINESS-001` 在当前脏 checkout 中超过既有 SAT-003 readiness-test timeout。该失败仍然阻止 fully passing repository readiness claim。

## DELTA ANALYSIS

精确 report 包含 1,313 个 upstream-only commits、7,202 个 upstream changed files、1,124 个 custom changed files 和 563 个 overlapping paths。它还记录 package impact、public API paths、durable-schema paths、migration indicators、focused test selectors、逐 path classifications、deterministic integration wave 和 analysis cache identity。

生成的 [`delta.md`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.md) 是人类可读的 delta artifact；[`current-divergence.md`](current-divergence.zh.md) 是生成的仓库级摘要。

## RISK ENGINE

risk 综合 protected-path findings、custom/upstream overlap、deletions 和 renames、semantic categories、package 与 schema indicators，以及 explicit-base requirement。当前 aggregate 是 `CRITICAL`，所以结果 fail-closed 且不执行 promotion。

Risk 是 review signal，不是 behavioral proof。即使 text merge clean，engine 也不会降低 critical finding。

## MERGE MODEL

在 candidate mutation 之前，analyzer 使用不改变状态的 `merge-tree` simulation。Candidate creation 使用 owned branch 和 worktree、ordinary controlled merge，以及包含 prospective base metadata 的 candidate commit。

Textual conflicts、missing gates、stale identities、dirty protected state、moved refs 和 critical policy overlap 都会停止 lifecycle。不存在 automatic `ours`、`theirs` 或 strategy override。

## SEMANTIC CONFLICTS

Semantic overlap 包括 session 或 durable data、security 或 isolation、providers、workflow、public API、migration paths、control-plane records 和 critical invariant tests 的 custom/upstream overlap。即使 Git 能产生 text result，这些 findings 仍需要 human review。

当前 report 包含广泛的 overlapping paths，以及 critical control-plane 和 durable-data classifications。没有任何 semantic conflict 获准 integration。

## VALIDATION PIPELINE

Candidate validation 绑定 exact candidate commit，并使用 bounded argv-only processes、临时 credential-free home、scrubbed environment、disabled package-manager install scripts 和 fresh evidence hashes 运行配置的 gate layers。Full profile 会分别记录 repository、static、affected、regression、coverage、snapshot、E2E、build、hygiene、documentation、artifact、Linux、security、readiness、recovery、isolation、data-security 和 release result；缺少的 command 会记录为 `MISSING`，不能通过。

本地 tests 覆盖 missing gates、expanded full-profile gate selection、tampered evidence、stale candidates、lock contention、protected-path replacement、candidate abort、promotion refusal、successful promotion、rollback 和 1,001-commit history。Host-level validation 不是 operating-system sandbox。

## EVIDENCE

每个 analysis directory 包含 `delta.json`、`delta.md`、`risk.json`、`impact.json`、`report.md` 和 `manifest.json`；candidate validation 会增加 `gates.json`。Manifest 绑定 configuration、policy inputs、source objects、candidate identities、toolchain data 和 validation data。

当前 report directory 是 [`upstream-20260831022802-0a53fb55-d7c35178`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/)；durable runtime state 是 [`state.json`](../../../.upstream/state.json)；首次尝试摘要是 [`first-reconciliation.md`](first-reconciliation.zh.md)。

## PROMOTION

Promotion 要求 verified candidate、未改变的 custom HEAD、未改变的 upstream target、clean custom worktree、fresh validation evidence、exact candidate commit 和 generated rollback anchor。所有检查通过后，它才会 fast-forward 配置的 custom branch。

首次真实尝试没有发生 promotion。当前 state 不包含 candidate branch、candidate worktree、promotion ref 或 rollback anchor。

## ROLLBACK

Rollback 验证 generated pre-promotion anchor 和 exact two-parent merge，然后创建 ordinary revert commits。它不会 reset、force-move 或 overwrite custom branch。

Rollback behavior 已由 temporary-repository tests 覆盖，但此真实 checkout 没有可供 rollback 的 promoted candidate。

## SECURITY

Updater 将 upstream source、candidate files、package scripts、subprocess output 和 mutable evidence 视为不可信。它保护 path ownership、exact object identity、gate environments 中的 credentials、lock ownership、stale state 和 rollback ancestry。

Candidate validation 仍是 host-process execution。Hostile upstream code 所需的 filesystem、network、process、kernel、package-manager 和 source-authenticity controls 需要另行批准的 operating-system 或 remote sandbox；详见 [threat model](../../security/upstream-reconciliation-threat-model.zh.md)。

## PERFORMANCE

Commit counts 使用有界的 Git history queries，而不是逐 commit 的 tree scan；测试 suite 会执行 1,001 commits。Deterministic subsystem wave 和按精确 commits、policy documents、simulation mode 生成的 cache 可以避免重复相同的 analysis。Analysis 仍按 changed paths 和 workspace package discovery 扩展，因此 large deltas 需要 bounded output 和 generated evidence review。

本地审计不作 production latency、memory、cross-platform 或 long-duration qualification claim。

## TEST RESULTS

Focused reconciliation 和 CLI matrix 通过 27 个 tests；package 和 CLI type checks 通过；focused lint 通过；direct host artifact build 通过；built-package invariant、export-JSDoc、package README、Markdown-wrap、Agent Note 和 documentation-budget checks 通过。完整 hygiene gate 因无关的 client-package peer-dependency declaration 失败；完整 documentation gate 保留既有的 session type-equivalence、Cordis/config/persistence catalog、doc-typecheck 和 SAT-003 translation-pairing drift failures。

Custom-invariant check 报告八个通过项和既有的 `READINESS-001` timeout failure。Full host library build 保留无关的 SAT-003 failures，而 direct host artifact build 通过。Credentialed provider、native non-Linux、deployment、signing、publication 和 complete production gates 未运行。

## KNOWN LIMITATIONS

Accepted base 尚未初始化；real delta 为 critical；checkout 因 SAT-003 work 而脏；readiness timeout 仍存在；并且没有 provider、platform、sandbox、signing、publication、deployment、retention 或 production key-management evidence 的外部 authority。

Analyzer 不能仅凭 paths 或 merge-tree output 证明 behavioral equivalence。Evidence integrity 是本地 hash binding，不是 external attestation 或 source authenticity。

## FIRST LARGE RECONCILIATION READINESS

在提供 explicit base decision 和 clean authorized source 后，machinery 已准备支持首次 large reconciliation。当前 repository 不能创建该 candidate，因为 base 未初始化、risk 为 critical，且无关 dirty changes 必须保持不变。

因此首次真实 action 仍然只是 analysis，且不执行 promotion。Integrated code 的 readiness claim 需要在 base decision 和全部 required candidate gates 之后生成新的 evidence set。

## FUTURE UPDATE FLOW

Operator review `status`、`check`、`dry-run`、delta 与 risk artifacts 及 proposed base；显式初始化 accepted base；在 owned worktree 中运行 candidate；人工解决 conflicts；验证 fresh gates；仅在 explicit confirmation 下 promotion；并保留 rollback anchor。

后续 updates 将一个 exact fetched target 与 accepted base 比较，保留相同的 evidence 和 ownership checks，拒绝 stale 或 moved identities，并且只有在 verified promotion 后推进 base。中断的操作根据记录状态使用 `status`、`resume`、`verify-candidate`、`abort` 或 `rollback`。

## FINAL ASSESSMENT

`dsh update-v2` 达到 typed analysis、evidence、candidate isolation、lifecycle fencing、recovery 和 adversarial temporary-Git coverage 的 repository-local implementation bar。它没有达到 promoted first real upstream integration 的 bar，本审计不作此声称。

最终结论：local reconciliation machinery 为 `CONDITIONAL PASS`；first real candidate creation 和 promotion 为 `BLOCKED`。Custom `master` ref 以及独立的 SAT-003 changes 均已保留。
