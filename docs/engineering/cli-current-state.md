# CLI current state

English | [中文](cli-current-state.zh.md)

The product CLI is `dsh`, launched from `apps/cli` and the root `package.json`. The current command surface includes profile selection, the web command, plugin operations, config dumping, version output, boot-free profile status, and boot-free doctor diagnostics. Profiles are composed from Cordis configuration and can run source or packaged paths according to the selected launcher.

The runtime exposes inventory primitives through `PluginInventoryGateway`, `ctx.agents`, `ctx.sessionPersistence`, `ctx.sessionQuery`, `ctx.agentPresets`, and `ctx.skills`. The launcher now projects these owners through read-only `agent`, `session`, `skill`, `plugin`, and `workflow` commands, in addition to `dsh status --profile <name>`.

`dsh doctor [--profile <name>] [--format json|--json]` stays on the same static plane as status: it checks runtime prerequisites, optional package-manager availability, artifact presence, and profile composition without creating files or mounting services. The inventory commands use durable JSONL or static composition and dispose temporary contexts; they do not boot providers, execute skills or workflows, install plugins, mutate sessions, or report live Fiber state. Session `export` and `replay` are presentation reads, not execution. Each future live or mutating command still needs an explicit ownership boundary between boot-time composition, live services, durable state, and output channels.
