/** Host-safe quality, evidence, artifact, and operational-state vocabulary. */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { ExecutionId } from '@deepseek-ai/dsh-execution-result'
import type { JsonValue } from '@deepseek-ai/dsh-session/types'

/** Opaque quality-run identity. */
export type QualityRunId = Branded<'QualityRunId'>
/**
 * Brand a raw quality-run identity.
 * @param value - non-blank quality-run identity.
 * @returns the branded quality-run identity.
 */
export function QualityRunId(value: string): QualityRunId { return brandQualityId(value, 'QualityRunId') as QualityRunId }

/** Opaque evidence identity. */
export type EvidenceId = Branded<'EvidenceId'>
/**
 * Brand a raw evidence identity.
 * @param value - non-blank evidence identity.
 * @returns the branded evidence identity.
 */
export function EvidenceId(value: string): EvidenceId { return brandQualityId(value, 'EvidenceId') as EvidenceId }

/** Opaque artifact identity. */
export type ArtifactId = Branded<'ArtifactId'>
/**
 * Brand a raw artifact identity.
 * @param value - non-blank artifact identity.
 * @returns the branded artifact identity.
 */
export function ArtifactId(value: string): ArtifactId { return brandQualityId(value, 'ArtifactId') as ArtifactId }

/** Opaque evidence-conflict identity. */
export type ConflictId = Branded<'ConflictId'>
/**
 * Brand a raw evidence-conflict identity.
 * @param value - non-blank conflict identity.
 * @returns the branded conflict identity.
 */
export function ConflictId(value: string): ConflictId { return brandQualityId(value, 'ConflictId') as ConflictId }

/** Opaque completion-attestation identity. */
export type AttestationId = Branded<'AttestationId'>
/**
 * Brand a raw completion-attestation identity.
 * @param value - non-blank attestation identity.
 * @returns the branded attestation identity.
 */
export function AttestationId(value: string): AttestationId { return brandQualityId(value, 'AttestationId') as AttestationId }

/** Opaque claim identity; claims are assertions and never verdicts. */
export type ClaimId = Branded<'ClaimId'>
/**
 * Brand a raw claim identity.
 * @param value - non-blank claim identity.
 * @returns the branded claim identity.
 */
export function ClaimId(value: string): ClaimId { return brandQualityId(value, 'ClaimId') as ClaimId }

/** Opaque observation identity; observations record facts before evidence is derived. */
export type ObservationId = Branded<'ObservationId'>
/**
 * Brand a raw observation identity.
 * @param value - non-blank observation identity.
 * @returns the branded observation identity.
 */
export function ObservationId(value: string): ObservationId { return brandQualityId(value, 'ObservationId') as ObservationId }

/** Goal identity carried by an optional quality consumer without importing the goal domain. */
export type QualityGoalId = Branded<'GoalId'>

/** Reject blank ids before they cross the quality provider's durable boundary. */
function brandQualityId(value: string, kind: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${kind} must be a non-empty string`)
  return value
}

/** Capability names the planner can verify before choosing work. */
export type CapabilityName =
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

/** One capability's availability at a specific observation time. */
export interface CapabilityStatus {
  readonly available: boolean
  readonly reason: string
  readonly verifiedAt: number
}

/** Result returned by one capability probe; no stdout parsing is implied. */
export interface CapabilityProbeResult {
  readonly available: boolean
  readonly reason: string
}

/** A named environment check used by the preflight cache. */
export interface CapabilityProbe {
  readonly check: () => CapabilityProbeResult | Promise<CapabilityProbeResult>
}

/** Complete capability map; required keys prevent an unreported capability from looking available. */
export type CapabilityAvailabilityMap = Readonly<Record<CapabilityName, CapabilityStatus>>

/** Timestamped capabilities bound to a workspace revision. */
export interface CapabilitySnapshot {
  readonly snapshotId: string
  readonly workspaceRevision: string
  readonly capturedAt: number
  readonly capabilities: CapabilityAvailabilityMap
}

/** Quality dimensions scored by the artifact director. */
export type QualityDimension =
  | 'correctness'
  | 'reliability'
  | 'performance'
  | 'maintainability'
  | 'security'
  | 'usability'
  | 'accessibility'
  | 'product_coherence'
  | 'visual'
  | 'polish'
  | 'completeness'

/** Artifact categories used to select score weights. */
export type ArtifactProfile =
  | 'software_library'
  | 'backend_service'
  | 'web_application'
  | 'desktop_application'
  | 'game'
  | 'design_artifact'
  | 'documentation'
  | 'cli'
  | 'agent_system'

/** Criterion categories accepted by the quality contract. */
export type QualityCategory =
  | 'functional'
  | 'reliability'
  | 'performance'
  | 'security'
  | 'visual'
  | 'ux'
  | 'gameplay'
  | 'content'
  | 'accessibility'
  | 'maintainability'
  | 'integration'
  | 'artifact_quality'

/** Criterion lifecycle derived from evidence, never from a caller's claim. */
export type QualityCriterionStatus = 'unverified' | 'partial' | 'pass' | 'fail' | 'stale' | 'blocked'

/** Severity of a criterion or critic finding. */
export type QualitySeverity = 'info' | 'low' | 'medium' | 'high' | 'critical'

/** Verification methods a criterion may require. */
export type VerificationMethod =
  | 'unit'
  | 'integration'
  | 'e2e'
  | 'runtime_trace'
  | 'browser_probe'
  | 'screenshot'
  | 'visual_review'
  | 'performance'
  | 'security'
  | 'critic'
  | 'manual'
  | 'artifact'

/** One required or advisory quality obligation. */
export interface QualityCriterion {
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

/** Confidence attached to evidence and derived judgments. */
export type EvidenceConfidence = 'low' | 'medium' | 'high'

/** Evidence verdict before arbitration. */
export type EvidenceResult = 'pass' | 'fail' | 'partial' | 'unknown'

/** Lifecycle of an assertion, independent from evidence and the final verdict. */
export type ClaimStatus = 'open' | 'verified' | 'rejected' | 'superseded'

/** An agent or tool assertion that must be verified before it affects quality. */
export interface Claim {
  readonly id: ClaimId
  readonly criterionIds: readonly string[]
  readonly producer: string
  readonly statement: string
  readonly workspaceRevision: string
  readonly createdAt: number
  readonly status: ClaimStatus
}

/** A structured observation of a tool, runtime, artifact, or reviewer. */
export interface Observation {
  readonly id: ObservationId
  readonly source: string
  readonly producer: string
  readonly subject: string
  readonly workspaceRevision: string
  readonly observedAt: number
  readonly facts: JsonValue
}

/** A hash-bound reference to an externalized heavy artifact. */
export interface ArtifactReference {
  readonly artifactId: ArtifactId
  readonly kind: 'image' | 'video' | 'trace' | 'report' | 'log'
  readonly path: string
  readonly hash: string
  readonly bytes?: number
  readonly width?: number
  readonly height?: number
  readonly durationMs?: number
  readonly metadata?: JsonValue
  readonly summaries: {
    readonly lowDetail?: string
    readonly semantic?: string
    readonly critic?: string
  }
}

/** Result returned by a trusted artifact verifier after reading the referenced bytes. */
export interface ArtifactVerification {
  readonly artifactId: ArtifactId
  readonly path: string
  readonly algorithm: 'sha256'
  /** Digest declared by the artifact reference. */
  readonly declaredHash: string
  /** Digest computed from the bytes read by the verifier. */
  readonly computedHash: string
  readonly bytes: number
  readonly matches: boolean
}

/** Host-owned byte verifier used by the final arbiter; metadata alone is not proof. */
export interface ArtifactVerifier {
  /**
   * Read and hash one reference, or return `null` when its bytes cannot be
   * inspected. The implementation is trusted runtime code, not model input.
   * @param artifact - artifact reference whose bytes must be checked.
   * @returns computed verification facts, or null when the source is unavailable.
   */
  verify(artifact: ArtifactReference): ArtifactVerification | null
}

/** Structured evidence record; it remains auditable after the model context is compacted. */
export interface EvidenceRecord {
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

/** Why evidence cannot jointly support an authoritative criterion verdict. */
export type EvidenceConflictType =
  | 'contradictory_verdict'
  | 'missing_provenance'
  | 'stale_evidence'
  | 'scope_mismatch'
  | 'artifact_revision_mismatch'

/** Explicit conflict record; blocking conflicts prevent a final `PASS`. */
export interface EvidenceConflict {
  readonly id: ConflictId
  readonly criterionId: string
  readonly evidenceIds: readonly EvidenceId[]
  readonly type: EvidenceConflictType
  readonly status: 'open' | 'resolved'
  readonly blocking: boolean
  readonly description: string
  readonly resolvedBy?: string
}

/** Review roles recognized by the final arbiter. */
export type CriticRole = 'architecture' | 'evidence-integrity' | 'long-horizon' | 'product-quality' | 'integration'

/** One reviewer sign-off consumed by the final arbiter. */
export interface CriticReview {
  readonly id: string
  readonly role: CriticRole
  readonly producer: string
  /** Workspace revision whose evidence was reviewed. */
  readonly workspaceRevision: string
  readonly independent: boolean
  readonly result: 'pass' | 'finding' | 'blocked'
  readonly findings: readonly CriticFinding[]
  readonly evidenceIds: readonly EvidenceId[]
}

/** A critic's structured finding. */
export interface CriticFinding {
  readonly id: string
  readonly criterionId?: string
  readonly severity: QualitySeverity
  readonly blocking: boolean
  readonly description: string
  readonly resolved: boolean
}

/** Quality contract for one goal/run. */
export interface QualityContract {
  readonly profile: ArtifactProfile
  readonly criteria: readonly QualityCriterion[]
  readonly minimumScore?: number
  /** Minimum combined first-impression and delight score for perceptual profiles. */
  readonly minimumPerceptualScore?: number
  readonly qualityTier?: QualityTier
  /** Whether final arbitration must be backed by a host-owned byte verifier. */
  readonly artifactVerification?: 'required' | 'advisory'
  /** Optional non-empty set of critic roles that must each provide an independent pass. */
  readonly requiredCriticRoles?: readonly CriticRole[]
  /** Optional measured-round limits used to detect cumulative runaway work. */
  readonly convergence?: ConvergencePolicy
}

/** Caller-owned limits for convergence and cumulative loop usage. */
export interface ConvergencePolicy {
  /** Score movement at or below this value counts as a plateau. */
  readonly plateauDelta?: number
  /** Fraction of changes after which one subsystem is considered dominant. */
  readonly dominantSubsystemRatio?: number
  /** Maximum tool calls allowed in one measured round. */
  readonly runawayToolCalls?: number
  /** Optional maximum tool calls across all measured rounds. */
  readonly maxTotalToolCalls?: number
  /** Optional maximum token usage across all measured rounds. */
  readonly maxTotalTokenUsage?: number
  /** Optional maximum wall-clock time across all measured rounds. */
  readonly maxTotalWallClockMs?: number
}

/** Quality tier automatically selected by requested product language and score bar. */
export type QualityTier = 'prototype' | 'functional' | 'production' | 'premium' | 'state_of_the_art' | 'triple_A'

/** Current artifact review and multidimensional score. */
export interface ArtifactReview {
  readonly artifact: ArtifactReference
  readonly reviewer: string
  /** Workspace revision from which the artifact was produced. */
  readonly workspaceRevision: string
  readonly reviewedAt: number
  readonly score: ArtifactQualityScore
  readonly firstImpression?: FirstImpressionScore
  readonly delight?: ArtifactDelightScore
}

/** Input accepted by the deterministic artifact/product director. */
export interface ArtifactDirectorInput {
  readonly profile: ArtifactProfile
  readonly artifact: ArtifactReference
  readonly reviewer: string
  /** Workspace revision from which the artifact was produced. */
  readonly workspaceRevision: string
  readonly reviewedAt: number
  readonly dimensions: Partial<Record<QualityDimension, number>>
  readonly confidence?: EvidenceConfidence
  readonly firstImpression?: Omit<FirstImpressionScore, 'score'>
  readonly delight?: Omit<ArtifactDelightScore, 'score'>
}

/** Score for the complete artifact quality kernel. */
export interface ArtifactQualityScore {
  readonly profile: ArtifactProfile
  readonly dimensions: Readonly<Record<QualityDimension, number | null>>
  readonly missingDimensions: readonly QualityDimension[]
  readonly complete: boolean
  readonly overall: number
  readonly confidence: EvidenceConfidence
}

/** First-impression assessment for perceptual quality. */
export interface FirstImpressionScore {
  readonly clarity: number
  readonly coherence: number
  readonly hierarchy: number
  readonly trust: number
  readonly score: number
}

/** Holistic delight assessment after the first impression. */
export interface ArtifactDelightScore {
  readonly craft: number
  readonly responsiveness: number
  readonly memorability: number
  readonly completeness: number
  readonly score: number
}

/** One measurable autonomous round. */
export interface RoundMetrics {
  readonly round: number
  readonly openBlockers: number
  readonly openMajors: number
  readonly newFindings: number
  readonly regressions: number
  readonly qualityScore: number
  readonly perceptualScore: number
  readonly evidenceCoverage: number
  readonly toolCalls: number
  readonly tokenUsage: number
  readonly wallClockMs: number
  readonly scoreDelta: number
  readonly changesBySubsystem: Readonly<Record<string, number>>
}

/** Measured state of the improvement loop. */
export type ConvergenceState = 'converging' | 'regression' | 'plateau' | 'oscillating' | 'local-optimum' | 'runaway' | 'insufficient-data'

/** Convergence diagnosis and planner signal. */
export interface ConvergenceAnalysis {
  readonly state: ConvergenceState
  readonly reason: string
  readonly nextAction: 'continue' | 'change-subsystem' | 'rollback' | 'reduce-scope' | 'checkpoint' | 'stop'
  readonly localOptimumDetected: boolean
}

/** Final verdict hierarchy. */
export type QualityVerdict = 'PASS' | 'CONDITIONAL_PASS' | 'FAIL' | 'BLOCKED' | 'INCONCLUSIVE'

/** Derived result for one criterion. */
export interface CriterionVerdict {
  readonly criterionId: string
  readonly status: QualityCriterionStatus
  readonly evidenceIds: readonly EvidenceId[]
  readonly reason: string
}

/** Inputs accepted by the arbiter; all sources remain separate from the verdict. */
export interface ArbitrationInput {
  readonly goal: string
  readonly contract: QualityContract
  /** Claims cited by evidence; required when any evidence carries claimIds. */
  readonly claims?: readonly Claim[]
  /** Observations cited by evidence; required when any evidence carries observationIds. */
  readonly observations?: readonly Observation[]
  readonly evidence: readonly EvidenceRecord[]
  readonly conflicts: readonly EvidenceConflict[]
  readonly critics: readonly CriticReview[]
  readonly workspaceRevision: string
  /** Complete artifact review; its score is validated and recomputed at arbitration. */
  readonly artifactReview: ArtifactReview | null
  readonly blockers: readonly string[]
  readonly convergence: ConvergenceAnalysis | null
  readonly currentRound: number
}

/** Arbiter result before its durable attestation is appended. */
export interface ArbitrationResult {
  readonly verdict: QualityVerdict
  readonly criterionResults: readonly CriterionVerdict[]
  readonly qualityScore: number
  readonly evidenceCoverage: number
  readonly evidenceIds: readonly EvidenceId[]
  readonly conflictIds: readonly ConflictId[]
  readonly findingIds: readonly string[]
  readonly unresolvedRisks: readonly string[]
  readonly blockers: readonly string[]
  /** Caller-supplied blockers, kept separate so replay does not feed derived blockers back as input. */
  readonly requestedBlockers: readonly string[]
  readonly criticSignoffs: readonly string[]
  readonly arbiterDecision: string
}

/** Reproducible completion record for one goal revision. */
export interface CompletionAttestation {
  readonly attestationId: AttestationId
  readonly goal: string
  readonly qualityRunId: QualityRunId
  readonly workspaceRevision: string
  readonly artifactRevision: string | null
  readonly criterionSetRevision: string
  readonly sourceStateHash: string
  readonly arbiterVersion: string
  readonly verdict: QualityVerdict
  readonly qualityScore: number
  readonly criterionResults: readonly CriterionVerdict[]
  readonly evidenceIds: readonly EvidenceId[]
  readonly conflictIds: readonly ConflictId[]
  readonly findingIds: readonly string[]
  readonly unresolvedRisks: readonly string[]
  readonly blockers: readonly string[]
  readonly criticSignoffs: readonly string[]
  readonly arbiterDecision: string
  readonly stopReason: QualityStopReason
  readonly completedAt: number
}

/** Formal reason a quality loop stopped; absence means the run is still active. */
export type QualityStopReason =
  | 'COMPLETED'
  | 'QUALITY_BAR_REACHED'
  | 'RESOURCE_LIMIT'
  | 'BLOCKED_BY_ENVIRONMENT'
  | 'PLATEAU'
  | 'MAX_ROUNDS'
  | 'USER_CANCELLED'
  | 'INFRA_FAILURE'
  | 'UNRECOVERABLE_FAILURE'

/** Durable operational event emitted by the quality loop. */
export interface OperationalEvent {
  readonly id: string
  readonly type: 'INIT' | 'RECOVERY' | 'START' | 'CHECKPOINT' | 'DECISION' | 'TEST' | 'FAILURE' | 'COMPLETE' | 'BLOCK' | 'REVIEW' | 'CORRECTION'
  readonly at: number
  readonly revision: string
  readonly message: string
  readonly data?: JsonValue
}

/** Context pressure bands. */
export type ContextPressure = 'normal' | 'elevated' | 'critical'

/** Budget split for model input and operational state. */
export interface ContextBudget {
  readonly maxInputTokens: number
  readonly operationalTokens: number
  readonly conversationTokens: number
  readonly evidenceTokens: number
  readonly toolResultTokens: number
}

/** Allocated budget view with pressure and remaining capacity. */
export interface ContextBudgetSnapshot extends ContextBudget {
  readonly usedTokens: number
  readonly remainingTokens: number
  readonly pressure: ContextPressure
}

/** Heavy-result projection that preserves an external artifact and structured index. */
export interface ToolResultSummary {
  readonly original: ArtifactReference | null
  readonly structuredIndex: JsonValue | null
  readonly summary: string
  readonly omitted: boolean
}

/** Safe action selected when a compactor cannot carry a multimodal payload. */
export type MultimodalFallbackAction = 'compact-text' | 'externalize-artifact' | 'checkpoint-and-restart' | 'blocked'

/** Inputs for the bounded multimodal fallback selector. */
export interface MultimodalFallbackInput {
  readonly supportsMultimodal: boolean
  readonly hasHeavyArtifacts: boolean
  readonly canExternalize: boolean
  readonly canCheckpoint: boolean
  readonly restartCount: number
  readonly maxRestarts: number
}

/** Result of a fallback decision, including the reason shown in diagnostics. */
export interface MultimodalFallbackDecision {
  readonly action: MultimodalFallbackAction
  readonly reason: string
}

/** Request that starts one session-scoped quality run. */
export interface QualityRunRequest {
  readonly goal: string
  /** Optional exact goal identity used by a goal-completion quality guard. */
  readonly goalId?: QualityGoalId
  /** Required with goalId; binds the run to one immutable goal revision. */
  readonly goalRevision?: number
  readonly workspaceRevision: string
  readonly contract: QualityContract
  /** Complete preflight result captured before work begins. */
  readonly capabilities: CapabilitySnapshot
}

/** Current state reconstructed from the quality events in one session. */
export interface QualityRunSnapshot {
  readonly runId: QualityRunId
  readonly goal: string
  /** Optional exact goal identity associated with this quality run. */
  readonly goalId?: QualityGoalId
  /** Goal revision associated with goalId, when this run is goal-linked. */
  readonly goalRevision?: number
  readonly workspaceRevision: string
  /** Monotonic count of workspace/capability revisions in this run. */
  readonly revisionEpoch: number
  readonly contract: QualityContract
  readonly capabilities: CapabilitySnapshot
  readonly claims: readonly Claim[]
  readonly staleClaimIds: readonly ClaimId[]
  readonly observations: readonly Observation[]
  readonly staleObservationIds: readonly ObservationId[]
  readonly criteria: readonly QualityCriterion[]
  readonly evidence: readonly EvidenceRecord[]
  readonly conflicts: readonly EvidenceConflict[]
  readonly critics: readonly CriticReview[]
  readonly rounds: readonly RoundMetrics[]
  readonly artifactReview: ArtifactReview | null
  readonly arbitration: ArbitrationResult | null
  readonly operational: readonly OperationalEvent[]
  readonly convergence: ConvergenceAnalysis | null
  readonly stopReason: QualityStopReason | null
  readonly stateHash: string
  readonly attestation: CompletionAttestation | null
}

/** Status exposed by a read-only quality projection. */
export type QualityProjectionStatus = 'not-run' | 'incomplete' | 'inconclusive' | 'complete'

/** Compact quality result safe for SDK, CLI, and UI consumers. */
export interface QualityRunProjection {
  readonly status: QualityProjectionStatus
  readonly runId: QualityRunId
  readonly verdict: QualityVerdict | null
  readonly qualityScore: number | null
  readonly evidenceCoverage: number | null
  readonly blockers: readonly string[]
  readonly staleEvidenceCount: number
  readonly openConflictCount: number
  readonly stopReason: QualityStopReason | null
  readonly nextAction: string
  readonly attestation: CompletionAttestation | null
}

/** Session payload that opens a quality run. */
export interface QualityRunStartEventData {
  readonly runId: QualityRunId
  readonly goal: string
  /** Optional exact goal identity associated with this quality run. */
  readonly goalId?: QualityGoalId
  /** Goal revision associated with goalId, when this run is goal-linked. */
  readonly goalRevision?: number
  readonly workspaceRevision: string
  readonly contract: QualityContract
  readonly capabilities: CapabilitySnapshot
}

/** Session payload for one unverified claim. */
export interface QualityClaimEventData {
  readonly runId: QualityRunId
  readonly claim: Claim
}

/** Session payload for one structured observation. */
export interface QualityObservationEventData {
  readonly runId: QualityRunId
  readonly observation: Observation
}

/** Session payload that declares or updates one quality criterion. */
export interface QualityCriterionEventData {
  readonly runId: QualityRunId
  readonly criterion: QualityCriterion
  /** Required when an existing frozen criterion is changed or a new one is added. */
  readonly justification?: string
}

/** Session payload that records one evidence item. */
export interface QualityEvidenceEventData {
  readonly runId: QualityRunId
  readonly evidence: EvidenceRecord
}

/** Session payload that records one conflict. */
export interface QualityConflictEventData {
  readonly runId: QualityRunId
  readonly conflict: EvidenceConflict
}

/** Session payload that records one critic review. */
export interface QualityCriticEventData {
  readonly runId: QualityRunId
  readonly critic: CriticReview
}

/** Session payload for one measured improvement round. */
export interface QualityRoundEventData {
  readonly runId: QualityRunId
  readonly metrics: RoundMetrics
}

/** Session payload for the final artifact review. */
export interface QualityArtifactReviewEventData {
  readonly runId: QualityRunId
  readonly review: ArtifactReview
}

/** Session payload for the authoritative arbitration decision. */
export interface QualityArbitrationEventData {
  readonly runId: QualityRunId
  readonly result: ArbitrationResult
}

/** Session payload for a workspace revision change. */
export interface QualityRevisionEventData {
  readonly runId: QualityRunId
  readonly workspaceRevision: string
  /** Fresh capability preflight captured for the new workspace revision. */
  readonly capabilities: CapabilitySnapshot
}

/** Session payload for the authoritative completion attestation. */
export interface QualityAttestationEventData {
  readonly runId: QualityRunId
  readonly attestation: CompletionAttestation
}

/** Session payload for operational state and recovery diagnostics. */
export interface QualityOperationalEventData {
  readonly runId: QualityRunId
  readonly event: OperationalEvent
}

/** Session payload for a formal quality-loop stop reason. */
export interface QualityStopEventData {
  readonly runId: QualityRunId
  readonly reason: QualityStopReason
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Opens a session-scoped quality run. */
    'quality/run-start': QualityRunStartEventData
    /** Records an assertion that still requires verification. */
    'quality/claim': QualityClaimEventData
    /** Records structured facts observed before evidence or verdict derivation. */
    'quality/observation': QualityObservationEventData
    /** Declares or updates a quality criterion. */
    'quality/criterion': QualityCriterionEventData
    /** Records structured, revision-bound evidence. */
    'quality/evidence': QualityEvidenceEventData
    /** Records an explicit evidence conflict. */
    'quality/conflict': QualityConflictEventData
    /** Records an independent or separated critic review. */
    'quality/critic': QualityCriticEventData
    /** Records metrics for one improvement round. */
    'quality/round': QualityRoundEventData
    /** Records holistic review of the final artifact. */
    'quality/artifact-review': QualityArtifactReviewEventData
    /** Records the derived verdict before any completion attestation. */
    'quality/arbitration': QualityArbitrationEventData
    /** Changes the current workspace revision and invalidates older evidence. */
    'quality/revision': QualityRevisionEventData
    /** Records the append-only final arbiter attestation. */
    'quality/attestation': QualityAttestationEventData
    /** Records operational events used by recovery and audit projections. */
    'quality/operational': QualityOperationalEventData
    /** Records why a quality loop stopped. */
    'quality/stop': QualityStopEventData
  }
}
