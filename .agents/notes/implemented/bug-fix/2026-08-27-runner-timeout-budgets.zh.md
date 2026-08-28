# Agent Note: 为真实 subprocess-heavy contract test 设置预算

Status: implemented

[English](2026-08-27-runner-timeout-budgets.md) | 中文

## 问题

仓库的 Oxlint routing check 会启动多个真实 lint 进程，而 deep descendant test 会创建并 fold 一个 10,000 节点的 session chain。在受支持的 Node 22 runner 上，即使这些操作能够独立完成，20 秒的单测上限也会到期。因此默认 unit command 报告的是 timeout，而不是功能回归。

## 决策

两个执行多进程启动的 Oxlint test，以及 10,000 节点 descendant test，使用 60 秒单测上限。在 coverage instrumentation 和 shard contention 下会构造大型 TypeScript program 的 remote-model、dsh-tools catalog 和两个 WorkspaceAnalyzer test 使用 120 秒上限。真实 tsdown artifact handoff、ZIP compression 和 Ralph worker-stack suite 也使用同一个有限上限，因为 aggregate Vitest load 可能让 process、artifact 和 worker initialization 超过默认的五秒。terminal integration harness 使用 shipped 的 150 ms exact foreground readiness probe window，确保 loaded PTY 不会在 child marker 完成正常 output turn 之前判定失败。SQLite busy-journal pacing check 在 coverage 下使用 500 ms database busy window 和 51 次尝试，避免 instrumentation 引起的调度波动造成误报。这些都是 verification budget；不会改变 production timeout，也不会减少被测试的 workload。

## 验证

之前失败的 Oxlint contract suite 以 13/13 tests 通过，deep descendant test 在保留完整 10,000 节点 workload 的情况下独立通过；四个 aggregate-load-sensitive suite 合计以 67/69 tests 通过（本主机跳过两个 PowerShell case）。generator tests 现在把不依赖 workspace dependency tree 的 generated module 放入 system temporary directory；需要 workspace dependency tree 的 fixture copy 仍留在 checkout-local 的 explicit ignored test-residue pattern 下。这样可以避免 worktree fingerprint check 与 test cleanup 竞争，同时继续检测每个 non-ignored file。此次预算修改后会重复完整 unit run；coverage-shard diagnostics 还识别出现在已明确有限预算的 TypeScript generator tests。

## 曾考虑的替代方案

**减少 Oxlint probe 或 session node 数量。** 否决，因为这些 cardinality 是测试行为的一部分。

**移除单测上限。** 否决，因为挂起的 subprocess 或 traversal 仍必须在有限预算内失败。

**把默认 unit timeout 当成环境故障。** 否决，因为受支持的 runner 是仓库本地验证面的一部分，测试可以获得明确的有限预算。

## 后果

contract test 可以容忍已测量的启动与 CPU 波动，同时保留硬上限和原始断言。更慢的主机仍可能使用更大预算；这些上限是验证预算，不是性能声明。
