/**
 * Host-side quality runtime. Quality state is written as append-only session
 * events by a provider; this module owns the service definition and the pure
 * arbitration, scoring, capability, context, and convergence algorithms.
 *
 * @module @deepseek-ai/dsh-quality
 */

import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { assertExecutionResult } from '@deepseek-ai/dsh-execution-result'
import type { ExecutionResult } from '@deepseek-ai/dsh-execution-result'
import { isJsonValue } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import {
  ConflictId,
  EvidenceId,
  QualityRunId,
} from './types.ts'
import type {
  ArbitrationInput,
  ArbitrationResult,
  ArtifactReview,
  ArtifactDelightScore,
  ArtifactDirectorInput,
  ArtifactProfile,
  ArtifactQualityScore,
  ArtifactReference,
  ArtifactVerification,
  ArtifactVerifier,
  CapabilityName,
  CapabilityProbe,
  CapabilityProbeResult,
  CapabilitySnapshot,
  CapabilityStatus,
  Claim,
  CompletionAttestation,
  ContextBudget,
  ContextBudgetSnapshot,
  ContextPressure,
  ConvergencePolicy,
  ConvergenceAnalysis,
  CriterionVerdict,
  CriticFinding,
  CriticReview,
  EvidenceConflict,
  EvidenceConfidence,
  EvidenceRecord,
  FirstImpressionScore,
  MultimodalFallbackDecision,
  MultimodalFallbackInput,
  OperationalEvent,
  Observation,
  QualityContract,
  QualityCriterion,
  QualityCriterionStatus,
  QualityDimension,
  QualityRunRequest,
  QualityRunSnapshot,
  QualitySeverity,
  QualityStopReason,
  QualityTier,
  RoundMetrics,
  ToolResultSummary,
} from './types.ts'

export * from './types.ts'

/** Version of the deterministic rules used by {@link FinalArbiter}. */
export const ARBITER_VERSION = 'dsh-quality-arbiter/v2'

/** All capabilities that a snapshot must report. */
export const CAPABILITY_NAMES: readonly CapabilityName[] = Object.freeze([
  'webSearch',
  'browser',
  'chromium',
  'imageInspection',
  'git',
  'packageManager',
  'node',
  'python',
  'modelVision',
  'sandbox',
  'network',
])

/** Default artifact score weights used when a profile does not override one. */
export const DEFAULT_ARTIFACT_WEIGHTS: Readonly<Record<QualityDimension, number>> = Object.freeze({
  correctness: 1,
  reliability: 1,
  performance: 1,
  maintainability: 1,
  security: 1,
  usability: 1,
  accessibility: 1,
  product_coherence: 1,
  visual: 1,
  polish: 1,
  completeness: 1,
})

/** Example game profile weights, where feel and presentation materially matter. */
export const GAME_DIMENSION_WEIGHTS: Readonly<Record<QualityDimension, number>> = Object.freeze({
  correctness: 1,
  reliability: 1,
  performance: 1.25,
  maintainability: 0.5,
  security: 0.75,
  usability: 1,
  accessibility: 0.75,
  product_coherence: 1.25,
  visual: 1.5,
  polish: 1.5,
  completeness: 1,
})

const ARTIFACT_PROFILES: ReadonlySet<string> = new Set([
  'software_library', 'backend_service', 'web_application', 'desktop_application',
  'game', 'design_artifact', 'documentation', 'cli', 'agent_system',
])
const QUALITY_TIERS: ReadonlySet<string> = new Set([
  'prototype', 'functional', 'production', 'premium', 'state_of_the_art', 'triple_A',
])
const CRITIC_ROLES: ReadonlySet<string> = new Set([
  'architecture', 'evidence-integrity', 'long-horizon', 'product-quality', 'integration',
])

function assertNever(value: never): never {
  throw new Error(`unexpected quality planner action ${String(value)}`)
}
const VERIFICATION_METHODS: ReadonlySet<string> = new Set([
  'unit', 'integration', 'e2e', 'runtime_trace', 'browser_probe', 'screenshot',
  'visual_review', 'performance', 'security', 'critic', 'manual', 'artifact',
])
const EVIDENCE_RESULTS: ReadonlySet<string> = new Set(['pass', 'fail', 'partial', 'unknown'])
const EVIDENCE_CONFIDENCES: ReadonlySet<string> = new Set(['low', 'medium', 'high'])

/**
 * Verify artifacts stored on the local filesystem with SHA-256. A missing or
 * non-file path returns no proof, so callers cannot turn a path string into a
 * passing artifact by declaration alone.
 */
export class FileArtifactVerifier implements ArtifactVerifier {
  private readonly root: string

  /**
   * Create a verifier for absolute paths and paths relative to one root.
   * @param root - base directory for relative artifact paths.
   */
  constructor(root = process.cwd()) {
    this.root = resolve(root)
  }

  /**
   * Read one artifact and compare its bytes with the declared digest.
   * @param artifact - externalized artifact reference to inspect.
   * @returns computed byte facts, or null when the path cannot be read.
   */
  verify(artifact: ArtifactReference): ArtifactVerification | null {
    const path = isAbsolute(artifact.path) ? artifact.path : resolve(this.root, artifact.path)
    try {
      const stat = statSync(path)
      if (!stat.isFile()) return null
      const computedHash = createHash('sha256').update(readFileSync(path)).digest('hex')
      return {
        artifactId: artifact.artifactId,
        path: artifact.path,
        algorithm: 'sha256',
        declaredHash: artifact.hash,
        computedHash,
        bytes: stat.size,
        matches: hashesMatch(artifact.hash, computedHash),
      }
    } catch (_error: unknown) {
      return null
    }
  }
}

/** Capability snapshot input with one explicit status for every capability. */
export type CapabilityStatusInput = Readonly<Partial<Record<CapabilityName, CapabilityStatus>>>

/**
 * Create a complete capability snapshot and reject omitted or malformed statuses.
 * @param workspaceRevision - workspace revision observed by the probes.
 * @param statuses - one status for each required capability.
 * @param capturedAt - timestamp at which the probe set was captured.
 * @param snapshotId - opaque identity for this preflight capture.
 * @returns the validated immutable capability snapshot.
 */
export function createCapabilitySnapshot(
  workspaceRevision: string,
  statuses: CapabilityStatusInput,
  capturedAt = Date.now(),
  snapshotId = `cap-${capturedAt}`,
): CapabilitySnapshot {
  assertNonBlank(workspaceRevision, 'workspaceRevision')
  assertTimestamp(capturedAt, 'capturedAt')
  assertNonBlank(snapshotId, 'snapshotId')
  if (!isRecord(statuses)) throw new Error('capability snapshot statuses are required')
  if (Object.keys(statuses).some(name => !(CAPABILITY_NAMES as readonly string[]).includes(name))) {
    throw new Error('capability snapshot contains an unknown capability')
  }
  const capabilities = {} as Record<CapabilityName, CapabilityStatus>
  for (const name of CAPABILITY_NAMES) {
    const status = statuses[name]
    if (!isRecord(status)) throw new Error(`capability snapshot omitted ${name}`)
    if (typeof status.available !== 'boolean' || typeof status.reason !== 'string' || status.reason.trim().length === 0) {
      throw new Error(`capability snapshot has invalid status for ${name}`)
    }
    assertTimestamp(status.verifiedAt, `${name}.verifiedAt`)
    capabilities[name] = Object.freeze({
      available: status.available,
      reason: status.reason,
      verifiedAt: status.verifiedAt,
    })
  }
  return deepFreeze({ snapshotId, workspaceRevision, capturedAt, capabilities })
}

/**
 * Validate a complete capability snapshot before it becomes run state.
 * @param snapshot - capability snapshot to validate.
 */
export function validateCapabilitySnapshot(snapshot: CapabilitySnapshot): void {
  if (!isRecord(snapshot)) throw new Error('capability snapshot is required')
  assertNonBlank(snapshot.snapshotId, 'capability snapshot id')
  assertNonBlank(snapshot.workspaceRevision, 'capability snapshot workspace revision')
  assertTimestamp(snapshot.capturedAt, 'capability snapshot capturedAt')
  if (!isRecord(snapshot.capabilities)) throw new Error('capability snapshot capabilities are required')
  if (Object.keys(snapshot.capabilities).some(name => !(CAPABILITY_NAMES as readonly string[]).includes(name))) {
    throw new Error('capability snapshot contains an unknown capability')
  }
  for (const name of CAPABILITY_NAMES) {
    const status = snapshot.capabilities[name]
    if (!isRecord(status)) throw new Error(`capability snapshot omitted ${name}`)
    if (typeof status.available !== 'boolean' || typeof status.reason !== 'string' || status.reason.trim().length === 0) {
      throw new Error(`capability snapshot has invalid status for ${name}`)
    }
    assertTimestamp(status.verifiedAt, `${name}.verifiedAt`)
  }
}

/**
 * Cache capability probes by workspace revision so an unavailable environment
 * is not rediscovered on every planning attempt. Callers invalidate the cache
 * when the environment or its credentials change.
 */
export class CapabilityPreflight {
  private readonly cache = new Map<string, Map<CapabilityName, CapabilityStatus>>()

  /**
   * Capture all required capabilities, reusing checks already made for this revision.
   * @param workspaceRevision - workspace revision being probed.
   * @param probes - optional checks keyed by capability name.
   * @param capturedAt - timestamp attached to newly captured statuses.
   * @param snapshotId - opaque identity for this capture.
   * @returns the complete capability snapshot.
   */
  async capture(
    workspaceRevision: string,
    probes: Readonly<Partial<Record<CapabilityName, CapabilityProbe>>> = {},
    capturedAt = Date.now(),
    snapshotId = `cap-${capturedAt}`,
  ): Promise<CapabilitySnapshot> {
    assertNonBlank(workspaceRevision, 'workspaceRevision')
    assertTimestamp(capturedAt, 'capturedAt')
    const cached = this.cache.get(workspaceRevision) ?? new Map<CapabilityName, CapabilityStatus>()
    for (const name of CAPABILITY_NAMES) {
      if (cached.has(name)) continue
      const probe = probes[name]
      let result: CapabilityProbeResult
      if (probe === undefined) {
        result = { available: false, reason: 'probe not configured' }
      } else {
        try {
          result = await probe.check()
        } catch (error: unknown) {
          result = { available: false, reason: `probe failed: ${errorMessage(error)}` }
        }
      }
      if (!isRecord(result) || typeof result.available !== 'boolean' || typeof result.reason !== 'string' || result.reason.trim().length === 0) {
        result = { available: false, reason: 'probe returned an invalid result' }
      }
      cached.set(name, Object.freeze({
        available: result.available,
        reason: result.reason,
        verifiedAt: capturedAt,
      }))
    }
    this.cache.set(workspaceRevision, cached)
    return createCapabilitySnapshot(
      workspaceRevision,
      Object.fromEntries(cached),
      capturedAt,
      snapshotId,
    )
  }

  /**
   * Forget cached checks after a credential, installation, or environment change.
   * @param workspaceRevision - revision to invalidate, or all revisions when omitted.
   */
  invalidate(workspaceRevision?: string): void {
    if (workspaceRevision === undefined) this.cache.clear()
    else this.cache.delete(workspaceRevision)
  }
}

/**
 * Return whether a capability was verified as available.
 * @param snapshot - capability snapshot to inspect.
 * @param name - required capability name.
 * @returns whether the capability is available.
 */
export function hasCapability(snapshot: CapabilitySnapshot, name: CapabilityName): boolean {
  return snapshot.capabilities[name].available
}

/**
 * Explain why a capability is unavailable, or return an empty string when available.
 * @param snapshot - capability snapshot to inspect.
 * @param name - required capability name.
 * @returns the recorded reason, or an empty string when available.
 */
export function capabilityReason(snapshot: CapabilitySnapshot, name: CapabilityName): string {
  const status = snapshot.capabilities[name]
  return status.available ? '' : status.reason
}

/**
 * Validate a quality contract before it is persisted.
 * @param contract - quality obligations and artifact policy to validate.
 */
export function validateQualityContract(contract: QualityContract): void {
  if (!isRecord(contract)) throw new Error('quality contract is required')
  const profile: unknown = contract.profile
  if (typeof profile !== 'string' || !ARTIFACT_PROFILES.has(profile)) throw new Error(`quality contract has invalid profile ${String(profile)}`)
  if (!isArray(contract.criteria) || contract.criteria.length === 0) throw new Error('quality contract requires at least one criterion')
  const ids = new Set<string>()
  for (const criterion of contract.criteria) {
    validateQualityCriterion(criterion)
    if (ids.has(criterion.id)) throw new Error(`quality contract repeats criterion ${criterion.id}`)
    ids.add(criterion.id)
  }
  if (contract.minimumScore !== undefined) assertScore(contract.minimumScore, 'minimumScore')
  if (contract.minimumPerceptualScore !== undefined) {
    assertScore(contract.minimumPerceptualScore, 'minimumPerceptualScore')
  }
  if (requiresPerceptualReview(contract.profile) && contract.minimumPerceptualScore === undefined) {
    throw new Error(`quality contract profile ${contract.profile} requires minimumPerceptualScore`)
  }
  const qualityTier: unknown = contract.qualityTier
  if (qualityTier !== undefined && (typeof qualityTier !== 'string' || !QUALITY_TIERS.has(qualityTier))) {
    throw new Error(`quality contract has invalid quality tier ${JSON.stringify(qualityTier)}`)
  }
  const requiredCriticRoles: unknown = contract.requiredCriticRoles
  if (requiredCriticRoles !== undefined) {
    if (!Array.isArray(requiredCriticRoles) || requiredCriticRoles.length === 0) {
      throw new Error('quality contract requiredCriticRoles must be a non-empty array')
    }
    const roles = new Set<string>()
    for (const role of requiredCriticRoles) {
      if (typeof role !== 'string' || !CRITIC_ROLES.has(role)) {
        throw new Error(`quality contract has invalid required critic role ${String(role)}`)
      }
      if (roles.has(role)) throw new Error(`quality contract repeats required critic role ${role}`)
      roles.add(role)
    }
  }
  const artifactVerification: unknown = contract.artifactVerification
  if (artifactVerification !== undefined && artifactVerification !== 'required' && artifactVerification !== 'advisory') {
    throw new Error(`quality contract has invalid artifact verification policy ${JSON.stringify(artifactVerification)}`)
  }
  if (contract.convergence !== undefined) validateConvergencePolicy(contract.convergence)
}

function validateConvergencePolicy(policy: ConvergencePolicy): void {
  if (!isRecord(policy)) throw new Error('quality convergence policy is required')
  const typedPolicy = policy as ConvergencePolicy
  const { plateauDelta, dominantSubsystemRatio, runawayToolCalls, maxTotalToolCalls, maxTotalTokenUsage, maxTotalWallClockMs } = typedPolicy
  if (plateauDelta !== undefined && (!Number.isFinite(plateauDelta) || plateauDelta < 0)) {
    throw new Error('quality convergence plateauDelta must be a non-negative finite number')
  }
  if (dominantSubsystemRatio !== undefined
    && (!Number.isFinite(dominantSubsystemRatio) || dominantSubsystemRatio <= 0 || dominantSubsystemRatio > 1)) {
    throw new Error('quality convergence dominantSubsystemRatio must be between 0 and 1')
  }
  if (runawayToolCalls !== undefined && (!Number.isSafeInteger(runawayToolCalls) || runawayToolCalls < 1)) {
    throw new Error('quality convergence runawayToolCalls must be a positive safe integer')
  }
  for (const [name, value] of [
    ['maxTotalToolCalls', maxTotalToolCalls],
    ['maxTotalTokenUsage', maxTotalTokenUsage],
    ['maxTotalWallClockMs', maxTotalWallClockMs],
  ] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`quality convergence ${name} must be a non-negative safe integer`)
    }
  }
}

/**
 * Validate an assertion without treating its status as a quality verdict.
 * @param claim - assertion to validate.
 */
export function validateClaim(claim: Claim): void {
  if (!isRecord(claim)) throw new Error('quality claim is required')
  assertNonBlank(claim.id, 'quality claim id')
  assertStringArray(claim.criterionIds, `quality claim ${String(claim.id)} criterionIds`)
  if (claim.criterionIds.length === 0) throw new Error(`quality claim ${String(claim.id)} must cite a criterion`)
  if (new Set(claim.criterionIds).size !== claim.criterionIds.length) throw new Error(`quality claim ${String(claim.id)} repeats a criterion id`)
  assertNonBlank(claim.producer, `quality claim ${String(claim.id)} producer`)
  assertNonBlank(claim.statement, `quality claim ${String(claim.id)} statement`)
  assertNonBlank(claim.workspaceRevision, `quality claim ${String(claim.id)} workspace revision`)
  assertTimestamp(claim.createdAt, `quality claim ${String(claim.id)} createdAt`)
  if (!['open', 'verified', 'rejected', 'superseded'].includes(claim.status)) {
    throw new Error(`quality claim ${String(claim.id)} has invalid status`)
  }
}

/**
 * Validate an observation as structured facts, separate from derived evidence.
 * @param observation - observation to validate.
 */
export function validateObservation(observation: Observation): void {
  if (!isRecord(observation)) throw new Error('quality observation is required')
  assertNonBlank(observation.id, 'quality observation id')
  assertNonBlank(observation.source, `quality observation ${String(observation.id)} source`)
  assertNonBlank(observation.producer, `quality observation ${String(observation.id)} producer`)
  assertNonBlank(observation.subject, `quality observation ${String(observation.id)} subject`)
  assertNonBlank(observation.workspaceRevision, `quality observation ${String(observation.id)} workspace revision`)
  assertTimestamp(observation.observedAt, `quality observation ${String(observation.id)} observedAt`)
  if (!isJsonValue(observation.facts)) throw new Error(`quality observation ${String(observation.id)} facts must be JSON`)
}

/**
 * Validate one evidence record before it crosses into the durable log.
 * @param record - evidence record to validate.
 */
export function validateEvidenceRecord(record: EvidenceRecord): void {
  if (!isRecord(record)) throw new Error('quality evidence record is required')
  assertNonBlank(record.id, 'quality evidence id')
  const hasExecutionMetadata = record.executionId !== undefined || record.command !== null || record.exitCode !== null
  if (hasExecutionMetadata && record.execution === undefined) {
    throw new Error(`quality evidence ${String(record.id)} requires complete execution facts when execution metadata is present`)
  }
  if (record.executionId !== undefined) assertNonBlank(record.executionId, `quality evidence ${String(record.id)} executionId`)
  if (record.execution !== undefined) {
    try {
      assertExecutionResult(record.execution)
    } catch (error: unknown) {
      throw new Error(`quality evidence ${String(record.id)} has invalid execution facts: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (record.executionId === undefined) throw new Error(`quality evidence ${String(record.id)} execution facts require executionId`)
    if (record.execution.executionId !== record.executionId) {
      throw new Error(`quality evidence ${String(record.id)} executionId does not match execution facts`)
    }
    if (record.exitCode !== record.execution.exitCode) {
      throw new Error(`quality evidence ${String(record.id)} exitCode does not match execution facts`)
    }
    if (record.result !== evidenceResultFromExecution(record.execution)) {
      throw new Error(`quality evidence ${String(record.id)} result does not match execution semantics`)
    }
  }
  if (record.claimIds !== undefined) assertStringArray(record.claimIds, `quality evidence ${String(record.id)} claimIds`)
  if (record.observationIds !== undefined) assertStringArray(record.observationIds, `quality evidence ${String(record.id)} observationIds`)
  if (!isArray(record.criterionIds) || record.criterionIds.length === 0) {
    throw new Error(`quality evidence ${String(record.id)} must cite a criterion`)
  }
  if (record.criterionIds.some(id => typeof id !== 'string' || id.trim().length === 0)) {
    throw new Error(`quality evidence ${String(record.id)} has an invalid criterion id`)
  }
  if (new Set(record.criterionIds).size !== record.criterionIds.length) {
    throw new Error(`quality evidence ${String(record.id)} repeats a criterion id`)
  }
  if (!VERIFICATION_METHODS.has(record.evidenceType)) throw new Error(`quality evidence ${String(record.id)} has an invalid evidence type`)
  assertNonBlank(record.producer, `quality evidence ${String(record.id)} producer`)
  assertNonBlank(record.workspaceRevision, `quality evidence ${String(record.id)} workspace revision`)
  assertTimestamp(record.generatedAt, `quality evidence ${String(record.id)} generatedAt`)
  if (record.artifactHash !== null && (typeof record.artifactHash !== 'string' || record.artifactHash.trim().length === 0)) {
    throw new Error(`quality evidence ${String(record.id)} artifactHash must be null or non-blank`)
  }
  if (record.exitCode !== null && (!Number.isInteger(record.exitCode) || !Number.isSafeInteger(record.exitCode))) {
    throw new Error(`quality evidence ${String(record.id)} exitCode must be an integer or null`)
  }
  if (!EVIDENCE_RESULTS.has(record.result)) throw new Error(`quality evidence ${String(record.id)} has an invalid result`)
  if (!EVIDENCE_CONFIDENCES.has(record.confidence)) throw new Error(`quality evidence ${String(record.id)} has an invalid confidence`)
  if (record.command !== null && typeof record.command !== 'string') throw new Error(`quality evidence ${String(record.id)} command must be a string or null`)
  if (record.metadata !== undefined && !isJsonValue(record.metadata)) throw new Error(`quality evidence ${String(record.id)} metadata must be JSON`)
  if (!isArray(record.artifacts)) throw new Error(`quality evidence ${String(record.id)} artifacts must be an array`)
  if (record.evidenceType === 'artifact' && record.artifacts.length === 0) {
    throw new Error(`quality evidence ${String(record.id)} of type artifact must cite an artifact`)
  }
  if (record.result === 'pass' && record.exitCode !== null && record.exitCode !== 0) {
    throw new Error(`quality evidence ${String(record.id)} cannot pass with exitCode ${record.exitCode}`)
  }
  const hasProvenance = record.execution !== undefined
    || (record.claimIds?.length ?? 0) > 0
    || (record.observationIds?.length ?? 0) > 0
    || record.artifacts.length > 0
  if (record.result === 'pass' && !hasProvenance) {
    throw new Error(`quality evidence ${String(record.id)} pass requires execution, observation, claim, or artifact provenance`)
  }
  if ((record.command !== null || record.exitCode !== null) && record.executionId === undefined) {
    throw new Error(`quality evidence ${String(record.id)} command and exitCode require executionId provenance`)
  }
  for (const artifact of record.artifacts) validateArtifactReference(artifact)
  const artifactHashes = new Set(record.artifacts.map(artifact => artifact.hash))
  if (artifactHashes.size > 1) throw new Error(`quality evidence ${String(record.id)} cites multiple artifact hashes`)
  if ((record.artifactHash === null && artifactHashes.size > 0)
    || (record.artifactHash !== null && (artifactHashes.size !== 1 || !artifactHashes.has(record.artifactHash)))) {
    throw new Error(`quality evidence ${String(record.id)} artifactHash does not match its artifacts`)
  }
  const freshness: unknown = record.freshness
  if (freshness !== 'fresh' && freshness !== 'stale') throw new Error(`quality evidence ${String(record.id)} has an invalid freshness`)
}

/**
 * Convert one settled execution into revision-bound evidence without inspecting
 * its output text. The execution id and lifecycle classification remain
 * machine-readable provenance for later arbitration.
 * @param execution - validated structured execution facts.
 * @param input - criterion, producer, revision, and evidence identity fields.
 * @returns an evidence record derived from lifecycle and semantic status.
 */
export function evidenceFromExecution(
  execution: ExecutionResult,
  input: {
    readonly id: EvidenceId
    readonly criterionIds: readonly string[]
    readonly evidenceType: EvidenceRecord['evidenceType']
    readonly producer: string
    readonly workspaceRevision: string
    readonly command?: string | null
    readonly artifacts?: readonly ArtifactReference[]
  },
): EvidenceRecord {
  assertExecutionResult(execution)
  assertNonBlank(input.producer, 'evidence producer')
  assertNonBlank(input.workspaceRevision, 'evidence workspace revision')
  assertNonBlank(input.id, 'evidence id')
  if (!isArray(input.criterionIds) || input.criterionIds.length === 0) throw new Error('evidence criterionIds must not be empty')
  const artifacts = [...input.artifacts ?? []]
  for (const artifact of artifacts) validateArtifactReference(artifact)
  const artifactHashes = new Set(artifacts.map(artifact => artifact.hash))
  if (artifactHashes.size > 1) throw new Error('execution evidence artifacts must share one artifact hash')
  const evidenceResult = evidenceResultFromExecution(execution)
  const record: EvidenceRecord = {
    id: input.id,
    executionId: execution.executionId,
    execution,
    criterionIds: input.criterionIds,
    evidenceType: input.evidenceType,
    producer: input.producer,
    workspaceRevision: input.workspaceRevision,
    artifactHash: artifacts[0]?.hash ?? null,
    generatedAt: execution.finishedAt,
    command: input.command ?? execution.tool,
    exitCode: execution.exitCode,
    result: evidenceResult,
    confidence: 'high',
    artifacts,
    metadata: {
      executionStatus: execution.executionStatus,
      semanticStatus: execution.semanticStatus,
      failureCategory: execution.failureCategory,
      retryable: execution.retryable,
    },
    freshness: 'fresh',
  }
  validateEvidenceRecord(record)
  return deepFreeze(record)
}

/** Map explicit execution semantics to the evidence result vocabulary. */
function evidenceResultFromExecution(execution: ExecutionResult): EvidenceRecord['result'] {
  return execution.semanticStatus === 'success'
    ? 'pass'
    : execution.semanticStatus === 'partial' ? 'partial'
      : execution.semanticStatus === 'unknown' ? 'unknown' : 'fail'
}

/**
 * Validate an externalized artifact reference and its integrity metadata.
 * @param artifact - external artifact reference to validate.
 */
export function validateArtifactReference(artifact: ArtifactReference): void {
  if (!isRecord(artifact)) throw new Error('quality artifact reference is required')
  assertNonBlank(artifact.artifactId, 'quality artifact id')
  if (!['image', 'video', 'trace', 'report', 'log'].includes(artifact.kind)) throw new Error(`quality artifact ${String(artifact.artifactId)} has an invalid kind`)
  assertNonBlank(artifact.path, `quality artifact ${String(artifact.artifactId)} path`)
  assertNonBlank(artifact.hash, `quality artifact ${String(artifact.artifactId)} hash`)
  if (artifact.bytes !== undefined && (!Number.isSafeInteger(artifact.bytes) || artifact.bytes < 0)) throw new Error(`quality artifact ${String(artifact.artifactId)} bytes must be non-negative`)
  if (artifact.width !== undefined && (!Number.isSafeInteger(artifact.width) || artifact.width < 0)) throw new Error(`quality artifact ${String(artifact.artifactId)} width must be non-negative`)
  if (artifact.height !== undefined && (!Number.isSafeInteger(artifact.height) || artifact.height < 0)) throw new Error(`quality artifact ${String(artifact.artifactId)} height must be non-negative`)
  if (artifact.durationMs !== undefined && (!Number.isSafeInteger(artifact.durationMs) || artifact.durationMs < 0)) throw new Error(`quality artifact ${String(artifact.artifactId)} durationMs must be non-negative`)
  if (artifact.metadata !== undefined && !isJsonValue(artifact.metadata)) throw new Error(`quality artifact ${String(artifact.artifactId)} metadata must be JSON`)
  if (!isRecord(artifact.summaries)) throw new Error(`quality artifact ${String(artifact.artifactId)} summaries are required`)
  for (const [name, value] of Object.entries(artifact.summaries)) {
    if (!['lowDetail', 'semantic', 'critic'].includes(name) || typeof value !== 'string') throw new Error(`quality artifact ${String(artifact.artifactId)} has invalid summary metadata`)
  }
}

/**
 * Validate facts returned by a host-owned artifact byte verifier.
 * @param verification - computed artifact integrity facts.
 */
export function validateArtifactVerification(verification: ArtifactVerification): void {
  if (!isRecord(verification)) throw new Error('quality artifact verification is required')
  assertNonBlank(verification.artifactId, 'quality artifact verification id')
  assertNonBlank(verification.path, 'quality artifact verification path')
  const algorithm: unknown = verification.algorithm
  if (algorithm !== 'sha256') throw new Error('quality artifact verification algorithm must be sha256')
  assertNonBlank(verification.declaredHash, 'quality artifact verification declared hash')
  assertNonBlank(verification.computedHash, 'quality artifact verification computed hash')
  if (!Number.isSafeInteger(verification.bytes) || verification.bytes < 0) {
    throw new Error('quality artifact verification bytes must be non-negative')
  }
  if (typeof verification.matches !== 'boolean') throw new Error('quality artifact verification matches must be boolean')
  if (verification.matches !== hashesMatch(verification.declaredHash, verification.computedHash)) {
    throw new Error('quality artifact verification match flag does not match its digests')
  }
}

/**
 * Validate a holistic artifact review before it is persisted.
 * @param review - artifact review to validate.
 */
export function validateArtifactReview(review: ArtifactReview): void {
  if (!isRecord(review)) throw new Error('quality artifact review is required')
  validateArtifactReference(review.artifact)
  assertNonBlank(review.reviewer, 'quality artifact reviewer')
  assertNonBlank(review.workspaceRevision, 'quality artifact workspace revision')
  assertTimestamp(review.reviewedAt, 'quality artifact reviewedAt')
  validateArtifactScore(review.score)
  if (review.firstImpression !== undefined) validatePerceptualScore(review.firstImpression, ['clarity', 'coherence', 'hierarchy', 'trust'])
  if (review.delight !== undefined) validatePerceptualScore(review.delight, ['craft', 'responsiveness', 'memorability', 'completeness'])
  if (requiresPerceptualReview(review.score.profile) && review.firstImpression === undefined) {
    throw new Error(`quality artifact profile ${review.score.profile} requires a first-impression review`)
  }
  if (requiresPerceptualReview(review.score.profile) && review.delight === undefined) {
    throw new Error(`quality artifact profile ${review.score.profile} requires an artifact-delight review`)
  }
}

/**
 * Validate a critic review and all of its findings.
 * @param critic - critic review to validate.
 */
export function validateCriticReview(critic: CriticReview): void {
  if (!isRecord(critic)) throw new Error('quality critic review is required')
  assertNonBlank(critic.id, 'quality critic id')
  assertNonBlank(critic.producer, `quality critic ${critic.id} producer`)
  assertNonBlank(critic.workspaceRevision, `quality critic ${critic.id} workspace revision`)
  if (!CRITIC_ROLES.has(critic.role)) throw new Error(`quality critic ${critic.id} has an invalid role`)
  if (typeof critic.independent !== 'boolean') throw new Error(`quality critic ${critic.id} independent must be boolean`)
  if (!['pass', 'finding', 'blocked'].includes(critic.result)) throw new Error(`quality critic ${critic.id} has an invalid result`)
  if (!isArray(critic.findings)) throw new Error(`quality critic ${critic.id} findings must be an array`)
  for (const finding of critic.findings) validateCriticFinding(finding)
  assertStringArray(critic.evidenceIds, `quality critic ${critic.id} evidenceIds`)
  if (critic.evidenceIds.length === 0) throw new Error(`quality critic ${critic.id} must cite evidence`)
  if (new Set(critic.evidenceIds).size !== critic.evidenceIds.length) throw new Error(`quality critic ${critic.id} repeats evidence`)
}

/**
 * Validate a measured improvement round.
 * @param metrics - round metrics to validate.
 */
export function validateRoundMetrics(metrics: RoundMetrics): void {
  if (!isRecord(metrics) || !Number.isSafeInteger(metrics.round) || metrics.round < 1) throw new Error('quality round must be a positive safe integer')
  const numericFields: readonly (keyof Omit<RoundMetrics, 'round' | 'changesBySubsystem'>)[] = [
    'openBlockers', 'openMajors', 'newFindings', 'regressions', 'qualityScore',
    'perceptualScore', 'evidenceCoverage', 'toolCalls', 'tokenUsage', 'wallClockMs', 'scoreDelta',
  ]
  for (const name of numericFields) {
    const value = metrics[name]
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`quality round ${name} must be finite`)
    if (name === 'scoreDelta') continue
    if (name === 'qualityScore' || name === 'perceptualScore') assertScore(value, `quality round ${name}`)
    else if (name === 'evidenceCoverage') {
      if (value < 0 || value > 1) throw new Error('quality round evidenceCoverage must be between 0 and 1')
    } else if (value < 0 || !Number.isSafeInteger(value)) {
      throw new Error(`quality round ${name} must be a non-negative safe integer`)
    }
  }
  if (!isRecord(metrics.changesBySubsystem)) throw new Error('quality subsystem changes must be a record')
  for (const value of Object.values(metrics.changesBySubsystem)) {
    if (!Number.isFinite(value) || value < 0) throw new Error('quality subsystem changes must be non-negative finite numbers')
  }
}

/**
 * Validate the durable result produced by the final arbiter.
 * @param result - arbitration result to validate.
 */
export function validateArbitrationResult(result: ArbitrationResult): void {
  if (!isRecord(result)) throw new Error('quality arbitration result is required')
  if (!['PASS', 'CONDITIONAL_PASS', 'FAIL', 'BLOCKED', 'INCONCLUSIVE'].includes(result.verdict)) {
    throw new Error('quality arbitration verdict is invalid')
  }
  if (!isArray(result.criterionResults)) throw new Error('quality arbitration criterionResults must be an array')
  for (const criterion of result.criterionResults) validateCriterionVerdict(criterion)
  assertScore(result.qualityScore, 'quality arbitration score')
  if (!Number.isFinite(result.evidenceCoverage) || result.evidenceCoverage < 0 || result.evidenceCoverage > 1) {
    throw new Error('quality arbitration evidenceCoverage must be between 0 and 1')
  }
  assertStringArray(result.evidenceIds, 'quality arbitration evidenceIds')
  assertStringArray(result.conflictIds, 'quality arbitration conflictIds')
  assertStringArray(result.findingIds, 'quality arbitration findingIds')
  assertStringArray(result.unresolvedRisks, 'quality arbitration unresolvedRisks')
  assertStringArray(result.blockers, 'quality arbitration blockers')
  assertStringArray(result.requestedBlockers, 'quality arbitration requestedBlockers')
  assertStringArray(result.criticSignoffs, 'quality arbitration criticSignoffs')
  assertNonBlank(result.arbiterDecision, 'quality arbitration decision')
}

/**
 * Validate one explicit conflict before it enters arbitration input.
 * @param conflictRecord - conflict record to validate.
 */
export function validateEvidenceConflict(conflictRecord: EvidenceConflict): void {
  if (!isRecord(conflictRecord)) throw new Error('quality evidence conflict is required')
  assertNonBlank(conflictRecord.id, 'quality conflict id')
  assertNonBlank(conflictRecord.criterionId, `quality conflict ${String(conflictRecord.id)} criterionId`)
  assertStringArray(conflictRecord.evidenceIds, `quality conflict ${String(conflictRecord.id)} evidenceIds`)
  if (conflictRecord.evidenceIds.length === 0) throw new Error(`quality conflict ${String(conflictRecord.id)} must cite evidence`)
  if (new Set(conflictRecord.evidenceIds).size !== conflictRecord.evidenceIds.length) throw new Error(`quality conflict ${String(conflictRecord.id)} repeats evidence`)
  if (!['contradictory_verdict', 'missing_provenance', 'stale_evidence', 'scope_mismatch', 'artifact_revision_mismatch'].includes(conflictRecord.type)) {
    throw new Error(`quality conflict ${String(conflictRecord.id)} has invalid type`)
  }
  const status: unknown = conflictRecord.status
  if (status !== 'open' && status !== 'resolved') throw new Error(`quality conflict ${String(conflictRecord.id)} has invalid status`)
  if (typeof conflictRecord.blocking !== 'boolean') throw new Error(`quality conflict ${String(conflictRecord.id)} blocking must be boolean`)
  assertNonBlank(conflictRecord.description, `quality conflict ${String(conflictRecord.id)} description`)
  if (conflictRecord.status === 'resolved') assertNonBlank(conflictRecord.resolvedBy, `quality conflict ${String(conflictRecord.id)} resolvedBy`)
}

/**
 * Validate a durable completion attestation before it is accepted or checked.
 * @param attestation - completion attestation to validate.
 */
export function validateCompletionAttestation(attestation: CompletionAttestation): void {
  if (!isRecord(attestation)) throw new Error('quality completion attestation is required')
  assertNonBlank(attestation.attestationId, 'quality attestation id')
  assertNonBlank(attestation.qualityRunId, 'quality attestation run id')
  assertNonBlank(attestation.goal, 'quality attestation goal')
  assertNonBlank(attestation.workspaceRevision, 'quality attestation workspace revision')
  if (attestation.artifactRevision !== null) assertNonBlank(attestation.artifactRevision, 'quality attestation artifact revision')
  assertNonBlank(attestation.criterionSetRevision, 'quality attestation criterion revision')
  assertNonBlank(attestation.sourceStateHash, 'quality attestation source state hash')
  assertNonBlank(attestation.arbiterVersion, 'quality attestation arbiter version')
  if (!['PASS', 'CONDITIONAL_PASS'].includes(attestation.verdict)) throw new Error('quality attestation must carry a completable verdict')
  assertScore(attestation.qualityScore, 'quality attestation score')
  if (!isArray(attestation.criterionResults)) throw new Error('quality attestation criterionResults must be an array')
  for (const criterion of attestation.criterionResults) validateCriterionVerdict(criterion)
  assertStringArray(attestation.evidenceIds, 'quality attestation evidenceIds')
  assertStringArray(attestation.conflictIds, 'quality attestation conflictIds')
  assertStringArray(attestation.findingIds, 'quality attestation findingIds')
  assertStringArray(attestation.unresolvedRisks, 'quality attestation unresolvedRisks')
  assertStringArray(attestation.blockers, 'quality attestation blockers')
  assertStringArray(attestation.criticSignoffs, 'quality attestation criticSignoffs')
  assertNonBlank(attestation.arbiterDecision, 'quality attestation decision')
  assertStopReason(attestation.stopReason)
  if (!isCompletableQualityStopReason(attestation.stopReason)) throw new Error(`quality attestation cannot use stop reason ${attestation.stopReason}`)
  assertTimestamp(attestation.completedAt, 'quality attestation completedAt')
}

/**
 * Validate one formal quality-loop stop reason.
 * @param reason - stop reason to validate.
 */
export function validateQualityStopReason(reason: QualityStopReason): void {
  assertStopReason(reason)
}

/**
 * Return whether a stop reason permits a completion attestation.
 * @param reason - formal stop reason to classify.
 * @returns whether the reason represents successful completion.
 */
export function isCompletableQualityStopReason(reason: unknown): boolean {
  return reason === 'COMPLETED' || reason === 'QUALITY_BAR_REACHED'
}

/**
 * Detect conflicts without trusting a criterion's caller-supplied status.
 * @param criteria - quality criteria in the run contract.
 * @param evidence - structured evidence records to compare.
 * @param workspaceRevision - current workspace revision.
 * @param artifactRevision - current reviewed artifact hash, when present.
 * @returns detected conflicts, including stale and contradictory evidence.
 */
export function detectEvidenceConflicts(
  criteria: readonly QualityCriterion[],
  evidence: readonly EvidenceRecord[],
  workspaceRevision: string,
  artifactRevision: string | null = null,
): readonly EvidenceConflict[] {
  const criterionIds = new Set(criteria.map(criterion => criterion.id))
  const conflicts: EvidenceConflict[] = []
  const emitted = new Set<string>()
  const emit = (conflict: EvidenceConflict): void => {
    if (emitted.has(String(conflict.id))) return
    emitted.add(String(conflict.id))
    conflicts.push(Object.freeze(conflict))
  }
  const byCriterion = new Map<string, EvidenceRecord[]>()
  const currentMethods = new Set(evidence.flatMap(record => isCurrent(record, workspaceRevision)
    ? record.criterionIds.map(criterionId => `${criterionId}\u0000${record.evidenceType}`)
    : []))
  for (const record of evidence) {
    const provenanceInvalid = typeof record.producer !== 'string'
      || record.producer.trim().length === 0
      || typeof record.workspaceRevision !== 'string'
      || record.workspaceRevision.trim().length === 0
      || !Number.isSafeInteger(record.generatedAt)
      || record.generatedAt < 0
    if (provenanceInvalid) {
      emit(conflict(
        `provenance:${record.id}`,
        record.criterionIds[0] ?? '__run__',
        [record.id],
        'missing_provenance',
        'Evidence is missing a producer, workspace revision, or valid generation timestamp.',
        true,
      ))
    }
    for (const criterionId of record.criterionIds) {
      const records = byCriterion.get(criterionId) ?? []
      records.push(record)
      byCriterion.set(criterionId, records)
      if (!criterionIds.has(criterionId)) {
        emit(conflict(
          `scope:${record.id}:${criterionId}`,
          criterionId,
          [record.id],
          'scope_mismatch',
          `Evidence cites unknown criterion ${criterionId}.`,
          true,
        ))
      }
      if (record.freshness === 'stale' || record.workspaceRevision !== workspaceRevision) {
        const hasReplacement = currentMethods.has(`${criterionId}\u0000${record.evidenceType}`)
        emit(conflict(
          `stale:${record.id}:${criterionId}`,
          criterionId,
          [record.id],
          'stale_evidence',
          `Evidence was produced for workspace revision ${record.workspaceRevision}, not ${workspaceRevision}.`,
          !hasReplacement,
        ))
      }
      if (artifactRevision !== null && isCurrent(record, workspaceRevision)
        && record.artifactHash !== null && record.artifactHash !== artifactRevision) {
        emit(conflict(
          `artifact-revision:${record.id}:${criterionId}`,
          criterionId,
          [record.id],
          'artifact_revision_mismatch',
          `Evidence cites artifact revision ${record.artifactHash}, not ${artifactRevision}.`,
          true,
        ))
      }
    }
  }
  for (const [criterionId, records] of byCriterion) {
    const passes = records.filter(record => isCurrent(record, workspaceRevision) && record.result === 'pass')
    const failures = records.filter(record => isCurrent(record, workspaceRevision) && record.result === 'fail')
    const pass = passes[0]
    const failure = failures[0]
    if (pass !== undefined && failure !== undefined) {
      emit(conflict(
        `contradiction:${criterionId}:${pass.id}:${failure.id}`,
        criterionId,
        [pass.id, failure.id],
        'contradictory_verdict',
        'Current evidence contains both pass and fail verdicts for the same criterion.',
        true,
      ))
    }
  }
  const artifacts = new Map<string, { hash: string; evidenceId: EvidenceId; criterionId: string }>()
  for (const record of evidence) {
    if (!isCurrent(record, workspaceRevision)) continue
    for (const artifact of record.artifacts) {
      const key = String(artifact.artifactId)
      const previous = artifacts.get(key)
      if (previous !== undefined && previous.hash !== artifact.hash) {
        emit(conflict(
          `artifact:${key}:${previous.hash}:${artifact.hash}`,
          record.criterionIds[0] ?? previous.criterionId,
          [previous.evidenceId, record.id],
          'artifact_revision_mismatch',
          `Artifact ${key} was cited with multiple hashes in the same quality run.`,
          true,
        ))
      } else if (previous === undefined) {
        artifacts.set(key, { hash: artifact.hash, evidenceId: record.id, criterionId: record.criterionIds[0] ?? '__run__' })
      }
    }
  }
  return Object.freeze(conflicts)
}

/**
 * Derive one criterion verdict from current evidence and open conflicts.
 * @param criterion - criterion whose status is derived.
 * @param evidence - evidence records in the run.
 * @param conflicts - explicit and detected conflicts.
 * @param workspaceRevision - current workspace revision.
 * @returns the derived criterion verdict.
 */
export function deriveCriterionVerdict(
  criterion: QualityCriterion,
  evidence: readonly EvidenceRecord[],
  conflicts: readonly EvidenceConflict[],
  workspaceRevision: string,
): CriterionVerdict {
  const relatedConflicts = conflicts.filter(conflict => conflict.criterionId === criterion.id
    && conflict.status === 'open' && conflict.blocking)
  const current = evidence.filter(record => record.criterionIds.includes(criterion.id)
    && isCurrent(record, workspaceRevision))
  const evidenceIds = Object.freeze(current.map(record => record.id))
  const firstConflict = relatedConflicts[0]
  if (firstConflict !== undefined) {
    return { criterionId: criterion.id, status: 'blocked', evidenceIds, reason: firstConflict.description }
  }
  if (current.some(record => record.result === 'fail')) {
    return { criterionId: criterion.id, status: 'fail', evidenceIds, reason: 'Current evidence contains a failure.' }
  }
  if (criterion.requiredEvidence.some(method => !current.some(record => record.evidenceType === method && record.result === 'pass'))) {
    const stale = evidence.some(record => record.criterionIds.includes(criterion.id)
      && (record.freshness === 'stale' || record.workspaceRevision !== workspaceRevision))
    return {
      criterionId: criterion.id,
      status: stale ? 'stale' : current.some(record => record.result === 'partial' || record.result === 'unknown') ? 'partial' : 'unverified',
      evidenceIds,
      reason: stale ? 'Required evidence is stale.' : 'One or more required evidence methods are missing a pass.',
    }
  }
  if (current.length === 0) {
    return { criterionId: criterion.id, status: 'unverified', evidenceIds, reason: 'No current evidence was recorded.' }
  }
  if (current.some(record => record.result === 'partial' || record.result === 'unknown')) {
    return { criterionId: criterion.id, status: 'partial', evidenceIds, reason: 'Current evidence is partial or unknown.' }
  }
  return { criterionId: criterion.id, status: 'pass', evidenceIds, reason: 'Every required evidence method has a current pass.' }
}

/**
 * Build the arbiter input from a folded snapshot without merging claims into verdicts.
 * @param snapshot - replayed quality run snapshot.
 * @param blockers - caller-supplied blockers kept separate from derived blockers.
 * @returns validated-source input for the final arbiter.
 */
export function arbitrationInputFromSnapshot(
  snapshot: QualityRunSnapshot,
  blockers: readonly string[] = [],
): ArbitrationInput {
  if (blockers.some(blocker => typeof blocker !== 'string' || blocker.trim().length === 0)) {
    throw new Error('arbitration blockers must be non-blank strings')
  }
  return {
    goal: snapshot.goal,
    contract: snapshot.contract,
    claims: snapshot.claims,
    observations: snapshot.observations,
    evidence: snapshot.evidence,
    conflicts: snapshot.conflicts,
    critics: snapshot.critics,
    workspaceRevision: snapshot.workspaceRevision,
    artifactReview: snapshot.artifactReview,
    blockers,
    convergence: snapshot.convergence,
    currentRound: snapshot.rounds.at(-1)?.round ?? 0,
  }
}

/** Validate every public arbitration input before any verdict is derived. */
function validateArbitrationInput(input: ArbitrationInput): void {
  if (!isRecord(input)) throw new Error('quality arbitration input is required')
  assertNonBlank(input.goal, 'goal')
  assertNonBlank(input.workspaceRevision, 'workspaceRevision')
  validateQualityContract(input.contract)
  if (!isArray(input.evidence)) throw new Error('arbitration evidence must be an array')
  const claims = input.claims ?? []
  const observations = input.observations ?? []
  const claimIds = new Set<string>()
  for (const claim of claims) {
    validateClaim(claim)
    if (claimIds.has(String(claim.id))) throw new Error(`arbitration repeats claim ${String(claim.id)}`)
    claimIds.add(String(claim.id))
    if (claim.workspaceRevision !== input.workspaceRevision) {
      throw new Error(`arbitration claim ${String(claim.id)} is stale for the workspace revision`)
    }
  }
  const observationIds = new Set<string>()
  for (const observation of observations) {
    validateObservation(observation)
    if (observationIds.has(String(observation.id))) throw new Error(`arbitration repeats observation ${String(observation.id)}`)
    observationIds.add(String(observation.id))
    if (observation.workspaceRevision !== input.workspaceRevision) {
      throw new Error(`arbitration observation ${String(observation.id)} is stale for the workspace revision`)
    }
  }
  const evidenceIds = new Set<string>()
  for (const record of input.evidence) {
    validateEvidenceRecord(record)
    if (evidenceIds.has(String(record.id))) throw new Error(`arbitration repeats evidence ${String(record.id)}`)
    evidenceIds.add(String(record.id))
    for (const claimId of record.claimIds ?? []) {
      if (!claimIds.has(String(claimId))) {
        throw new Error(`arbitration evidence ${String(record.id)} references unknown claim ${String(claimId)}`)
      }
    }
    for (const observationId of record.observationIds ?? []) {
      if (!observationIds.has(String(observationId))) {
        throw new Error(`arbitration evidence ${String(record.id)} references unknown observation ${String(observationId)}`)
      }
    }
  }
  if (!isArray(input.conflicts)) throw new Error('arbitration conflicts must be an array')
  const criterionIds = new Set(input.contract.criteria.map(criterion => criterion.id))
  const conflictIds = new Set<string>()
  for (const conflictRecord of input.conflicts) {
    validateEvidenceConflict(conflictRecord)
    if (!criterionIds.has(conflictRecord.criterionId)) throw new Error(`arbitration conflict ${String(conflictRecord.id)} references unknown criterion ${conflictRecord.criterionId}`)
    if (conflictIds.has(String(conflictRecord.id))) throw new Error(`arbitration repeats conflict ${String(conflictRecord.id)}`)
    conflictIds.add(String(conflictRecord.id))
    for (const evidenceId of conflictRecord.evidenceIds) {
      if (!evidenceIds.has(String(evidenceId))) throw new Error(`arbitration conflict ${String(conflictRecord.id)} references unknown evidence ${String(evidenceId)}`)
    }
  }
  if (!isArray(input.critics)) throw new Error('arbitration critics must be an array')
  const criticIds = new Set<string>()
  const findingIds = new Set<string>()
  for (const critic of input.critics) {
    validateCriticReview(critic)
    if (criticIds.has(critic.id)) throw new Error(`arbitration repeats critic ${critic.id}`)
    criticIds.add(critic.id)
    for (const evidenceId of critic.evidenceIds) {
      if (!evidenceIds.has(String(evidenceId))) throw new Error(`critic ${critic.id} references unknown evidence ${String(evidenceId)}`)
    }
    for (const finding of critic.findings) {
      if (findingIds.has(finding.id)) throw new Error(`arbitration repeats critic finding ${finding.id}`)
      findingIds.add(finding.id)
      if (finding.criterionId !== undefined && !criterionIds.has(finding.criterionId)) {
        throw new Error(`critic finding ${finding.id} references unknown criterion ${finding.criterionId}`)
      }
    }
  }
  if (input.artifactReview !== null) {
    validateArtifactReview(input.artifactReview)
    if (input.artifactReview.workspaceRevision !== input.workspaceRevision) {
      throw new Error('arbitration artifact review is stale for the workspace revision')
    }
    if (input.artifactReview.score.profile !== input.contract.profile) {
      throw new Error('arbitration artifact profile does not match the quality contract')
    }
  }
  assertStringArray(input.blockers, 'arbitration blockers')
  if (input.convergence !== null) validateConvergenceAnalysis(input.convergence)
  if (!Number.isSafeInteger(input.currentRound) || input.currentRound < 0) throw new Error('currentRound must be a non-negative safe integer')
}

/**
 * Authoritative final arbiter. It accepts claims only as inputs and derives its
 * verdict from criteria, evidence, conflicts, critics, revision, and blockers.
 */
export class FinalArbiter {
  private readonly artifactVerifier: ArtifactVerifier | undefined

  /**
   * Create the arbiter with an optional host-owned artifact verifier. Contracts
   * use required verification by default; an absent verifier therefore keeps a
   * final result blocked instead of treating metadata as proof.
   * @param artifactVerifier - trusted byte verifier for externalized artifacts.
   */
  constructor(artifactVerifier?: ArtifactVerifier) {
    this.artifactVerifier = artifactVerifier
  }

  /**
   * Arbitrate one quality run from validated, revision-bound inputs.
   * @param input - evidence, reviews, conflicts, and policy for one run.
   * @returns the authoritative derived verdict.
   */
  arbitrate(input: ArbitrationInput): ArbitrationResult {
    validateArbitrationInput(input)
    const detected = detectEvidenceConflicts(
      input.contract.criteria,
      input.evidence,
      input.workspaceRevision,
      input.artifactReview?.artifact.hash ?? null,
    )
    // An explicit resolved record is authoritative for the same conflict id;
    // detected conflicts fill the remainder without creating duplicate ids.
    const conflicts = mergeConflicts(detected, acceptedConflictRecords(detected, input.conflicts))
    const criterionResults = Object.freeze(input.contract.criteria.map(criterion =>
      deriveCriterionVerdict(criterion, input.evidence, conflicts, input.workspaceRevision)))
    const required = criterionResults.filter(result =>
      input.contract.criteria.find(criterion => criterion.id === result.criterionId)?.required === true)
    const advisories = criterionResults.filter(result => !required.includes(result))
    const currentEvidence = input.evidence.filter(record => isCurrent(record, input.workspaceRevision))
    const evidenceIds = Object.freeze(currentEvidence.map(record => record.id))
    const evidenceCoverage = calculateEvidenceCoverage(input.contract.criteria, criterionResults)
    const score = calculateArbitrationScore(criterionResults, input.artifactReview)
    const openBlockingConflicts = conflicts.filter(conflict => conflict.status === 'open' && conflict.blocking)
    const currentCritics = input.critics.filter(critic => critic.workspaceRevision === input.workspaceRevision
      && critic.evidenceIds.every(evidenceId => currentEvidence.some(record => record.id === evidenceId)))
    const blockingFindings = currentCritics.flatMap(critic => critic.findings.filter(finding => finding.blocking && !finding.resolved))
    const blockers = [...input.blockers]
    const unresolvedRisks: string[] = []
    for (const result of criterionResults) {
      if (result.status !== 'pass') unresolvedRisks.push(`${result.criterionId}: ${result.reason}`)
    }
    for (const conflict of openBlockingConflicts) blockers.push(`conflict ${String(conflict.id)}: ${conflict.description}`)
    for (const finding of blockingFindings) blockers.push(`critic ${finding.id}: ${finding.description}`)
    if (input.artifactReview === null) blockers.push('final artifact review is missing')
    if (input.artifactReview?.score.complete !== true) blockers.push('artifact score has unreviewed dimensions')
    const artifactVerificationBlocker = artifactVerificationBlockerFor(
      input.contract,
      input.artifactReview,
      this.artifactVerifier,
    )
    if (artifactVerificationBlocker !== undefined) blockers.push(artifactVerificationBlocker)
    const artifactScore = input.artifactReview === null ? undefined : artifactReviewScore(input.artifactReview)
    if (input.contract.minimumScore !== undefined
      && (artifactScore === undefined || artifactScore < input.contract.minimumScore)) {
      blockers.push(`artifact score is below the minimum ${input.contract.minimumScore}`)
    }
    const perceptualScore = input.artifactReview === null
      ? undefined
      : artifactPerceptualScore(input.artifactReview)
    if (input.contract.minimumPerceptualScore !== undefined
      && (perceptualScore === undefined || perceptualScore < input.contract.minimumPerceptualScore)) {
      blockers.push(`perceptual score is below the minimum ${input.contract.minimumPerceptualScore}`)
    }
    if (input.contract.qualityTier !== undefined
      && (input.artifactReview === null
        || artifactScore === undefined
        || !meetsQualityTier(input.contract.qualityTier, artifactScore))) {
      blockers.push(`artifact score does not meet the ${input.contract.qualityTier} quality tier`)
    }
    if (input.convergence?.state === 'regression' || input.convergence?.state === 'runaway') {
      blockers.push(`convergence requires ${input.convergence.nextAction}: ${input.convergence.reason}`)
    }
    const blockedCritics = currentCritics.filter(critic => critic.result === 'blocked')
    for (const critic of blockedCritics) blockers.push(`critic ${critic.id}: review is blocked`)
    const evidenceProducers = new Set(currentEvidence.map(record => record.producer))
    const independentPasses = currentCritics.filter(critic => critic.independent
      && critic.result === 'pass'
      && !evidenceProducers.has(critic.producer))
    const independentProducers = new Set<string>()
    for (const critic of independentPasses) {
      if (independentProducers.has(critic.producer)) {
        blockers.push(`independent critic producer ${critic.producer} supplied multiple sign-offs`)
      } else {
        independentProducers.add(critic.producer)
      }
    }
    const requiredCriticRoles = input.contract.requiredCriticRoles
    if (requiredCriticRoles === undefined) {
      if (independentPasses.length === 0) blockers.push('an independent critic sign-off is missing')
    } else {
      for (const role of requiredCriticRoles) {
        if (!independentPasses.some(critic => critic.role === role)) {
          blockers.push(`required independent critic role ${role} is missing`)
        }
      }
    }

    let verdict: ArbitrationResult['verdict']
    if (required.some(result => result.status === 'fail')) verdict = 'FAIL'
    else if (required.some(result => result.status !== 'pass') || openBlockingConflicts.length > 0 || blockers.length > 0) verdict = 'BLOCKED'
    else if (advisories.some(result => result.status !== 'pass') || currentCritics.some(critic => critic.result !== 'pass')) verdict = 'CONDITIONAL_PASS'
    else verdict = 'PASS'

    const conflictIds = Object.freeze(openBlockingConflicts.map(conflict => conflict.id))
    const findingIds = Object.freeze(blockingFindings.map(finding => finding.id))
    return Object.freeze({
      verdict,
      criterionResults,
      qualityScore: score,
      evidenceCoverage,
      evidenceIds,
      conflictIds,
      findingIds,
      unresolvedRisks: Object.freeze(unresolvedRisks),
      blockers: Object.freeze(blockers),
      requestedBlockers: Object.freeze([...input.blockers]),
      criticSignoffs: Object.freeze(currentCritics.filter(critic => critic.result === 'pass').map(critic => critic.id)),
      arbiterDecision: `${verdict} derived from ${required.length} required criteria, ${input.evidence.length} evidence records, and ${conflicts.length} conflicts at workspace revision ${input.workspaceRevision}`,
    })
  }
}

/**
 * Deterministic holistic artifact reviewer. It records a complete scorecard
 * from supplied observations and identifies the largest weighted gap so a
 * planner cannot mistake a green technical check for a finished product.
 */
export class ArtifactDirector {
  /**
   * Build one validated artifact review from the director's observations.
   * @param input - artifact identity, revision, reviewer, and dimensions.
   * @returns a complete validated artifact review.
   */
  review(input: ArtifactDirectorInput): ArtifactReview {
    validateArtifactReference(input.artifact)
    assertNonBlank(input.reviewer, 'artifact director reviewer')
    assertNonBlank(input.workspaceRevision, 'artifact director workspace revision')
    assertTimestamp(input.reviewedAt, 'artifact director reviewedAt')
    const score = scoreArtifact(input.profile, input.dimensions, input.confidence ?? 'medium')
    const review = deepFreeze({
      artifact: input.artifact,
      reviewer: input.reviewer,
      workspaceRevision: input.workspaceRevision,
      reviewedAt: input.reviewedAt,
      score,
      ...input.firstImpression === undefined ? {} : { firstImpression: firstImpressionScore(input.firstImpression) },
      ...input.delight === undefined ? {} : { delight: artifactDelightScore(input.delight) },
    })
    validateArtifactReview(review)
    return review
  }

  /**
   * Return the largest weighted missing or low-scoring dimension, if any.
   * @param review - artifact review to inspect.
   * @returns the dimension with the largest weighted gap, or null.
   */
  highestImpactGap(review: ArtifactReview): QualityDimension | null {
    validateArtifactReview(review)
    const weights = review.score.profile === 'game' ? GAME_DIMENSION_WEIGHTS : DEFAULT_ARTIFACT_WEIGHTS
    let selected: QualityDimension | null = null
    let selectedImpact = 0
    for (const dimension of Object.keys(weights) as QualityDimension[]) {
      const value: unknown = review.score.dimensions[dimension]
      const impact = typeof value !== 'number'
        ? 100 * weights[dimension]
        : (100 - value) * weights[dimension]
      if (impact > selectedImpact) {
        selected = dimension
        selectedImpact = impact
      }
    }
    for (const [dimension, score] of [
      ['visual', review.firstImpression?.score],
      ['polish', review.delight?.score],
    ] as const) {
      if (score === undefined) continue
      const impact = (100 - score) * weights[dimension]
      if (impact > selectedImpact) {
        selected = dimension
        selectedImpact = impact
      }
    }
    return selected
  }
}

/**
 * Select an automatic next action from a quality snapshot.
 * @param snapshot - current folded quality run.
 * @returns the next planner action.
 */
export function nextQualityAction(snapshot: QualityRunSnapshot): string {
  if (snapshot.stopReason !== null
    && isCompletableQualityStopReason(snapshot.stopReason)
    && (snapshot.attestation?.verdict === 'PASS' || snapshot.attestation?.verdict === 'CONDITIONAL_PASS')) return 'complete'
  const analysis = snapshot.convergence
  if (analysis !== null) {
    switch (analysis.nextAction) {
      case 'change-subsystem':
        return 'change-subsystem'
      case 'rollback':
        return 'rollback'
      case 'reduce-scope':
        return 'reduce-scope'
      case 'checkpoint':
        return 'checkpoint'
      case 'stop':
        return 'stop'
      case 'continue':
        break
      default:
        return assertNever(analysis.nextAction)
    }
  }
  const blocking = snapshot.conflicts.find(conflict => conflict.status === 'open' && conflict.blocking)
  if (blocking !== undefined) return `resolve conflict ${String(blocking.id)}`
  const criterion = snapshot.criteria.find(candidate => candidate.status !== 'pass')
  if (criterion !== undefined) return `address criterion ${criterion.id}`
  if (snapshot.artifactReview !== null) {
    const gap = new ArtifactDirector().highestImpactGap(snapshot.artifactReview)
    if (gap !== null) return `improve artifact dimension ${gap}`
  }
  return 'obtain independent critic sign-off'
}

/**
 * Score an artifact across all dimensions with profile-specific weights.
 * @param profile - artifact profile selecting dimension weights.
 * @param dimensions - supplied scores, with omitted dimensions left unreviewed.
 * @param confidence - confidence of the scorecard.
 * @returns a recomputable multidimensional artifact score.
 */
export function scoreArtifact(
  profile: ArtifactProfile,
  dimensions: Partial<Record<QualityDimension, number>>,
  confidence: EvidenceConfidence = 'medium',
): ArtifactQualityScore {
  if (!ARTIFACT_PROFILES.has(profile)) throw new Error(`artifact profile is invalid: ${profile}`)
  if (!EVIDENCE_CONFIDENCES.has(confidence)) throw new Error(`artifact score confidence is invalid: ${confidence}`)
  const weights = profile === 'game' ? GAME_DIMENSION_WEIGHTS : DEFAULT_ARTIFACT_WEIGHTS
  const complete = {} as Record<QualityDimension, number | null>
  const missingDimensions: QualityDimension[] = []
  let weighted = 0
  let totalWeight = 0
  for (const dimension of Object.keys(weights) as QualityDimension[]) {
    const value = dimensions[dimension]
    if (value === undefined) {
      missingDimensions.push(dimension)
      complete[dimension] = null
      continue
    }
    assertScore(value, `dimension ${dimension}`)
    const weight = weights[dimension]
    complete[dimension] = value
    weighted += value * weight
    totalWeight += weight
  }
  return deepFreeze({
    profile,
    dimensions: complete,
    missingDimensions: Object.freeze(missingDimensions),
    complete: missingDimensions.length === 0,
    overall: totalWeight === 0 ? 0 : roundScore(weighted / totalWeight),
    confidence,
  })
}

/**
 * Compute the implementation priority formula from normalized inputs.
 * @param input - normalized severity, visibility, gap, confidence, and cost.
 * @returns the bounded implementation priority.
 */
export function priorityScore(input: {
  severity: number
  userVisibility: number
  qualityGap: number
  confidence: number
  implementationCost: number
}): number {
  for (const [name, value] of Object.entries(input)) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`${name} must be between 0 and 1`)
  }
  if (input.implementationCost === 0) return 1
  return Math.min(1, roundScore(input.severity * input.userVisibility * input.qualityGap * input.confidence / input.implementationCost))
}

/**
 * Convert requested quality language into a minimum quality tier.
 * @param requested - natural-language quality request.
 * @param score - current numeric score.
 * @returns the selected quality tier.
 */
export function qualityTierFor(requested: string, score: number): QualityTier {
  assertScore(score, 'score')
  const normalized = requested.toLowerCase()
  if (normalized.includes('triple') || normalized.includes('aaa')) return 'triple_A'
  if (normalized.includes('state of the art') || normalized.includes('world-class')) return 'state_of_the_art'
  if (normalized.includes('premium')) return 'premium'
  if (score >= 90) return 'state_of_the_art'
  if (score >= 75) return 'production'
  if (score >= 50) return 'functional'
  return 'prototype'
}

/**
 * Compute a bounded first-impression score.
 * @param input - four perceptual dimensions.
 * @returns the score with its recomputed aggregate.
 */
export function firstImpressionScore(input: Omit<FirstImpressionScore, 'score'>): FirstImpressionScore {
  assertFourScores(input)
  return deepFreeze({ ...input, score: roundScore((input.clarity + input.coherence + input.hierarchy + input.trust) / 4) })
}

/**
 * Compute a bounded holistic delight score.
 * @param input - four delight dimensions.
 * @returns the score with its recomputed aggregate.
 */
export function artifactDelightScore(input: Omit<ArtifactDelightScore, 'score'>): ArtifactDelightScore {
  assertFourScores(input)
  return deepFreeze({ ...input, score: roundScore((input.craft + input.responsiveness + input.memorability + input.completeness) / 4) })
}

/**
 * Analyze improvement rounds for regressions, plateaus, oscillation, and local optima.
 * @param metrics - ordered round measurements.
 * @param options - optional convergence thresholds.
 * @returns the deterministic convergence diagnosis.
 */
export function analyzeConvergence(
  metrics: readonly RoundMetrics[],
  options: ConvergencePolicy = {},
): ConvergenceAnalysis {
  for (const metric of metrics) validateRoundMetrics(metric)
  validateConvergencePolicy(options)
  const plateauDelta = options.plateauDelta ?? 0.5
  const dominantSubsystemRatio = options.dominantSubsystemRatio ?? 0.6
  const runawayToolCalls = options.runawayToolCalls ?? 10_000
  const totalToolCalls = metrics.reduce((sum, metric) => sum + metric.toolCalls, 0)
  const totalTokenUsage = metrics.reduce((sum, metric) => sum + metric.tokenUsage, 0)
  const totalWallClockMs = metrics.reduce((sum, metric) => sum + metric.wallClockMs, 0)
  const exceededTotal = options.maxTotalToolCalls !== undefined && totalToolCalls > options.maxTotalToolCalls
    || options.maxTotalTokenUsage !== undefined && totalTokenUsage > options.maxTotalTokenUsage
    || options.maxTotalWallClockMs !== undefined && totalWallClockMs > options.maxTotalWallClockMs
  const current = metrics.at(-1)
  if (current !== undefined && (current.toolCalls > runawayToolCalls
    || current.tokenUsage > runawayToolCalls * 100 || exceededTotal)) return {
    state: 'runaway',
    reason: exceededTotal
      ? 'Cumulative tool, token, or wall-clock usage exceeded the convergence budget.'
      : 'Tool or token usage exceeded the convergence budget.',
    nextAction: 'reduce-scope',
    localOptimumDetected: false,
  }
  if (metrics.length < 2) return {
    state: 'insufficient-data',
    reason: 'At least two rounds are required to measure change.',
    nextAction: 'continue',
    localOptimumDetected: false,
  }
  const previous = metrics.at(-2)
  if (previous === undefined || current === undefined) throw new Error('quality convergence requires two rounds')
  if (current.regressions > 0) return {
    state: 'regression',
    reason: 'The latest round introduced a regression or reduced the quality score.',
    nextAction: 'rollback',
    localOptimumDetected: false,
  }
  const deltas = metrics.slice(-3).map(metric => metric.scoreDelta)
  const latestDelta = deltas.at(-1)
  const previousDelta = deltas.at(-2)
  const oldestDelta = deltas.at(-3)
  if (latestDelta !== undefined && previousDelta !== undefined && oldestDelta !== undefined
    && latestDelta * previousDelta < 0 && previousDelta * oldestDelta < 0) return {
    state: 'oscillating',
    reason: 'Recent score deltas alternate sign across consecutive rounds.',
    nextAction: 'checkpoint',
    localOptimumDetected: false,
  }
  if (current.scoreDelta < -plateauDelta) return {
    state: 'regression',
    reason: 'The latest round reduced the quality score.',
    nextAction: 'rollback',
    localOptimumDetected: false,
  }
  const changes = Object.values(current.changesBySubsystem).reduce((sum, value) => sum + value, 0)
  const dominant = Math.max(0, ...Object.values(current.changesBySubsystem))
  const localOptimum = changes > 0 && dominant / changes > dominantSubsystemRatio
    && Math.abs(current.scoreDelta) <= plateauDelta && (current.openMajors > 0 || current.openBlockers > 0)
  if (localOptimum) return {
    state: 'local-optimum',
    reason: 'Most changes target one subsystem while larger gaps remain and the global score is flat.',
    nextAction: 'change-subsystem',
    localOptimumDetected: true,
  }
  if (Math.abs(current.scoreDelta) <= plateauDelta && Math.abs(previous.scoreDelta) <= plateauDelta) return {
    state: 'plateau',
    reason: 'Two consecutive rounds produced negligible score movement.',
    nextAction: 'change-subsystem',
    localOptimumDetected: false,
  }
  return {
    state: 'converging',
    reason: 'The latest round improved or maintained evidence and quality without a detected regression.',
    nextAction: 'continue',
    localOptimumDetected: false,
  }
}

/**
 * Return a normalized score for one criterion priority input.
 * @param criterion - criterion whose severity is converted to a weight.
 * @param userVisibility - normalized user-visible impact.
 * @param qualityGap - normalized gap from the target.
 * @param confidence - normalized confidence in the finding.
 * @param implementationCost - normalized implementation cost.
 * @returns the bounded priority score.
 */
export function criterionPriority(
  criterion: Pick<QualityCriterion, 'severity'>,
  userVisibility: number,
  qualityGap: number,
  confidence: number,
  implementationCost: number,
): number {
  return priorityScore({
    severity: severityScore(criterion.severity),
    userVisibility,
    qualityGap,
    confidence,
    implementationCost,
  })
}

/**
 * Select a bounded fallback when compaction cannot carry multimodal input.
 * @param input - provider support, artifact, checkpoint, and retry facts.
 * @returns the safe fallback action and its diagnostic reason.
 */
export function chooseMultimodalFallback(input: MultimodalFallbackInput): MultimodalFallbackDecision {
  if (!Number.isSafeInteger(input.restartCount) || input.restartCount < 0) throw new Error('restartCount must be a non-negative safe integer')
  if (!Number.isSafeInteger(input.maxRestarts) || input.maxRestarts < 0) throw new Error('maxRestarts must be a non-negative safe integer')
  if (input.supportsMultimodal) return { action: 'compact-text', reason: 'The selected compaction route accepts multimodal history.' }
  if (input.hasHeavyArtifacts && input.canExternalize) return {
    action: 'externalize-artifact',
    reason: 'Externalize heavy artifacts and retain hash-bound semantic references before compacting text.',
  }
  if (input.canCheckpoint && input.restartCount < input.maxRestarts) return {
    action: 'checkpoint-and-restart',
    reason: 'Checkpoint operational state and restart with a text-only projection within the bounded retry count.',
  }
  return { action: 'blocked', reason: 'No supported multimodal fallback remains; preserve the checkpoint and require intervention.' }
}

/** Allocate bounded context capacity across operational, conversation, evidence, and tool-result state. */
export class ContextBudgetController {
  private readonly budget: ContextBudget
  private usedTokens = 0
  private allocations: Omit<ContextBudget, 'maxInputTokens'> = {
    operationalTokens: 0,
    conversationTokens: 0,
    evidenceTokens: 0,
    toolResultTokens: 0,
  }

  /** Construct a controller with a fixed per-request budget. */
  constructor(budget: ContextBudget) {
    validateBudget(budget)
    this.budget = Object.freeze({ ...budget })
  }

  /**
   * Reserve tokens for one context category and report current pressure.
   * @param category - budget category receiving the reservation.
   * @param tokens - non-negative token count to reserve.
   * @returns the immutable budget snapshot after reservation.
   */
  reserve(category: keyof Omit<ContextBudget, 'maxInputTokens'>, tokens: number): ContextBudgetSnapshot {
    if (!Number.isSafeInteger(tokens) || tokens < 0) throw new Error('context reservation must be a non-negative safe integer')
    if (this.usedTokens + tokens > this.budget.maxInputTokens) throw new Error('context input budget exceeded')
    if (this.allocations[category] + tokens > this.budget[category]) throw new Error(`context ${category} budget exceeded`)
    this.usedTokens += tokens
    this.allocations = { ...this.allocations, [category]: this.allocations[category] + tokens }
    return this.snapshot()
  }

  /** Reset per-request allocations without changing the configured budget. */
  reset(): void {
    this.usedTokens = 0
    this.allocations = {
      operationalTokens: 0,
      conversationTokens: 0,
      evidenceTokens: 0,
      toolResultTokens: 0,
    }
  }

  /**
   * Return the current immutable allocation snapshot.
   * @returns the current budget usage and pressure.
   */
  snapshot(): ContextBudgetSnapshot {
    const pressure: ContextPressure = this.usedTokens / this.budget.maxInputTokens >= 0.9
      ? 'critical'
      : this.usedTokens / this.budget.maxInputTokens >= 0.7 ? 'elevated' : 'normal'
    return Object.freeze({
      ...this.budget,
      operationalTokens: this.allocations.operationalTokens,
      conversationTokens: this.allocations.conversationTokens,
      evidenceTokens: this.allocations.evidenceTokens,
      toolResultTokens: this.allocations.toolResultTokens,
      usedTokens: this.usedTokens,
      remainingTokens: this.budget.maxInputTokens - this.usedTokens,
      pressure,
    })
  }
}

/**
 * Preserve a heavy result's external artifact and structured index in a bounded summary.
 * @param text - result text to retain or truncate.
 * @param maxChars - maximum characters kept in the summary.
 * @param original - externalized source artifact, when available.
 * @param structuredIndex - machine-readable index retained with the summary.
 * @returns the bounded result summary.
 */
export function summarizeToolResult(
  text: string,
  maxChars: number,
  original: ArtifactReference | null = null,
  structuredIndex: import('@deepseek-ai/dsh-session/types').JsonValue | null = null,
): ToolResultSummary {
  if (!Number.isSafeInteger(maxChars) || maxChars < 0) throw new Error('maxChars must be a non-negative safe integer')
  if (typeof text !== 'string') throw new Error('tool result text must be a string')
  const omitted = text.length > maxChars
  const marker = '[tool result externalized]'
  const summary = omitted
    ? maxChars <= marker.length
      ? marker.slice(0, maxChars)
      : `${text.slice(0, maxChars - marker.length - 1)}\n${marker}`
    : text
  return deepFreeze({
    original,
    structuredIndex,
    summary,
    omitted,
  })
}

/**
 * Build an operational event with validated identity and revision.
 * @param id - operational event identity.
 * @param type - lifecycle event category.
 * @param revision - workspace revision associated with the event.
 * @param message - human-readable diagnostic message.
 * @param at - event timestamp.
 * @param data - optional JSON diagnostic payload.
 * @returns the validated operational event.
 */
export function operationalEvent(
  id: string,
  type: OperationalEvent['type'],
  revision: string,
  message: string,
  at = Date.now(),
  data?: import('@deepseek-ai/dsh-session/types').JsonValue,
): OperationalEvent {
  assertNonBlank(id, 'operational event id')
  assertNonBlank(revision, 'operational event revision')
  assertNonBlank(message, 'operational event message')
  assertTimestamp(at, 'operational event at')
  return deepFreeze({ id, type, at, revision, message, ...data === undefined ? {} : { data } })
}

/** Choose a human-readable severity weight for the priority formula. */
function severityScore(severity: QualitySeverity): number {
  return { info: 0.1, low: 0.25, medium: 0.5, high: 0.75, critical: 1 }[severity]
}

function validateCriterionVerdict(result: CriterionVerdict): void {
  if (!isRecord(result)) throw new Error('quality criterion verdict is required')
  assertNonBlank(result.criterionId, 'quality criterion verdict id')
  if (!['unverified', 'partial', 'pass', 'fail', 'stale', 'blocked'].includes(result.status)) {
    throw new Error(`quality criterion verdict ${result.criterionId} has invalid status`)
  }
  assertStringArray(result.evidenceIds, `quality criterion verdict ${result.criterionId} evidenceIds`)
  assertNonBlank(result.reason, `quality criterion verdict ${result.criterionId} reason`)
}

function assertStringArray(value: unknown, name: string): asserts value is readonly string[] {
  if (!isStringArray(value)) {
    throw new Error(`${name} must contain non-blank strings`)
  }
}

function calculateEvidenceCoverage(criteria: readonly QualityCriterion[], results: readonly CriterionVerdict[]): number {
  const required = criteria.filter(criterion => criterion.required)
  if (required.length === 0) return 1
  return roundScore(results.filter(result => required.some(criterion => criterion.id === result.criterionId)
    && result.status === 'pass').length / required.length)
}

function calculateArbitrationScore(results: readonly CriterionVerdict[], review: ArtifactReview | null): number {
  const criterionScore = results.length === 0
    ? 0
    : results.reduce((total, result) => total + statusScore(result.status), 0) / results.length
  if (review === null) return roundScore(criterionScore)
  return roundScore((criterionScore + artifactReviewScore(review)) / 2)
}

/** Combine the technical score with supplied perceptual reviews for arbitration. */
function artifactReviewScore(review: ArtifactReview): number {
  validateArtifactReview(review)
  const perceptual = artifactPerceptualScores(review)
  if (perceptual.length === 0) return review.score.overall
  const perceptualScore = perceptual.reduce((total, score) => total + score, 0) / perceptual.length
  return roundScore((review.score.overall + perceptualScore) / 2)
}

function artifactPerceptualScore(review: ArtifactReview): number | undefined {
  const scores = artifactPerceptualScores(review)
  if (scores.length === 0) return undefined
  return roundScore(scores.reduce((total, score) => total + score, 0) / scores.length)
}

function artifactPerceptualScores(review: ArtifactReview): number[] {
  return [review.firstImpression?.score, review.delight?.score]
    .filter((score): score is number => score !== undefined)
}

function artifactVerificationBlockerFor(
  contract: QualityContract,
  review: ArtifactReview | null,
  verifier: ArtifactVerifier | undefined,
): string | undefined {
  if (review === null) return undefined
  if (contract.artifactVerification === 'advisory') return undefined
  if (verifier === undefined) {
    return 'artifact byte verifier is missing'
  }
  let verification: ArtifactVerification | null
  try {
    verification = verifier.verify(review.artifact)
  } catch (error: unknown) {
    return `artifact byte verification failed: ${errorMessage(error)}`
  }
  if (verification === null) return 'artifact bytes are unavailable for verification'
  try {
    validateArtifactVerification(verification)
  } catch (error: unknown) {
    return `artifact byte verification is invalid: ${errorMessage(error)}`
  }
  if (verification.artifactId !== review.artifact.artifactId
    || verification.path !== review.artifact.path
    || verification.declaredHash !== review.artifact.hash) {
    return 'artifact byte verification does not describe the reviewed artifact'
  }
  if (!verification.matches) return 'artifact bytes do not match the declared hash'
  if (review.artifact.bytes !== undefined && review.artifact.bytes !== verification.bytes) {
    return 'artifact byte count does not match the declared metadata'
  }
  return undefined
}

function statusScore(status: QualityCriterionStatus): number {
  return { pass: 100, partial: 50, unverified: 0, stale: 0, blocked: 0, fail: 0 }[status]
}

function isCurrent(record: EvidenceRecord, workspaceRevision: string): boolean {
  return record.freshness === 'fresh' && record.workspaceRevision === workspaceRevision
}

function conflict(
  id: string,
  criterionId: string,
  evidenceIds: readonly EvidenceId[],
  type: EvidenceConflict['type'],
  description: string,
  blocking: boolean,
): EvidenceConflict {
  return {
    id: ConflictId(id), criterionId, evidenceIds, type, status: 'open', blocking, description,
  }
}

/** Merge derived and accepted explicit conflicts without hiding active blockers. */
function mergeConflicts(...lists: readonly (readonly EvidenceConflict[])[]): EvidenceConflict[] {
  const merged = new Map<string, EvidenceConflict>()
  for (const list of lists) for (const conflictRecord of list) merged.set(String(conflictRecord.id), conflictRecord)
  return [...merged.values()]
}

/** Keep a caller resolution from suppressing a still-detected blocking conflict. */
function acceptedConflictRecords(
  detected: readonly EvidenceConflict[],
  supplied: readonly EvidenceConflict[],
): readonly EvidenceConflict[] {
  const detectedById = new Map(detected.map(conflictRecord => [String(conflictRecord.id), conflictRecord]))
  return supplied.filter((conflictRecord) => {
    const current = detectedById.get(String(conflictRecord.id))
    return !(current?.status === 'open' && current.blocking)
  })
}

/**
 * Validate one criterion independently of a complete quality contract.
 * @param criterion - criterion to validate.
 */
export function validateQualityCriterion(criterion: QualityCriterion): void {
  if (!isRecord(criterion)) throw new Error('quality criterion is required')
  assertNonBlank(criterion.id, 'criterion id')
  assertNonBlank(criterion.description, `criterion ${criterion.id} description`)
  if (typeof criterion.required !== 'boolean') throw new Error(`criterion ${criterion.id} required must be boolean`)
  if (!['functional', 'reliability', 'performance', 'security', 'visual', 'ux', 'gameplay', 'content', 'accessibility', 'maintainability', 'integration', 'artifact_quality'].includes(criterion.category)) throw new Error(`criterion ${criterion.id} has invalid category`)
  if (!['info', 'low', 'medium', 'high', 'critical'].includes(criterion.severity)) throw new Error(`criterion ${criterion.id} has invalid severity`)
  if (!isArray(criterion.verificationMethods) || criterion.verificationMethods.length === 0) throw new Error(`criterion ${criterion.id} requires verificationMethods`)
  if (criterion.verificationMethods.some(method => !VERIFICATION_METHODS.has(method))) throw new Error(`criterion ${criterion.id} has an invalid verification method`)
  if (!isArray(criterion.requiredEvidence)) throw new Error(`criterion ${criterion.id} requiredEvidence must be an array`)
  for (const method of criterion.requiredEvidence) {
    if (!VERIFICATION_METHODS.has(method)) throw new Error(`criterion ${criterion.id} has an invalid required evidence method ${method}`)
    if (!criterion.verificationMethods.includes(method)) throw new Error(`criterion ${criterion.id} requires undeclared evidence method ${method}`)
  }
  if (!['unverified', 'partial', 'pass', 'fail', 'stale', 'blocked'].includes(criterion.status)) throw new Error(`criterion ${criterion.id} has invalid status`)
  if (!EVIDENCE_CONFIDENCES.has(criterion.confidence)) throw new Error(`criterion ${criterion.id} has invalid confidence`)
}

function validateArtifactScore(score: ArtifactQualityScore): void {
  if (!isRecord(score) || !ARTIFACT_PROFILES.has(score.profile)) throw new Error('quality artifact score has an invalid profile')
  if (!EVIDENCE_CONFIDENCES.has(score.confidence)) throw new Error('quality artifact score has invalid confidence')
  if (!isRecord(score.dimensions)) throw new Error('quality artifact score dimensions are required')
  if (!isArray(score.missingDimensions)) throw new Error('quality artifact score missingDimensions must be an array')
  const knownDimensions = new Set(Object.keys(DEFAULT_ARTIFACT_WEIGHTS))
  const missingDimensions = new Set<string>()
  for (const dimension of score.missingDimensions) {
    if (typeof dimension !== 'string' || !knownDimensions.has(dimension)) {
      throw new Error(`quality artifact score has an unknown missing dimension ${dimension}`)
    }
    if (missingDimensions.has(dimension)) throw new Error(`quality artifact score repeats missing dimension ${dimension}`)
    missingDimensions.add(dimension)
  }
  for (const dimension of Object.keys(score.dimensions)) {
    if (!knownDimensions.has(dimension)) throw new Error(`quality artifact score has an unknown dimension ${dimension}`)
  }
  for (const dimension of Object.keys(DEFAULT_ARTIFACT_WEIGHTS) as QualityDimension[]) {
    const value: unknown = score.dimensions[dimension]
    if (value !== null && value !== undefined) {
      if (typeof value !== 'number') throw new Error(`artifact dimension ${dimension} must be a number or null`)
      assertScore(value, `artifact dimension ${dimension}`)
    }
    if (score.missingDimensions.includes(dimension) !== (value === null || value === undefined)) {
      throw new Error(`artifact score dimension ${dimension} does not match missingDimensions`)
    }
  }
  if (typeof score.complete !== 'boolean' || score.complete !== (score.missingDimensions.length === 0)) throw new Error('artifact score completeness is inconsistent')
  assertScore(score.overall, 'artifact score overall')
  const dimensions: Partial<Record<QualityDimension, number>> = {}
  for (const dimension of Object.keys(DEFAULT_ARTIFACT_WEIGHTS) as QualityDimension[]) {
    const value: unknown = score.dimensions[dimension]
    if (typeof value === 'number') dimensions[dimension] = value
  }
  const expected = scoreArtifact(score.profile, dimensions, score.confidence)
  if (qualityStateHash(expected.dimensions) !== qualityStateHash(score.dimensions)
    || qualityStateHash(expected.missingDimensions) !== qualityStateHash(score.missingDimensions)
    || expected.complete !== score.complete
    || expected.overall !== score.overall) {
    throw new Error('artifact score aggregate fields do not match its dimensions')
  }
}

function validateCriticFinding(finding: CriticFinding): void {
  if (!isRecord(finding)) throw new Error('quality critic finding is required')
  assertNonBlank(finding.id, 'quality critic finding id')
  if (finding.criterionId !== undefined) assertNonBlank(finding.criterionId, `quality finding ${finding.id} criterionId`)
  if (!['info', 'low', 'medium', 'high', 'critical'].includes(finding.severity)) throw new Error(`quality finding ${finding.id} has invalid severity`)
  if (typeof finding.blocking !== 'boolean' || typeof finding.resolved !== 'boolean') throw new Error(`quality finding ${finding.id} lifecycle flags must be boolean`)
  assertNonBlank(finding.description, `quality finding ${finding.id} description`)
}

function validatePerceptualScore(
  score: FirstImpressionScore | ArtifactDelightScore,
  fields: readonly string[],
): void {
  if (!isRecord(score)) throw new Error('quality perceptual score is required')
  const values = score as unknown as Record<string, unknown>
  for (const field of fields) assertScore(values[field] as number, `perceptual score ${field}`)
  assertScore(score.score, 'perceptual score')
  const expected = roundScore(fields.reduce((sum, field) => sum + (values[field] as number), 0) / fields.length)
  if (score.score !== expected) throw new Error('perceptual score aggregate does not match its dimensions')
}

function requiresPerceptualReview(profile: ArtifactProfile): boolean {
  return profile === 'web_application' || profile === 'desktop_application'
    || profile === 'game' || profile === 'design_artifact'
}

function validateConvergenceAnalysis(analysis: ConvergenceAnalysis): void {
  if (!isRecord(analysis)) throw new Error('quality convergence analysis is required')
  if (!['converging', 'regression', 'plateau', 'oscillating', 'local-optimum', 'runaway', 'insufficient-data'].includes(analysis.state)) {
    throw new Error('quality convergence state is invalid')
  }
  assertNonBlank(analysis.reason, 'quality convergence reason')
  if (!['continue', 'change-subsystem', 'rollback', 'reduce-scope', 'checkpoint', 'stop'].includes(analysis.nextAction)) {
    throw new Error('quality convergence nextAction is invalid')
  }
  if (typeof analysis.localOptimumDetected !== 'boolean') throw new Error('quality convergence localOptimumDetected must be boolean')
}

function meetsQualityTier(tier: QualityTier, score: number): boolean {
  return score >= {
    prototype: 0,
    functional: 50,
    production: 75,
    premium: 85,
    state_of_the_art: 90,
    triple_A: 95,
  }[tier]
}

/**
 * Hash a JSON-compatible quality state with recursively sorted object keys.
 * @param value - JSON-compatible state to hash.
 * @returns the deterministic SHA-256 state hash.
 */
export function qualityStateHash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

/**
 * Recompute the attested fact hash from a folded quality snapshot.
 * @param snapshot - folded quality state whose durable facts are certified.
 * @returns the deterministic hash of the attested quality facts.
 */
export function qualitySnapshotStateHash(snapshot: QualityRunSnapshot): string {
  return qualityStateHash({
    runId: snapshot.runId,
    goal: snapshot.goal,
    ...snapshot.goalId === undefined ? {} : { goalId: snapshot.goalId },
    ...snapshot.goalRevision === undefined ? {} : { goalRevision: snapshot.goalRevision },
    revisionEpoch: snapshot.revisionEpoch,
    workspaceRevision: snapshot.workspaceRevision,
    contract: snapshot.contract,
    capabilities: snapshot.capabilities,
    claims: snapshot.claims,
    staleClaimIds: snapshot.staleClaimIds,
    observations: snapshot.observations,
    staleObservationIds: snapshot.staleObservationIds,
    criteria: snapshot.criteria,
    evidence: snapshot.evidence,
    conflicts: snapshot.conflicts,
    critics: snapshot.critics,
    rounds: snapshot.rounds,
    artifactReview: snapshot.artifactReview,
  })
}

/**
 * Verify that an attestation still describes the supplied folded snapshot.
 * @param attestation - durable completion attestation to verify.
 * @param snapshot - current folded quality snapshot.
 * @param artifactVerifier - optional host-owned verifier for required artifact bytes.
 * @returns whether the attestation exactly matches current state.
 */
export function verifyCompletionAttestation(
  attestation: CompletionAttestation,
  snapshot: QualityRunSnapshot,
  artifactVerifier?: ArtifactVerifier,
): boolean {
  try {
    validateCompletionAttestation(attestation)
    if (snapshot.attestation === null || snapshot.attestation.attestationId !== attestation.attestationId) return false
    if (snapshot.arbitration === null) return false
    const recomputedStateHash = qualitySnapshotStateHash(snapshot)
    if (snapshot.stateHash !== recomputedStateHash) return false
    if (attestation.goal !== snapshot.goal
      || attestation.qualityRunId !== snapshot.runId
      || attestation.workspaceRevision !== snapshot.workspaceRevision
      || attestation.stopReason !== snapshot.stopReason
      || attestation.sourceStateHash !== recomputedStateHash
      || attestation.criterionSetRevision !== qualityStateHash(snapshot.contract.criteria)
      || attestation.artifactRevision !== (snapshot.artifactReview?.artifact.hash ?? null)) return false
    const snapshotStopReason: unknown = snapshot.stopReason
    if (snapshotStopReason === null || !isCompletableQualityStopReason(snapshotStopReason)) return false
    if (attestation.arbiterVersion !== ARBITER_VERSION) return false
    const arbitration = snapshot.arbitration
    const recomputed = new FinalArbiter(artifactVerifier).arbitrate(arbitrationInputFromSnapshot(snapshot, arbitration.requestedBlockers))
    if (qualityStateHash(recomputed) !== qualityStateHash(arbitration)) return false
    if (attestation.verdict !== arbitration.verdict
      || attestation.qualityScore !== arbitration.qualityScore
      || attestation.arbiterDecision !== arbitration.arbiterDecision
      || qualityStateHash(attestation.criterionResults) !== qualityStateHash(arbitration.criterionResults)
      || qualityStateHash(attestation.evidenceIds) !== qualityStateHash(arbitration.evidenceIds)
      || qualityStateHash(attestation.conflictIds) !== qualityStateHash(arbitration.conflictIds)
      || qualityStateHash(attestation.findingIds) !== qualityStateHash(arbitration.findingIds)
      || qualityStateHash(attestation.unresolvedRisks) !== qualityStateHash(arbitration.unresolvedRisks)
      || qualityStateHash(attestation.blockers) !== qualityStateHash(arbitration.blockers)
      || qualityStateHash(attestation.criticSignoffs) !== qualityStateHash(arbitration.criticSignoffs)) return false
    return attestation.evidenceIds.every(id => snapshot.evidence.some(record => record.id === id))
  } catch {
    return false
  }
}

/**
 * Project one folded quality run for read-only clients.
 * @param snapshot - validated quality state reconstructed from durable events.
 * @param artifactVerifier - optional verifier used to recheck strict artifact bytes.
 * @returns a compact status and scorecard projection.
 */
export function projectQualitySnapshot(
  snapshot: QualityRunSnapshot,
  artifactVerifier?: ArtifactVerifier,
): import('./types.ts').QualityRunProjection {
  const hasValidAttestation = snapshot.attestation !== null
    && snapshot.stopReason !== null
    && isCompletableQualityStopReason(snapshot.stopReason)
    && verifyCompletionAttestation(snapshot.attestation, snapshot, artifactVerifier)
  const status: import('./types.ts').QualityProjectionStatus = snapshot.stopReason === null
    ? 'incomplete'
    : hasValidAttestation ? 'complete' : 'inconclusive'
  const nextAction = status === 'complete'
    ? 'complete'
    : snapshot.stopReason !== null
      ? 'inspect quality attestation'
      : nextQualityAction(snapshot)
  return deepFreeze({
    status,
    runId: snapshot.runId,
    verdict: snapshot.arbitration?.verdict ?? null,
    qualityScore: snapshot.arbitration?.qualityScore ?? null,
    evidenceCoverage: snapshot.arbitration?.evidenceCoverage ?? null,
    blockers: Object.freeze([...(snapshot.arbitration?.blockers ?? [])]),
    staleEvidenceCount: snapshot.evidence.filter(record => record.freshness === 'stale').length,
    openConflictCount: snapshot.conflicts.filter(conflict => conflict.status === 'open').length,
    stopReason: snapshot.stopReason,
    nextAction,
    attestation: snapshot.attestation,
  })
}

function validateBudget(budget: ContextBudget): void {
  if (!Number.isSafeInteger(budget.maxInputTokens) || budget.maxInputTokens <= 0) throw new Error('maxInputTokens must be a positive safe integer')
  const fields: readonly (keyof Omit<ContextBudget, 'maxInputTokens'>)[] = ['operationalTokens', 'conversationTokens', 'evidenceTokens', 'toolResultTokens']
  const total = fields.reduce((sum, field) => {
    const value = budget[field]
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${field} must be a non-negative safe integer`)
    return sum + value
  }, 0)
  if (total > budget.maxInputTokens) throw new Error('context category budgets exceed maxInputTokens')
}

function assertFourScores(input: Record<string, number>): void {
  for (const [name, value] of Object.entries(input)) assertScore(value, name)
}

function assertScore(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error(`${name} must be between 0 and 100`)
}

function assertNonBlank(value: unknown, name: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${name} must be a non-empty string`)
}

function assertTimestamp(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a non-negative safe integer`)
}

function assertStopReason(reason: QualityStopReason): void {
  const value: unknown = reason
  const validReasons = [
    'COMPLETED', 'QUALITY_BAR_REACHED', 'RESOURCE_LIMIT', 'BLOCKED_BY_ENVIRONMENT',
    'PLATEAU', 'MAX_ROUNDS', 'USER_CANCELLED', 'INFRA_FAILURE', 'UNRECOVERABLE_FAILURE',
  ]
  if (typeof value !== 'string' || !validReasons.includes(value)) {
    throw new Error(`quality stop reason ${String(value)} is invalid`)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isArray(value: unknown): boolean {
  return Array.isArray(value)
}

function isStringArray(value: unknown): value is readonly string[] {
  return isArray(value)
    && (value as readonly unknown[]).every(item => typeof item === 'string' && item.trim().length > 0)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (typeof value === 'bigint') return `${value}n`
  if (typeof value === 'symbol' || typeof value === 'function') return value.toString()
  if (typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}

function hashesMatch(declaredHash: string, computedHex: string): boolean {
  const normalized = declaredHash.toLowerCase()
  return normalized === computedHex.toLowerCase()
    || normalized === `sha256:${computedHex.toLowerCase()}`
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
  return value
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    quality: QualityRuntime
  }
}

/**
 * Quality service definition. The local provider persists every mutation as a
 * session event; alternate providers may use a different durable ledger while
 * preserving the same replay and arbitration semantics.
 */
export abstract class QualityRuntime extends Service {
  constructor(ctx: Context) {
    if (new.target === QualityRuntime) throw new Error('@deepseek-ai/dsh-quality is the quality service definition; load a provider such as @deepseek-ai/dsh-quality-local')
    super(ctx, 'quality')
  }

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
}

export default QualityRuntime
