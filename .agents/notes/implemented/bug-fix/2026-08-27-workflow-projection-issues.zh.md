# Agent Note: 保留会话级 workflow 投影问题

Status: implemented

[English](2026-08-27-workflow-projection-issues.md) | 中文

## 问题

operational workflow projector 从持久化 session 日志读取生命周期记录。损坏记录或其 `runId` 没有前置 `run-start` 时，无法归属于某个 workflow run。丢弃它会隐藏损坏的 session 状态，而把一个 session 级违规复制到每个 run 则会报告错误的归属。

## 决策

投影器将 run 所有的违规保留在 `WorkflowRunState` 中，并把无法归属的损坏记录或遗留记录记为 `WorkflowSessionIssue`，其中包含 session id、事件序列和确定性 detail。`workflow list` 会在 JSON 报告和文本输出中包含 session 问题，并在存在任何问题时返回 validation 退出码。`workflow inspect` 会包含所选 session 的问题。`workflow validate` 会在报告中包含这些问题，并将所选 run 标记为无效，但不会把问题添加到 run 所有的违规列表。

当 session 同时包含无法归属的问题时，投影器仍会返回有效的 run 摘要。这样既保留了发现能力，也让自动化和操作人员看见损坏的 session；不完整的投影不会被视为验证成功。

## 验证

CLI operational 测试套件覆盖有效 workflow 投影、未知 run 诊断以及遗留的 agent-end 记录。遗留场景断言 session 问题、validation 退出码、精确诊断和没有虚构 workflow run。

## 曾考虑的替代方案

**丢弃没有匹配 run 的记录。** 否决，因为 inspection 命令静默丢失持久化数据，会阻止操作人员发现损坏的 session 日志。

**把每个无法归属的问题追加到 session 中的每个 run。** 否决，因为生成的报告会声称每个 run 都产生了它不拥有的记录。

**在返回有效 run 前让整个投影失败。** 否决，因为这会隐藏仍可检查的 run，并阻止 list 输出指出哪个 session 含有损坏记录。问题仍会使验证失败，并在 session 级别传递。

## 后果

Workflow 报告新增可选的 session 级投影问题 `issues` 字段。消费者必须把非空问题列表或 validation 退出码视为 session 日志不干净的证据。run 所有的生命周期违规仍归属于各自的 run，而损坏或遗留记录保留原始 session 和事件身份。
