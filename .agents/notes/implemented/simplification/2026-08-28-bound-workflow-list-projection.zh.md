# Agent Note: 将 workflow 列表投影限制为摘要

Status: implemented

[English](2026-08-28-bound-workflow-list-projection.md) | 中文

## 问题

操作层 workflow 投影器曾为列表、验证和检查使用同一个 fold。列表只返回摘要和会话级问题，但 fold 会在每个会话状态中保留每一条规范化 workflow 事件。持久化 `inspect()` 仍会先物化完整事件数组，因此这项变更可以删除第二份 timeline 副本，但本身不能让物理读取达到有界内存。

## 决策

Workflow fold 接受明确的 timeline 收集模式。`workflow list` 在收集 timeline 关闭的情况下 fold 持久会话，只保留状态、成员计数、违规和问题所需的字段。Workflow inspection 和公开投影路径在调用方需要生命周期记录时保留规范化事件；持久来源保持不变。

## 考虑过的替代方案

**让每个操作都保留完整投影。** 拒绝，因为列表输出从不读取 timeline payload，所以保留它们只会在不增加可观察行为的情况下按历史事件数增加内存。

**从持久化服务中删除 timeline 记录。** 拒绝，因为检查、导出、重放和未来的 operator 需要仅追加记录；优化应放在不消费 timeline 的读取投影上。

**增加全局历史上限。** 拒绝，因为截断会让看似有效的 workflow 摘要依赖任意上限，还可能隐藏较早的生命周期违规；列表根本不需要 timeline，而检查必须保持完整。

## 后果

Workflow list 在 fold 后不再保留规范化 timeline 记录；检查仍会返回所选 workflow 的完整 timeline。底层持久化读取仍与最大被检查 session 成正比；真正有界的 list 需要 streaming 或 paged persistence seam。两种模式的状态派生保持一致，因为 timeline 记录属于展示数据而非生命周期状态。

## 验证

CLI 操作套件继续通过真实 JSONL 持久化服务覆盖 list 和 inspect，包括已完成和中断的运行。投影器的显式模式使 list-only fold 不包含 timeline 事件，同时为 inspect 保留这些事件。
