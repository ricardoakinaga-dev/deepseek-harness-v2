# Architecture map

English | [中文](architecture-map.zh.md)

DeepSeek Harness composes a Cordis loader tree in which every product contribution is a plugin. The product spine lives in `packages/core`: session state and persistence feed system-prompt assembly, tool registration, agent execution, and the agent loop. Capability groups expose a Service Definition, one or more Providers, and Consumers; `packages/api` assembles the remote BFF and Typert gateway, while `packages/sdk` projects the protocol for external callers.

The runtime has three important planes. The source plane resolves workspace imports through TypeScript paths and powers static checks and source tests. The artifact plane consumes built `lib/` output for subprocesses, packaged examples, and release smokes. Configuration leaves (`examples/`) load bundles from `packages/examples` and exercise the assembled tree rather than isolated package mocks.

Durable session events are the shared record of model-visible behavior. SQLite persistence, replay, snapshot fixtures, telemetry, and both SDKs project that event stream. Changes to the loop, session lifecycle, or event map therefore cross package, fixture, and SDK boundaries together. The canonical ordered composition and extension points remain in [architecture.md](../architecture.md).
