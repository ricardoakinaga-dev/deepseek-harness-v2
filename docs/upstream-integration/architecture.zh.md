# Upstream integration architecture

[English](architecture.md) | 中文

此参考文档说明 `dsh update-v2` updater 的 ownership 和 data flow。Package-level API details 见 [`@deepseek-ai/dsh-upstream-reconciliation`](../../packages/runtime-diagnostics/upstream-reconciliation/README.zh.md)。

## Ownership

Custom repository 拥有自身 branch、policy files、accepted base、patch ledger、migration inventory、critical invariant manifest、validation commands 和 promotion decision。Upstream 只提供 source commits，绝不是这些 custom records 的 authority。

`apps/cli` 拥有 command parsing 以及 terminal 或 JSON presentation。无 boot reconciliation package 拥有 validation、Git operations、durable state、evidence 和 lifecycle rules。

## Control-plane records

`.upstream/config.json` 是经过验证的 configuration。`.upstream/base.json` 是 explicit accepted-base record。`.upstream/state.json` 记录一个 integration lifecycle。`.upstream/invariants.json`、`.upstream/patch-ledger.json`、`.upstream/protected-paths.json` 和 `.upstream/migrations.json` 定义 custom review inputs。

`.upstream/evidence/` 存放 immutable analysis 和 validation artifacts。`.upstream/history/` 存放 lifecycle history。`.upstream/lock.json` 串行化 updater mutations，`.worktrees/upstream-v2/` 包含 owned candidate worktrees。

## Analysis flow

Updater 验证 source URL 和完整 ref，获取 target object，记录 exact commit，解析 analytical comparison base，并计算 commit、path、package、schema、semantic 和 risk reports。

当 accepted base 缺失时，comparison base 只是 common ancestor。一旦 base 初始化，两个 compared heads 都必须从这个 exact accepted commit 派生。Analysis 写入 evidence，但不改变 custom Git refs。

## Candidate flow

Candidate creation 获取 nonce-bearing lock，检查 root cleanliness 和 identity，创建 owned branch 与 worktree，模拟 merge，并在 critical policy 或 conflict findings 时停止。成功 merge 后，会在 candidate 中记录 prospective base metadata，再进行 validation。

Validation 使用 bounded processes、临时 credential-free home、scrubbed environment 和 disabled package-manager install scripts 运行 custom gate definitions。只有所有 required gates 与 evidence freshness checks 通过，candidate 才具备 promotion 资格。

## Promotion 与 rollback

Promotion 重新检查 exact source、custom head、candidate commit、validation manifest、root branch 和 clean worktree，创建 compare-and-swap rollback anchor，然后 fast-forward custom branch。只有 verified candidate 后才推进 accepted base。

Rollback 检查 generated anchor 和 exact two-parent merge，然后创建 ordinary revert commits。它不会 reset、force-move 或 overwrite custom branch。中断操作的处理见 [recovery reference](recovery.zh.md)。

## Security boundary

Updater 提供 repository evidence 和 lifecycle fencing，不提供 hostile-code isolation。Candidate validation 可以访问 process 获准访问的 host resources；生产使用需要另行批准的 operating-system 或 remote sandbox。完整 threat scope 见 [upstream reconciliation threat model](../security/upstream-reconciliation-threat-model.zh.md)。
