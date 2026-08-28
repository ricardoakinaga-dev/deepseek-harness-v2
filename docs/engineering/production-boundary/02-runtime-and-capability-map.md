# Phase 3 runtime and capability map

English | [中文](02-runtime-and-capability-map.zh.md)

DeepSeek Harness is assembled from Cordis plugins. The map below identifies the current owner and the smallest safe extension point for each production-boundary concern.

## Ownership map

| Concern | Current owner | Existing extension point | Phase 3 question |
|---|---|---|---|
| Agent and session spine | `packages/core/agent`, `packages/core/session`, `packages/session` | Agent lifecycle, `SessionEventMap`, persistence providers | Can restart and inspection distinguish durable facts from live ownership? |
| Dynamic extensions | `packages/extensions/cordis-host-runner`, `cordis-client-runner` | Runner Service, approval events, Host/Client halves | What trust level is required before model-written code can run? |
| Process and file effects | `packages/subprocess`, `packages/sandbox`, `packages/shell` | Service Providers and per-call policy resolution | Which native mechanism proves the requested effect on each host? |
| Model providers | `packages/llm/llm`, `packages/llm/llm-deepseek`, retry and credential seams | Adapter and provider registries | Does a credentialed run prove the full streaming, tool, usage, abort, and error path? |
| Workflow execution | `packages/workflow`, `workflow-worker-thread`, `tool-workflow` | WorkflowEngine and lifecycle events | Can a run be observed, cancelled, and recovered without double execution? |
| Release and evidence | `scripts/engineering`, `scripts/release`, CI workflows | Gates, release families, evidence ledgers | Are bytes, provenance, platform lanes, and claims independently current? |

## Composition rules

Consumers use Service Definition / Service Provider / Consumer roles. New production behavior should attach to an existing service, event, tool, command, job, or provider. A new capability seam is justified only when its roles must evolve independently; a central manager that reaches into provider internals is not an acceptable shortcut.

Model-visible inputs and operational state that affect a model request must be represented by session events. Read-only projections may add inspection without changing the canonical event stream. Every resource owner must publish a settlement path and a bounded teardown observation.

## Map maintenance

This page names owners and questions, not implementation status. The workstream pages below hold the current limitation and acceptance evidence for each concern. When a package moves, its README, generated catalog, links, and this map change together.
