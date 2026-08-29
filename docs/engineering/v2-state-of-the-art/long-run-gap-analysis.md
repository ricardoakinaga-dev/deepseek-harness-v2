# Long-Run Gap Analysis

English | [中文](long-run-gap-analysis.zh.md)

Lifecycle code has strong deterministic failure tests, and the checkout now has separate keyless operational soaks for JSONL persistence and the assembled AgentLoop. Those reports cover their named workloads; they do not prove every subagent, workflow, Web, or provider cycle returns to baseline.

## Current controls

Jobs track ownership, cap active work, and attempt cleanup in [`packages/jobs/jobs-local`](../../../packages/jobs/jobs-local/README.md). Workflow workers bound termination, scrub their environment, and reap children in [`packages/workflow/workflow-worker-thread`](../../../packages/workflow/workflow-worker-thread/README.md). Subagent disposal, agent-loop cancellation, ACP process termination, and session write-behind all have focused tests.

The CLI shutdown controller coalesces signals and escalates on a repeated interrupt in [`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts). Session persistence has explicit flush barriers, a cross-process mutation fence, bounded deletion, and SQLite tests for large event batches. [`scripts/quality/agent-soak.ts`](../../../scripts/quality/agent-soak.ts) exercises 100 sessions × 500 turns, appends 100,000 events, loads every session, deletes every artifact, and checks RSS, event-loop delay, active resources, retained sessions, 100 ms memory samples, and endpoint slopes. [`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) creates and resumes real agents, drives the AgentLoop through a deterministic adapter, inspects durable events, disposes both handles, deletes each transcript, and records the same short-run memory series. These controls are valuable, but they do not establish resource behavior over the required hours or cover live subagent/workflow ownership.

## Retention and teardown gaps

The local job registry keeps terminal records until owner or service disposal. Session persistence now has a durable delete API with backend-specific commit/teardown behavior and a cross-process mutation fence, and the CLI exposes a confirmed delete plus dry-run. A retention policy is still absent, so raw logs can grow without automatic lifecycle. A detached session load can retain ownerless state until service disposal. A workflow provider start that never settles can retain pending state and closures.

Teardown can also depend on a cooperative job's `done` promise. A cancel call that returns while `done` never settles needs a bounded abandonment outcome, an observable orphan record, and a policy for later reaping. A process that exits with live workers or sockets must leave a diagnostic record rather than silently declaring success.

## Soak protocol

Run repeated session append/load/fork/resume, agent turns, subagent continuations, workflow children, job start/cancel, profile reload, and CLI start/stop cycles. Capture active services, listeners, workers, timers, child processes, open files, RSS, heap, event-loop delay, pending promises, SQLite rows/WAL, and retained terminal records before and after each cycle.

The first executable gates are the checked-in 100-session × 500-turn persistence fixture and the real AgentLoop lifecycle command. The persistence run requires zero retained sessions and configured RSS/event-loop thresholds; the AgentLoop run requires completed create/resume turns, model calls through its deterministic adapter, durable events, handle disposal, transcript deletion, and zero reported failures. A pass must include the host, runtime, commit, fixture, thresholds, and raw report; a clean unit suite is not a soak result. Scheduled 1,000- and 10,000-cycle runs, live provider/workflow cycles, and cross-platform runs remain follow-up work.
