# runtime-diagnostics/：宿主侧运行时诊断

[English](README.md) | 中文

这些包记录执行、环境能力、质量证据、artifact 和恢复状态的事实。它们不会替代产生或展示这些事实的产品 capability seam。

| 包 | 职责 |
|---|---|
| [`invariants/`](invariants/README.zh.md) | 检查包自有的运行时关系 |
| [`quality/`](quality/README.zh.md) | 定义质量契约、证据、artifact review、仲裁和完成 attestation |
| [`quality-local/`](quality-local/README.zh.md) | 将质量服务持久化到会话事件日志 |
| [`upstream-reconciliation/`](upstream-reconciliation/README.zh.md) | 通过隔离且绑定证据的 candidate 分析并 reconciliation upstream Git 输入 |

执行诊断由 [`util/execution-result/`](../util/execution-result/README.zh.md) 共享；该包记录正交的生命周期和语义结果，供工具及进程 provider 使用。

## 模型体验

无。本组记录宿主侧诊断，并将所有面向模型的投影交给 capability consumer。

#### KV Cache 影响

无直接影响；投影诊断的 consumer 负责任何请求前缀变化。

## 已知限制与暂缓事项

- **运行时诊断只在宿主侧** — 远程或分布式实现必须保留相同的来源、回放和失败分类保证。
