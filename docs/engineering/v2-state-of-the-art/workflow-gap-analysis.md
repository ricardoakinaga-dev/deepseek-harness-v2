# Workflow Gap Analysis

English | [中文](workflow-gap-analysis.zh.md)

Workflow execution already has a provider seam and unusually strong failure-injection tests. The missing piece is durable operator control and explicit budget accounting across a run.

## Current implementation

[`packages/workflow/workflow`](../../../packages/workflow/workflow/README.md) defines `WorkflowEngine`, request limits, child attribution, cancellation, result envelopes, and structured workflow errors. [`packages/workflow/workflow-worker-thread`](../../../packages/workflow/workflow-worker-thread/README.md) runs scripts in worker threads and reaps child agents on cancellation or worker death. [`packages/workflow/tool-workflow`](../../../packages/workflow/tool-workflow/README.md) is the model-facing consumer.

Worker tests cover cancellation, bounded termination, serialized results, scrubbed environment, late messages, child disposal, and worker death. The worker thread is an execution/lifecycle mechanism, not a security boundary.

## Durability gaps

The workflow engine returns a live run handle and emits lifecycle events. The CLI now projects existing `tool-workflow/*` records from session logs for list, inspect, and validate, but this is not a durable run store with resume, retry, or operator follow. A run started through a model-facing tool is not automatically an operator-managed job.

Request limits cover concurrency, items, and child agents. Token, price, elapsed-time, provider-rate, and persistent-output budgets are not part of the workflow request vocabulary. A provider `start()` promise that never settles can retain pending start state until service disposal; teardown must be bounded and observable.

Idempotency keys, checkpoint schema, external side-effect policy, retry classification, and exactly-once versus at-least-once semantics need explicit contracts before durable resume is implemented. A worker report is not independent completion certification, as the Ralph tool documentation states.

## Acceptance criteria

A durable workflow consumer should persist start, checkpoint, child, terminal, cancel, and recovery facts in a session/job-owned event stream. Resume must reject incompatible code or schema, restore only safe checkpoints, and preserve a stable run id. Retry must classify deterministic validation failures separately from provider/transient failures and must never duplicate an external side effect without an idempotency key.

The CLI, API, and SDK should expose the same typed terminal states and structured errors. Failure-injection tests must cover a hung provider start, killed worker, ignored cancellation, duplicate resume, crash between checkpoint and side effect, and clean recovery after process restart.
