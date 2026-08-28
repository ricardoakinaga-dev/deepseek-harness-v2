# Phase 3 生产边界：当前基线

[English](00-current-baseline.md) | 中文

本文档记录 Phase 3 生产边界计划的起始状态。详细行为仍由 [architecture.md](../../architecture.zh.md)、各包 README、[威胁模型](../../security/threat-model.zh.md) 以及每个工作流条目（workstream）标出的源文件负责。

## 基线事实

| 事实 | 当前证据 | 解释 |
|---|---|---|
| Checkout | `87eae4ba4c71bd56c9f80c3608135c5ddc454401`，分支为 `master` | 基线绑定到一个完整 Git commit 和 worktree 指纹。 |
| 主机 | Linux `x64`、Node `22.19.0`、pnpm `11.7.0`、4 个 CPU | 本地证据只对这台主机和这套工具链有效。 |
| 仓库构建 | 当前 artifact 目录重新生成后，`pnpm run build` 通过 | Host、Client 和 Web 输出存在，但 Vite 仍报告较大的 Web vendor 和 C++ 语言分片。 |
| 当前就绪级别 | `MVP` | baseline 及其 readiness companion 明确记录 provider、原生平台、OS 恶意代码隔离、保留策略、实时控制和签名仍不完整。 |
| 外部证据 | 本 checkout 中不可用 | 不得推断已执行付费 provider 请求、原生 macOS 运行、原生 Windows 运行、签名身份、发布或生产部署。 |

## 就绪决策

Phase 3 从 `MVP` 开始。只有当前命令结果、其机器可读 artifact 以及相关源代码或组装路径彼此一致时，类别才能标记为 `proven`。`failed`、`unavailable`、`not-run` 和 `stale` 是不同状态，任何状态都不能伪装成成功的就绪声明。

早期 State-of-the-Art ledger 曾记录后续构建不再生成的 Web 分片。当前的正确做法是从当前构建重新生成证据，而不是放宽 checksum 或新鲜度校验；production-boundary writer 对每个 evidence file 应用相同规则。

## 证据规则

- 每个结果记录命令、开始和结束时间、退出状态、持续时间、可用时的峰值 RSS、测试或 gate assertion 计数、跳过项、警告、已清理的环境、文本 evidence、带 checksum 的 evidence file、commit 和主机身份。`passed` 结果还需要位于 production-boundary artifact 目录下、带 marker 的 generated test log 或 report。
- 每个声明都指向无需凭据即可定位的命令或 artifact；secret、authorization header 和原始模型文本记录绝不进入证据。
- ledger 记录实际运行的内容。审计另行记录不可用的内容以及缺失证据阻止更高分类的原因。

## 起始风险

最高风险的本地边界是模型编写的动态扩展代码：当前 `node:vm` runner 是协作式的进程内 realm，并且可以访问已批准的实时服务。最高风险的外部边界是带凭据的 provider 行为和原生平台运行。因此，Phase 3 在提升就绪级别之前，优先建立明确的 trust 分类、快速失败的准入规则和证据新鲜度。
