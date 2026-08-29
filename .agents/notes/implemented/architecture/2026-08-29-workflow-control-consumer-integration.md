# Agent Note: Workflow control stays in the workflow consumer seam

Status: implemented

English | [中文](2026-08-29-workflow-control-consumer-integration.zh.md)

## Problem

The durable workflow controller and local persistence provider need a product-owned caller that binds lease state to a real workflow run and a durable session without duplicating the agent loop or inventing cold-run recovery.

## Decision

The top-level `dsh-tool-workflow` consumer is the owner of this integration. When `ctx.workflowControlRegistry` is available, it derives a stable control id from the parent session id and tool call id, passes a host-assigned `runId` through `WorkflowStartRequest`, acquires and starts the controller, renews its lease, observes durable cancellation, and settles the record after run cleanup. Every controller mutation runs inside the provider-exclusive transaction; cancellation intent wins over a later successful result, and settlement is published only after live-run disposal succeeds. Lease-expiry and engine-start cleanup failures fence the record as `unsafe-resume` before propagating the failure. When control persistence fails, the consumer requests owner-independent cancellation, drains the live run, and attempts a no-result cancellation settlement; a lost lease remains fenced for the next owner rather than being overwritten.

The consumer records the control id as an optional field on `tool-workflow/run-start`. Nested transport calls remain untracked because they do not own the top-level durable session record. A heartbeat that races an operator cancellation re-reads the authoritative record before classifying `WORKFLOW_FENCED` as lease loss. The consumer refuses interrupted or unsafe records, including an active record whose lease expires during admission, before engine start because this seam does not reconstruct script and worker state for cold replay; a control failure records cancellation intent when the provider is available and never claims successful settlement.

The base profile mounts `FileWorkflowControlRegistry` at `$DSH_HOME/workflow-controls`. The operational CLI uses a storage-only graph: `workflow status` joins the session projection to the control record, and `workflow cancel` writes owner-independent cancellation intent. Neither command rehydrates a worker or parent Agent; `workflow run` and generic resume remain fail-closed.

## Alternatives considered

**Put control state in `agent-loop`.** Rejected because workflow ownership and lease policy belong to the workflow capability, while the loop owns turn progression.

**Use the random engine run id as the durable identity.** Rejected because repeated tool-call identity needs a stable control record while each live engine admission may receive a fresh run id.

**Let the CLI start or resume a workflow from storage alone.** Rejected because session data does not reconstruct the parent Agent, model route, provider composition, or script execution state.

**Treat an operator fence race as automatic lease loss.** Rejected because an authoritative `cancelling` record is a valid cancellation path and must reach the live run.

## Consequences

Top-level workflow calls in the base composition have durable local lease, heartbeat, cancellation, and settlement records correlated to their session log. Repeated calls with the same session and tool-call identity cannot execute a settled control record, and changed request data cannot reuse its fingerprint. The integration remains local to one provider filesystem and process; it does not provide distributed consensus, exactly-once external effects, or restart-safe script replay.

## Verification

- `pnpm exec vitest run apps/cli/tests/args.spec.ts apps/cli/tests/operational.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/invariant.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow/tests/invariant.spec.ts`
- `pnpm exec vitest run packages/workflow/workflow/tests/control.spec.ts packages/workflow/workflow-control-file/tests/file-persistence.spec.ts packages/workflow/tool-workflow/tests/tool-workflow.spec.ts packages/workflow/tool-workflow/tests/loader-composition.spec.ts --maxWorkers=1 --no-file-parallelism`
- `pnpm exec tsc -p apps/cli/tsconfig.json --noEmit`
- `pnpm run verify-type-equiv`
- `pnpm run verify-translation-pairing`
- `pnpm run build`
- `pnpm run production-candidate:package-smoke`
