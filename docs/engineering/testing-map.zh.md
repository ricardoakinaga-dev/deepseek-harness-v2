# 测试地图

[English](testing-map.md) | 中文

仓库有四类互补证据：

| 类别 | 负责内容 | 初始基线 |
| --- | --- | --- |
| Unit/integration | 包行为和生命周期 seam | 14,592 个通过；一个 Oxlint contract 失败 |
| E2E | 组合后的 CLI 和真实进程行为 | 130 个通过；一个 PTY shutdown 超时 |
| Snapshot | 无密钥应用 transcript 和模型可见输出 | 122 个通过；四个失败 |
| Coverage | 仓库级 instrumented 分片 | 配置的运行在基线采集时仍未完成，因此单独记录 |

Snapshot fixture 必须运行真实组合示例。包级 mock 不能替代 transcript 覆盖。Coverage 分片需要独占输出、受限的子进程生命周期、确定性的 shard 选择和清理诊断。测试阶段预算区分 loader 启动、模型／工具执行、空闲等待和 teardown；失败必须指出阶段并保留原始 stderr。

规范命令和子进程启动模式记录在[testing.md](../testing.zh.md)中。最终 release 证据记录：coverage gate 选定的每个 instrumented source file 的 statements、branches、functions 和 lines 均为 100%；heavy correctness lane 在无 instrumentation 的情况下单独通过。无 key snapshot 和 e2e 总数分别为 126/2 和 131/73，release e2e worker pool 固定为一个以隔离进程 fixture。剩余性能和跨平台观察记录在[final-audit.md](final-audit.zh.md)的限制中。
