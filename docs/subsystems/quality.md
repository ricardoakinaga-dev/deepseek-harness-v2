# Quality Runtime

English | [中文](quality.zh.md)

The quality runtime records the evidence and decisions that an autonomous improvement loop needs after work leaves the model context. It is a host-side capability: `dsh-quality` defines the vocabulary and deterministic rules, `dsh-quality-local` replays them from session events, and consumers supply observations from real tools, tests, artifact reviews, and independent critics.

## Run inputs

Every run starts with a complete `CapabilitySnapshot` bound to a workspace revision and a `QualityContract` containing required or advisory criteria. Capability preflight reports every required capability explicitly; an omitted status is invalid and an unavailable probe remains unavailable until the caller invalidates or recaptures it.

```ts type-equiv
/** Capability names the planner can verify before choosing work. */
type CapabilityName =
  | 'webSearch'
  | 'browser'
  | 'chromium'
  | 'imageInspection'
  | 'git'
  | 'packageManager'
  | 'node'
  | 'python'
  | 'modelVision'
  | 'sandbox'
  | 'network'
```

```ts type-equiv
/** One capability's availability at a specific observation time. */
interface CapabilityStatus {
  readonly available: boolean
  readonly reason: string
  readonly verifiedAt: number
}
```

```ts type-equiv
/** Timestamped capabilities bound to a workspace revision. */
interface CapabilitySnapshot {
  readonly snapshotId: string
  readonly workspaceRevision: string
  readonly capturedAt: number
  readonly capabilities: CapabilityAvailabilityMap
}
```

```ts type-equiv
/** One required or advisory quality obligation. */
interface QualityCriterion {
  readonly id: string
  readonly category: QualityCategory
  readonly description: string
  readonly required: boolean
  readonly severity: QualitySeverity
  readonly verificationMethods: readonly VerificationMethod[]
  readonly requiredEvidence: readonly VerificationMethod[]
  readonly status: QualityCriterionStatus
  readonly confidence: EvidenceConfidence
}
```

## Claims, observations, and evidence

Claims are assertions, observations are structured facts, and evidence is the revision-bound record used to derive criterion status. A claim alone cannot pass a criterion. Evidence can carry an `ExecutionId`, claim and observation references, artifact references, result, freshness, confidence, and the command or exit code used to produce it. Conflicts make contradictory, stale, out-of-scope, or artifact-mismatched records explicit instead of letting the arbiter guess.

```ts type-equiv
/** An agent or tool assertion that must be verified before it affects quality. */
interface Claim {
  readonly id: ClaimId
  readonly criterionIds: readonly string[]
  readonly producer: string
  readonly statement: string
  readonly workspaceRevision: string
  readonly createdAt: number
  readonly status: ClaimStatus
}
```

```ts type-equiv
/** A structured observation of a tool, runtime, artifact, or reviewer. */
interface Observation {
  readonly id: ObservationId
  readonly source: string
  readonly producer: string
  readonly subject: string
  readonly workspaceRevision: string
  readonly observedAt: number
  readonly facts: JsonValue
}
```

```ts type-equiv
/** Structured evidence record; it remains auditable after the model context is compacted. */
interface EvidenceRecord {
  readonly id: EvidenceId
  /** Execution identity that produced this evidence, when it came from a runnable check. */
  readonly executionId?: ExecutionId
  /** Complete execution facts when this record is derived from a runnable check. */
  readonly execution?: import('@deepseek-ai/dsh-execution-result').ExecutionResult
  /** Assertions verified by this record; claims alone never raise a criterion. */
  readonly claimIds?: readonly ClaimId[]
  /** Runtime observations used to produce this record. */
  readonly observationIds?: readonly ObservationId[]
  readonly criterionIds: readonly string[]
  readonly evidenceType: VerificationMethod
  readonly producer: string
  readonly workspaceRevision: string
  readonly artifactHash: string | null
  readonly generatedAt: number
  readonly command: string | null
  readonly exitCode: number | null
  readonly result: EvidenceResult
  readonly confidence: EvidenceConfidence
  readonly artifacts: readonly ArtifactReference[]
  readonly metadata?: JsonValue
  readonly freshness: 'fresh' | 'stale'
}
```

## Artifact direction and convergence

`ArtifactDirector` scores correctness, reliability, performance, maintainability, security, usability, accessibility, product coherence, visual quality, polish, and completeness with profile-specific weights. It records first impression and holistic delight dimensions when supplied, and returns the highest-impact missing dimension to the planner. Round metrics record blockers, regressions, score deltas, evidence coverage, tool calls, token usage, wall-clock time, and subsystem changes; convergence analysis can signal a regression, plateau, oscillation, local optimum, or runaway loop.

Artifact bytes stay in their owning storage provider. `ArtifactReference` binds an external path to a hash and optional dimensions, duration, metadata, and summaries. Multimodal fallback chooses text compaction, artifact externalization, a bounded checkpoint/restart, or a blocked state when the current compactor cannot carry image content.

## Arbitration and recovery

`FinalArbiter` is the sole authoritative verdict producer. Required failures yield `FAIL`; missing required proof, blocking conflicts, or requested blockers yield `BLOCKED`; advisory gaps or non-passing critic findings yield `CONDITIONAL_PASS`; only a complete artifact review, evidence set, and independent sign-off yield `PASS`. Providers persist the arbitration input, result, operational events, stop reason, and attestation in the session log.

`verifyCompletionAttestation()` recomputes the arbitration from the folded state and checks the workspace and artifact revisions, criterion set, source hash, evidence and finding references, decision fields, arbiter version, and formal stop reason. Any quality mutation invalidates the derived decision and attestation; operational diagnostics remain durable but do not change the quality-fact hash. This makes a resumed session reject tampered or stale completion state.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxquality--qualityruntime-abstract-seam"></a>

### `ctx.quality` — `QualityRuntime` (abstract seam)

Quality service definition. The local provider persists every mutation as a session event; alternate providers may use a different durable ledger while preserving the same replay and arbitration semantics.

```ts cordis-catalog
/**
 * Start a quality run and return its opaque id.
 * @param session - session that owns the durable quality events.
 * @param request - complete run goal, revision, contract, and capability snapshot.
 * @returns the new quality-run id.
 */
abstract createRun(session: Session, request: QualityRunRequest): QualityRunId

/**
 * List all quality runs replayed from one session.
 * @param session - session whose quality events are folded.
 * @returns the current snapshot for every run in the session.
 */
abstract list(session: Session): readonly QualityRunSnapshot[]

/**
 * Read one quality run by id.
 * @param session - session whose quality events are folded.
 * @param runId - opaque quality-run id.
 * @returns the current folded run snapshot.
 */
abstract get(session: Session, runId: QualityRunId): QualityRunSnapshot

/**
 * Move the run to a new workspace revision, making older evidence stale and
 * replacing the capability preflight with a snapshot for that revision.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param workspaceRevision - new authoritative workspace revision.
 * @param capabilities - complete capability preflight for the new revision.
 */
abstract updateRevision(session: Session, runId: QualityRunId, workspaceRevision: string, capabilities: CapabilitySnapshot): void

/**
 * Append one assertion; claims never count as evidence by themselves.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param claim - assertion requiring independent evidence.
 */
abstract recordClaim(session: Session, runId: QualityRunId, claim: Claim): void

/**
 * Append one structured observation separate from derived evidence.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param observation - structured fact from a runtime or artifact producer.
 */
abstract recordObservation(session: Session, runId: QualityRunId, observation: Observation): void

/**
 * Append or idempotently re-accept one criterion declaration.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param criterion - required or advisory quality obligation.
 * @param justification - required explanation when changing an existing obligation.
 */
abstract recordCriterion(session: Session, runId: QualityRunId, criterion: QualityCriterion, justification?: string): void

/**
 * Append or idempotently re-accept one structured evidence record.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param evidence - revision-bound record produced by a verification source.
 */
abstract recordEvidence(session: Session, runId: QualityRunId, evidence: EvidenceRecord): void

/**
 * Append one explicit evidence conflict.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param conflict - blocking or informational conflict among evidence records.
 */
abstract recordConflict(session: Session, runId: QualityRunId, conflict: EvidenceConflict): void

/**
 * Append one critic review.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param critic - independent or separated review with structured findings.
 */
abstract recordCritic(session: Session, runId: QualityRunId, critic: import('./types.ts').CriticReview): void

/**
 * Append one measured round and update convergence state.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param metrics - measured changes, scores, regressions, and resource use.
 */
abstract recordRound(session: Session, runId: QualityRunId, metrics: RoundMetrics): void

/**
 * Append holistic review and score for the final artifact.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param review - artifact reference and multidimensional review.
 */
abstract reviewArtifact(session: Session, runId: QualityRunId, review: import('./types.ts').ArtifactReview): void

/**
 * Append or return the authoritative arbitration decision.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param blockers - caller-supplied unresolved blockers.
 * @returns the deterministic arbitration result.
 */
abstract arbitrate(session: Session, runId: QualityRunId, blockers?: readonly string[]): ArbitrationResult

/**
 * Return the deterministic planner action for the current folded run.
 * @param session - session whose quality events are folded.
 * @param runId - quality run whose gaps should guide the next round.
 * @returns a compact action derived from current evidence and convergence.
 */
abstract nextAction(session: Session, runId: QualityRunId): string

/**
 * Issue a completion attestation only for a completable arbitration verdict.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @returns the source-hash-bound completion attestation.
 */
abstract issueAttestation(session: Session, runId: QualityRunId): CompletionAttestation

/**
 * Record one immutable formal stop reason for the run.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param reason - formal reason the quality loop stopped.
 */
abstract stop(session: Session, runId: QualityRunId, reason: QualityStopReason): void

/**
 * Append an operational/recovery event.
 * @param session - session that owns the run.
 * @param runId - opaque quality-run id.
 * @param event - durable operational or recovery state.
 */
abstract recordOperational(session: Session, runId: QualityRunId, event: OperationalEvent): void
```

Types: [Session](session.md)

Source: [`packages/runtime-diagnostics/quality/src/index.ts`](../../packages/runtime-diagnostics/quality/src/index.ts)
<!-- END GENERATED cordis-surface -->

## Model Experience

None in the Service Definition or local provider. Quality consumers may choose to expose summaries to a model, but that projection must be separately logged and owned by the consumer.

## Known Limitations and Deferred Work

- **Evidence producers remain external** — the runtime validates supplied observations and execution facts; it does not run commands, browsers, models, or artifact inspectors itself.
- **Artifact retention remains external** — references are hash-bound, but artifact bytes and garbage collection belong to the owning storage provider.
- **Arbiter rules are versioned code** — changing the deterministic rule set requires a new arbiter version and a fresh attestation.
