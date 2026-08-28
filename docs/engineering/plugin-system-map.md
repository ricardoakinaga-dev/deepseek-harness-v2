# Plugin-system map

English | [中文](plugin-system-map.zh.md)

Every contribution is registered as a Cordis effect or event listener. A capability seam is complete only when its Service Definition names the typed service, a Provider registers an implementation, and a Consumer exercises it through the service. Registries return disposers, and reload or teardown must remove every owned registration.

The important relationships are:

- `dsh-llm` defines model requests and providers implement DeepSeek transports; the agent loop consumes the service.
- `dsh-shell`, `dsh-fs`, `dsh-web`, `dsh-subagent`, and `dsh-workflow` define capability APIs and expose tools through Consumers.
- `dsh-session` owns durable records and query/projection services; snapshots, replay, telemetry, and SDKs consume those records.
- `dsh-preset` composes profiles; `dsh-boot` and application bins turn a profile into a runnable loader tree.

Runtime invariants assert owned relationships in authoritative event streams or mutable data. Plugin metadata, service presence, and effect existence are not substitutes for behavior. New model-visible inputs must have session events so replay can reconstruct them.
