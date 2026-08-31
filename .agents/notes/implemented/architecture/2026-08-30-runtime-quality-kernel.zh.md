# Agent Note: Runtime quality kernel and structured execution facts

Status: implemented

[English](2026-08-30-runtime-quality-kernel.md) | 中文

## Problem

Autonomous improvement loop 需要区分执行传输与命令语义，在 context compaction 后保留 evidence，并在缺少 required proof 或 evidence 过期时拒绝完成。工具结果、后台任务和会话恢复此前使用不同的 outcome 词汇，而 quality claim、artifact 审阅、收敛信号和最终决策没有共享的持久服务。

## Decision

`@deepseek-ai/dsh-execution-result` 负责不可变的 `ExecutionResult` 代数。它记录不透明的执行标识、时间戳、输出保留、进程事实、传输状态、生命周期状态、语义状态、可重试性和封闭的故障分类。分类只消费显式字段，不搜索输出文本。工具注册表为每个已完成的注册表结果附加一个经过验证的 result，包括嵌套的 `tool/code-dispatch` 记录和崩溃修复结果；Shell provider 在执行边界发布更丰富的进程事实，shell 和 job consumer 将其保留在顶层 `tool/result.execution`、兼容用的 `tool/result.meta.execution` 或终止快照中，同时保留现有面向模型的文本。

`@deepseek-ai/dsh-quality` 负责纯 quality 词汇和确定性规则。一次运行必须具备完整的 capability snapshot 和绑定修订号的 quality contract。Claim、observation、evidence、conflict、artifact 审阅、独立 critic、round、收敛、仲裁、运行事件、停止原因和完成 attestation 仍是不同记录。Artifact 仲裁在存在时会将技术分数与 first-impression 和 delight 分数结合；视觉 profile 要求两种 perceptual 审阅。`FinalArbiter` 是唯一的 verdict 权威，`verifyCompletionAttestation()` 根据当前回放状态和 source hash 重新计算决策。

`@deepseek-ai/dsh-quality-local` 是 `ctx.quality` 的事件溯源 provider。它将 quality 变更追加到会话日志，重启后从日志回放，在 quality 变更后使派生决策失效，将运行时诊断排除在 quality-fact hash 之外，并拒绝被篡改的 arbitration 或 attestation 记录。完成 attestation 携带正式停止原因，blocked 或不完整的运行不能签发它。

只读 consumer 通过 `projectQualityEvents()` 后再调用 `projectQualitySnapshot()`，在不授予调用方 verdict 权限的情况下暴露 `not-run`、`incomplete`、`inconclusive` 或 `complete` 状态。TypeScript 与 Python SDK 将相同的 session events 投影到 `RunResult.quality`，CLI 通过 `dsh session quality <id>` 暴露 scorecard。

执行等待使用 settlement promise：`awaitJob()` 与 `awaitAgent()` 各自安装一个 deadline 和一个结果订阅，因此 timeout 与调用方取消只影响等待，不会轮询或取消所属工作。多模态 compaction 会为能够携带图片的路由保留原始图像块；对于明确仅文本的 summarizer，则拒绝请求，而不是用无法验证的占位符替换视觉内容。

## Alternatives considered

- **在 agent loop 中使用单一 outcome 类型** — 执行语义属于各 capability package，因此共享代数保留在 `util` 中，consumer 在现有投影处附加它，不让 quality policy 进入 loop。
- **通过关键词分类 stdout 和 stderr** — 词语无法证明生命周期或语义状态；生产方显式提供退出、超时、取消、传输和分类事实。
- **将 quality 状态保留在内存或隐藏的独立存储中** — 追加式会话事件使状态随会话可回放，并让模型可见后果遵守既有日志规则。
- **轮询 job 和 subagent** — settlement promise 与事件订阅提供有界等待，不产生重复读取、重复通知或超时后的隐藏工作。
- **拒绝所有多模态 compaction 请求** — 拒绝明确仅文本的 route 可以保留视觉语义并显式报告不支持的能力；声明支持图片的 route 会保留原始图像块，checkpoint/restart 仍是显式 fallback。

## Consequences

Tool dispatch 成功与命令语义成功是两个轴。即使外围 tool result 有意将命令输出作为普通命令响应展示，timeout 或非零命令结果仍保持机器可读；基础设施和 protocol 故障仍走 tool failure 路径。Quality consumer 必须提供真实 observation 与 artifact 引用，artifact 保留仍由所属 provider 负责。

会话事件词汇随 quality 记录增长，因此 persistence catalog、SDK projection 和 CLI scorecard 必须继续通过生成器并与组装应用一起测试。终止的本地 job 始终携带不可变的结构化执行结果：真实生产方事实会先验证，省略或无效事实会变成明确合成的完成、取消、语义失败或协议失败结果。确定性 arbiter 采用版本管理；修改规则必须使用新版本和新的 attestation。Convergence 限制会经过验证并暴露为 planner action，而在每个 scheduler 强制执行仍由 consumer 负责。本地 provider 按 session 作用域工作，除会话持久化实现外是进程本地的。

## Verification

Focused normal 与 hostile 测试覆盖 execution 分类、shell 和 job projection、quality 回放、缺失 provenance、过期 evidence、矛盾决策、被篡改的持久记录、blocker 变化、不完整 artifact、一次性等待和图片 compaction。TypeScript project build、Cordis 与 persistence catalog、type-equivalence block、双语 pairing、package README 约定以及相关 package 测试共同构成此次变更的发布证据。
