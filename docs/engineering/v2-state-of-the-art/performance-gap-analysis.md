# Performance Gap Analysis

English | [中文](performance-gap-analysis.zh.md)

The codebase has useful local measurements, and the keyless operational paths now have reproducible report generators for persistence and the assembled AgentLoop. A complete product performance budget across the agent, persistence, workflow, CLI, and Web paths is still not established.

## Existing measurements

Session statistics record turn, step, LLM, tool, time-to-first-token, decode, and token values in [`packages/session/session-stats`](../../../packages/session/session-stats/README.md). SQLite tests measure rows, WAL bytes, inserts, rewrites, and removals. Web diagnostics measure wall time, task/script/layout timing, nodes, listeners, heap, averages, and p95 in [`apps/web/tests/complex-history.perf.ts`](../../../apps/web/tests/complex-history.perf.ts).

Workflow and agent-loop tests exercise bounded concurrency, cancellation, worker startup, and teardown. [`scripts/quality/agent-benchmark.ts`](../../../scripts/quality/agent-benchmark.ts) emits a version-4 report for fresh processes of the published `apps/cli/lib/bin.js` and JSONL append/load at 10, 100, 1,000, 10,000, and 100,000 events, with duration distributions, child-process CPU time, maximum RSS, child filesystem counters, orchestrator heap, event-loop delay, and active-resource observations. Its historical comparison requires matching workload, host, configuration, and toolchain inputs, rejects incomplete reports, and applies the configured budget to wall time, CPU, maximum RSS, I/O counters, and distribution percentiles. [`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) drives the real AgentLoop through a deterministic adapter and records create/resume/dispose/delete lifecycle counts, durable event outcomes, 100 ms memory samples, endpoint slopes, and quarantine on unfinished teardown. These checks support an explicitly supplied same-environment baseline; no baseline is committed by this audit. Bundle parse/eval and model/tool latency remain unmeasured here.

## Retention risks

The local job registry retains terminal records until owner or service disposal. Session persistence now has a durable delete API and a cross-process mutation fence, but no retention policy. Workflow provider starts can remain pending if their promise never settles. Repeated session loads and profile generations therefore need explicit counters and slope tests before a long-run claim.

## Required budgets

Define environment-labelled budgets for CLI cold and warm startup, first model request, session append and load, workflow child admission, cancellation-to-settlement, shutdown, Web history rendering, and built artifact size. Record p50/p95/p99, peak RSS/heap, event-loop delay, listeners, active workers, persisted bytes, and error rate. Relative regressions should compare against a stored same-environment baseline rather than a universal constant.

The keyless benchmark includes the requested 1,000, 10,000, and 100,000 event fixtures. [`scripts/quality/agent-soak.ts`](../../../scripts/quality/agent-soak.ts) adds a repeatable 100-session × 500-turn JSONL lifecycle with deletion and resource thresholds, while [`scripts/quality/agent-loop-soak.ts`](../../../scripts/quality/agent-loop-soak.ts) measures the assembled AgentLoop with a deterministic adapter. [`scripts/quality/web-asset-budget.ts`](../../../scripts/quality/web-asset-budget.ts) now inventories the built Web output and enforces hash-independent initial JavaScript and CSS raw/gzip/Brotli ceilings. Repeated subagent, workflow, Web parse/evaluation, and live provider measurements remain scheduled follow-up work; these schemas and commands are executable without claiming those categories passed.
