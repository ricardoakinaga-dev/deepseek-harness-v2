# Phase 3 workflow and session operational lifecycle

English | [中文](06-workflow-and-session-lifecycle.zh.md)

The current workflow seam provides foreground `WorkflowRun` handles, worker-thread execution, child-agent events, cancellation, and durable observational records. The CLI exposes read-only session and workflow inspection, export, verification, and guarded deletion. Its workflow projection reports an open run as `interrupted` when the owning durable Turn or Step is closed without a terminal workflow event. Generic live control and safe resume remain separate capabilities that need an owner.

## Lifecycle facts

| Operation | Current owner | Required production behavior |
|---|---|---|
| Start | `WorkflowEngine` and `tool-workflow` | Validate before publication; assign an opaque run id and parent session. |
| Observe | `workflow/*` events and session projection | Show lifecycle records without exposing live handles in durable data. |
| Cancel | `WorkflowRun.cancel()` and child disposal | First cancellation wins; descendants reach bounded quiescence before disposal returns. |
| Recover | Session persistence and a future live controller | Reconstruct only durable facts; refuse resume when ownership or checkpoint validity is unknown. |
| Delete or fork | Session services and CLI policy | Require explicit intent, writer fencing, provenance, and a verified target operation. |

## Safe-control requirements

A live controller must own a lease or generation, heartbeat and expiry policy, idempotency key, retry/backoff budget, checkpoint version, and resource accounting. It must distinguish queued, admitted, running, cancelling, settled, orphaned, and unrecoverable states. A process restart must not replay a side effect merely because an acknowledgement was lost; the operation needs an event or checkpoint proving whether the commit happened.

Session inspect, timeline, export, verify, delete, fork, and resume remain read-only or explicitly fenced at their respective boundaries. Automatic repair is prohibited. Retention defaults to no deletion until a policy, audit record, and recoverable backup path exist.

## Acceptance evidence

The assembled application must start, inspect, cancel, restart, and safely resume a workflow with real persistence and real child providers. Faults must cover crash before and after child admission, lost response, duplicate command, stale lease, malformed checkpoint, and cancellation during teardown. The resulting transcript and session log must prove no double execution.
