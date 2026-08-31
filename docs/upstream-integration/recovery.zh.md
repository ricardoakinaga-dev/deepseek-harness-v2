# Upstream integration recovery

[English](recovery.md) | 中文

此参考文档说明 interrupted、stale、conflicted 或 promoted `dsh update-v2` integrations 的 recovery。Recovery 保留 evidence，并避免 destructive Git ref changes。

## Inspect the recorded state

从 `dsh update-v2 --status` 开始，检查 `.upstream/state.json`、integration history 和 state 指定的 evidence manifest。确认 custom branch、custom HEAD、upstream target、candidate branch、candidate worktree、lock owner 和 evidence directory。

在确认 ownership 和 recorded operation 前，不要删除 lock、branch、worktree 或 evidence directory。看似 stale 的 resource 可能属于 live operation。

## Resume or verify

当 candidate resources 仍属于记录的 integration 且可以继续时，使用 `dsh update-v2 --resume <id>`。使用 `dsh update-v2 --verify-candidate <id>` 重新计算 identities 和 validation freshness。

当 source moved、custom head changed、accepted base changed、policy input changed、candidate dirty 或 evidence file 被替换时，verification 会 fail closed。在 candidate 中修复原因并生成 fresh evidence；不要编辑旧 manifest。

## Abort

对不应继续的未 promotion candidate 使用 `dsh update-v2 --abort`。Updater 检查 branch 和 worktree ownership，只移除自己的 candidate resources，写入 aborted state，并保留 analysis 和 gate evidence。

如果 cleanup 本身失败，state 会以 cleanup error 保持 stale，以便人工检查 exact path。不要删除无关 worktrees 或 branches 来强制 cleanup。

## Promotion interruption

如果 promotion 已到达 custom commit 但无法完成 state recording，保留 command 报告的 rollback anchor，并检查 exact branch 和 base records。只有在 identity 和 evidence checks 通过后才重试 promotion，否则使用 generated rollback path。

Promotion 不会通过 reset 覆盖 custom branch。Rollback anchor 标识 exact pre-promotion custom HEAD，是安全 rollback 的必要条件。

## Rollback

只有对 exact promoted integration 才使用 `dsh update-v2 --rollback <generated-anchor> --yes`。Updater 在创建 ordinary revert commits 前，会验证 anchor、two-parent merge、metadata parent、配置的 branch 和 clean root。

Rollback 自身也可能因 conflict 或 moved ref 停止。保留进行中的 Git state 供人工检查，并遵循 repository 的普通 conflict recovery procedure；绝不要把 branch reset 到 anchor。

## Stale locks 与 abandoned resources

Lock 包含 integration identity、process identity、host 和 timestamp。不同 owner 会立即导致 stop。Resource cleanup 使用 expected branch objects 和 recorded worktree paths，因此 moved resource 会保留供 review。

[Operations reference](operations.zh.md) 列出正常 command sequence，[conflict reference](conflicts.zh.md) 说明 manual conflict handling。
