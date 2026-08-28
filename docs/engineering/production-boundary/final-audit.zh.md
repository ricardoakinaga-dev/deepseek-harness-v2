# Phase 3 production-boundary final audit

[English](final-audit.md) | 中文

本文是 [State-of-the-Art audit](../state-of-the-art-final-audit.zh.md) 的 Phase 3 companion。它记录当前本地分类、每个生产边界的 owner 和验收事实，以及仍不可用的确切证据；它不是 production approval。

## Readiness

当前本地分类为 `MVP`。`artifacts/engineering/production-boundary/baseline.json` 为每个工作流条目（workstream）记录一条绑定 checksum 的结果，`production-readiness.json` 将摘要重新绑定到 baseline 字节、checkout identity 和 host。checker 在任何 command 为 failed、skipped、unavailable、not-run 或 stale 时拒绝更高分类。

## Workstream audit

| Workstream | Owner | 当前实现 | 当前约定 | 当前测试和证据 | 当前限制 | 最小扩展 |
|---|---|---|---|---|---|---|
| `P3.1` plugin and extension isolation | `packages/util/extension-security`、`packages/sandbox/sandbox-local` | extension manifest 接受 trust 与 isolation 等级；不可信 executable extension 不能使用 in-process isolation；local sandbox provider 选择 platform runner 并报告 enforcement facts。 | 不可信代码不得被准入 in-process 执行模式；cooperative VM、worker 和 Cordis scope 机制不等于 hostile-code containment。 | `extension-security` 准入测试、sandbox provider 测试和 production-boundary baseline。 | Linux process isolation 与 hostile fixture 尚未完成；原生 Windows 和 macOS 证据不可用。 | 增加获批准的 process runner、versioned IPC、resource budget，并完成各平台 hostile-fixture 证据后再提高分类。 |
| `P3.2` real DeepSeek provider | `packages/llm/llm-deepseek`、`packages/llm/llm-pi-ai`、共享 Vitest 配置 | direct 与 pi-ai adapter lane 使用共同的显式 opt-in guard；CI 预检可用 key 与 `DSH_REAL_PROVIDER_TESTS=1`。 | 只有 flag 精确为 `1` 且 key 非空白、无空白字符时测试进程才保留 `DEEPSEEK_API_KEY`；付费流量需要 operator authority。 | adapter e2e guard、opt-in unit test、CI workflow assertion 和 keyless adapter 执行。 | 没有提供 credential 或付费 provider authority，因此 model conformance 与 live failure 行为仍未证明。 | 使用获批准的 disposable credential 运行 generic conformance 与 assembled example smoke，并记录已清理的 provider 证据。 |
| `P3.3` native platforms | `packages/sandbox/sandbox-local`、native CI workflow | Linux、Wine diagnostic、native Windows 和 macOS workflow definition 已存在，并有 platform-specific provider 选择与 evidence hook。 | platform support 必须通过 Linux x64、Windows x64、macOS arm64 和 macOS x64 的原生执行建立；Wine 只用于 diagnostic。 | Linux host check 与 repository workflow/static assertion。 | 本 checkout 只运行了 Linux x64；物理/原生 Windows 和 macOS matrix 未运行。 | 在指定架构执行各原生 lane，并保留 runner、binary、denial、teardown 与 artifact 证据。 |
| `P3.4` workflow and session lifecycle | `apps/cli`、`packages/workflow`、session persistence | 提供 session inspection、timeline、workflow list/inspect/validate、诚实的 interrupted-prefix projection，以及不支持 run/resume/fork 路径的明确 refusal。 | read-only inspection 不会 repair、resume、retry 或执行 durable prefix；owner 关闭后的 prefix 为 `interrupted`，terminal record 仍具权威性。 | CLI operational test 通过真实 JSONL persistence 覆盖 complete、running、interrupted、malformed、orphaned、list、inspect 和 validate。 | 没有为任意 workflow run 提供 live controller、cancel、lease、heartbeat、generation fencing、idempotent retry 或 safe resume。 | 定义并实现带 ownership fencing、checkpoint、idempotency key、cancellation settlement 和 restart acceptance test 的 durable controller protocol。 |
| `P3.5` long-run reliability | `scripts/quality`、`packages/core/agent-loop`、session persistence | keyless agent-loop 与 persistence soak 重复覆盖 create/resume、turn、event persistence、disposal 和 deletion，并记录有界观察值。 | 每个报告结果都来自 durable inspection 与明确资源计数；通过 soak 不代表多小时或 provider reliability。 | agent-loop soak、persistence soak、benchmark、focused lifecycle test 和 production-boundary baseline。 | 30–60 分钟、nightly、4 小时和 24 小时 multi-agent matrix 及 fault injection 未运行；没有 provider-backed slope。 | 运行包含 cancellation、restart、compaction、tool fault 和 duplicate-execution assertion 的分阶段 concurrency matrix，并按批准 budget 比较 time-series limit。 |
| `P3.6` release, data, performance, and knowledge | `scripts/engineering`、`scripts/release`、`scripts/quality`、`docs/knowledge` | State-of-the-Art evidence 将文档和 artifact 绑定到 commit/worktree 字节；release check 执行声明的 command；Web budget 与有界 Agent Note query 已可用。 | readiness 显式且不计分；缺失或过期字节会拒绝记录；current summary 不创建 generated Agent Note index；不推断 deletion 或 publication。 | production-boundary validator/readiness companion、State-of-the-Art check、Web asset budget test、release test、knowledge query test、typecheck 和 documentation gate。 | signing identity、attestation verification、批准的 retention/backup/key-store policy、历史 performance budget 与 production deployment evidence 不可用。 | 批准 policy 与 identity，加入 artifact signing/verification 和 backup/restore drill，建立 hardware-normalized budget，并在 release environment 运行 promotion check。 |

## External blockers

剩余 blocker 是外部 authority 或 environment 要求，而不是被静默跳过的本地工作：获批准的 disposable DeepSeek credential、原生 Windows 和 macOS runner、获安全批准的 hostile process runner、workflow-controller owner 与 durable protocol、long-run runner capacity、signing identity 与 attestation service，以及获批准的 retention、key-store、backup 和 publication policy。没有执行付费请求、release upload、publication、不可逆 migration 或 destructive data operation。

## Evidence handling

每条 baseline command 记录已清理的文本，以及一个或多个带 byte count 和 SHA-256 的 repository-relative evidence file。`passed` command 还需要成功 assertion，以及位于 production-boundary artifact 目录下、带 marker 的 generated test log 或 report。baseline writer 与 checker 会将这些文件验证为当前 regular file，拒绝看起来像 credential 的 metadata，拒绝带 skipped test 或 skip reason 的 passed command，将记录绑定到当前 worktree 与 host，恢复中断的 pair write，并验证 readiness companion。它们验证所提供的证据，但不执行 command string，也不独立证明外部 provider、platform 或 signing service。

## Next promotion rule

只有在缺失的 workstream evidence 当前、可独立审查，并由相应 command 与 artifact record 表示之后，分类才可提升。本地 green result 不能替代缺失的 platform、provider、policy、signing 或 operational recovery acceptance path。
