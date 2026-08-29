# Phase 4 production-candidate 最终审计

[English](final-audit.md) | 中文

记录日期：2026-08-29。本审计记录当前 checkout 中 Phase 4 production-candidate 计划可获得的证据。它不是生产批准；本地测试结果不能替代未执行的 provider、平台、签名、部署或运营证据。

## EXECUTIVE SUMMARY

仓库现在有一组经过测试的 Phase 4 本地基础设施：真实子进程 supervisor、带有本地 top-level live-control 集成的可序列化 workflow-control seam、严格的 qualification 与 candidate-record validator，以及非破坏性 data-evidence 工具。Cordis plugin 架构和现有 agent loop 保持不变。修正后的 skill-row web snapshot 已通过，但真实 HMR lane 在这台主机上仍无法在 60 秒测试预算内达到 watcher-ready 信号。

保守分类是 `MVP`。现有动态 extension host 仍在已有进程内路径使用 `node:vm`；新的 process substrate 尚未成为 assembled hostile-extension 路径；没有获准的 DeepSeek credentialed run；没有 Windows 或 macOS；没有多小时 endurance；signing、attestation、加密、key-store 和 destructive retention 证据不可用。

本次没有执行付费 provider 请求、native-host 声明、release publication、签名、部署、不可逆迁移或 destructive retention 操作。Qualification 与 candidate record 是经过完整性校验的 self-report，不是独立的 provider、platform、signer 或 publication attestation。

## READINESS CLASSIFICATION

机器可读记录是[baseline.json](../../../artifacts/engineering/phase4/baseline.json)和[readiness.json](../../../artifacts/engineering/phase4/readiness.json)。`pnpm run production-candidate:check -- check --json` 是 promotion gate；它把两条记录绑定到当前 commit、worktree、配置文件、host 和 checksum 验证过的 evidence 文件。

| 分类 | 决定 | 原因 |
|---|---|---|
| `MVP` | 当前分类 | 本地 seam 和 keyless evidence 可用，但仍有 partial 或 unavailable 类别。 |
| `Release Candidate` | 不符合 | provider、native matrix、hostile isolation、endurance、durable live control 和 release proof 未完成。 |
| `Production Candidate` | 不符合 | release 与 operational acceptance 条件未满足。 |
| `Production Ready` | 不符合 | 没有 production environment、operational recovery、signing 或 deployment approval evidence。 |

`PARTIAL`、`UNAVAILABLE`、`FAILED`、`STALE` 和 `NOT_RUN` 都是阻塞状态；不能通过推断、mock、历史 artifact、Wine 或 validator 成功转换为通过。直到接入可信的 signed release receipt，checker 会把所有分类硬性限制为 `MVP`；checksum 和 worktree binding 只检查完整性与新鲜度，不证明 authenticity。

## ARCHITECTURE PRESERVATION

本次变更保留 capability-seam 模型，并在现有实现旁边添加扩展点：`@deepseek-ai/dsh-cordis-host-runner/process` 导出 process substrate，`@deepseek-ai/dsh-workflow/control` 导出可序列化 control state，`@deepseek-ai/dsh-workflow-control-file` 提供本地 persistence provider 与 registry，`scripts/engineering` 负责 evidence validation。Base bundle 挂载该 registry，top-level `tool-workflow` consumer 使用稳定 control id、Host 分配的 run id、lease、heartbeat、cancellation 和 settlement；CLI 提供只操作 storage 的 status 与 cancellation intent。没有重写 loop，也没有重写兼容格式。

Process supervisor 没有被静默替换进当前 dynamic runner。host loader 继续拒绝 unsupported process mode，直到安全批准的 provider 把 OS policy、IPC protocol、resource limits 和生命周期组合进 assembled profile。Web development watcher 在 Node 22.19 上固定使用 tsdown 的 `tsx` config loader，因为 native loader path 会通过 `import-without-cache` 失败；普通 build 仍然通过，但 all-package watch startup 在这台主机上仍超过 HMR 测试预算。

## PLUGIN ISOLATION

当前状态：`PARTIAL`。

新的 supervisor 不经 shell 启动显式 executable 和 argument vector，清理 ambient `KEY`/`PASSWORD`/`SECRET`/`TOKEN` 与 `DSH_*` 变量，拒绝显式 override 中的同类敏感名称，应用显式限制，使用有界 newline-delimited JSON protocol，关联 request id，支持 cancellation 与 timeout，保留有界且脱敏的 diagnostics，省略超限的 diagnostic 尾部，并尽力清理 process tree。focused suite 为 21/21 通过。

这是实际 OS process lifecycle substrate，不是 hostile-code containment。它还没有 assembled filesystem 和 network policy、OS sandbox enforcement、resource accounting、native adversarial fixture 或 product-host integration。现有 VM 路径不能描述为 isolation boundary。

## DEEPSEEK PROVIDER

当前状态：`UNAVAILABLE`。

real-provider lane 要求精确的 `DSH_REAL_PROVIDER_TESTS=1` 和非空、无空格的 `DEEPSEEK_API_KEY`。本次没有 credential 或付费流量授权。Keyless transport 和 adapter tests 不能证明真实服务的 streaming、tools、usage、cancellation、provider errors、replay 或 sanitized request evidence。

Qualification validator 与生成的 provider record 保留了这个事实，不会从 fixture 制造通过。

## WEB VALIDATION

修正后的 `skill-tool-row` browser snapshot 为 2/2 通过。真实 HMR browser test 仍然失败：`pnpm run dev:web` 的 tsc 可以成功启动，但在这台四 CPU Linux 主机上 60 秒内没有打印 `dev-web: watching`。临时的 15 分钟诊断运行也超过了 readiness budget，因此 HMR path 不能记录为 proven。

## LINUX/WINDOWS/MACOS

| 目标 | 状态 | 证据 | 仍需的证明 |
|---|---|---|---|
| Linux x64 | `PARTIAL` | 本地 Linux host 与 focused repository checks；qualification record 位于 `artifacts/engineering/phase4/qualifications/linux-x64.json`。 | Native hostile fixture、resource 与 filesystem denial、完整 candidate workload 和 operational recovery。 |
| Windows x64 | `UNAVAILABLE` | 没有 native Windows runner；Wine 仅用于诊断。 | Native process、filesystem、teardown、CLI 和 assembled-profile evidence。 |
| macOS arm64 | `UNAVAILABLE` | 没有 native macOS arm64 runner。 | Native arm64 process、filesystem、teardown、CLI 和 assembled-profile evidence。 |
| macOS x64 | `UNAVAILABLE` | 没有 native macOS x64 runner。 | Native x64 process、filesystem、teardown、CLI 和 assembled-profile evidence。 |

Unavailable target 的记录明确写为 `UNAVAILABLE`，不是把 skipped 写成通过。

## WORKFLOW CONTROLLER

当前状态：本地 control seam `PROVEN`；assembled product lifecycle `PARTIAL`。

`WorkflowController` 保存 version-2 JSON state、SHA-256 request fingerprint、owner 与 lease identity、generation fencing、heartbeat expiry、bounded attempts、operation 与 idempotency identity、side-effect settlement、settlement 后才允许的 checkpoint、cancellation state，以及在 side-effect outcome 不安全时拒绝 unsafe resume。它会在同一个 controller 持有的 lease 过期或 record settlement 时 cancel 并 dispose live run；如果过期 lease 或 engine-start cleanup 失败，它会先把 record fence 为 `unsafe-resume` 再传播失败。sibling `@deepseek-ai/dsh-workflow-control-file` provider 提供带 lock-and-re-read conditional replacement、在同步 engine start 期间保持的 exclusive transaction、atomic rename、owner-only permission 的本地 JSON persistence，并测试 reopen/stale-writer；`FileWorkflowControlRegistry` 通过同一个 provider 枚举 records 并写入 cancellation request。Controller 可通过公开的 `@deepseek-ai/dsh-workflow/control` export 使用，CLI/tool/provider integration focused command 为 67/67 通过。

Controller 不提供 distributed consensus、external effect 的 exactly-once、durable worker provider，也不能恢复另一台崩溃 host 持有的 live run。Top-level `tool-workflow` path 现在集成本地 live control，CLI 可以检查 records 或写入 cancellation intent，但两者都不会重建 worker、rehydrate parent session、replay script 或提供 cross-host recovery。Provider 会信任 caller 的 idempotency 声明，直到外部 provider 强制执行。P4.4 仍为 partial，直到获批的 recovery provider 证明超出本地 live path 的 restart、fencing、cancellation 和 duplicate-execution 行为。

## SESSION LIFECYCLE

已有 session persistence 和 projection 仍可用，model-visible state 继续绑定 session log。Top-level `tool-workflow` call 现在把 session event 与 durable local control record 关联起来，`workflow status`/`workflow cancel` 可以检查该 record 或写入 cancellation intent；live owner 的 heartbeat 会观察该 intent。这些 command 不会 cold-rehydrate worker，也不会在 process restart 后恢复任意 live workflow，`workflow run`/`workflow resume` 仍 fail-closed。因此 session recovery 和 operational commands 仍为 `PARTIAL`。

## LONG-RUN

没有执行 4 小时、8 小时或 24 小时 run。Version-2 keyless persistence 和 AgentLoop runner 现在会在短时 lifecycle workload 中捕获 100 ms memory sample 和 endpoint slope，但没有 multi-agent load、subagent churn、restart fault injection、orphan detection、deterministic replay 或所需 multi-hour resource behavior 的当前 time series。P4.5 仍是 `PARTIAL`。

## MULTI-AGENT

没有可用的新鲜 provider-backed multi-agent qualification。Controller tests 覆盖一个可序列化 record 及其 transitions，不能证明并发 host 下的 cross-agent scheduling fairness、shared durable ownership 或 duplicate suppression。

## SUBAGENTS

没有执行新的 subagent endurance 或 crash-recovery lane。已有 subagent composition 和 delegation behavior 不属于新的本地证明；promotion 前必须纳入 staged long-run matrix。

## CRASH RECOVERY

Process substrate tests 覆盖 child exit、timeout、cancellation、malformed protocol、bounded diagnostics 和 process-tree cleanup。Controller 会把过期 active lease 转成 interrupted，并在 side-effect outcome 无法安全处理时拒绝 unsafe resume。

没有 assembled crash-recovery run 能证明 host termination 后 session persistence、workflow state、worker ownership、subprocess descendants 和 external side effects 保持一致，这仍阻止更高分类。

## MEMORY

Process substrate 限制 protocol frame、pending request、timer value 和 retained diagnostics。短时 keyless persistence 与 AgentLoop report 会记录 RSS、heap、100 ms memory sample 和 endpoint slope；但 assembled application、worker threads、multi-agent load 或 long-run subprocess 尚未建立 Phase 4 memory-slope 或 RSS budget。有界 buffer 不是总进程内存有界的证明。

## PERFORMANCE

Version-4 keyless benchmark 会把 captured duration distribution 绑定到当前 commit、worktree、configuration、host、toolchain 和 built CLI artifact，并为每个 CLI child 记录 CPU time、maximum RSS 和 filesystem counter，同时记录 orchestrator 的 heap、event-loop delay 和 active resource。其 strict comparator 要求 workload 与 host input 一致，拒绝 empty、partial、old-schema、missing-metric 和 zero-duration report，并把 regression budget 应用于 wall time、CPU、maximum RSS、I/O counter 和 distribution percentile。这是可执行的本地 baseline mechanism，不是覆盖 build、typecheck、lint、docs、tests、workflow control、session commands 或 assembled runtime workload 的完整 Phase 4 baseline；没有提交 historical baseline，candidate 分类仍为 `MVP`。

## DURABLE DATA

新的 data-evidence utility 验证 versioned manifest、normalized repository-relative path、regular file、byte count、SHA-256 digest、secret-looking content、staged restore target 和 report-only retention decision。Focused suite 为 10/10 通过。

本次没有为 durable session data 新增 encryption，也没有提供批准的 key-store、key rotation、backup confidentiality、access audit 或 deletion policy。P4.7 仍为 `PARTIAL`。

## BACKUP/RESTORE

本地 manifest 和 staged-restore checks 为 10/10 通过，且不删除 source data。Retention reporting 明确为 dry-run/report-only。这证明 utility behavior，不证明 production backup service、off-host recovery、key recovery、retention approval 或 destructive deletion drill。

## RELEASE SIGNING

当前状态：`UNAVAILABLE`。没有配置 signing identity、verifier、signature 或 attestation service。Digest 或 checksum 不是 cryptographic release signing，也没有尝试 publication。

## SUPPLY CHAIN

仓库保留现有 lockfile、package 与 release checks；Phase 4 checker 把 evidence 绑定到 source/configuration fingerprint。没有把 source、builder、artifacts、SBOM 和 provenance 绑定起来的当前 cryptographic attestation。因此 supply-chain readiness 为 `PARTIAL`。

## SCORECARD

| 类别 | 状态 | 证据范围内的结论 |
|---|---|---|
| Architecture | `PARTIAL` | Plugin seam 保留；Phase 4 integration 未完成。 |
| Security | `PARTIAL` | Validator 与本地 defensive path 通过；hostile 和 external security acceptance 未完成。 |
| Extension isolation | `PARTIAL` | OS-process substrate focused tests 通过；没有 assembled hostile boundary。 |
| Provider | `UNAVAILABLE` | 没有授权的真实 DeepSeek run。 |
| Linux | `PARTIAL` | 只有 Linux x64 本地 evidence。 |
| Windows | `UNAVAILABLE` | 没有 native runner。 |
| macOS arm64 | `UNAVAILABLE` | 没有 native runner。 |
| macOS x64 | `UNAVAILABLE` | 没有 native runner。 |
| Workflow lifecycle | `PARTIAL` | Local registry 与 top-level live control 通过 focused checks；cold worker/session recovery 和 cross-host ownership 未证明。 |
| Session lifecycle | `PARTIAL` | Session correlation 与 storage-only status/cancel 已存在；restart recovery 未完成。 |
| Long-run | `PARTIAL` | 没有要求的 multi-hour matrix。 |
| Memory | `PARTIAL` | 没有 assembled slope 或 RSS budget。 |
| Performance | `PARTIAL` | 已有新鲜的 host-bound baseline pair；完整的 Phase 4 regression budget 尚未建立。 |
| Data security | `PARTIAL` | Manifest validation 是本地的；encryption/key-store policy 未完成。 |
| Backup/restore | `PARTIAL` | Non-destructive manifest 与 staged-restore utility tests 通过；生产 backup service、off-host restore 和 key recovery 尚未证明。 |
| Release signing | `UNAVAILABLE` | 没有 signing identity 或 verifier。 |
| Supply chain | `PARTIAL` | 有既有 checks 和 binding；没有 verified attestation。 |
| DX | `PROVEN` | Candidate-record validator tests 通过，gate 可执行；promotion 仍硬性限制为 MVP。 |

## TEST RESULTS

| 命令或检查 | 结果 |
|---|---|
| `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts` | 21/21 通过 |
| `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow/tests/workflow.spec.ts packages/workflow/workflow/tests/invariant.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts` | 42/42 通过 |
| `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/loader-composition.spec.ts --maxWorkers=1 --no-file-parallelism` | 67/67 通过；覆盖 top-level live control、cancellation race、heartbeat failure recovery、registry 和 Loader composition |
| `pnpm exec vitest run scripts/engineering/phase4-qualification-evidence.spec.ts scripts/engineering/production-candidate-check.spec.ts scripts/engineering/phase4-data-evidence.spec.ts` | 30/30 通过，包含 zero-byte evidence rejection 回归测试 |
| `pnpm exec vitest run packages/settings/settings-file/tests/*.spec.ts` | 51/51 通过，覆盖 regular-file、symlink、FIFO、concurrency、lock-race、loader 和 watcher |
| `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/runner.spec.ts packages/extensions/cordis-host-runner/tests/sandbox.spec.ts packages/extensions/cordis-host-runner/tests/composition.spec.ts` | 68/68 通过 |
| `pnpm run build` | 通过；生成 host、client 和 Web artifacts（仅有 warning） |
| `pnpm run typecheck` | 通过 |
| `pnpm exec vitest run --config vitest.e2e.config.ts apps/cli/tests/built-bin.e2e.ts` | 20/20 通过 |
| `pnpm exec vitest run apps/cli/tests/source-launch.compat.spec.ts` | 2/2 通过 |
| `pnpm run check:ci:coverage` | 2 个 gate 通过，0 个失败 |
| `pnpm run security:check` | 112/112 security tests 通过；audit clean |
| `pnpm run hygiene` | 13/13 通过 |
| `DSH_GATE_CONCURRENCY=1 pnpm run check:ci:static` | 37/37 通过 |
| `DSH_GATE_CONCURRENCY=1 pnpm run check:ci:artifacts` | 5/5 通过 |
| `pnpm run doc-sync` | 28/28 通过 |
| `pnpm run duplication` | 找到 0 个 clone |
| `pnpm run perf:check` | 选定 budget 通过；见 `artifacts/engineering/performance/latest.json` |
| `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts scripts/quality/agent-loop-soak.spec.ts` | 15/15 通过；覆盖 strict historical benchmark validation 与短时 memory-slope check |
| `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0 --sizes=2 --json` | Keyless real CLI/persistence workload 通过；schema 4 report 含 child-process duration、CPU、RSS 和 filesystem counter |
| `pnpm run production-candidate:package-smoke` | 通过 packed-file-list check 和 built-artifact import，且 `@deepseek-ai/dsh-workflow/control` 经 package export map 可用 |
| `pnpm run quality:agent-soak -- --sessions=1 --turns=1 --json` | 短时 keyless persistence lifecycle 通过，含 memory sample 与 endpoint slope |
| `pnpm run quality:agent-loop-soak -- --cycles=1 --turns-per-cycle=1 --json` | 短时 real AgentLoop create/resume lifecycle 通过，含 memory sample 与 endpoint slope |
| `pnpm run test:e2e` | 133 个通过，73 个 skipped；credentialed provider case 由 keyless guard 跳过 |
| `pnpm run test:snapshot` | 默认并行 replay 有 2 个 timeout failure；没有将其视为通过 |
| `DSH_SNAPSHOT_MAX_CONCURRENCY=1 pnpm run test:snapshot` | 13 个文件中 126/126 通过，2 个 skipped |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts` | 修正过时 golden 后 2/2 通过 |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/hmr-live.e2e.ts` | 1/1 失败；watcher 在 60 秒内没有 ready |
| `DSH_GATE_CONCURRENCY=1 DSH_SNAPSHOT_MAX_CONCURRENCY=1 pnpm run release:check` | 在 web browser snapshot gate 失败：81 个文件通过、1 个 skipped、2 个测试失败；没有 release approval |
| `pnpm run production-candidate:check -- check --json` | 通过；当前 pair 有效，分类为 `MVP`，仍有 17 个必需类别阻塞 |

完整 final command matrix 只记录实际执行的精确命令。未执行的命令不会表示为通过。

## SKIPPED/UNAVAILABLE

以下项目没有被静默替代：credentialed DeepSeek conformance、native Windows、native macOS arm64、native macOS x64、4/8/24 小时 endurance、assembled hostile-extension isolation、cold-recoverable durable workflow worker/session provider、cross-host multi-agent crash recovery、完整的 memory/performance budget、cryptographic signing 与 attestation、encrypted backup/key-store validation、off-host restore 以及 destructive retention execution。

缺失输入需要明确授权或外部容量：disposable provider credential、native runner、安全批准的 isolation policy、durable recovery adapter owner、long-run capacity、release identity 与 verifier，以及批准的 data-retention/key-store policy。

## SECURITY FINDINGS

| Finding | 严重性 | 状态 |
|---|---|---|
| 当前 dynamic host runner 是进程内 VM execution，不是 hostile-code containment。 | High | Open；process substrate 尚未集成。 |
| 本 checkout 没有 real provider request 和 credential handling qualification。 | High | Open；没有授权 credentialed lane。 |
| 除本地 Linux 外，native platform denial、teardown 和 policy behavior 未验证。 | High | Open；native matrix 不可用。 |
| Durable workflow state 目前只有 local file provider；cold worker/session recovery 和 cross-host ownership 未证明。 | High | Open；top-level local live control 已集成，但没有 assembled recovery provider。 |
| Durable-data encryption、key-store、backup confidentiality 和 approved deletion policy 不在本次变更中。 | Medium | Open；没有尝试 destructive operation。 |
| Release signing 和 attestation 未配置。 | High | Open；checksum 不满足要求。 |
| Qualification 与 candidate record 是 self-authored，不能证明 execution 或 evidence authenticity。 | High | 由 MVP hard cap 控制；trusted signed receipt 仍未完成。 |

生成的 Phase 4 record 不应包含 credential；validator 会拒绝 credential-looking metadata 与 evidence，但这不能替代 secret-management 和 off-host backup review。

## KNOWN LIMITATIONS

Process supervisor 本身没有 platform sandbox policy；child 仍继承 host 的普通 OS permissions。它不声明 network denial、filesystem confinement、CPU/memory quota 或 native parity。Controller 按 adapter 在进程内串行化 persistence operation，并要求 provider 为每个 durable mutation 提供 exclusive transaction，但不创建 distributed consensus 或 exactly-once side effect，集成的 top-level workflow path 也不提供 cold worker/session recovery 或 cross-host ownership。Data utility 验证 manifest 和 staged restore，但不执行 encryption、key provisioning 或 retained-data deletion。Qualification 与 candidate writer 验证提交的 evidence，但不独立重跑 external provider、native host、signing service 或 release，且其 checksum 不证明 evidence authenticity。Web watcher 有支持 Node 22 的 loader workaround，但当前 all-package startup 在这台主机上超过 HMR 测试预算。

## MIGRATION NOTES

本次没有修改既有 session 或 SQLite on-disk format，因此当前数据不需要 migration。新的 workflow-control record 为 version `2`，是附加记录，包含 request fingerprint，且没有从较早本地草案自动迁移的路径；multi-host deployment 使用前，persistence adapter 必须提供 atomic conditional replacement。

Process substrate 通过新的 `@deepseek-ai/dsh-cordis-host-runner/process` subpath 提供，但没有切换任何现有 dynamic runner。Phase 4 evidence records 是 generated artifacts；commit、worktree、configuration、host 或 evidence bytes 变化后必须重新生成。

## FINAL READINESS

Phase 4 当前可审计分类为 `MVP`，不是 Release Candidate、Production Candidate 或 Production Ready。下一步顺序是：集成并验证获批的 hostile-process provider；执行获准的 real-provider lane；执行 native platform matrix；增加获批的 cold-recovery workflow/session provider；执行 staged multi-agent endurance 与 crash recovery；建立 memory/performance budgets；完成 encrypted backup/key-store 与 retention policy；最后在 release environment 验证 signing、attestation 和 publication。

在这些记录新鲜且可独立审查之前，正确的运营决定是保持 candidate 为 `MVP`。
