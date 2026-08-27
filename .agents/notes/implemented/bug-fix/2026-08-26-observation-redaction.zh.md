# Agent Note: 观测出口的脱敏

Status: implemented

[English](2026-08-26-observation-redaction.md) | 中文

## Problem

工具参数、流式分片、诊断和 telemetry 副本可能包含凭据，而执行本身仍必须保留原始值。仅依靠生产方自有的 projector，会让未注册工具、格式错误输入和只经过 telemetry 的路径采用不一致的处理。

## Decision

共享的 `@deepseek-ai/dsh-redaction` 工具执行结构化键脱敏和保守的文本清理。没有生产方 projector 时，工具参数日志使用该工具；projector 输出会再次脱敏；增量参数分片会置空；未知工具或 projector 失败时使用固定对象。Telemetry 会在副本记录上运行部署方扩展 waterfall，再对最终投影使用共享脱敏器，因此部署方可以选择安全标记，而监听器不能重新放入已识别的凭据；OTel 后端在直接交给 SDK 前再次使用它。执行值和模型可见的权威会话日志保持不变。

该策略覆盖已识别的凭据键、authorization 请求头、敏感 URL 查询字段、JWT 和常见 provider key 前缀。它有意采用启发式规则；部署方可以通过 `session-telemetry/record` 监听器添加领域专用的秘密格式。

## Alternatives considered

**重写权威会话日志。** 拒绝，因为 `tool/result` 和其他事件数据对模型可见，且必须能用于回放；重写会改变对话约定。

**要求每个工具都实现 projector。** 拒绝，因为未知和旧工具仍需要安全默认值，缺失 projector 不能产生原始观测路径。

**只在 OTel 后端脱敏。** 拒绝，因为持久化 assistant 记录、原生 telemetry sink 和直接服务消费方仍会受到保护缺口影响。

## Consequences

所有观测路径拥有统一的基线策略，格式错误的持久化参数投影会 fail-closed。Telemetry 监听器不能重新放入已识别的秘密。普通文本中任意没有标签的秘密仍由部署方负责，模型可见的原始权威记录仍是本地会话数据，而不是可以安全导出的副本。
