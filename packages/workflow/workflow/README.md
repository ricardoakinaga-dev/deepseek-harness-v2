# @deepseek-ai/dsh-workflow

English | [中文](README.zh.md)

The workflow seam (`ctx.workflowEngine`) executes a model-written orchestration script that can fan out subagents. The seam defines the script, run, result, error, and event contracts; an engine decides how to isolate and execute the script.

`@deepseek-ai/dsh-workflow-worker-thread` is the current engine and `@deepseek-ai/dsh-tool-workflow` is the model-facing consumer. The host-only `WorkflowControlRegistry` can add durable owner control without changing the engine seam; a future process or sandbox engine can replace the implementation without changing the tool.

The package root is the Host face. The browser-safe `@deepseek-ai/dsh-workflow/types` subpath contains run identities, metadata, results, and observe-only lifecycle payloads without importing `Agent`, Cordis services, or Host context declarations; Host-only `WorkflowStartRequest` and `WorkflowRun` live behind the package root.

## Service and run contract

`WorkflowEngine.start(request): WorkflowRun` validates enough synchronously to reject a malformed meta block, unparseable script, unavailable provider route, or unsupported per-run limit before a run exists. Once returned, `WorkflowRun.result` never rejects: execution failures resolve with `stopReason: 'error'`, and cancellation resolves with `cancelled` within the engine's bounded grace.

A run is holder-owned. Engine-plugin unload prevents new starts but does not revoke accepted runs. The holder must call `dispose()` on every path; disposal cancels remaining work and reaches or abandons quiescence within the documented bound.

`WorkflowStartRequest` contains `{ meta, script, args?, subagentProvider?, maxTotalAgents?, runId?, parent, signal? }`. `parent` attributes every child agent to the invoking agent. `subagentProvider` optionally routes every child in that run without exposing provider choice to the script; omission uses the engine's configured provider. `maxTotalAgents` optionally lowers the engine's deployment ceiling for one run and is likewise invisible to the script. `runId` is an optional host-assigned identity for durable control; an implementation rejects invalid routes and limits synchronously. `meta` and `args` are plain data, not script fragments.

`WorkflowRun` exposes `{ id, meta, result, cancel(reason?), dispose() }`. `WorkflowResult` contains `{ value, stopReason, error?, agentsStarted }`; `value` is plain JSON data or `null`.

## Durable control foundation

`WorkflowController` is a host-side control seam for a durable provider. Its version-2 record stores a SHA-256 fingerprint of the executable request (`script`, metadata, arguments, provider and limit options, and parent identity), so a different request cannot reopen the same persisted workflow. It stores only serializable state and keeps the live `WorkflowRun` behind `WorkflowEngine`; its record includes a single owner lease, generation fencing, heartbeat expiry, cancellation state, bounded attempts, side-effect identity, and checkpoints. A checkpoint is writable only after the recorded side effect settles. Resumption requires a checkpoint and refuses an unresolved non-idempotent side effect, while an expired owner becomes `interrupted` before another generation may acquire the run. Providers must keep every controller mutation inside their exclusive transaction; a consumer can select `resumePolicy: 'refuse'` when it cannot reconstruct a run, and the workflow tool uses that policy to refuse interrupted runs and leases that expire during admission until a cold recovery provider can reconstruct script and worker state.

Import this host-only controller from the public `@deepseek-ai/dsh-workflow/control` subpath. The package root remains the assembled workflow service and engine face.

The controller serializes operations for one persistence adapter in the current process and requires the provider's exclusive transaction for each durable mutation. Lease expiry cancels and disposes a live run held by that controller before the record can be reused; if that cleanup fails, the controller fences the expired record as `unsafe-resume` before propagating the failure, so another owner cannot replay it. A failed engine startup cleanup is fenced the same way. A run held by another crashed host still requires provider-level recovery. A cancellation request wins over a later successful settlement, so only a cancellation settlement without a result may close a `cancelling` record. `WorkflowControlPersistence.save(record, expected)` is a conditional replacement: `expected` is `null` for first publication, and a provider must reject the write when the stored record differs from it. The adapter must implement this operation atomically for multi-process use, and the provider must enforce any idempotency key rather than trusting the caller's declaration. The controller does not provide distributed consensus, exactly-once external effects, or cold rehydration of a worker and its parent Agent.

`WorkflowControlPersistence.withExclusive(operation)` gives the controller a provider-owned transaction for operations that must stay serialized across processes. `start()` uses it to keep the conditional-write lock through the `running` publication and synchronous engine start. A provider that cannot hold that lock across the callback cannot claim cross-process start fencing.

`@deepseek-ai/dsh-workflow-control-file` is the sibling local JSON provider. Its `FileWorkflowControlRegistry` is available as `ctx.workflowControlRegistry`, enumerates one private JSON record per control id, and issues owner-independent cancellation requests; `open(id)` returns the per-record persistence adapter. It re-reads under the cross-process writer lock, rejects a stale `expected` value, writes a private `0600` file through atomic rename, and refuses malformed, symlinked, or group-readable records. It proves durable local record fencing and reopen-after-process behavior; it does not provide cross-host recovery, encryption, or exactly-once effects.

The base composition connects this registry to top-level `dsh-tool-workflow` calls. The consumer derives a stable control id from the parent session and tool call, passes a host-assigned run id to the engine, records the control id in `tool-workflow/run-start`, and keeps the owner lease alive until the run settles. `dsh workflow status` joins the session projection to the control record, while `dsh workflow cancel` writes a cancellation intent that a live owner's heartbeat observes. These CLI operations do not rehydrate a cold worker or claim that session history alone proves a live process; `workflow run` and generic resume remain refused.

## Events

Workflow events are observe-only. They carry `WorkflowRunInfo` (`id` plus `meta`) rather than the live run, so listeners cannot acquire cancellation or disposal authority.

- `workflow/start` / `workflow/end` pair the run.
- `workflow/phase` and `workflow/log` expose script narration.
- `workflow/agent-start` / `workflow/agent-end` pair each child call by `seq`; a child whose async provider start rejects emits neither.

Same-process event payloads are borrowed immutable values. Every listener is independently contained: a synchronous throw or rejected returned promise is logged without starving peers or changing execution.

## Failure discipline

`WorkflowError` carries a code and a `fatal` flag. Fatal errors always escape `parallel()` and `pipeline()` instead of becoming an ordinary per-item `null`:

- `SCRIPT_PARSE` / `META_INVALID` — the workflow cannot start.
- `INVALID_ARGUMENT` / `UNSUPPORTED_OPTION` / `UNSUPPORTED_SCHEMA` — a hook call violates the engine contract.
- `AGENT_CAP` / `ITEM_CAP` — configured safety limits were exceeded.
- `AGENT_START` — the provider's async start rejected.
- `AGENT_RESULT` — a published child's result rejected with an infrastructure fault.
- `RESULT_UNSERIALIZABLE` — a script/worker value is not plain JSON data.
- `CANCELLED` — cancellation owns the run and pending/future hooks reject.

A child that resolves normally with a non-completed stop reason is not an infrastructure exception: `agent()` returns `null`, allowing the script to handle an ordinary child failure.

## Model Experience

Indirectly, through `dsh-tool-workflow` and a workflow engine, which create child-agent requests and return a retained parent tool result.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

- **Foreground collection only** — the caller owns one live run and awaits it; background start/poll, spill handles, and detached collection are deferred.
- **No script replay or cold resume** — the controller stores lease and checkpoint facts, but this engine seam and its workflow tool do not serialize script state, rebuild a parent Agent, or continue a run after host restart.
- **No saved or nested workflows** — the seam starts caller-supplied scripts only, and a workflow script receives no `workflow()` hook for recursive orchestration.
- **No token-budget vocabulary** — engines cap concurrency, items, and children, but neither the request nor result accounts for model tokens across children.
- **Runs are holder-owned, not service-tracked** — unloading the engine does not discover independent live handles; every consumer must dispose the run it started.

See the [dynamic-workflows Agent Note](../../../.agents/notes/implemented/feature/2026-07-05-dynamic-workflows.md) for the deferred workflow API.
