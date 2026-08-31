# 质量运行时

[English](quality.md) | 中文

质量运行时记录 autonomous improvement loop 在离开模型上下文后所需的 evidence 与决策。它是一项 host-side 能力：`dsh-quality` 定义词汇和确定性规则，`dsh-quality-local` 从会话事件回放它们，消费方则从真实工具、测试、artifact 审阅和独立 critic 提供 observation。

## 运行输入

每次运行都从绑定到一个 workspace 修订号的完整 `CapabilitySnapshot` 和包含 required 或 advisory criterion 的 `QualityContract` 开始。能力预检必须显式报告每项 required 能力；缺少状态无效，不可用的 probe 会保持不可用，直到调用方使缓存失效或重新采集。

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

## Claim、observation 与 evidence

Claim 是断言，observation 是结构化事实，evidence 是用于派生 criterion 状态的绑定修订号记录。单独的 claim 不能通过 criterion。Evidence 可以携带 `ExecutionId`、claim 和 observation 引用、artifact 引用、结果、新鲜度、置信度，以及生成它的命令或退出码。冲突会明确标出矛盾、过期、范围不匹配或 artifact 不匹配的记录，而不是让仲裁器猜测。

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

## Artifact 指导与收敛

`ArtifactDirector` 使用 profile 特定权重评估 correctness、reliability、performance、maintainability、security、usability、accessibility、product coherence、visual quality、polish 和 completeness。提供时，它还会记录 first impression 与 holistic delight 维度，并把影响最大的缺失维度返回给 planner。Round metrics 记录 blocker、regression、分数变化、evidence 覆盖率、工具调用、token 用量、wall-clock 时间和子系统变更；收敛分析可以发出 regression、plateau、oscillation、local optimum 或 runaway 信号。

Artifact 字节保留在其所属的 storage provider 中。`ArtifactReference` 将外部路径绑定到 hash，并可带有尺寸、时长、元数据和摘要。当前 compactor 无法携带图片内容时，多模态 fallback 会选择文本压缩、artifact 外置、有界 checkpoint/restart 或 blocked 状态。

## 仲裁与恢复

`FinalArbiter` 是唯一的权威 verdict 生产方。Required failure 产生 `FAIL`；缺少 required proof、阻塞冲突或请求的 blocker 产生 `BLOCKED`；advisory 缺口或未通过的 critic finding 产生 `CONDITIONAL_PASS`；只有完整的 artifact 审阅、evidence 集合和独立 sign-off 才能产生 `PASS`。Provider 将仲裁输入、结果、运行事件、停止原因和 attestation 持久化到会话日志。

`verifyCompletionAttestation()` 从回放状态重新计算仲裁，并检查 workspace 与 artifact 修订号、criterion 集合、source hash、evidence 与 finding 引用、决策字段、arbiter 版本和正式停止原因。任何质量变更都会使派生决策和 attestation 失效；运行时诊断仍然持久化，但不会改变 quality-fact hash。因此，恢复的会话会拒绝被篡改或过期的完成状态。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [Session](session.zh.md)

Source: [`packages/runtime-diagnostics/quality/src/index.ts`](../../packages/runtime-diagnostics/quality/src/index.ts)
<!-- END GENERATED cordis-surface -->

## Model Experience

Service Definition 和 local provider 本身没有 Model Experience。质量消费方可以选择将摘要暴露给模型，但该投影必须单独记录并由消费方负责。

## Known Limitations and Deferred Work

- **Evidence 生产方在外部** — 运行时验证提供的 observation 和执行事实，但不会自行运行命令、浏览器、模型或 artifact 检查器。
- **Artifact 保留在外部** — 引用绑定 hash，但 artifact 字节和垃圾回收属于所属 storage provider。
- **仲裁器规则是版本化代码** — 修改确定性规则集需要新的 arbiter 版本和新的 attestation。
