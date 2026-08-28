# Agent Note: Honest status for incomplete durable workflow prefixes

Status: implemented

[English](2026-08-28-workflow-projection-interrupted-prefix.md) | 中文

## Problem

Operational workflow projector 会把每个没有 `run-end` 的持久化运行都当作 `running`，包括所属 Turn 或 Step 已关闭后留下的 prefix。该 status 在 restart 后声称仍有 live owner，但持久化 record 只能证明 operation 未完成。

## Decision

Projector 会在记录 `tool-workflow/run-start` 时捕获所属 Turn 和 Step 是否打开。如果所属 owner 在 workflow terminal event 之前关闭，运行就报告为 `interrupted`；位于打开 owner 内的运行仍报告为 `running`。Terminal `completed`、`cancelled` 和 `error` record 保留现有 status。CLI 在 workflow list 和 inspect projection 中暴露该 status，但不追加 repair event、不 resume work，也不推断 side effect outcome。会话级 malformed 和 orphan record 仍由 [workflow projection issue note](2026-08-27-workflow-projection-issues.zh.md) 管理。

## Alternatives considered

**继续将每个 open run 报告为 `running`。** 否决，因为在 owner 关闭后，持久化 prefix 无法证明 process、worker 或 child 仍然存活。

**在 inspect 期间合成 terminal workflow event。** 否决，因为 inspect 是只读操作，而 repair event 会断言 session log 中不存在的 outcome。

**自动 resume 或 retry 该 prefix。** 否决，因为现有 event vocabulary 没有建立 owner、checkpoint、幂等性和 side-effect commit 状态。

## Consequences

Operator 会看到 post-restart 的未完成运行是 interrupted 而不是 live，同时仍能 inspect 原始 event 和 open member count。未来 controller 仍需要持久化 ownership、fencing、checkpoint 以及明确的 resume policy 才能执行 recovery。

## Verification

CLI operational suite 覆盖位于打开 Turn 中的运行被报告为 `running`、owner 关闭后的持久化 prefix 被报告为 `interrupted`、terminal status 保留以及 JSON list 和 inspect output。针对 command-level case 的 focused suite 通过真实 JSONL persistence service 运行。
