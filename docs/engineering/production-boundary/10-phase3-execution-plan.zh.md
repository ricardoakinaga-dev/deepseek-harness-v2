# Phase 3 执行计划

[English](10-phase3-execution-plan.md) | 中文

本文档把生产边界 brief 转换为有序的本地执行计划。它授权仓库本地的设计、实现、测试、文档和证据更新，但不授权付费流量、签名、发布、不可逆 retention、破坏性迁移或远程 mutation。

## 工作流条目（workstream）

| Id | 工作流条目（workstream） | 第一个可验证切片 | 依赖 |
|---|---|---|---|
| `P3.1` | 插件与扩展隔离 | Trust 级别词汇、快速失败准入、process/OS runner probe、IPC protocol 和 hostile fixture | 原生 runner 可用性与安全评审。 |
| `P3.2` | 真实 DeepSeek provider | Credential-gated 通用 conformance lane 和已清理 report | 明确的 provider 授权与 disposable key。 |
| `P3.3` | 原生平台 | Linux、Windows 和 macOS 的原生矩阵 artifact | 原生 CI 或物理主机。 |
| `P3.4` | Workflow 与 session 运营 | 持久化 run state、owner fencing、inspect/status/cancel 和安全 resume 证明 | Event 词汇与 live controller owner。 |
| `P3.5` | 长时间可靠性 | Multi-agent time-series 工作负载和 fault-injection report | 真实 child/provider 组装和 runner 容量。 |
| `P3.6` | 发布、数据、性能、知识 | 绑定新鲜度的 evidence、release promotion check、data inventory、performance baseline 和 decision query | 已批准的签名、retention、backup 和预算 policy。 |

## Reference-name mapping

所提供 brief 的编号分析文件名被有意规范为下面的 canonical `00`–`10` 集合，使 baseline、quality vocabulary、runtime map 和 execution plan 各有稳定位置。这是已记录的替换，不是缺少分析文档。

| Brief analysis name | Canonical Phase 3 document |
|---|---|
| `01-plugin-isolation-analysis.md` | `03-plugin-isolation.md` |
| `02-provider-qualification-analysis.md` | `04-provider-qualification.md` |
| `03-native-platforms-analysis.md` | `05-cross-platform-qualification.md` |
| `04-workflow-session-lifecycle-analysis.md` | `06-workflow-and-session-lifecycle.md` |
| `05-long-run-reliability-analysis.md` | `07-long-run-reliability.md` |
| `06-release-data-security-analysis.md` | `08-release-data-and-performance.md` |
| `07-knowledge-distillation-analysis.md` | `09-knowledge-and-operations.md` |
| `08-phase3-execution-plan.md` | `10-phase3-execution-plan.md` |

## 有序门禁

1. 对齐 instructions、当前 commit、worktree、生成的 artifact、现有审计和 authority 范围。
2. 创建并配对 Phase 3 reference；用 `baseline.json` 记录 command、duration、exit、RSS、tests、skips、warnings、已清理的 environment、带 checksum 的 evidence file、commit 和 host，然后写入其 `production-readiness.json` companion。
3. 实现能够改善真实验收路径的最小本地基础，先处理 evidence 新鲜度和 trust 级别准入。
4. 运行受影响的 focused unit 和 integration 测试，然后运行组装后的 keyless 路径、build、typecheck、lint、hygiene、doc-sync 和 evidence check。
5. 获取独立批评，修复最大的受支持缺口，重新运行 regression check，并追加 execution state，不改写历史。
6. 只在有明确授权时运行 credentialed 和原生 lane；不可用的 lane 要记录为不可用，不能用 mock 或仿真替代。
7. 重新计算 readiness matrix。只有每个所需类别都有当前证据且不违反分类规则时，才能 promotion。

## 停止与交接规则

本地运行在真实外部边界停止并记录 blocker：缺少 provider 授权、原生主机不可用、签名身份、生产 policy、破坏性迁移、发布或重大架构分叉。Blocker 不是本地工作的失败。恢复前的新 task 必须明确 authority、环境、准确验收证据以及 rollback 或 recovery 路径。

## 完成定义

只有六个工作流条目（workstream）都具有当前证据或明确的外部 blocker，所有变更路径通过相关 gate，所有双语 pair 已同步，final audit 与 scorecard 一致，并且声明的就绪分类无需推断即可得到支持时，Phase 3 才算完成。
