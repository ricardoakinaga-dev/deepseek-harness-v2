# Agent Note: 安全会话导出模式

Status: implemented

[English](2026-08-27-session-export-safety.md) | 中文

## Problem

操作 CLI 的 `session export` 会直接暴露完整 JSONL 会话 artifact，没有区分元数据报告与敏感 transcript 输出；操作员也没有删除会话前的预览模式。

## Decision

`session export` 默认使用 `safe`，通过已有持久化服务的逻辑 inspection 读取会话，返回元数据、事件计数以及明确的 `payloads: omitted` 标记。`diagnostic` 增加事件序号、时间戳和类型标识，但仍省略事件数据。只有带 `--ack-raw` 才能使用 `raw`；JSON 输出记录 `acknowledged: true`，终端输出会先警告 stdout 含敏感数据，再写入后端拥有的 artifact。任何模式都不会重建或修复会话。

`session delete --dry-run` 通过 `inspect()` 验证所选会话，并报告 `changed: false`。真正删除仍要求 `--yes`；两条路径都使用现有持久化协调器，因此 CLI 不复制文件，也不绕过所有权与持久化规则。

## Consequences

常规自动化可以检查会话结构，而不会把 prompt、tool argument 或 provider response 放入输出。显式的归档或事件处理流程仍可以使用 raw 导出，但确认项属于命令行，机器可读记录也会保留确认状态。CLI 仍只支持 JSONL provider，并且不会声称支持通用 fork 或 resume。

## Alternatives considered

**保留 raw JSONL 作为默认值。** 这会保留现有操作流程，但也会让意外暴露 transcript 成为正常结果，因此被拒绝。

**只添加警告而不要求确认。** 自动化很容易忽略警告，警告也不能把敏感输出变成有意操作，因此 raw 导出不采用该方案。

**由 CLI 直接删除文件。** 直接删除会绕过持久化协调器的所有权、串行化和持久化规则，因此命令继续调用现有 service。

## Testing

CLI 参数测试覆盖安全默认值、diagnostic 与 raw 选项、无效组合和 raw 确认要求。操作测试覆盖不含 payload 的 safe 输出、diagnostic 事件标识、已确认的 raw 输出、删除 dry-run、真实删除以及已有持久化服务集成。
