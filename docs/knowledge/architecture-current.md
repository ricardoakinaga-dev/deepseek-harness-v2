# Current architecture

English | [中文](architecture-current.zh.md)

DeepSeek Harness is a Cordis composition in which product behavior is supplied by plugins; package topology and extension rules are described in [architecture](../architecture.md) and the [capability seam glossary](../glossary.md).

Each capability is split into Service Definition, Service Provider, and Consumer roles. Contributions register through Cordis effects and events, cross-boundary identifiers are branded, and model-visible inputs are represented in the durable session event vocabulary.

The agent loop, session lifecycle, prompt assembly, tools, compaction, workflow, subagents, and transports remain separate extension surfaces. The CLI workflow view derives status from durable records and reports an unfinished prefix as `interrupted` when its owning turn or step closes; it does not resume or repair work.

Dynamic package execution currently has a same-process `node:vm` membrane with capability checks, not an operating-system containment boundary. Untrusted executable extensions cannot be admitted as in-process extensions; process isolation remains unavailable in the profile loader until a complete provider and hostile fixture matrix exist. See [plugin extensions](../security/plugin-extensions.md) and the [Phase 3 boundary map](../engineering/production-boundary/02-runtime-and-capability-map.md).
