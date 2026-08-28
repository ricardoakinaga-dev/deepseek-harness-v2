# State-of-the-Art 最终审计

[English](state-of-the-art-final-audit.md) | 中文

本文档是 State-of-the-Art 程序当前的 evidence ledger。它记录已证明的行为和明确限制，不是生产批准。机器可读记录位于 [`artifacts/engineering/`](../../artifacts/engineering/)，把结果绑定到一次检出和一个执行主机。

## 执行摘要

本程序交付了经过验证的 Linux x64 MVP agentic foundation：Cordis capability 组合、受保护的 operational CLI 路径、page-bound approval、loopback 与 identity-bound export、public-destination Web policy、具有 safe-settlement 语义的 deadline-bounded ownership release、带跨进程 JSONL mutation fence 的 durable deletion、keyless persistence 与真实 AgentLoop soak、benchmark evidence、可执行的 release record、不可信 in-process extension 的 fail-closed admission、诚实的 interrupted workflow projection、减少 workflow-list timeline 保留、明确的 real-provider opt-in、Web entry budget 以及带 checksum 的 production-boundary baseline 与 readiness companion。

这些证据不支持 RC 或 production 声明。真实 provider 流量、Windows 和 macOS 运行、OS 级 plugin isolation、长时间 model-backed workflow、retention policy、独立 OS 进程竞争证据、release signing 和完整 operational lifecycle control 仍不可用或不完整。五份人工维护的 current-state knowledge summary 和 active Agent Note 的有界 query 改善了发现性，同时没有创建第二个 note index 或 authority。Phase 3 production-boundary final audit 为每个工作流记录 owner、约定、证据、限制和最小扩展。

## Readiness 决定

当前分类为 `MVP`。已实现的切片适合继续进行发布前工程工作，但本文不宣称 `Release Candidate`、`Production Candidate` 或 `Production Ready`。provider 凭据、非 Linux 平台运行、加密发布签名和更强隔离证据仍不可用或不完整。机器可读的 production-boundary baseline 与 readiness companion 会记录每个 workstream，但其 validation 不会执行记录中命名的 command。

| 分类 | 状态 | 直接证据 | 剩余限制 |
| --- | --- | --- | --- |
| 架构 | 已证明 | 十三份成对的侦察文档、生成的图、严格的包/构建门禁以及 Cordis 组合测试通过。 | 图描述的是当前 pre-release 产品，不是兼容性承诺。 |
| 安全 | 已证明 | 页面绑定的 WebSocket approval capability、仅限 loopback 的 session export、绑定 agent 的 export 授权、公共目的地 Web policy、凭据清理以及针对性 hostile-path 测试通过。 | Cordis scope、worker thread 和 `node:vm` 仍是协作式隔离，不是操作系统 containment；在 approval 被领取前，同源页面仍可能竞争。 |
| 可靠性 | 已证明 | 有界 job teardown、带每 session 跨进程 mutation fence 的 durable deletion、lifecycle 回归测试，以及 persistence 和真实 AgentLoop soak 通过且无残留 session。 | retention policy、独立 OS 进程竞争证据以及长时间 provider/workflow ownership 仍需覆盖。 |
| 性能 | 已证明 | keyless benchmark 在 10 到 100,000 event 上记录 CLI 启动和 JSONL append/load 的 p50/p95/p99；persistence 和真实 AgentLoop soak 记录内存、event-loop delay、active resources、生命周期计数和持久化结果。 | 尚未建立硬件归一化的历史基线或完整 subagent/workflow resource profile。 |
| 跨平台 | 不可用 | 当前主机仅为 Linux x64。 | 在 Windows 和 macOS 上运行后，相关声明才能提升。 |
| Provider | 不可用 | 本次运行没有读取 `DEEPSEEK_API_KEY`，也没有发起付费 provider 调用。 | 显式的 `DSH_REAL_PROVIDER_TESTS=1` lane 仍需要 operator 凭据和 provider 授权。 |
| CLI | 已证明 | 构建后的 `dsh` operational report、稳定 exit category、dry-run/confirmation 行为、受保护的 plugin forwarding 以及发布 bin 套件通过。 | 通用 live session resume/fork、workflow execution 和有 owner 感知的多进程 session control 仍然 fail-closed 或未实现。 |
| DX | 已证明 | typecheck、lint、hygiene、双语配对、链接、换行、生成目录、documentation build 和 doc-sync 通过。 | 文档仍描述 pre-release surface；不支持的路径获得实现后必须刷新。 |
| Release | 已证明 | release evidence manifest 会执行声明的 checks、绑定 commit 和 artifact bytes；supply-chain 测试覆盖 CycloneDX SBOM 与 provenance 记录。 | signature、Sigstore/Rekor、完整 SLSA attestation 和完整 release-readiness aggregation 尚未实现。 |

## 架构与组合

系统仍是基于 Cordis plugin 的组合。Service Definition、Provider、Consumer、session event、profile bundle、agent preset、host/client projection、生成目录仍彼此分离。Phase 0 集合覆盖 current architecture、runtime、plugin、capability、security、CLI、agent、workflow、cross-platform、performance、long-run、SDK 和 release 关系。没有引入单体 privileged platform service。

extension runner 现在要求绑定到其 WebSocket connection 的 approval capability，并拒绝 HTTP dynamic evaluation。approval lease 对连接 socket 是 single-use 且 page-bound；owner 断开时，未解决的 request 会释放。这是应用层 capability，不是 process 或 user identity isolation。

## 安全与数据处理

session export 在实际 HTTP carrier 上仅限 loopback，要求请求的 agent identity，并在读取 raw 或 safe log 之前解析 canonical Agent/Session 关系。raw export 仍是需要 acknowledgement 的显式格式，不是默认格式。公共 HTTP fetch 在任何网络访问前校验 scheme、凭据、literal address、DNS answer、redirect 和 special-use IPv4/IPv6 range，包括 mapped 与 compatible 形式。

telemetry 在 outbound copy 进入 extension waterfall 前清理常见凭据形式。canonical session log 保留 replay 所需的 model-visible data；export 和 telemetry projection 各自应用 policy。extension manifest parser 现在拒绝 `trust: untrusted` 与 `isolation: in-process` 的组合；安全模型仍明确不把 worker thread、Cordis realm 或 `node:vm` 视为 hostile-code containment。

## Reliability 与 lifecycle

job teardown 有 deadline-bounded ownership release 路径；底层 cleanup 会继续按 safe-settlement 语义处理，reporting deadline 到达时不会被报告为已完成或被强行放弃。session persistence 提供 durable deletion contract，JSONL 使用 parent-directory synchronization 和 per-session 跨进程 mutation fence，SQLite 使用 transactional deletion。boot-free CLI 在现有 service 能证明操作时列出、检查、验证、导出、核验、显示 timeline 并删除 session；当隔离的 JSONL CLI 无法证明其他进程不会重建文件时，它拒绝实际删除。

## Agents

agent inventory 和 preset authoring 复用现有 `agentPresets` service。create 和 clone 会验证 source 与 target，写入需要 `--yes`，并支持 `--dry-run`；edit、通用 resume 和不支持的 live control 会明确拒绝。

## Plugins

plugin composition 仍通过 Cordis manifest、Service Definition、Provider、Consumer、profile bundle 和 generated catalog 明确完成。extension execution 要求 connection-bound approval capability；plugin forwarding 和不支持的 operational path 会 fail closed。worker thread、Cordis realm 和 `node:vm` 是协作式机制，不是 hostile-code containment。

## Skills

local skill registry 支持 discovery、inspection、validation 和 checked scaffold creation。remote installation 和未经检查的 lifecycle mutation 仍然拒绝；skill manifest 和 catalog projection 由文档及 package gate 覆盖。

## Workflows

durable workflow record 可以从 session log 列出、检查和验证；无法归属的损坏记录会作为 session 级问题报告，而不会被丢弃或附加到每个 run。CLI 只有在所属 turn 仍打开时才会把 open run 报告为 `running`；如果 owner 在 terminal event 前关闭，则 prefix 报告为 `interrupted`，inspection 不会追加 repair event 或 resume work。Workflow list fold 只保留 summary 与 issue，不复制 lifecycle timeline；inspect 保留所选 timeline。底层 persistence `inspect()` 仍会物化完整 session event array，因此 list 优化减少了 projection 保留，但没有提供有界内存的物理扫描。live workflow driver、durable retry/resume 和完整 CLI lifecycle 尚未实现，因此本文将 workflow evidence 记录为只读 inspection，而不是 execution readiness。

## Sessions

safe、diagnostic 和 acknowledged raw session export 路径彼此分开。session fork/resume、lineage management 和 retention 仍是明确的后续工作。JSONL mutation ownership 已在后端实例和进程之间加 fence，但测试证据使用独立后端实例，而不是独立操作系统进程。

## Provider 与跨平台证据

keyless provider lane 只对与 provider 无关的 assembly 和 replay 为 green。本次运行有意不使用凭据，因此 live DeepSeek validation 不可用。E2E 与 Web configuration 只有在显式 `DSH_REAL_PROVIDER_TESTS=1` flag 以及非空白、无空白字符的 key 存在时才会保留 provider credential。Web 测试覆盖 private-network refusal、redirect revalidation、size/time limit、content decoding，以及使用显式 private-network test configuration 的 local fixture。

TypeScript 与 Python SDK surface 仍是 loop 的独立 projection，本程序没有引入 SDK contract 变化。本次审计只在 Linux x64 上执行；不能推断 Windows、macOS、native ACL 或平台专用 provider 行为通过。

## Web

Web capability 会拒绝 private 和 special-use destination，校验 DNS answer 与 redirect，执行 response size 与 timing limit，并处理 content decoding 与 cancellation。focused suite 使用 deterministic local fixture；本文证据不包含外部 Web 或 provider 流量。`quality:web-assets` 会清点 built output，并对 initial JavaScript 和 CSS entry 应用 raw、gzip 与 Brotli budget；当前 run 报告 114 个 asset 且配置的 budget 通过。

## SDK

TypeScript 与 Python SDK 仍是 loop 的独立 projection。本程序没有引入 SDK event、lifecycle 或 wire-format 变化，因此现有 expected-output coverage 仍是适用证据。

## 性能与内存

本次 fresh synthetic soak 处理了 100 个 session、每个 session 500 个 turn、100,000 个 event，并删除了全部 session。耗时 5,245.918 ms，RSS 增长 38.898 MiB，heap 增长 5.89 MiB，event-loop p95 为 26.87 ms，active-resource 没有增加。

本次 fresh benchmark 使用五个 measured sample 加一个 warmup，event cardinality 为 10、100、1,000、10,000 和 100,000；每次启动都使用已发布的 `apps/cli/lib/bin.js`。CLI startup p95：help 65.662 ms、doctor 64.162 ms、status 64.437 ms、profile listing 66.991 ms。在 100,000 event 时，JSONL append p95 为 669.604 ms，load p95 为 227.149 ms。benchmark 的 process-level RSS/heap delta 分别为 233.68 MiB 和 72.65 MiB，event-loop p95 为 549.978 ms；这些是 host process 保留 allocation 的观测，不是 leak proof。本次运行没有输出 regression，但没有可用于比较的历史硬件归一化 baseline。

本次聚焦的真实 AgentLoop soak 使用十个 create/resume 生命周期周期，每个阶段十个 turn。它观察到 200/200 个 turn 完成、200 次确定性 model call、20 次 durable inspection 共读取 3,960 个 event record、每个 cycle 最后观察到的 snapshot 共 2,640 个 record、20 次 dispose、10 次删除、零残留 session 且没有报告失败。记录主机上的 event-loop p95 为 28.328 ms、RSS 增长为 28.023 MiB、heap 增长为 5.593 MiB；这是 keyless lifecycle signal，不是数小时斜率或 provider benchmark。

完整的 model-backed agent-loop latency、workflow scheduler behavior、真实 navigation 下的 browser-bundle cost，以及 long-running resource profile 仍未测量。

## Supply-chain 与 release

release evidence 现在会在写入 manifest 前执行声明的 check command，拒绝包含 untracked file 的 dirty checkout，并验证 artifact bytes 和 hash。release workflow 也会生成 CycloneDX 1.5 SBOM 与绑定 commit 的 provenance record。Phase 3 baseline 和 State-of-the-Art ledger 增加 commit、worktree、host、document、evidence-file 与 artifact freshness check。这些记录是 integrity evidence，不是 signature，也不是完整 supply-chain attestation。

最终 State-of-the-Art input 列出了 CLI `lib/*.js` 中每个可发布文件、trajectory package 声明的 runtime 与 TypeScript declaration 文件，以及 Web application 的 `dist/` 输出；package manifest 排除的 source map 不在其中。writer 会把这份明确 inventory 的 hash 写入 evidence record。

## 命令证据

以下命令都使用 Node 22.19.0 和 pnpm 11.7.0；二者来自 checksum 已验证的临时 toolchain。

| 命令 | 结果 |
| --- | --- |
| `pnpm run build` | 通过；Host、Client 和 Web artifact 构建完成，清理过期 chunk 后发布 CLI 含 11 个当前 JavaScript 文件。 |
| `pnpm run typecheck` | 通过。 |
| `pnpm run lint` | 通过。 |
| `pnpm run hygiene` | 通过；13/13 个 gate。 |
| `pnpm run doc-sync` | 最终双语与生成 artifact 刷新后通过。 |
| `pnpm run check:ci:static` | 通过；37/37 个 gate，0 skipped。 |
| `pnpm run test` | 通过；876 个文件通过、9 个 skipped；14,811 个测试通过、114 个 skipped。最终运行耗时 696.14 s。 |
| `pnpm run check:ci:coverage` | 通过；2/2 个 CI-like coverage gate，0 failed，0 skipped；instrumented lane 用时 787.31 s，heavy exempt lane 用时 244.39 s。 |
| `pnpm run test:e2e` | 通过；32 个文件通过、29 个 skipped；133 个测试通过、73 个 skipped。 |
| `pnpm run test:snapshot` | 通过；13 个文件通过、2 个 skipped；126 个测试通过、2 个 skipped。 |
| `pnpm exec vitest run --config vitest.e2e.config.ts apps/cli/tests/built-bin.e2e.ts` | 通过；20/20 tests。 |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts` | 通过；official refresh 后 2/2 tests。 |
| `pnpm run quality:agent-soak -- --sessions=100 --turns=500 --json --write=artifacts/engineering/agent-soak.json` | 通过；100/100 个 session 删除、追加 100,000 个 event、零残留 session、无 failure。 |
| `pnpm run quality:agent-loop-soak -- --json --write=artifacts/engineering/agent-loop-soak.json` | 通过；10/10 个 lifecycle cycle 完成、200/200 个 turn 完成、读取 3,960 个 inspected event record、零残留 session、无 failure。 |
| `pnpm run quality:agent-benchmark -- --json --write-baseline=artifacts/engineering/agent-benchmark.json` | 通过；五个 measured sample 加一个 warmup 使用已发布 CLI artifact，没有输出 regression，且没有可用的历史 comparison baseline。 |
| `pnpm run verify-translation-pairing` | 通过；检查 1,041 个 pair。 |
| `pnpm run gen-third-party-notices` 与其 focused test | 通过；26/26 tests。 |
| `pnpm run state-of-the-art:check` | 通过；evidence/readiness pair 验证所需文档、artifact bytes、category claim 和当前 worktree fingerprint。 |

完整 unit run 在 readiness-test isolation 修复及刷新 generated third-party notices 后通过，确切统计见命令表；随后在 fixture 与 harness 修复后重新 replay 了 E2E 和 snapshot run。

## 跳过与不可用分类

provider 和 cross-platform category 记录为 `unavailable`，而不是作为通过处理。没有授权 secret、付费 API call、外部 publish、release upload 或不可逆数据操作。原生 Windows/macOS 执行、真实 DeepSeek 流量、signing-service verification 和 long-run agent/workflow workload 需要当前不存在的外部授权或执行环境。

## Before 与 after

在本程序开始前，所需的 reconnaissance 和 readiness record 不存在；operational CLI 没有连贯的 session/agent/workflow reporting surface；job teardown 可能无限期 pending；session deletion 没有 durable coordinator contract；Web export 和 dynamic approval 缺少完整 carrier-bound check；release evidence 不会执行其声明的 checks。

实现这些切片后，仓库拥有十三份 Phase-0 文档、十一份 Phase 3 boundary 文档、一份 Phase 3 final audit、五份人工维护的 current-state knowledge 文档、可执行的 machine-readable readiness check、受保护的 operational command、有界 teardown 与 deletion contract、page-bound dynamic approval、loopback 与 identity-bound session export、public-destination Web policy、keyless soak 与 benchmark artifact、绑定 commit 的 release evidence、诚实的 workflow interruption status、不会保留规范化 timeline 的 workflow-list projection、明确的 real-provider opt-in，以及刷新后的 generated catalog 和 notices。不支持的 capability 会报告 refusal，而不是模拟成功。

## 最终限制

本文是高置信度的 Linux pre-release assessment，不是通用生产认证。剩余限制仍然重要：协作式而非 OS 级别的 plugin isolation、approval ownership 建立前的同源页面竞争、跨进程 lock 测试未使用独立 OS 进程、没有 retention policy、没有通用 live resume/fork/workflow driver、provider 与非 Linux 证据不可用、没有历史基线的 allocation-heavy benchmark observation、workflow list 底层 persistence inspection 仍会物化完整 session log、未签名的 release provenance、会检查带 checksum 的 generated evidence marker 但不会执行或独立证明 command record 的 baseline validator，以及 MPA output ownership 遇到 legacy 或外部修改文件时会拒绝而不会猜测其来源。

任何非 ignored source、documentation 或 control-plane file 发生变化，都必须重新生成 readiness pair。checker 会拒绝 stale hash、缺失 bilingual document、缺失 category evidence，以及包含 non-proven category 的 `Production Ready` 声明。它只验证提交的记录及其 digest，不会执行命名的命令或提供独立 attestation，也不会把本文 prose 与 JSON input 做语义比较。
