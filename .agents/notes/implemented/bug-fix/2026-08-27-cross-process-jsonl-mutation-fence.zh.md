# Agent Note: 按 session 对跨进程 JSONL 修改加 fence

Status: implemented

[English](2026-08-27-cross-process-jsonl-mutation-fence.md) | 中文

## 问题

JSONL coordinator 只在一个后端实例内串行化修改。第二个进程可能在第一个进程检查之后删除、append 或修复同一个 session；此时按过时字节偏移回滚可能删除更新的数据，append 也可能重新创建已删除的 transcript。

## 决策

JSONL provider 在实体化、append、修复或删除前，通过 `@deepseek-ai/dsh-atomic-write` 获取位于 `<root>/.session-mutation-locks/` 下的每 session 锁。每项修改都会在持有锁时重新发现配置的唯一 transcript，并重新检查其 header、revision、torn-tail 状态和连续序列。Append 在已有文件上以不创建文件的方式打开；删除会在释放锁前完成命名空间持久化步骤。`mutationLockWaitMs` 是经过验证的配置；超时会快速失败且不改变 transcript。

锁名由转义后的 session id 生成，因此不同项目目录和配置编码仍共享同一把锁。删除操作会把取消信号传入锁获取流程，因此排队中的删除可以停止等待而不触碰持锁方。现有锁文件不会自动删除，因为锁龄不能证明另一个进程已经停止。

## 验证

JSONL 测试套件覆盖独立后端的首次发布竞争、append 序列重新检查、append 与删除竞争、绑定 revision 的修复以及锁超时。共享 atomic-write 测试覆盖文件锁原语。这些测试在 Linux 和 Node 22 上运行；不宣称原生 Windows、macOS 或独立操作系统进程证据。

## 曾考虑的替代方案

**每个后端实例只保留一个活动 writer。** 否决，因为进程内 coordinator 无法在另一个进程共享配置根目录时强制执行所有权。

**只依赖无冲突发布和 O_APPEND。** 否决，因为这些文件系统操作不能保护修复、删除或过时回滚，也不能使已检查的逻辑状态成为权威。

**将 provider 改为带事务行锁的数据库。** 否决，因为这会改变 JSONL 后端的存储格式和部署要求；小型锁文件机制可以覆盖现有仅追加 provider，而无需引入第二个持久化引擎。

## 后果

当文件系统支持排他的 `wx` 创建时，多个后端实例可以协调同一 session 的修改。崩溃的所有者可能留下锁；确认没有进程仍持有它后，需要由操作人员恢复。Fence 会阻止过时的 transcript 修改，但不提供 retention policy、进程身份认证，也不证明不正确支持排他创建的文件系统上的 provider 行为。
