# Agent Note: 在 instrumentation 下保持 harness 超时诊断稳定

Status: implemented

[English](2026-08-27-stable-harness-timeout-diagnostics.md) | 中文

## 问题

在 coverage instrumentation 下，Vitest 可能把回调中的诊断错误替换成通用的 `Timed out in waitFor!` 消息。这会隐藏诊断 snapshot 卡住所需的事件名、session id 和序列号。SQLite differential property 也需要一个覆盖 instrumentation 执行的测试上限，但不能改变其随机 workload。

## 决策

ACP snapshot harness 将事件等待 helper 收到的通用超时规范化为现有的结构化诊断，同时保留无关错误。title wait 保持等价行为。SQLite differential property 保留 100 次随机操作，并为 instrumentation 执行使用 120 秒测试上限。这些是测试 harness 上限，不是生产超时。

## 验证

在 120 秒 Vitest 上限下，聚焦的 harness、differential 和 state-of-art checker 套件一起通过。harness 修改后，source operational 套件和真实 headless snapshot 示例继续通过。

## 曾考虑的替代方案

**只增加全局 Vitest 超时。** 否决，因为事件等待失败仍然没有指出缺失事件的诊断信息。

**减少 differential 操作数量。** 否决，因为随机 workload 的覆盖范围是回归信号的一部分。

**捕获所有等待错误并替换。** 否决，因为断言失败和无关的基础设施错误必须保留原始原因。

## 后果

instrumented 运行保留可操作的事件等待诊断，并为现有 differential workload 提供足够时间。这些上限不证明生产延迟目标；它们只让测量 runner 上的验证 harness 更确定。
