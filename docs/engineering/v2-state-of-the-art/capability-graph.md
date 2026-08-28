# Capability Graph

English | [中文](capability-graph.zh.md)

The repository models product capabilities as swappable seams. Each seam is read here as a Service Definition, a Provider, and a Consumer; a package may own more than one role.

## Main seams

| Capability | Definition and provider evidence | Consumer evidence |
| --- | --- | --- |
| LLM | [`packages/llm/llm`](../../../packages/llm/llm/README.md) and DeepSeek adapter | Agent-loop model request |
| Filesystem and subprocess | [`packages/fs`](../../../packages/fs/README.md) and [`packages/subprocess`](../../../packages/subprocess/README.md) | Shell, terminal, LSP, tools |
| Shell and terminal | [`packages/shell`](../../../packages/shell/README.md) and [`packages/terminal`](../../../packages/terminal/README.md) | Shell/terminal tools |
| Web | [`packages/web`](../../../packages/web/README.md) | Search and fetch tool consumers |
| Workflow and subagent | [`packages/workflow/workflow`](../../../packages/workflow/workflow/README.md) and [`packages/subagent`](../../../packages/subagent/README.md) | Workflow, jobs, and delegation tools |
| Credentials and approval | [`packages/credentials`](../../../packages/credentials/README.md) and [`packages/interaction`](../../../packages/interaction/README.md) | Provider and tool admission |
| Session and telemetry | [`packages/session`](../../../packages/session/README.md) and session telemetry package | Agent-loop, API, UI, and export projections |

The architecture reference in [`docs/capability-seams.md`](../../capability-seams.md) defines the seam rule and the package-specific pages define contracts. Provider selection is composed in profiles or presets rather than hardcoded in the loop.

## Cross-seam invariants

Model-visible values must be logged before they are projected into a model request. Execution consumers must apply filesystem, subprocess, web, approval, and credential policy at their owning boundaries. Worker and wire crossings validate serialized data; typed same-process calls do not add hostile-input fallbacks for values already guaranteed by TypeScript.

Cancellation and disposal must propagate through every seam. A workflow child, terminal process, web request, or credential operation that outlives its owning fiber is a lifecycle defect even if the service remains registered.

## Gaps to close

The graph lacks a common operational introspection contract for provider availability, effective limits, required credentials, and resource ownership. It also lacks a uniform structured error vocabulary across CLI, SDK, provider, and workflow consumers.

The intended improvements should add consumers or projections at existing seams. They should not bypass the service definitions by importing provider internals into a central control service.
