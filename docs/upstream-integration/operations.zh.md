# Upstream integration operations

[English](operations.md) | 中文

此参考文档定义 `dsh update-v2` 的安全 command sequence 和 stop conditions。除非提供 `--root`，commands 默认使用当前 repository。

## Inspect 与 analyze

`dsh update-v2 --status` 不 fetch 或写入，只读取 local state。它报告 branch、custom head、accepted base、candidate identity、evidence identity 和 dirty state。

如果之前获取过精确的 upstream target，status 还会报告 latest known target、在 history 可直接比较时的 commit count、update availability，以及 custom invariant manifest version 和 active-entry count。它不会刷新 target；使用 `--check` 执行刷新。

`dsh update-v2 --check` 获取配置的完整 ref 并持久化 exact analysis。它不会创建 branch、worktree、merge commit 或 accepted base。

`dsh update-v2 --dry-run` 执行相同的 exact analysis，并加入不改变状态的 `merge-tree` simulation。`dsh update-v2 --report` 渲染最近持久化的 report。

仅在 `--check` 或 `--dry-run` 下使用 `--upstream <url>` 和 `--ref <full-ref>` 比较明确选择的 source。Updater 不会重写配置的 `origin` remote。

## Initialize the base

当 `.upstream/base.json` 没有 accepted commit 时需要 initialization。在运行 `dsh update-v2 --initialize --yes` 前，review proposed common ancestor、exact source tuple、delta、risk 和 worktree state。

Initialization 记录经过 review 的 base，但不创建 candidate。如果 source tuple 发生变化，必须再次 review base；engine 不会静默复用另一个 source 的 base。

## Create 与 verify candidate

只在具有 clean custom checkout、accepted base 和 approved risk 时运行 `dsh update-v2`。Updater 获取 lock，创建 owned branch 和 worktree，模拟 merge，并在 merge 无法完成时保留 conflict bundle。

对已有 integration 使用 `dsh update-v2 --resume <id>`，在 candidate 变化或暂停较久后使用 `dsh update-v2 --verify-candidate <id>`。Verification 会拒绝 moved refs、changed policy inputs、dirty candidate state、missing evidence 和 tampered gate records。

Failed gate 是 evidence，不是 promotion permission。Review gate output 和 candidate state，然后使用 `--abort` 或明确授权的修复流程。

## Promote

只有 candidate 为 `VERIFIED` 后，才能运行 `dsh update-v2 --promote --yes`。Promotion 要求 clean root、配置的 branch、未改变的 custom 与 upstream identities、fresh validation、exact candidate ownership 和 generated rollback anchor。

Promotion fast-forward 配置的 custom branch，并且只有 promoted candidate 含有 prospective base metadata 后才推进 `.upstream/base.json`。如果 post-merge record writing 失败，state 仍可恢复，command 会报告 rollback anchor。

## Abort 与 rollback

对未 promotion 的 candidate 运行 `dsh update-v2 --abort` 前，检查记录的 branch 和 worktree ownership。Evidence 会保留供 review。

对 promoted integration 运行 `dsh update-v2 --rollback <generated-anchor> --yes`。Ref 必须是生成的 `refs/dsh/pre-upstream-update/<integration-id>` anchor；rollback 创建 ordinary revert commits，并拒绝 moved 或 unrelated anchor。

## Stop conditions

遇到 dirty worktree、absent base、critical 或 high residual risk、textual conflict、需要 review 的 semantic overlap、missing gate、stale evidence、moved ref、lock ownership mismatch、protected-path change 或 unexpected source identity 时停止。

不要删除 `.upstream/` records、编辑 generated evidence 使其通过、使用 `git reset`、使用 `ours` 或 `theirs`、stash 无关 work，或在没有新的 explicit decision 时继续 critical error。
