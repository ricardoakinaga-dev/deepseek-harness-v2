# 首次 upstream reconciliation

[English](first-reconciliation.md) | 中文

此参考文档记录针对配置的原始 upstream 执行的第一次仓库级 `dsh update-v2` 分析。它是证据摘要，不代表批准初始化基线或提升 candidate。

## 执行摘要

分析器检查了 custom HEAD `0031f8902e21fa8cca8ff2b63c4aed44a7ee730a`、`refs/heads/master` 上的 upstream target `0a53fb55bea101816fa226bb964ae2bed71c343b`，以及分析用 comparison base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`。

集成的 upstream base 尚未初始化。记录的结果是 `INITIALIZATION_REQUIRED`，aggregate risk 是 `CRITICAL`；没有创建 candidate branch、candidate worktree、promotion 或 base initialization。

custom checkout 仍位于 `master`，无关的 SAT-003 worktree changes 得到保留。脏 checkout 和 upstream divergence 的规模使此 checkout 不具备 candidate 创建资格，除非取得明确授权的干净 source。

## 范围与方法

此次 check 通过 updater 获取配置的 source，将完整 ref 绑定到精确 commit，比较两个 history，分类 changed paths，计算 package 和 durable-schema impact，评估 protected 与 semantic overlap，规划 deterministic integration wave，并持久化带有可复用 analysis cache identity 的绑定 hash evidence。

该操作没有 pull 到 `master`、修改 `origin`、推断已接受的 base、创建 worktree、运行 candidate code 或 promotion ref。分析用 common ancestor 只用于比较。

## 精确关系

- Custom-only commits：10。
- Upstream-only commits：1,313。
- 从 comparison base 起的 custom changed files：1,124。
- 从 comparison base 起的 upstream changed files：7,202。
- Overlapping paths：563。
- Integrated base：未初始化。

配置的 source 是 `.upstream/config.json` 中记录的原始 upstream URL；获取的 object identity 记录在生成的 evidence manifest 中。

## Custom adaptation ledger

reconciliation package 通过显式 integrated-base record、patch ledger、protected-path policy、migration inventory、critical invariant manifest 和生成的 evidence 保留 custom policy。这些文档是 analysis 的输入，不会被 upstream content 替换。

本地实现增加了 package-impact analysis、精确 source 与 candidate identity checks、merge-tree simulation、semantic-risk classification、deterministic subsystem wave、commit/policy-bound analysis cache、candidate worktree、durable lock、validation evidence、promotion fencing、ordinary rollback 和 recovery-aware cleanup。

## Custom invariants 与高风险区域

`.upstream/` 下的 control plane、生成的 reconciliation evidence、session 与 durable-schema paths、security 或 isolation paths、critical invariant tests，以及 custom runtime integration paths 都被视为 custom-owned。触及这些区域的 upstream changes 需要 review，并且可能在 mutation 之前停止 candidate。

首次报告将该关系分类为 critical，因为 accepted base 缺失，而且 history 含有规模很大的 upstream-only delta 以及广泛的 path overlap。静态分类不能证明 behavioral equivalence。

## Evidence 与参考

机器可读 report 是 [`delta.json`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.json)；详细 delta 是 [`delta.md`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.md)；hash-binding record 是 [`manifest.json`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/manifest.json)。

package contract 见 [`@deepseek-ai/dsh-upstream-reconciliation`](../../../packages/runtime-diagnostics/upstream-reconciliation/README.zh.md)，operator workflow 见 [`upstream-integration/README.md`](../../upstream-integration/README.zh.md)，security 范围见 [`upstream-reconciliation-threat-model.zh.md`](../../security/upstream-reconciliation-threat-model.zh.md)。

## 结果与下一步

此次首次尝试只在 analysis stage 完成，且不执行 promotion。具有相应权限的人员必须 review proposed base，并提供干净且明确选择的 source，之后才能使用 `--initialize`。

下一项安全操作是使用 `dsh update-v2 --status` 或 `dsh update-v2 --report` 检查持久化 evidence。对于此次未初始化的真实关系，candidate creation、validation、promotion 和 rollback 仍不可用。
