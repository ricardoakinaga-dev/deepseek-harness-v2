# Phase 3 插件与扩展隔离

[English](03-plugin-isolation.md) | 中文

当前动态 Host runner 使用 `node:vm`、受保护的 Context façade、approval 事件和 realm membrane。这些控制可以减少意外访问并限制普通错误，但不能建立 OS 安全边界：已批准的代码仍在 harness 进程中运行，并且可以使用提供给它的 service。

## trust 级别

| 级别 | 含义 | 准入规则 |
|---|---|---|
| `cooperative-vm` | 进程内 VM 和 membrane，适用于 first-party 或已经评审的代码。 | 必须明确标注，绝不能描述为恶意代码隔离。 |
| `confined-process` | 独立进程、版本化 IPC、清理后的环境、资源限制和树级 teardown。 | 需要可工作的进程 runner 和快速失败的 handshake。 |
| `native-os` | 由主机支持的 kernel 或 OS 机制提供进程隔离。 | 需要针对各平台的恶意 fixture 证据。 |
| `unavailable` | 当前主机无法建立所选级别。 | 拒绝激活，不能静默降级。 |

## 最小扩展

扩展点是 runner 的 Service Provider，而不是藏在模型 tool 中的第二套 policy。进程 runner 必须接收不可变的插件身份、明确的能力 manifest 和有界预算。IPC 只接受带版本的 JSON 消息，并设置 request id、消息大小限制和终止 handshake。它不能转发 ambient credential、任意 Context 对象或无界文件描述符集合。

Host runner 仍然负责 Cordis 注册和 session 归属。隔离子进程可以请求已声明的操作；Host 在派发前校验 owner、policy、大小、deadline 和取消状态。子进程退出、协议违规、超过 deadline 或 teardown 后仍存活的 descendant 都会使激活失败。激活到达 commit point 之前，不发布任何 handler 或 tool 注册。

## 验收证据

- 在每个支持的原生主机上运行 filesystem、network、进程可见性、创建 descendant、deadline、输出大小、signal 和 crash fixture。
- 缺失或失败的 runner 产生结构化的 `unavailable` 结果，并且不留下 active fiber、handler、child 或 pending request。
- IPC fuzz 和 replay 测试拒绝未知版本、重复响应、错误的 run identity、超大 frame、格式错误的 JSON 和延迟消息。
- 现有 VM 测试仍是 defense-in-depth 测试；它们本身不能提升 trust 级别。
