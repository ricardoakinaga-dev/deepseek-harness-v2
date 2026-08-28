# Agent Note: 有界会话删除

Status: implemented

[English](2026-08-27-bounded-session-deletion.md) | 中文

## Problem

持久化 seam 可以追加、检查、加载和列出会话日志，但没有删除一个已存储会话的持久操作。产品已有的归档操作刻意不破坏数据（[会话归档](2026-07-31-session-archive-global-set.zh.md)）；物理删除需要独立的所有权与持久性规则。

## Decision

新增的异步操作是 `SessionPersistence.delete(id, signal?)`。已实体化 id 被删除时返回 `true`；id 缺失或只有未实体化的 create 意图时返回 `false`。`PersistenceCoordinator` 将删除与同 id 写入和退役串行化，拒绝活动所有者和独占的未发布 preparation，并且只在后端报告持久提交后使缓存状态失效。这扩展了[共享持久写入协调器](../architecture/2026-06-18-shared-persistence-write-coordinator.zh.md)的所有权和排序规则，而不改变现有的[会话持久化 seam](../architecture/2026-06-14-session-persistence.zh.md)。排队期间及后端提交前的取消会拒绝；已经开始的提交会完成，因此调用方不会把部分删除的取消结果误认为安全状态。

`PersistenceBackend.deleteStored(id, signal?)` 钩子将存储细节留在后端。JSONL 只删除配置编码的 transcript：POSIX 执行 unlink 并同步父目录，Windows 使用同目录唯一 tombstone 和 `MoveFileExW(..., MOVEFILE_WRITE_THROUGH)`。会话目录为其他会话自有产物保留。SQLite 在 `BEGIN IMMEDIATE` 中删除 `sessions` 行；schema 外键级联删除其事件行，提交前取消会回滚事务。

## Alternatives considered

**暴露一个不经协调的后端删除方法。** 否决：调用方可能与活动写入、退役排空或未发布恢复 preparation 竞态，删除仍由进程拥有的身份。

**递归删除 JSONL 会话目录。** 否决：该目录预留给额外的会话自有产物，有界 transcript 操作不应删除自己不理解的无关条目。

**把命名空间或数据库变更后的取消视为回滚请求。** 否决：JSONL unlink 或已提交的 SQLite 事务都没有可移植的持久性点后回滚；API 完成已经开始的提交，并明确取消截止点。

## Consequences

直接的持久化 Consumer 可以使用删除能力，无需新增 app、CLI 或远程端点。重新打开任一第一方后端后，已删除 id 不再列出；重复删除以幂等的 `false` 返回。保留策略、调度和批量清理仍由调用方负责；JSONL 辅助文件（如存在）不会被隐式删除。

## Testing

共享持久化 contract 为两个第一方后端覆盖成功删除、缺失 id、无变更取消和列表缺失。共享协调器 contract 覆盖活动 Session 持有 id 以及未发布 preparation 被保留时的拒绝。JSONL 测试验证 transcript 删除以及重新打开后的缺失。SQLite 测试验证会话行和级联事件行在一个事务中删除、行变更后取消会回滚，并在重新打开后仍然缺失。
