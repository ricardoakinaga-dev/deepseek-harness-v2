# @deepseek-ai/dsh-quality

English | [中文](README.zh.md)

The host-side quality service definition. It supplies the vocabulary and deterministic rules for capability preflight, quality contracts, claims, observations, evidence, artifact review, independent criticism, convergence, arbitration, and completion attestation; [`dsh-quality-local`](../quality-local/README.md) is the session-backed provider.

## Service contract

`QualityRuntime` is the `ctx.quality` Service Definition. A run starts with a complete `CapabilitySnapshot` bound to one workspace revision and a `QualityContract` containing required and advisory criteria. Missing capability entries are invalid rather than implicitly available.

`QualityContract.requiredCriticRoles`, when present, is a non-empty list of distinct critic roles persisted in the `quality/run-start` event. The arbiter requires a current independent passing critic for every listed role; each review must cite current evidence and its producer must be separate from the current evidence producers. Omitting the field retains the single generic independent sign-off requirement.

Claims are assertions and observations are structured facts. Neither becomes a verdict by itself. `EvidenceRecord` carries revision-bound provenance, optional complete execution facts, artifact references, result, freshness, and confidence. Any execution identity, command, or exit code requires the matching full `ExecutionResult`; non-process evidence may use claim, observation, or artifact provenance. The provider validates execution identity, exit code, and semantic result against the evidence record. Conflicts identify stale, contradictory, out-of-scope, or artifact-mismatched evidence.

Artifact verification is required by default. `FinalArbiter` accepts a host-owned `ArtifactVerifier` and rechecks the referenced bytes and SHA-256 digest during arbitration; a missing verifier, unreadable file, digest mismatch, or changed byte count blocks completion. A consumer may set `artifactVerification: 'advisory'` only for evidence whose artifact source is intentionally outside the verifier's scope. `FileArtifactVerifier` covers local files and resolves relative paths against its configured root.

`ArtifactDirector` records a multidimensional score and identifies the highest-impact gap. For visual profiles, the arbiter combines the technical score with first-impression and delight scores, and those perceptual reviews are required. `FinalArbiter` is the only authoritative verdict producer: required failures produce `FAIL`, missing required proof or blocking conflicts produce `BLOCKED`, advisory gaps produce `CONDITIONAL_PASS`, and only complete evidence, artifact review, and the configured independent sign-offs produce `PASS`.

`analyzeConvergence()` turns measured rounds into planner signals for convergence, regression, plateau, oscillation, local optimum, and runaway usage. `ContextBudgetController` reserves input capacity by category, while multimodal fallback decisions preserve externalized artifacts or a recovery checkpoint when a compactor cannot carry image content.

`QualityContract.convergence` lets the caller set per-round and cumulative tool, token, and wall-clock limits. The local provider applies those limits to the complete ordered round history, so a loop cannot reset its budget by starting another round; a runaway round is persisted and then closes the run with `RESOURCE_LIMIT`. Plateau, regression, oscillation, and local-optimum diagnoses remain planner signals until a caller selects a terminal stop reason.

The pure `verifyCompletionAttestation()` check recomputes the arbiter from the folded snapshot and compares the source hash, workspace and artifact revisions, criterion set, evidence references, decision fields, arbiter version, and formal stop reason. Providers must persist the inputs and the resulting attestation so a restart cannot trust an in-memory verdict.

`projectQualitySnapshot()` is the read-only consumer projection. It reports `incomplete` for an open run, `inconclusive` for a stopped run whose attestation cannot be verified, and `complete` only when the attestation and completable stop remain valid; its score, evidence coverage, blockers, stale-evidence count, and open-conflict count are derived from the same folded state.

## Extension points

Providers implement `QualityRuntime` and append their own durable or transactional records. Consumers create runs, record observations and evidence from real execution boundaries, submit independent critic reviews, record rounds, review the final artifact, and call the arbiter before presenting completion. `requiredCriticRoles` can require current independent passing reviews for named roles instead of accepting one generic sign-off.

## Model Experience

None, as the host-side service records quality state and delegates any model-visible behavior to its consumers.

#### KV Cache effect

No direct effect; consumers own any model-context changes derived from quality state.

## Known Limitations and Deferred Work

- **The service does not run checks** — command, browser, model, and artifact producers must supply structured observations or execution results.
- **The service does not store artifact bytes** — `ArtifactReference` points to an externalized, hash-bound artifact whose retention belongs to its owning storage provider. The local provider can verify readable files at arbitration time, but remote storage needs its own `ArtifactVerifier`.
- **Arbitration rules are versioned in code** — a changed rule requires a new `ARBITER_VERSION` and a fresh attestation rather than silently reinterpreting an old decision.
