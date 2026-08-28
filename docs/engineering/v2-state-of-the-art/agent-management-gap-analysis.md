# Agent Management Gap Analysis

English | [中文](agent-management-gap-analysis.zh.md)

The core agent model is present, but lifecycle management is split between live process services, session persistence, API consumers, and profile composition.

## Current ownership

[`packages/core/agent`](../../../packages/core/agent/README.md) defines the live `Agent` interface, registry, and agent events. [`packages/core/agent-loop`](../../../packages/core/agent-loop/README.md) implements the default driver. Agent creation and continuation are owned by the loop factory and subagent providers; the live registry is process-local.

[`packages/session`](../../../packages/session/README.md) and [`packages/core/session`](../../../packages/core/session/README.md) own durable event logs and projections. The session persistence package provides storage coordination, while API session routes expose selected operations in [`packages/host/apiproxy`](../../../packages/host/apiproxy/README.md).

Agent presets in [`packages/preset/agent-presets`](../../../packages/preset/agent-presets/README.md) compose per-agent capabilities. A preset is not a profile and does not itself provide a durable process supervisor. Web/API and the operational CLI expose preset list, select/read or inspect, copy/clone, validate, and remove operations; the launcher still has no generic process supervisor.

## Lifecycle gaps

Headless still creates a new agent and session for one task, waits for idle, flushes, prints the result, and exits. The CLI now lists and inspects durable sessions, verifies and projects their timelines, exports safe or explicitly acknowledged raw data, deletes with a dry-run/confirmation policy, and lists/inspects/validates agent presets. It can copy or clone presets and run an existing headless driver, but generic resume, fork, live follow, message injection, and process stop remain unavailable without a live owner service.

The durable log can reconstruct model context. Deletion and secret-safe export now have explicit service and CLI paths, including atomic backend deletion and a safe-by-default export. Retention policy, fork provenance, resume conflict policy, and a durable administrative audit record remain open. A live registry entry is not evidence that a persisted session is healthy or recoverable.

Subagent and team packages provide bounded delegation and experimental coordination, but teams are not a stable default surface. Graduation requires limits, cancellation, ownership, durable task state, and operator visibility without making the core loop aware of a team implementation.

## Acceptance criteria

The implemented manager uses session events for durable facts, the preset registry for authoring, and separate projections for list/inspect/timeline output. Storage-only commands validate the session format and provider selection without starting work. A generic resume/stop manager still needs a live owner, idempotent cancellation, resource settlement, and an observable bounded orphan state.

Every new model-visible management action needs a session event and keyless assembled-app coverage. SDKs must project the same lifecycle and error outcomes before the feature is considered complete.
