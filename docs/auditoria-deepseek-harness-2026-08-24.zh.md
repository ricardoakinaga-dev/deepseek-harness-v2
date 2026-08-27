# 审计报告：DeepSeek Harness

[English](auditoria-deepseek-harness-2026-08-24.md) | 中文

审计日期：2026-08-24；范围：`docs/` 中的文档、架构、源代码、测试、门禁、构建、安全性和已发布工件；方法：仅进行读取检查，运行可用门禁，并比较文档、实现和实际观察结果。

## 总体结果

总体评分：**87/100**。

项目拥有非常扎实的技术基础：基于插件的模块化架构、事件驱动的持久化、严格的 TypeScript 契约、自动化文档以及对真实场景的良好覆盖。

目前仍不能把仓库视为完全 green 的生产状态，因为存在四项重要问题：`pnpm run hygiene` 在 vendoring 检查中失败；完整测试套件因超时结束并失败；快照因子进程超时和 Node.js 警告失败；HTTP provider 明确声明尚未实现 SSRF 防护或私有网络访问防护。

## 优点和缺点摘要

优点：

- 插件、能力和 consumer 的架构一致且可扩展。
- 会话日志使模型可见状态能够被重建和审计。
- SQLite 持久化、关系不变式和 replay 构成成熟基础。
- 严格 TypeScript、opaque ID、判别式 union 和静态门禁降低了集成错误。
- 文档拥有广泛自动化：`doc-sync` 的 28 个门禁全部通过。
- 构建工件 smoke 测试 30 个全部通过。
- 凭据处理和 sandbox 限制都以诚实方式记录。

缺点：

- 主分支不是完全 green，因为 `rescope-vendor` 失败。
- 完整测试执行时间长，并且容易受到资源竞争影响。
- 本次执行未能成功完成完整覆盖率门禁。
- web fetch 不会阻止 SSRF 或私有网络目标。
- 存在 listeners、React key、异步 assertion 和大 chunk 警告。

## 各维度评分

这些评分是审计判断，不是覆盖率百分比。

| 审计维度 | 评分 | 评价 |
|---|---:|---|
| 总体架构和模块化 | 94 | 插件、能力和 consumer 的分离非常出色。 |
| 可扩展性和集成点 | 93 | extension point 定义清晰且有文档说明。 |
| 架构文档 | 94 | 清晰、全面，并且与系统设计一致。 |
| 文档导航和可用性 | 86 | 内容丰富，但较长且部分目录非常大。 |
| 文档自动化和同步 | 96 | `doc-sync` 的 28 个门禁全部通过。 |
| 双语文档流程 | 91 | 配对、hash 和结构检查自动化良好。 |
| TypeScript 和类型安全 | 94 | Typecheck、lint 和静态契约非常强。 |
| agent loop 和生命周期 | 92 | turn、abort、工具和不变式处理良好。 |
| 持久化、replay 和耐久性 | 95 | 项目最强的部分之一。 |
| 单元测试和集成测试 | 83 | 覆盖范围很大，但完整套件未能干净结束。 |
| 行为快照 | 82 | 策略良好，但存在超时和环境敏感问题。 |
| 代码覆盖率 | 78 | 本次执行未能成功完成完整门禁。 |
| 构建和工件完整性 | 89 | 构建和发布工件 smoke 通过，但存在警告。 |
| API、SDK 和协议 | 90 | 契约生成和工件验证良好。 |
| Sandbox、凭据和隔离 | 84 | 控制措施较强，但限制已明确记录。 |
| 网络和 Web 安全 | 82 | HTTP 限制良好，但缺少 SSRF 防护。 |
| 界面和视觉体验 | 86 | 覆盖良好，但有 React 警告和大 chunk。 |
| 性能和反馈时间 | 68 | 主要运营弱点。 |
| 跨平台能力 | 87 | 考虑了 Linux、macOS 和 Windows，但 Windows enforcement 部分有限。 |
| 发布质量和 hygiene | 81 | 主分支仍有一个 hygiene 门禁失败。 |
| **总体评分** | **87** | **基础非常优秀，但仍有运营和安全待办事项。** |

## 文档审计

### 架构和组织

架构文档解释了项目的核心模型：一切都是插件；能力由定义、provider 和 consumer 组成；loop 拥有明确的扩展点。相关结构位于 [architecture.md](architecture.zh.md)。

文档在架构、子系统、cookbook、用户文档、包契约和生成参考之间进行了合理分层。这减少了规则重复，也为不同概念提供了清晰归属。

### 质量和自动化

[testing.md](testing.zh.md) 定义了单元测试、集成测试、真实 API、快照、浏览器和构建工件 smoke 等层次。该策略也正确区分了 source plane 和 artifact plane。

`doc-sync` 的 28 个门禁全部通过，包括 Markdown 链接、生成目录、Mermaid、scoped event、类型等价性、export JSDoc、双语配对、budgets 和 website 验证。

这是一个重要优点：文档被视为可验证的系统输出，而不只是手工维护的文本。

### 双语文档

[i18n/README.md](i18n/README.zh.md) 要求 `.md`、`.zh.md` 和 `.i18n.yaml` 三个文件，并记录 blob hash 和结构检查。这可以发现未确认的改动，避免翻译在没有提示的情况下过期。

限制也被正确记录：门禁可以确认 hash 和结构，但不能单独判断两个版本的语义质量或术语是否自然。

### 可用性和改进机会

文档很全面，但一些生成目录和参考页面非常长。这对参考资料是合理的，不过会增加阅读和维护成本。

建议为新贡献者增加一条简短入口路径，说明如何安装、运行示例、修改插件并执行相关门禁。也可以更明确地区分日常开发路径和高级架构路径。

## 程序审计

### 架构和可扩展性

包和 capability 的分离保持一致。系统通过 provider 和 consumer 扩展，而不是把行为集中到 agent loop 中。这便于单独测试 provider，也便于替换平台实现。

shell、filesystem、web、LLM、subagent、workflow、terminal、skill、session 和 interaction 之间具有良好对称性。

### Agent loop 和生命周期

loop 记录持久化的 turn 和 step 边界，重建 request header，持久化 chunk 和 message，处理工具调用并响应 abort。

工具 scheduler 具有受限 pool、barrier、有序结果、reclassification，以及 abort 后对跳过操作生成的结果。不变式会验证冻结的 request、session ID、由日志推导的 message 和 header 是否保持一致。

### 持久化和 replay

SQLite 存储使用版本化 schema、`foreign_keys`、事务、application ID、耐久性检查、revision、packing/compression 和过期状态修复。

持久化事件、envelope 验证、message 重建和 differential test 的组合是系统中最成熟的部分之一。

### 安全性

本地凭据存储使用原子写入、locks 和限制性权限。sandbox 采用 fail-closed 策略，并明确说明包括 Windows enforcement 部分有限在内的限制。

主要风险是 web fetch：provider 限制 URL、响应、timeout、charset、content type 和 redirect，但不会阻止私有网络或 loopback 目标。`packages/web/web-fetch-http/src/provider.ts` 中的文档正确警告了此限制，但技术风险仍然存在。

### 构建和工件

`typecheck`、`lint` 和 `build` 均通过。构建后的二进制和 worker smoke 测试 30 个全部通过。

构建会输出 plugin timing warning，Vite 会报告超过 500 KB 的 chunk，包括接近 745 KB 的 vendor chunk 和接近 638 KB 的 C++ chunk。这不阻止执行，但需要分析初始加载和 code splitting。

### 测试和覆盖率

`pnpm run test` 通过 14,589 个测试，并因 timeout 失败 4 个测试。失败的测试在单独执行、使用更长 timeout 和单 worker 时通过，这说明存在资源竞争和 harness 脆弱性。

`pnpm run test:e2e` 通过 131 个测试；因为没有 `DEEPSEEK_API_KEY`，依赖真实 API 的场景被跳过。

`pnpm run test:snapshot` 通过 120 个测试，并失败 6 个。失败涉及超过 30 秒的子进程和 stderr 中的 SQLite warning。

分片覆盖率测试在 Typert generator、client catalog 和增量 Markdown 测试中出现 timeout，完整门禁无法完成。由于覆盖率数据没有可靠完成，本文不提供数字覆盖率评分。

## 优先问题

| ID | 严重性 | 问题 | 影响 | 建议操作 |
|---|---|---|---|---|
| AUD-001 | 高 | `rescope-vendor` 因过时的 exact edit 失败。 | release 和 hygiene 不能完全 green。 | 更新或删除旧 edit，并为最终状态添加回归测试。 |
| AUD-002 | 高 | 完整测试、快照和覆盖率存在 timeout。 | CI 不稳定、反馈缓慢并产生 false negative。 | 按成本分片、限制并发，并分离 startup timeout 和 execution timeout。 |
| AUD-003 | 有条件的高 | web fetch 没有 SSRF 或私有网络防护。 | 暴露环境中模型可能访问内部服务。 | 实现 egress policy、allowlist 以及 IP/redirect 验证。 |
| AUD-004 | 中 | 快照依赖 Node warning 和子进程 timeout。 | transcriptions 会因环境条件失败。 | 固定 fixture 环境，并保持严格 stderr 检查。 |
| AUD-005 | 中 | 文档和覆盖率反馈速度很慢。 | 开发和诊断成本较高。 | 优化生成、缓存、分片和内存使用。 |
| AUD-006 | 低/中 | 存在 React key、listener 和未等待 assertion warning。 | 质量信号可靠性下降。 | 在升级主要依赖前修复这些 warning。 |

## 已执行的验证

| 验证 | 结果 |
|---|---|
| `pnpm install --frozen-lockfile` | 使用 Node 22.19 和 pnpm 11.7 通过。 |
| `pnpm run doc-sync` | 28/28 个门禁通过。 |
| `pnpm run typecheck` | 通过。 |
| `pnpm run lint` | 通过。 |
| `pnpm run build` | 通过。 |
| 构建后的 `pnpm run hygiene` | 12/13 个门禁通过。 |
| `pnpm run test` | 因 timeout 失败 4 个。 |
| `pnpm run test:e2e` | 通过 131 个；无 key 时跳过 API 测试。 |
| `pnpm run test:snapshot` | 因 timeout 或 warning 失败 6 个。 |
| 构建工件 smoke | 30/30 通过。 |
| 分片覆盖率 | 未完成；分片出现 timeout。 |

## 审计限制

- 没有 `DEEPSEEK_API_KEY`，因此没有验证真实 API provider 行为。
- 没有执行 `check:windows-wine`，也没有运行真实的 macOS 和 Windows 矩阵。
- 没有执行生产负载测试或外部 penetration test。
- 没有完整审查现有翻译的语义质量。
- 由于 host 默认 Node 版本与项目 engines 不兼容，本次本地执行使用 Node 22.19 和 pnpm 11.7。

## 建议计划

1. 立即修复 `rescope-vendor`，恢复完全 green 的 `hygiene`。
2. 稳定完整执行下的单元测试、快照和覆盖率。
3. 在向不可信环境暴露 web fetch 前，解决或正式隔离 SSRF 风险。
4. 修复测试 warning、listener、React key 和未等待 assertion。
5. 降低 gate 的时间和内存成本，重点处理 Typert、文档和覆盖率。
6. 评估 Vite chunk 的初始加载性能。
7. 为新贡献者增加简短的操作入门。

## 结论

DeepSeek Harness 在插件组合、持久化、可追踪性、类型安全和文档自动化方面拥有高级架构。

当前状态与更可靠的 release 之间的主要差距不在核心架构，而在运行质量：门禁必须完全 green，测试必须在真实负载下可预测，网络保护必须加强，反馈时间必须缩短。

解决这些问题后，项目有望从 87/100 提升到 92–95/100。
