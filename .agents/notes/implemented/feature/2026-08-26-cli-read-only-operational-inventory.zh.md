# Agent Note: CLI read-only operational inventory

Status: implemented

[English](2026-08-26-cli-read-only-operational-inventory.md) | 中文

## Problem

启动器可以检查静态 profile 组合和前置条件，但 operator 仍然没有通用命令来查看持久化 session、本地 skill、已配置 plugin 或 workflow capability row。为了获得这些信息而复用 live profile 会启动 provider，使诊断依赖运行时状态或产生副作用。

## Decision

启动器提供只读的 `agent`、`session`、`skill`、`plugin` 和 `workflow` inventory command。Session 和 agent 清单读取持久化 JSONL header；inspection、export 和 replay 读取安全的事件 projection。Skill command 使用现有 registry 和 filesystem provider，但不启用 watch 或执行 skill。Plugin 和 workflow command 检查已验证的静态 profile 组合；只有启用的 worker-thread engine row 存在时，workflow 才报告 engine 已配置。Human 和 JSON 输出使用带版本的 projection，inspection payload 通过共享的敏感值 redaction。

这些 command 不会启动 profile、执行 workflow 或 skill、安装或移除 plugin、改写 profile 数据，也不会声称拥有 live Fiber 状态。`session export` 和 `session replay` 是持久化记录的只读 projection；replay 不会重新执行 model 或 tool effect。规范的 session record 仍是忠实 model replay 的来源，不会被 presentation redaction 改写。这个 runtime inventory 与 package-layout discovery proposal 分开；后者处理生成式仓库维护清单。

## Alternatives considered

**启动临时 profile 并查询 live service：** 否决，因为 provider startup 有副作用，无法为只读诊断提供可靠保证。

**在启动器中复制每个应用的管理 command：** 否决，因为 live agent control、workflow execution 和 provider-specific skill policy 属于各自的 application plugin；启动器只拥有稳定的 durable 和 static projection。

**直接打印原始 persistence 或 loader object：** 否决，因为原始 record 可能含有敏感值和实现细节；projection 可以固定输出版本并提供安全诊断。

## Consequences

Operator 可以在启动前检查主要 durable 和 static operational surface，并在脚本中使用 JSON 输出。缺失的 ID 会以非零状态返回安全结果或诊断。Live process state、会改变状态的 lifecycle action、provider call 和 application-specific workflow definition 仍不属于此 command family，需要明确的 owner。

Focused verification 覆盖 parser routing、无效调用拒绝、按 profile 检测 workflow engine、稳定的 human/JSON renderer 以及缺失 plugin 的失败行为。由于 provider 只为观察而 mount，并在退出前 dispose，command 保持只读。
