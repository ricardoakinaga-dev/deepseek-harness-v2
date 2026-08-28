# 当前架构

[English](architecture-current.md) | 中文

DeepSeek Harness 是 Cordis 组合，产品行为由 plugin 提供；package 拓扑和扩展规则见 [architecture](../architecture.zh.md) 与 [capability seam glossary](../glossary.zh.md)。

每个 capability 都分为 Service Definition、Service Provider 和 Consumer 角色。贡献通过 Cordis effect 和 event 注册，跨边界 identifier 使用 branded 类型，model-visible input 通过持久 session event vocabulary 表示。

agent loop、session lifecycle、prompt assembly、tool、compaction、workflow、subagent 和 transport 仍是分离的 extension surface。CLI workflow view 从 durable record 推导 status；所属 turn 或 step 关闭后，未完成 prefix 报告为 `interrupted`，不会 resume 或 repair work。

动态 package 执行目前是带 capability check 的同进程 `node:vm` membrane，不是操作系统 containment boundary。不可信 executable extension 不能作为 in-process extension 被接纳；在完整 provider 和 hostile fixture matrix 存在前，profile loader 仍不可用 process isolation。见 [plugin extensions](../security/plugin-extensions.zh.md) 和 [Phase 3 boundary map](../engineering/production-boundary/02-runtime-and-capability-map.zh.md)。
