# Phase 3 运行时与能力地图

[English](02-runtime-and-capability-map.md) | 中文

DeepSeek Harness 由 Cordis 插件组装而成。下表标出每项生产边界关注点的当前 owner 以及最小安全扩展点。

## owner 地图

| 关注点 | 当前 owner | 现有扩展点 | Phase 3 问题 |
|---|---|---|---|
| Agent 和 session 主干 | `packages/core/agent`、`packages/core/session`、`packages/session` | Agent 生命周期、`SessionEventMap`、持久化 provider | 重启和 inspect 能否区分持久事实与实时 owner？ |
| 动态扩展 | `packages/extensions/cordis-host-runner`、`cordis-client-runner` | Runner Service、approval 事件、Host/Client 两半 | 模型编写的代码运行前需要哪一个 trust 级别？ |
| 进程和文件效果 | `packages/subprocess`、`packages/sandbox`、`packages/shell` | Service Provider 和按调用解析的 policy | 每台主机上的原生机制如何证明请求的效果？ |
| 模型 provider | `packages/llm/llm`、`packages/llm/llm-deepseek`、retry 与 credential seam | Adapter 和 provider registry | 带凭据运行能否证明完整的流式、tool、usage、abort 和错误路径？ |
| Workflow 执行 | `packages/workflow`、`workflow-worker-thread`、`tool-workflow` | WorkflowEngine 和生命周期事件 | 运行能否在不重复执行的情况下被观察、取消和恢复？ |
| 发布和证据 | `scripts/engineering`、`scripts/release`、CI workflow | Gate、release family 和 evidence ledger | 字节、来源证明、平台 lane 和声明是否独立且当前？ |

## 组装规则

Consumer 使用 Service Definition / Service Provider / Consumer 三种角色。新的生产行为应挂接到已有 service、event、tool、command、job 或 provider。只有当各角色必须独立演进时，才有理由新增能力 seam；访问 provider 内部实现的中央 manager 不是可接受的捷径。

会影响模型请求的模型可见输入和运营状态必须由 session event 表示。只读 projection 可以增加 inspect，但不能改变 canonical event stream。每个资源 owner 都必须提供 settlement 路径和有界的 teardown 观察。

## 地图维护

本文档记录 owner 和问题，不记录实现状态。下面各工作流条目（workstream）页面记录每项关注点的当前限制和验收证据。包发生移动时，其 README、生成的 catalog、链接和本地图必须一起修改。
