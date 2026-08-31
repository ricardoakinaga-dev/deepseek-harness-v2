# Upstream integration conflicts

[English](conflicts.md) | 中文

此参考文档分类 `dsh update-v2` 产生的 conflict findings，并定义 required operator response。Clean Git result 不证明 custom behavior 仍然完整。

## Textual conflicts

Git merge conflicts 会保留在 candidate worktree 中，并记录在 integration evidence directory 下。Updater 不选择 `ours`、`theirs`、merge strategy 或 automatic textual resolution。

检查 conflict paths、source 与 custom commits、protected-path findings 和 generated delta，然后再进行任何 manual change。在解决已批准 conflict 时保持 candidate 隔离。

## Semantic conflicts

Semantic findings 覆盖 session 或 durable data、security 或 isolation、providers、workflows、public APIs、migrations、control-plane records 和 critical invariant tests 中的 custom/upstream overlap。即使不存在 textual conflict，也可能停止 candidate。

通过在 candidate 中更新 custom patch ledger、policy、migration plan 或 source code 来解决 semantic finding，并在 review evidence 中记录 decision。Updater 不会从 passing merge 推断 behavioral equivalence。

## Protected paths

`.upstream/`、generated evidence、配置的 policy records、critical invariant tests 和其他 custom-owned paths 都受保护。Upstream replacement 是 critical finding，在 custom owner 明确 review source 前会阻止 candidate creation。

不要用 upstream control-plane files 覆盖 custom records，也不要删除 finding 来解除 lifecycle stop。

## Supply-chain findings

Package metadata、lockfiles、lifecycle scripts、security paths 和 validation definitions 都被视为 supply-chain-sensitive。Candidate validation 会禁用 package-manager install scripts，且 reconciliation 不会安装 dependencies。

Candidate execution 仍是 host-process activity，而不是 operating-system sandbox。在 production evaluation 前，hostile 或不可信 upstream code 需要另行批准的 sandbox。

## Resolution 与 evidence

批准的 manual resolution 完成后，重新运行 candidate analysis 和 validation，使 evidence 绑定最终 candidate commit。如果 conflict 无法安全 review，运行 `dsh update-v2 --abort`；evidence 会保留。

[Threat model](../security/upstream-reconciliation-threat-model.zh.md) 定义 residual risks，[operations reference](operations.zh.md) 定义 promotion prerequisites。
