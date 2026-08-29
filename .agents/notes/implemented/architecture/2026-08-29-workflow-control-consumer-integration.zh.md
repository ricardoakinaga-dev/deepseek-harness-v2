# Agent Note：Workflow control 保持在 workflow consumer seam

Status: implemented

[English](2026-08-29-workflow-control-consumer-integration.md) | 中文

## Problem

Durable workflow controller 和本地 persistence provider 需要一个产品侧 caller，把 lease state 绑定到真实 workflow run 和 durable session，同时不复制 agent loop，也不虚构 cold-run recovery。

## Decision

顶层 `dsh-tool-workflow` consumer 负责此集成。当存在 `ctx.workflowControlRegistry` 时，它根据 parent session id 和 tool call id 派生稳定的 control id，通过 `WorkflowStartRequest` 传递由 Host 分配的 `runId`，获取并启动 controller，续租其 lease，观察 durable cancellation，并在 run cleanup 后 settle record。每个 controller mutation 都在 provider-exclusive transaction 中运行；cancellation intent 会优先于之后的 successful result，只有 live-run disposal 成功后才会发布 settlement。lease 或 engine-start 清理失败时，controller 会先把 record fence 为 `unsafe-resume` 再传播失败。当 control persistence 失败时，consumer 会请求不依赖 owner 的 cancellation，排空 live run，然后尝试不带 result 的 cancellation settlement；如果 lease 已丢失，则由下一位 owner 处理 fencing，而不是覆盖记录。

Consumer 将 control id 作为可选字段写入 `tool-workflow/run-start`。Nested transport call 不被跟踪，因为它不负责顶层 durable session record。当 heartbeat 与 operator cancellation 竞争时，consumer 会重新读取 authoritative record，之后才将 `WORKFLOW_FENCED` 判断为 lease loss。由于此 seam 不会为 cold replay 重建 script 和 worker state，consumer 会在 engine start 前拒绝 interrupted 或 unsafe record，包括 admission 期间 lease 过期而形成的 active record；control failure 会在 provider 可用时记录 cancellation intent，绝不声称已成功 settlement。

Base profile 将 `FileWorkflowControlRegistry` 挂载在 `$DSH_HOME/workflow-controls`。Operational CLI 使用 storage-only graph：`workflow status` 将 session projection 与 control record 合并，`workflow cancel` 写入不依赖 owner 的 cancellation intent。两个命令都不会从 storage rehydrate worker 或 parent Agent；`workflow run` 和通用 resume 继续 fail-closed。

## Alternatives considered

**把 control state 放进 `agent-loop`。** 否决，因为 workflow ownership 和 lease policy 属于 workflow capability，而 loop 负责 turn progression。

**使用随机的 engine run id 作为 durable identity。** 否决，因为重复的 tool-call identity 需要稳定的 control record，而每次 live engine admission 可以使用新的 run id。

**让 CLI 仅凭 storage 启动或 resume workflow。** 否决，因为 session data 无法重建 parent Agent、model route、provider composition 或 script execution state。

**把 operator fence race 自动视为 lease loss。** 否决，因为 authoritative `cancelling` record 是有效的 cancellation path，必须传达到 live run。

## Consequences

Base composition 中的顶层 workflow call 现在具有与 session log 关联的 durable local lease、heartbeat、cancellation 和 settlement record。相同 session 与 tool-call identity 的重复调用不能再次执行已 settled 的 control record，改变后的 request data 也不能重用其 fingerprint。该集成仍限于一个 provider filesystem 和一个进程；不提供 distributed consensus、exactly-once external effect 或 restart-safe script replay。

## Verification

- `pnpm exec vitest run apps/cli/tests/args.spec.ts apps/cli/tests/operational.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/invariant.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow/tests/invariant.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/loader-composition.spec.ts --maxWorkers=1 --no-file-parallelism`
- `pnpm exec tsc -p apps/cli/tsconfig.json --noEmit`
- `pnpm run verify-type-equiv`
- `pnpm run verify-translation-pairing`
- `pnpm run build`
- `pnpm run production-candidate:package-smoke`
