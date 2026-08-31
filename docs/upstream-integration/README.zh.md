# Upstream integration

[English](README.md) | 中文

此参考文档说明 `dsh update-v2` 的 operator workflow。Updater 将 upstream 视为 input，显式保留 accepted base，在 owned worktree 中构建 candidate，并在 promotion 前要求 fresh evidence。

## 先阅读

在执行 mutating operation 前阅读 [architecture](architecture.zh.md)、[operations](operations.zh.md)、[conflict](conflicts.zh.md) 和 [recovery](recovery.zh.md) 参考文档。[首次 reconciliation](../engineering/upstream-reconciliation/first-reconciliation.zh.md) 与 [最终审计](../engineering/upstream-reconciliation/final-audit.zh.md) 记录当前 repository result。

Updater 不会 pull 到 `master`、修改 `origin`、stash work、reset refs、自动解决 conflicts，或在 operating-system sandbox 中运行 candidate code。Candidate work 的前提是 clean checkout、explicit accepted base 和 approved risk。

## Command sequence

使用 `dsh update-v2 --status` 检查 local state；在之前获取过 target 后，这个命令会在不重新 fetch 的情况下包含 latest known upstream、可比较的 commit count、update availability 和 active invariant count。

使用 `dsh update-v2 --check` 获取配置的完整 ref 并持久化 analysis。

使用 `dsh update-v2 --dry-run` 执行相同 analysis，并加入不改变状态的 merge-tree simulation。

使用 `dsh update-v2 --report` 查看最近持久化的 report。

审核后使用 `dsh update-v2 --initialize --yes` 接受显式 base。

使用默认 operation `dsh update-v2` 创建 candidate。

使用 `dsh update-v2 --resume <id>` resume 或选择 candidate；使用 `dsh update-v2 --verify-candidate <id>` 验证它。

只对 verified candidate 使用 `dsh update-v2 --promote --yes`。

使用 `dsh update-v2 --abort` 中止未 promotion 的 candidate；使用 `dsh update-v2 --rollback --yes` 通过 generated anchor rollback promotion，也可以显式提供该精确 generated anchor。

自动化使用 `--json`。将 nonzero exit 或 `blocked` result 视为需要 inspection 的 durable stop。

## State 与 evidence

`.upstream/config.json` 定义 repository、branch、source URL、ref、validation profile、command limits 和 evidence locations。`.upstream/base.json` 只在 explicit initialization 或 successful promotion 后记录 accepted upstream base。

每个 integration evidence directory 包含 exact delta、risk、impact、report 和 manifest artifacts；candidate validation 会增加 gate evidence。Manifest 绑定 source object、custom head、policy inputs、candidate commits、toolchain 和 validation result。

## Safety rule

当 base 缺失、delta 为 critical 或 worktree 脏时，首次真实 checkout 有意保持 non-promoting。不要通过提供 merge strategy、复制 evidence 或删除 control-plane record 来绕过 stop。
