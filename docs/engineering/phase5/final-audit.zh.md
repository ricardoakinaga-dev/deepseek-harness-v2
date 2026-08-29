# Phase 5 Linux production completion

[English](final-audit.md) | 中文

此审计记录获授权的 Phase 5 Linux 实现及其当前证据。提供的 brief 在第 52 节开始 `LEAK CRITERIA` 文本后立即截断；这里不推断缺失的尾部。

## Result

本次变更完成了获授权的本地实现和证据 harness，但 readiness 结果不是 Production Candidate 或 Production Ready。readiness ledger 将 Linux 与 universal scope 分开，并把所需证据中的 `PARTIAL`、`NOT_RUN`、`STALE`、`FAILED` 和 `UNAVAILABLE` 视为 blocker。

`artifacts/engineering/phase5/` 下被忽略的 JSON 记录是在本次变更后的 clean checkout 中生成的。它们的 commit 和 worktree fingerprint 是该证据实例的权威标识；identity 不同的记录属于 stale。

## Evidence matrix

| Area | Assembled evidence | Recheck command | Current classification |
| --- | --- | --- | --- |
| Baseline | Git、host、configuration、toolchain 和 credential-scrub probe | `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json` | clean regeneration 后为 `PROVEN` |
| Extension isolation | 真实 host-service 路径经过 manifest admission、bwrap、显式 roots、denied network 和 PID namespace、有界 JSONL、hostile fixture 以及 tree cleanup | `pnpm run phase5:isolation -- --json` | `PARTIAL`：CPU 和 memory enforcement 不可用且会被拒绝 |
| Workflow recovery | writer process 退出，cold process 重新打开 durable record、重新取得 ownership、重建 registered step 并完成 generation two | `pnpm run phase5:recovery -- --output artifacts/engineering/phase5/recovery/restart.json` | 对本地 registered-step fixture 为 `PROVEN` |
| Endurance | keyless 本地 workload 覆盖 session、turn、fork、workflow、subagent、tool、filesystem、data-URL web、compaction、cancellation、isolated extension、restart、replay 和 cleanup dimension | `pnpm run quality:phase5-endurance -- --profile=small --target=test --write artifacts/engineering/phase5/endurance.json` | `PARTIAL`：短机制证据不是一、四、八或二十四小时 qualification |
| Data security | AES-256-GCM archive、authenticated metadata、in-memory key resolver、tamper refusal、dry-run validation 和写入新 target 的 atomic restore | `pnpm run phase5:data-security -- --output artifacts/engineering/phase5/data-security.json` | `PARTIAL`：key custody、rotation、revocation、off-host recovery 和 retention deletion 缺失 |
| Web performance | 真实本地 tsdown watcher startup 和 edit-to-bundle measurement，包含 memory、resource、CPU、I/O 和 event-loop observation | `pnpm run quality:phase5-web -- --json` | `PARTIAL`：browser、SSE、DOM paint 和 all-package HMR 证据缺失 |
| Readiness | current-identity validation、Linux/universal summary、blocker、deferred scope 和 boot-free CLI projection | `pnpm run phase5:readiness -- --write`；`pnpm dsh readiness --json` | Linux 仍为 `MVP`；universal readiness 仍 deferred 且 blocked |

## Enforced local guarantees

- 不受信任的可执行 extension 只能使用 assembled process consumer；Linux bwrap、显式 roots、denied network、private PID namespace、process-tree cleanup 或有界 JSONL 不可用时 admission fail closed，并且不会选择 VM、worker 或 unconfined fallback。
- Extension environment construction 会排除敏感 ambient variable 并拒绝敏感的显式名称；namespace 只暴露调用方提供的 roots 和 direct executable argv。
- Workflow recovery 持久化 versioned JSON data、registered step reference、operation identity、lease ownership、generation fencing、cancellation state 以及 safe 或 unsafe resume decision；不会 replay executable closure 或 unresolved non-idempotent effect。
- Evidence report 将结论绑定到当前 commit 和 non-ignored worktree fingerprint；`PROVEN` classification 要求对应的 executed path，而 deferred external scope 永远不计为 proof。

## Known limits

- Process consumer 是 Linux bwrap 实现，而 profile loader 仍没有 process-isolation provider。Windows、macOS、credentialed provider、signing、attestation、publication 和 deployment 仍在本地 authority 之外。
- 请求 CPU 或 memory limit 时会被拒绝，因为该 consumer 无法 enforcement。Endurance harness 测量 harness process RSS；它会统计 owned extension child，但不采样 process-tree RSS breakdown，并且没有 owned worker-thread registry。
- `P5_SOAK_1H`、`P5_SOAK_4H`、`P5_SOAK_8H` 和 `P5_SOAK_24H` target 需要真实 wall-clock duration。短测试、injected clock 或重复报告不能把自己提升为 qualification。
- Data security 使用 in-memory resolver，没有建立 key storage、rotation、revocation、custody、off-host restore 或 destructive retention policy。
- Web evidence 测量本地 watcher 路径，没有建立 browser SSE delivery、DOM paint budget 或 cross-machine performance。
- 提供的 brief 缺失尾部仍是明确的信息 gap，不表示为 passed evidence。

## Recheck

从 clean checkout 运行 `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json`、matrix 中的所有 evidence command 以及 `pnpm run phase5:readiness -- --check`。只有在完整 wall-clock window 获得授权且可用时才运行 named soak target；在更改 readiness classification 前检查生成的 report。
