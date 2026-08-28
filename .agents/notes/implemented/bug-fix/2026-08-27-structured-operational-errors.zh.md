# Agent Note: 让 CLI operational 错误保持机器可读

Status: implemented

[English](2026-08-27-structured-operational-errors.md) | 中文

## 问题

CLI 自有命令在成功和拒绝报告中接受 `--json`，但一些 operational failure 只把人工诊断写入 stderr。自动化调用方可能收到非零退出码，却没有可解析的结果，文档中的 JSON 行为也因此在不同命令间不一致。

## 决策

当调用请求 JSON 时，operational failure 输出一条带版本的 JSON 错误报告。报告包含 operation 名称、`valid: false`、稳定的 category 和数字退出码，以及已清理的错误 message。人工调用保留现有 stderr 诊断。生命周期拒绝和确认响应保留更丰富的 `reason` 与 `next` 字段。Session verification 保留其 session 专用的无效报告，并新增相同的稳定错误字段。

## 验证

CLI operational 测试断言缺失 profile、session 和 workflow 的结构化 not-found 报告，包括 category、code 和 message。测试也覆盖现有的 session verification 无效报告。周围的 operational 测试继续覆盖成功报告和非 JSON 诊断。

## 曾考虑的替代方案

**继续在 operational failure 时省略 JSON。** 否决，因为调用方无法可靠消费一个只在部分分支输出 JSON 的命令族。

**每个命令使用不同的错误 schema。** 否决，因为 profile、session、workflow 和 agent 命令需要统一处理 category 和 code。

**用通用错误 schema 替代生命周期拒绝报告。** 否决，因为拒绝报告包含通用执行错误没有的 capability 和 remediation 字段。

## 后果

JSON 消费者可以对成功 operational 报告和普通 operational failure 都从 stdout 解析一行。错误 message 用于诊断，不是稳定的程序标识符；消费者必须根据 category 和数字 code 分支。非 JSON 的 stderr 输出以及 profile-driver 的退出行为不变。
