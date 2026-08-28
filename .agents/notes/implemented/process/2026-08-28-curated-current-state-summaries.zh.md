# Agent Note: 人工维护的当前状态摘要

Status: implemented

[English](2026-08-28-curated-current-state-summaries.md) | 中文

## 问题

当前行为分散在子系统文档中，而 Agent Note 有意保留决策理由，不作为当前状态文档。大型 Phase 3 review 需要 architecture、security、testing 和 release facts 的简短地图，同时不能引入第二份详细 contract 或生成式 note index。

## 决策

`docs/knowledge/` 包含一个简短入口和四份 architecture、security、testing、release current-state summary。每份 summary 只陈述有限的当前事实，并链接到权威的子系统或工程文档。summary 与 Agent Note tree 分离，不会把 note filename 或正文变成生成式 index；[ephemeral query 决策](2026-08-28-ephemeral-agent-note-query.zh.md) 提供 active note 的有界发现。

## 备选方案

**从 Agent Note 生成 current summary。** 否决，因为决策历史不能可靠编码当前 behavior、package ownership 或现有 evidence；生成会让未经证明的推断看起来像 authority。

**把所有 summary 放进 Phase 3 execution document。** 否决，因为 operational current state 会与一个 program plan 耦合，并重复 owner 的子系统文档。

**建立中央生成式 Agent Note index。** 由 [不生成索引的决策](2026-07-19-remove-generated-agent-note-index.zh.md) 否决；这些 summary 提供当前状态方向，同时不重复 note inventory。

## 影响

knowledge layer 为维护者和 agent 提供简短起点，同时保持详细事实只有一个 home。它是人工维护的文档，链接的 current contract 发生变化时必须同步；它有意不对所有历史 note 分类、不推断 readiness，也不替代 evidence validator。
