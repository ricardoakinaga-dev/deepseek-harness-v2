# State-of-the-art roadmap

English | [中文](roadmap-state-of-the-art.zh.md)

The production-ready MVP sequence is:

1. Preserve static integrity while repairing stale rescope records and documenting the baseline.
2. Make HTTP egress fail closed for private and special destinations, DNS rebinding, redirects, and diagnostics.
3. Bound startup, execution, idle, teardown, gate, and coverage-child lifetimes with phase-specific diagnostics and deterministic cleanup.
4. Stabilize snapshots, PTY shutdown, warning ownership, and coverage merge behavior without weakening assertions.
5. Add a read-only JSON-capable CLI status/inspect slice, then doctor and durable session/agent inventory.
6. Add structured observability, secret redaction, resource/backpressure measurements, and artifact-plane smoke evidence.
7. Improve release checks, migration/recovery documentation, Vite chunk strategy, cross-platform validation, and the final audit.

Each step requires focused tests, paired documentation where a public contract changes, and an Agent Note for non-trivial decisions. The roadmap does not turn passing static gates into a release claim while behavioral failures remain unresolved.
