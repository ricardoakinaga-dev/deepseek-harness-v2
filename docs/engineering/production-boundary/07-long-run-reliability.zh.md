# Phase 3 多 agent 与 subagent 长时间可靠性

[English](07-long-run-reliability.md) | 中文

长时间可靠性是一个 time-series 声明。现有的无 key persistence 和 AgentLoop soak 建立了有用的本地行为，但不能替代包含 multi-agent workflow、subagent、tool、compaction、restart 和 fault injection 的运行。

## 可靠性 lane

| Lane | 工作负载 | 所需观察 |
|---|---|---|
| Smoke | 30–60 分钟，一个组装后的应用 | 完成、取消、restart 以及没有泄漏的资源。 |
| Nightly | 4–8 小时，重复 session 和 workflow | RSS、heap、handle、worker、process、event-loop delay、queue depth、latency 和 error slope。 |
| Release | 24 小时，真实的并发量 | 并发 1、5、10、25 和 50；provider、subagent、tool、compaction、取消和 restart 故障。 |

## 不变量

每个已启动的 child 都有一个 terminal outcome。每个被 owner 持有的 process、worker、listener、timer、file handle 和临时 artifact 都达到可测量的清理状态。取消或 crash 不能产生成功的 parent result。Retry 不能在没有幂等证明时重复执行已经 commit 的副作用。Session event sequence 在截断、restart 和 replay 后仍然有效。

## 测量协议

Report 按时间记录 sample，而不只是记录前后总量。每个 sample 带有工作负载、主机、commit、active run 数、queue depth、RSS、heap、event-loop delay、active resource inventory、child 与 workflow 数量、latency 分位数、错误和 fault injection。阈值是 lane 的配置字段，而不是产品中的隐藏常量。

## 停止条件

无法解释的正斜率、遗留 child、无界 queue、重复 terminal event、无法恢复的 session 或缺失 sample 都会使该 lane 无效。较短的成功 soak 不能抹掉较长的失败运行；审计保留两者，并维持保守的就绪上限。
