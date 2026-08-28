# Plugin Graph

English | [中文](plugin-graph.zh.md)

This reference maps the plugin and bundle roles that are visible in the repository. It does not infer trust or isolation from a package name or a config row.

## Nodes and edges

Cordis provides the context, lifecycle, event, and effect edges. [`packages/boot/app-boot`](../../../packages/boot/app-boot/README.md) resolves profile metadata and mounts ordered patch layers. [`packages/bundle/base`](../../../packages/bundle/base/README.md) is the shared composition layer; [`packages/bundle/web-app`](../../../packages/bundle/web-app/README.md) and [`packages/bundle/headless`](../../../packages/bundle/headless/README.md) add application consumers.

Core nodes provide session, system prompt, tools, agent, and agent-loop services. Capability nodes provide LLM, filesystem, subprocess, shell, terminal, LSP, web, credentials, approval, sandbox, workflow, jobs, and subagent seams. The package group README is the authoritative package inventory in [`packages/README.md`](../../../packages/README.md).

Profile bundles are distribution units for config rows and code. A profile's own patch, the home patch, and command-line overlays remain higher layers. Agent presets compose a session-local set of providers; they are distinct from a profile and are resolved through [`packages/preset/agent-presets`](../../../packages/preset/agent-presets/README.md).

## Lifecycle rules

Every registration uses `ctx.effect()` or `ctx.on()` and returns a disposer. Fiber disposal must remove services, event listeners, tools, prompt sections, and worker resources owned by that fiber. Waterfall listeners must call `next()` when they do not reject or replace a request.

An `isolate` realm on a preset row controls Cordis registration scope, not operating-system isolation. The workflow worker documentation explicitly says that a worker thread is not a security boundary in [`packages/workflow/workflow/README.md`](../../../packages/workflow/workflow/README.md).

## Concrete gaps

The repository has no graph artifact that records which external plugins are trusted, which process they execute in, or which resources they can reach. Profile plugin management has a guarded pnpm escape hatch, but package installation remains operator-trusted; installation policy and runtime admission need separate supply-chain and audit evidence.

Repeated preset generation, dynamic plugin reload, worker crash, and partial boot need lifecycle tests that prove disposer ownership and absence of stale registrations. Package presence or a Cordis row alone is insufficient evidence of those relationships.
