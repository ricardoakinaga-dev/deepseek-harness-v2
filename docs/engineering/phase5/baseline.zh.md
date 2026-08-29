# Phase 5 Linux baseline

[English](baseline.md) | 中文

此记录是获授权的 Phase 5 Linux 工作的可复现起点。它由 `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json` 生成，机器记录见[`baseline.json`](../../../artifacts/engineering/phase5/baseline.json)。

## Host

记录的 host 是 Linux x64，kernel 为 `7.0.0-30-generic`，Node 为 `v22.19.0`，pnpm 为 `11.7.0`，可用 CPU 为四个，ext4 根文件系统报告的 memory 为 16,494,395,392 bytes。Bubblewrap `0.9.0` 可用，Landlock LSM 已列出，非特权 user namespace 已启用，`musl-gcc` 不可用。

Baseline 进程报告 effective capability 为零，`NoNewPrivs=0`。这些事实描述 runner，不能证明 extension policy 已被强制执行。

## Checkout 与命令

该记录绑定`baseline.json`中捕获的精确 commit 和 non-ignored worktree fingerprint、configuration fingerprint、UTC 时间、单调命令耗时、exit status、output digest、warning、test counter、skip，以及清理 credential 变量后的命令环境。

Node、pnpm 和 Git status probe 通过。Phase 4 candidate 与 State-of-the-Art freshness probe 失败，因为它们的生成记录描述旧 checkout；这些记录仍是历史记录，不作为 Phase 5 证明。

每条命令记录 baseline 进程 RSS。此 baseline runner 不采样 child-process RSS；相关 workstream harness 提供该数据前，它仍是明确限制。

## Scope 限制

此 baseline 不执行 provider request、Windows 或 macOS native lane、signing 或 attestation、发布、部署、破坏性 retention，或 production key-management 操作。提供的 Phase 5 brief 在第 52 节开始 `LEAK CRITERIA` 文本后被截断；这里不推断缺失的尾部。

每次 non-ignored source、documentation、control-plane 或 configuration 变化后都要重新生成此记录。commit 或 worktree fingerprint 与此记录不同的 readiness 记录属于 stale。

## 相关记录

- [Phase 5 执行计划](../../../.agent/plans/phase5-linux-production-completion.md)
- [Phase 5 readiness record](../../../artifacts/engineering/phase5/readiness.json)
- [Phase 4 final audit](../phase4/final-audit.zh.md)
