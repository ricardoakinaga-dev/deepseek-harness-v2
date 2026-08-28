# Runtime map

English | [中文](runtime-map.zh.md)

An invocation enters through a bin such as `dsh`, ACP, JSON-RPC, or a packaged example. The bin selects a profile and loads a Cordis composition. Boot plugins establish settings, credentials, identity, interaction, persistence, capability providers, and the agent spine. The loader then exposes services and registers effects and event listeners.

An agent turn resolves explicit request specifications, assembles system prompt and tools, invokes the LLM capability, dispatches tool Consumers, appends session events, and continues until the loop reaches a terminal result, cancellation, or model failure. Session persistence is the durable owner; telemetry and snapshots observe projections of the same event stream.

Shutdown is a separate lifecycle: cancellation propagates to providers and child processes, session writes finish, listeners and resources dispose, streams drain, and the process exits. Startup, execution idle, and teardown have different failure owners and budgets. The current harness work makes those phases explicit instead of treating a single process timeout as sufficient.
