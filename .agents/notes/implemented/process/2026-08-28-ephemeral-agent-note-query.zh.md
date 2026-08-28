# Agent Note: 不生成索引查询 active Agent Note

Status: implemented

[English](2026-08-28-ephemeral-agent-note-query.md) | 中文

## 问题

生命周期和类别目录树避免结构发现依赖生成的索引，但较大的 active corpus 仍让维护者和 agent 的语义发现变慢。普通仓库搜索不提供有界元数据、确定性排序，也不明确说明 archived note 已被排除。

## 决策

`pnpm run knowledge:notes` 通过 `scripts/agent-note-tree.ts` 发现 active note，并提供只读、临时查询。它支持不区分大小写的 literal search、lifecycle 和 class filter、正数结果上限，以及人类可读或有界 JSON 输出。每个结果包含仓库相对路径、lifecycle、class、文件名日期、标题和 status；正文只用于匹配，命令绝不输出正文。查询每次都读取当前目录树，排除冻结的 archive，不写入索引，也不改变 note authority。它补充了 [不生成索引的决策](2026-07-19-remove-generated-agent-note-index.zh.md)，不会恢复提交式或生成式的全 corpus 清单。

## 备选方案

**提交生成的时间顺序索引。** 已由 [不生成索引的决策](2026-07-19-remove-generated-agent-note-index.zh.md) 否决，因为每次 note 移动或新增都会产生共享合并热点，并重复记录路径已经编码的事实。

**按需生成不提交的完整索引。** 否决，因为仍需维护第二个 renderer，且展示的内容超过有界 query 的需要；本命令返回可发现的元数据和链接，而不是另一份文档。

**建立持久化搜索数据库。** 否决，因为这会为一个 authority 已经是 active note 文件的 corpus 增加派生状态和新鲜度修复；未来若需要结构化 owner 或 package 查询，应先把这些字段确立为有文档的 note 格式。

## 影响

维护者可以用确定且有界的输出搜索当前决策，同时保持生命周期／类别文件系统为 authority，并让 archive 排除在当前状态结果之外。每次 query 都重新读取 active note 文件，因此没有需要修复的陈旧索引，但时间复杂度随 active corpus 线性增长。搜索是 literal 的，metadata 字段从既有文件名和 header 推断；在有意引入 schema 前，owner 和 package facet 仍是自由文本。

## 验证

`scripts/knowledge/agent-note-query.spec.ts` 覆盖 literal filter、lifecycle/class narrowing、稳定排序、截断、正文省略和非法 limit。命令及其文档由仓库 TypeScript、lint、文档和 translation-pairing gate 覆盖。
