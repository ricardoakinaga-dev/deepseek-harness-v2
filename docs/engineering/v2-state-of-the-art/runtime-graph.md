# Runtime Graph

English | [中文](runtime-graph.zh.md)

This reference follows one invocation from the launcher to teardown and identifies the durable and live paths that must remain consistent.

## Invocation path

`apps/cli/src/bin.ts` calls [`parseDshArgs`](../../../apps/cli/src/args.ts), then dynamically imports the mode implementation. Profile mode calls [`runProfile`](../../../apps/cli/src/profile-boot.ts), which prepares the profile directory, composes layers, boots the loader, provides the immutable launch environment and command-line arguments, and starts patch watching.

The boot path enters [`packages/boot/app-boot`](../../../packages/boot/app-boot/README.md), resolves the selected profile and bundles, and mounts providers in Cordis order. The base profile rows connect model, session, tool, policy, persistence, telemetry, and execution packages. A consumer may request a bounded application exit through the command-line service.

## Turn and persistence path

An agent receives input through the agent inbox, claims a step, assembles prompt sections and tool schemas, emits durable session events, requests an LLM stream, executes tools, and closes the step and turn. The authoritative sequence and event ownership are documented in [`docs/architecture.md`](../../architecture.md) and [`docs/agent-lifecycle.md`](../../agent-lifecycle.md).

Session events feed both model-history projection and UI/API projection. Persistence and telemetry observe the event stream; they are not alternative sources of model context. Session query and resume consumers read the stored log rather than reconstructing state from transient agent objects.

## Shutdown path

[`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts) bounds repeated signal and application-exit handling. The profile boot code disposes the root fiber, while worker-based capabilities own their child resources. Workflow worker tests exercise worker death, cancellation, late messages, and child reaping in [`packages/workflow/workflow-worker-thread/tests`](../../../packages/workflow/workflow-worker-thread/tests).

## Missing runtime proof

The graph now has boot-free CLI paths for listing, inspecting, verifying, exporting, deleting, and projecting persisted sessions, plus agent-preset and durable workflow inspection. The headless consumer remains a one-shot path; generic live resume, live follow, and workflow recovery still have no owner. The graph also lacks a repository-wide long-run budget for listeners, workers, SQLite handles, and repeated profile generations beyond the JSONL soak command.

The unit baseline must be interpreted separately from the graph: a rendered React error and listener warnings appeared during the still-running full suite, and one UI grammar test reported a failure before the suite settled. The final result must be recorded from the process exit, not inferred from partial output.
