# Agent Note: Measure the real AgentLoop lifecycle without credentials

Status: implemented

English | [中文](2026-08-27-keyless-agent-loop-soak.zh.md)

## Problem

The existing keyless soak exercises JSONL session persistence, but it does not create an Agent through the public registry, drive the AgentLoop, resume it, or observe model-facing lifecycle events. Treating that persistence workload as an agent-loop soak would overstate the evidence.

## Decision

The repository exposes `pnpm run quality:agent-loop-soak` as a separate keyless workload. It mounts SessionStore, JSONL persistence, LlmRuntime, SystemPrompt, ToolRuntime, AgentRegistry, and AgentLoop; registers a deterministic in-process adapter; drives configured follow-up turns through newly created and resumed agents; flushes and inspects durable events; disposes both handles; deletes each transcript; and reports exact model calls, turn outcomes, event counts, lifecycle counts, resource deltas, and failures. The command keeps teardown and resource limits explicit and writes a versioned JSON report when requested. A teardown deadline is a terminal quality failure: the in-flight operation is allowed to settle before the cycle stops and before session or temporary-root cleanup proceeds.

The deterministic adapter proves that the real AgentLoop path was called without claiming provider behavior. The existing `quality:agent-soak` remains the persistence-only workload with its separate report and thresholds. `inspectedEventRecords` counts records read across all durable snapshots, while `durableEvents` and `eventCounts` describe the last snapshot observed in each lifecycle cycle; the fields are intentionally not interchangeable.

## Verification

The focused suite covers option validation and a real create/resume/dispose/delete cycle. The final runtime workload used ten cycles and ten turns per create/resume phase, observed 200/200 completed turns, 200 model calls, 3,960 inspected event records across 20 inspections, 2,640 records in the last durable snapshot of each cycle, 20 disposals, 10 deletions, zero retained sessions, and no reported failures on Linux x64 with Node 22.19.0. Its event-loop p95 was 28.328 ms, its RSS delta was 28.023 MiB, and its heap delta was 5.593 MiB on that runner.

## Alternatives considered

**Use the production model provider.** Rejected for the keyless gate because credentials, network behavior, and provider service state would make the lifecycle signal unavailable and non-reproducible.

**Append synthetic turn events directly.** Rejected because direct persistence calls cannot prove AgentLoop admission, model requests, turn completion, or resume behavior.

**Replace the persistence-only soak.** Rejected because persistence cardinality and real AgentLoop lifecycle answer different questions; both reports remain distinct.

## Consequences

The repository has an executable, provider-independent measurement of the assembled AgentLoop lifecycle, but the workload does not prove subagent scheduling, workflow execution, browser behavior, operating-system isolation, or live provider compatibility. Resource observations are host-specific and must be interpreted with the recorded host, thresholds, and report.
