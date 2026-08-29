# Agent Note：Phase 4 本地 production-boundary 基础

Status: implemented

[English](2026-08-28-phase4-local-production-boundaries.md) | 中文

## Problem

Phase 3 MVP 对协作式 extension 执行、进程内 workflow handle 和选定的 persistence soak 有证据，但无法对 hostile extension、可在 restart 后恢复的 workflow ownership 或 durable data 处理作出 production-candidate 声明。Provider credential、非 Linux 主机、signing identity 和 publication 仍是外部要求。

## Decision

保留 Cordis capability seam，并在既有 extension point 上增加本地基础。Host-runner process subpath 负责真实 child-process supervisor，使用显式 argv、清理后的 environment、有界的带版本 JSON IPC、request cancellation、timeout、已清理的 diagnostic 和尽力而为的 process-tree teardown；超过上限的 diagnostic 会整体省略，以免保留可能是 secret 的尾部；显式敏感 environment override 会被拒绝。它不会静默替换当前的协作式 runner。Workflow package 导出 version-2 serializable lease 和 generation controller，具有 request fingerprint、durable checkpoint、有界 retry identity、cancellation state 和 unsafe-resume 拒绝；本地 JSON provider 会在 cross-process lock 下重新读取、执行条件替换，并在发布 lease expiry 前 drain live engine run。Persistence adapter 仍负责原子条件替换。Phase 4 evidence 严格绑定 commit、worktree、configuration、host、artifact、category 和 status。Backup evidence 不含 secret，执行完整性检查，只对新建或空 target 进行 staged restore，retention 仅生成报告。

外部证据保持明确。已配置的 credential 不是 provider proof，Wine 不是 native proof，未签名的 provenance record 不是 attestation proof。当必需类别不是 `PROVEN` 时，candidate checker 强制使用保守的 `MVP` 分类。基于文件的 settings 现在会在启动、重载和准备阶段拒绝在 POSIX 上对组或其他用户可读的现有文档；这是权限保护，不是加密或密钥存储。Node 22.19 上的 Web development watcher 固定使用 tsdown 的 `tsx` config loader，因为 native loader path 会通过 `import-without-cache` 失败；这修正了立即的 loader error，但 all-package watcher 仍超过本地 HMR readiness budget。

Keyless benchmark report 为 version 4，把 duration distribution 绑定到 commit、worktree、configuration、host、toolchain 和被测 CLI artifact。它为每个 CLI workload 记录 child process 的 CPU time、maximum RSS 和 filesystem counter，同时记录 orchestrator 的 heap 与 event-loop observation；它拒绝不完整或不可比较的历史 report，并把 regression budget 应用于 wall time、CPU、maximum RSS、I/O counter 和 distribution percentile。Persistence 和 AgentLoop soak 为 version 2，每 100 ms 输出 memory sample 和 endpoint slope；在 staged multi-hour workload 执行前，这些 report 仍只是短时 evidence。Quality workload teardown 现在会在 deadline 返回；仍 pending 的 disposer 会使资源进入 quarantine。

## Alternatives considered

**把 `node:vm`、worker thread 或 Cordis fiber 当作 hostile-code 隔离。** 否决，因为它们共享 host process，不能建立 OS 安全边界。

**把 workflow persistence 和 restart 行为放进 `agent-loop`。** 否决，因为 ownership、checkpoint 和 retry policy 属于 workflow capability seam，不能复制 loop。

**接受 provider、platform 或 signing 的自报状态。** 否决，因为 production 声明要求绑定到 candidate 和 host 的当前可执行证据；不可用的外部 lane 保持不可用。

**删减 canonical session state，或在 backup 中导出 secret。** 否决，因为 replay 需要 canonical model-visible facts，而 backup path 不得扩大 credential exposure。

## Consequences

本地测试现在覆盖真实 OS-process lifecycle 和 protocol failure、lease fencing 和 safe-resume decision、provider-exclusive workflow startup、严格的 Phase 4 evidence validation（`PROVEN` category 必须有包含非空 execution marker 的 evidence）、非破坏性的 backup/restore 行为、基于 descriptor 的 POSIX 仅属主 settings-file 访问，以及历史 benchmark/soak report rejection。workflow persistence seam 现在要求 expected-record 参数和用于跨进程 lifecycle fencing 的 exclusive transaction；本地 JSON provider 会在 atomic replacement 前通过 cross-process lock 重新读取，并在同步 engine startup 期间继续持有该 lock，因此过期 record 不能在 `running` 和 start 之间发布。Process substrate 还不是 assembled hostile-extension provider；workflow controller 不是 distributed consensus，也不提供 exactly-once side-effect execution；session-event integration、encryption、key storage、retention deletion、外部 provider 流量、Windows/macOS native evidence 和 release signing 仍是开放 gate。普通 Web build 和修正后的 skill-row snapshot 已通过；真实 all-package HMR path 仍未完成，因为 watcher 在这台四 CPU Linux 主机上 60 秒内没有 ready。

## Verification

- `pnpm exec vitest run packages/extensions/cordis-host-runner/tests/process/supervisor.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow-control-file/tests/file-persistence.spec.ts`
- `pnpm exec vitest run scripts/engineering/phase4-qualification-evidence.spec.ts scripts/engineering/production-candidate-check.spec.ts scripts/engineering/phase4-data-evidence.spec.ts`
- `pnpm exec vitest run scripts/dev-web.spec.ts`
- `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts`
- `pnpm exec vitest run packages/settings/settings-file/tests/local.spec.ts packages/settings/settings-file/tests/concurrency.spec.ts packages/settings/settings-file/tests/lock-race.spec.ts packages/settings/settings-file/tests/loader-composition.spec.ts packages/settings/settings-file/tests/watcher.spec.ts`
- `pnpm exec tsc -b packages/workflow/workflow/tsconfig.json --pretty false`
- `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts scripts/quality/agent-loop-soak.spec.ts`
- `pnpm exec vitest run packages/settings/settings-file/tests/local.spec.ts`
- `pnpm run production-candidate:package-smoke`
- `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0 --sizes=2 --json`
- `pnpm run quality:agent-soak -- --sessions=1 --turns=1 --json`
- `pnpm run quality:agent-loop-soak -- --cycles=1 --turns-per-cycle=1 --json`
