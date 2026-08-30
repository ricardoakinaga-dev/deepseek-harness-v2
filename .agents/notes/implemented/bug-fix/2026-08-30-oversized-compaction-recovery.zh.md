# Agent Note: Admit and reduce oversized model requests before dispatch

Status: implemented

[English](2026-08-30-oversized-compaction-recovery.md) | 中文

## Problem

长时间轮次可能在扣除输出和提供方余量后，仍把超出模型可用上下文的请求发送给模型。失败请求随后进入恢复，但没有可靠的接纳位置，压缩也可能反复尝试本身过大的辅助摘要。结果是轮次停止产生持久进展，subagent 及其父任务看起来像是卡住了。

## Decision

循环在 `agent/request` 之后准备确切的适配器调用，然后在记录 `request/header` 之前发出串行的 `agent/request-preflight`。基础压缩后端使用准备完成的配置和容量针对确切目标计量完整 envelope，预留输出、提供方开销和估算器漂移，并在每次持久 surface 替换后重新构建消息，同时保留准备完成的调用。溢出恢复可以不依赖模型地剪枝工具结果，选择平衡的历史范围，并仅在 surface replacement generation 前进时授权重试。当一次性输入无法容纳时，纯文本辅助摘要使用有界的层级分块和合并；含图片的层级输入以结构化代码失败。压缩生命周期事件携带仅含元数据的预算、策略、重试次数、耗时和失败代码。

## Alternatives considered

**只在提供方报告溢出后重试。** 不予采用：第一次不安全请求可能已经消耗一个轮次，路由切换还可能把按前一个模型计算的请求发送给新模型。

**把摘要输入截断到一次调用可以容纳。** 不予采用：任意截断会丢失持久历史，即使如此也可能无法为固定指令或输出预留留下空间；有界层级处理保留有序的源覆盖，并具有明确的收敛限制。

**在恢复 telemetry 中保存原始请求内容。** 不予采用：telemetry 是持久元数据，不应复制会话或私有模型输出；源事件和会话 surface 仍是重建依据。

## Consequences

对于已注册目标，当容量不可用或没有安全缩减方式时，请求会在分派前以稳定诊断失败，而不是进入重复循环。由 middleware 拥有的未注册 `llm/stream` 路由仍由该 middleware 负责接纳。由于提供方封套和 tokenization 各不相同，估算器保持保守且可配置。无法缩减的单个不可分消息或 envelope 仍需要更大的目标或提供方特定策略；运行时会报告该限制，而不会伪造成功重试。
