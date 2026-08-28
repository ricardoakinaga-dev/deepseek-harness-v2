# Agent Note：版本化生产边界证据基线

Status: implemented

[English](2026-08-28-production-boundary-evidence-baseline.md) | 中文

## Problem

Phase 3 计划需要区分通过的本地检查与不可用的 provider、原生主机、签名身份或生产策略。现有 State-of-the-Art ledger 会把文档和 artifact 绑定到 checkout，但不会把六个 Phase 3 工作流、进程测量、主机身份和已清理的环境元数据作为一个运行基线来验证。

## Decision

`pnpm run production-boundary:check` 负责 `artifacts/engineering/production-boundary/` 下版本化的 `baseline.json` 及其 `production-readiness.json` companion。该 schema 要求记录 `P3.1` 至 `P3.6` 每个工作流，记录每条命令的状态、时间戳、持续时间、退出码、峰值 RSS、测试或 gate assertion 计数、跳过项、警告、文本证据引用、带 checksum 的 regular evidence file 和已清理的环境元数据，并把结果绑定到完整 commit、未被忽略的 worktree 内容指纹、指纹算法和主机。`passed` 必须使用退出码 `0`、至少一个成功 assertion、零 failed 与 skipped test、没有 skip reason，并具有位于 production-boundary artifact 目录下且包含 command/status/count marker 的 generated `test-log` 或 `report`；现有 source file 不能被重新标记为 proof。`failed` 必须使用非零退出码；不可用和未执行状态必须提供原因。evidence file 会检查 repository containment、存在性、regular-file 状态、byte count 和 SHA-256。敏感环境变量名称和带有凭据特征的文本会被拒绝。写入器拒绝意外覆盖，并通过可恢复的 pair transaction 暂存两个记录；检查器不会把 readiness 提升到基线中记录的分类之上，还会验证 companion 的字节、capture timestamp、identity、host 和 workstream count。

Phase 3 基线与 State-of-the-Art 文档 ledger 保持为两个独立的门。文档 ledger 负责计划引用和 artifact checksum；生产边界门负责运行结果 schema、evidence-file freshness 和绑定 baseline 的 readiness summary。

## Alternatives considered

**把字段加入 State-of-the-Art ledger。** 否决，因为旧 ledger 服务九个通用 readiness 类别，并且命令和 artifact 语义不同；合并 schema 会让两个门都更难使用和演进。

**把基线保留为 Markdown。** 否决，因为完整性、重复工作流覆盖、退出码规则、凭据拒绝和新鲜度需要可执行验证。

**提交特定主机的生成结果。** 否决，因为生成的测量和被忽略的 artifact 是本地证据，不是可移植的源代码契约；每个 checkout 和主机都必须重新生成记录。

## Consequences

本地 Phase 3 运行现在有一个机器可读的证据边界，不能默默把缺少外部授权当作通过。该记录有意不作为签名、provider 资格、原生平台结果或生产批准。Pair write 会在下一次读取前恢复 prepared transaction；未来修改 schema 时必须增加新的基线版本并提供验证器支持。

## Verification

- `pnpm exec vitest run scripts/engineering/production-boundary-check.spec.ts scripts/engineering/state-of-the-art-check.spec.ts`
- `pnpm run verify-translation-pairing --write scripts/engineering/README.md`
