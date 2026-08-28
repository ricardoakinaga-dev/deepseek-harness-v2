# Current Architecture

English | [中文](current-architecture.zh.md)

This reference records the executable architecture found in the checkout. It uses current source and package documentation as evidence and separates missing proof from implemented behavior.

## Composition

The product is a Cordis plugin tree. The launcher in [`apps/cli/src/bin.ts`](../../../apps/cli/src/bin.ts) parses launcher-owned arguments and dispatches profile, plugin, operational, or config-dump modes. [`apps/cli/src/profile-boot.ts`](../../../apps/cli/src/profile-boot.ts) resolves a profile, composes bundle and user patch layers, mounts the root context, and owns process signal wiring.

[`packages/boot/app-boot`](../../../packages/boot/app-boot/README.md) loads profile metadata and patch layers. The base bundle in [`packages/bundle/base`](../../../packages/bundle/base/README.md) supplies the common model, session, tools, persistence, policy, credentials, telemetry, and execution capabilities. Web and headless bundles add different consumers over that same plugin composition model.

The composition order is bundle layers, profile patch, home patch, command-line overlays, and launcher switches. A profile root is an anchor for the loader; it is not the product core. Registrations are effects and are disposed with their owning Cordis fiber.

## Runtime contracts

The session log is the durable source for model history. [`packages/core/session`](../../../packages/core/session/README.md) owns events and projection, while [`packages/core/agent-loop`](../../../packages/core/agent-loop/README.md) drives turns through agent and tool extension points. Anything delivered to a model request must be reconstructable from the session log.

Capability seams follow Service Definition, Service Provider, and Consumer roles. Examples include LLM adapters, filesystem and subprocess execution, shell, web search, credentials, approval, workflows, and subagents. Their ownership is distributed across the package groups listed in [`packages/README.md`](../../../packages/README.md).

## Concrete gap map

The launcher now exposes boot-free status/doctor, profile, session, agent-preset, workflow-projection, plugin-inventory, and local-skill commands. Those commands consume existing services or file metadata without inventing a second agent runtime. Generic live-agent resume/fork/follow/stop, workflow execution, backup/restore, and signed plugin/skill lifecycle remain unsupported and return explicit refusals.

The canonical security assumptions and residual risks are recorded in the [threat model](../../security/threat-model.md). The current security and final-audit evidence is established by [security-boundaries](security-boundaries.md) and [the state-of-the-art final audit](../state-of-the-art-final-audit.md); their conclusions remain evidence-scoped rather than universal claims.

The current architecture must therefore be extended through existing plugin services, commands, events, and projections. A monolithic `AgentPlatform` service would violate the documented architecture and is not a valid implementation direction.

## Proof still required

The static repository gate passed with 37 passed, 0 failed, and 0 skipped under the verified Node 22.19.0 and pnpm 11.7.0 toolchain. That result proves repository checks at one Linux environment; it does not prove credentialed providers, Windows/macOS behavior, long-run resource budgets, plugin isolation, or release provenance.
