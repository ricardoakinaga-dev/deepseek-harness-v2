# Phase 3 multi-agent and subagent long-run reliability

English | [中文](07-long-run-reliability.zh.md)

Long-run reliability is a time-series claim. The existing keyless persistence and AgentLoop soaks establish useful local behavior, but they do not substitute for multi-agent workflow, subagent, tool, compaction, restart, and fault-injection runs.

## Reliability lanes

| Lane | Workload | Required observation |
|---|---|---|
| Smoke | 30–60 minutes, one assembled application | Completion, cancellation, restart, and zero leaked resources. |
| Nightly | 4–8 hours, repeated sessions and workflows | RSS, heap, handles, workers, processes, event-loop delay, queue depth, latency, and error slope. |
| Release | 24 hours, realistic concurrency | Concurrency 1, 5, 10, 25, and 50; provider, subagent, tool, compaction, cancellation, and restart faults. |

## Invariants

Every started child has one terminal outcome. Every owned process, worker, listener, timer, file handle, and temporary artifact reaches a measured cleanup state. A cancellation or crash cannot produce a successful parent result. A retry cannot execute a committed side effect twice without an idempotency proof. Session event sequences remain valid under truncation, restart, and replay.

## Measurement protocol

Reports record samples over time rather than only before and after totals. Each sample carries workload, host, commit, active run count, queue depth, RSS, heap, event-loop delay, active resource inventory, child and workflow counts, latency percentiles, errors, and fault injections. Thresholds are configuration fields of the lane, not hidden constants in the product.

## Stop conditions

An unexplained positive slope, orphaned child, unbounded queue, duplicate terminal event, unrecoverable session, or missing sample invalidates that lane. A shorter successful soak cannot erase a longer failed run; the audit retains both and keeps the readiness ceiling conservative.
