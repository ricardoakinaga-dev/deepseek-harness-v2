# @deepseek-ai/dsh-quality-local

English | [中文](README.zh.md)

Session-backed provider for [`@deepseek-ai/dsh-quality`](../quality/README.md). `LocalQualityRuntime` appends every accepted quality mutation to the session event log and rebuilds runs from that log, so a process-local cache never becomes the source of truth.

## Provider behavior

Load `dsh-quality`'s Service Definition through `LocalQualityRuntime`; it registers `ctx.quality`. `createRun()` requires a complete capability snapshot whose workspace revision matches the run. Claims, observations, criteria, evidence, conflicts, critics, rounds, artifact reviews, operational events, arbitration, stop reasons, and attestations each have explicit event types. `artifactRoot` configures the root used by the provider's default `FileArtifactVerifier` for relative artifact paths.

The provider validates each append, rejects duplicate identities, marks evidence from older revisions stale, requires supplied claim and observation references to resolve in the same run, and invalidates arbitration and attestation after a quality mutation. It accepts an idempotent repeat only when the complete record is unchanged.

Snapshots fold the session events, derive criterion status from current evidence rather than the criterion's stored status, detect conflicts, and recompute persisted arbitration. A tampered arbitration or attestation therefore fails on read. Attestation issuance persists the source-hash-bound result before appending its matching formal stop reason; blocked or failed runs cannot receive one.

`nextAction()` exposes the same deterministic planner signal used by goal-round consumers. It selects a current blocker, criterion gap, artifact gap, convergence change, or missing critic sign-off; it never upgrades that signal into evidence or a verdict.

`projectQualityEvents()` is the read-only projection used by operational clients. It folds the same event log and applies the configured artifact verifier before a consumer receives a snapshot; `projectQualitySnapshot()` then exposes explicit `incomplete`, `inconclusive`, or `complete` status without presenting an unverified attestation as success.

When the measured round history exceeds a configured cumulative convergence budget, `recordRound()` persists the triggering metrics and closes the run with `RESOURCE_LIMIT`. Other convergence diagnoses remain available to the planner and require an explicit caller-selected stop reason.

Operational events remain durable recovery state but are excluded from the quality-fact hash, so a diagnostic checkpoint does not invalidate a valid attestation. The stop reason is excluded from that hash and is checked independently during attestation verification.

## Model Experience

None, as the local provider persists quality diagnostics and delegates any model-visible behavior to the quality consumers.

#### KV Cache effect

No direct effect; consumers own any model-context changes derived from the provider.

## Known Limitations and Deferred Work

- **Process-local cache** — the cache is only an optimization over the session event log; a durable session persistence provider must be available to survive a process restart.
- **Single-session provider API** — cross-session dashboards and distributed writers require a separate service that preserves event ordering and arbitration replay.
- **Artifact retention is external** — this provider records hash-bound references and verifies readable local files at arbitration time, but it does not copy or garbage-collect artifact bytes. Remote artifact stores require a different `ArtifactVerifier` provider.
