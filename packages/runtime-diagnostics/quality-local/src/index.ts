/**
 * Session-backed local provider for `ctx.quality`. Every accepted mutation is
 * an append-only quality event; snapshots are rebuilt from those events after
 * a process restart, so an in-memory cache never becomes the source of truth.
 *
 * @module @deepseek-ai/dsh-quality-local
 */

import { randomUUID } from 'node:crypto'
import {
  ARBITER_VERSION,
  arbitrationInputFromSnapshot,
  FileArtifactVerifier,
  FinalArbiter,
  QualityRuntime,
  analyzeConvergence,
  detectEvidenceConflicts,
  deriveCriterionVerdict,
  nextQualityAction,
  qualityStateHash,
  validateCapabilitySnapshot,
  validateClaim,
  validateArtifactReview,
  validateArbitrationResult,
  validateCompletionAttestation,
  validateCriticReview,
  validateEvidenceRecord,
  validateEvidenceConflict,
  validateObservation,
  validateQualityContract,
  validateQualityCriterion,
  validateRoundMetrics,
  validateQualityStopReason,
  verifyCompletionAttestation,
  isCompletableQualityStopReason,
} from '@deepseek-ai/dsh-quality'
import Schema from '@deepseek-ai/schemastery'
import type {
  ArbitrationResult,
  ArtifactReview,
  CapabilitySnapshot,
  Claim,
  CompletionAttestation,
  CriticReview,
  EvidenceConflict,
  EvidenceRecord,
  Observation,
  QualityCriterion,
  QualityGoalId,
  QualityRunId,
  QualityRunRequest,
  QualityRunSnapshot,
  RoundMetrics,
  OperationalEvent,
  QualityContract,
  QualityStopReason,
} from '@deepseek-ai/dsh-quality'
import type { ArtifactVerifier } from '@deepseek-ai/dsh-quality'
import { AttestationId, QualityRunId as makeQualityRunId } from '@deepseek-ai/dsh-quality'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'

interface MutableRun {
  readonly runId: QualityRunId
  readonly goal: string
  readonly goalId?: QualityGoalId
  readonly goalRevision?: number
  revisionEpoch: number
  workspaceRevision: string
  contract: QualityContract
  capabilities: CapabilitySnapshot
  readonly claims: Map<string, Claim>
  readonly staleClaimIds: Set<Claim['id']>
  readonly observations: Map<string, Observation>
  readonly staleObservationIds: Set<Observation['id']>
  readonly criteria: Map<string, QualityCriterion>
  readonly evidence: Map<string, EvidenceRecord>
  readonly conflicts: Map<string, EvidenceConflict>
  readonly critics: Map<string, CriticReview>
  readonly rounds: Map<number, RoundMetrics>
  readonly operational: OperationalEvent[]
  artifactReview: ArtifactReview | null
  arbitration: ArbitrationResult | null
  attestation: CompletionAttestation | null
  stopReason: QualityStopReason | null
}

interface QualityState {
  readonly runs: Map<string, MutableRun>
}

/** Configuration for local artifact byte verification. */
export interface Config {
  /** Base directory for relative artifact references. */
  readonly artifactRoot?: string
}

/** Schema for the local provider's artifact verifier root. */
export const Config: Schema<Config> = Schema.object({
  artifactRoot: Schema.string(),
})

/** Local event-sourced quality provider. */
export class LocalQualityRuntime extends QualityRuntime {
  static Config: Schema<Config> = Config

  private readonly cache = new WeakMap<Session, { seq: number; state: QualityState }>()
  private readonly arbiter: FinalArbiter
  private readonly artifactVerifier: ArtifactVerifier

  /**
   * Create the session-backed provider.
   * @param ctx - Cordis context that owns the provider.
   * @param config - local artifact-root configuration.
   */
  constructor(ctx: import('@deepseek-ai/cordis').Context, config: Config = {}) {
    super(ctx)
    const verifier: ArtifactVerifier = new FileArtifactVerifier(config.artifactRoot)
    this.artifactVerifier = verifier
    this.arbiter = new FinalArbiter(verifier)
  }

  createRun(session: Session, request: QualityRunRequest): QualityRunId {
    validateQualityContract(request.contract)
    validateCapabilitySnapshot(request.capabilities)
    assertNonBlank(request.goal, 'goal')
    if (request.goalId !== undefined) assertNonBlank(request.goalId, 'goalId')
    if (request.goalId !== undefined) assertPositiveInteger(request.goalRevision, 'goalRevision')
    if (request.goalId === undefined && request.goalRevision !== undefined) throw new Error('goalRevision requires goalId')
    assertNonBlank(request.workspaceRevision, 'workspaceRevision')
    if (request.capabilities.workspaceRevision !== request.workspaceRevision) {
      throw new Error('quality capability snapshot revision does not match the run revision')
    }
    const runId = makeQualityRunId(randomUUID())
    session.append('quality/run-start', {
      runId,
      goal: request.goal,
      ...request.goalId === undefined ? {} : { goalId: request.goalId },
      ...request.goalRevision === undefined ? {} : { goalRevision: request.goalRevision },
      workspaceRevision: request.workspaceRevision,
      contract: request.contract,
      capabilities: request.capabilities,
    })
    return runId
  }

  list(session: Session): readonly QualityRunSnapshot[] {
    const state = this.stateFor(session)
    return Object.freeze([...state.runs.values()].map(run => this.snapshot(run)))
  }

  get(session: Session, runId: QualityRunId): QualityRunSnapshot {
    const run = this.expect(this.stateFor(session), runId)
    return this.snapshot(run)
  }

  updateRevision(session: Session, runId: QualityRunId, workspaceRevision: string, capabilities: CapabilitySnapshot): void {
    assertNonBlank(workspaceRevision, 'workspaceRevision')
    validateCapabilitySnapshot(capabilities)
    if (capabilities.workspaceRevision !== workspaceRevision) {
      throw new Error('quality capability snapshot revision does not match the new workspace revision')
    }
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    if (run.workspaceRevision === workspaceRevision && sameJson(run.capabilities, capabilities)) return
    session.append('quality/revision', { runId, workspaceRevision, capabilities })
  }

  recordClaim(session: Session, runId: QualityRunId, claim: Claim): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateClaim(claim)
    assertCriterionReferences(run, claim.criterionIds, `quality claim ${String(claim.id)}`)
    if (claim.workspaceRevision !== run.workspaceRevision) throw new Error(`quality claim ${String(claim.id)} is stale for the current workspace revision`)
    const existing = run.claims.get(String(claim.id))
    if (existing !== undefined) {
      if (sameJson(existing, claim)) return
      throw new Error(`quality claim ${String(claim.id)} already exists with different content`)
    }
    session.append('quality/claim', { runId, claim })
  }

  recordObservation(session: Session, runId: QualityRunId, observation: Observation): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateObservation(observation)
    if (observation.workspaceRevision !== run.workspaceRevision) throw new Error(`quality observation ${String(observation.id)} is stale for the current workspace revision`)
    const existing = run.observations.get(String(observation.id))
    if (existing !== undefined) {
      if (sameJson(existing, observation)) return
      throw new Error(`quality observation ${String(observation.id)} already exists with different content`)
    }
    session.append('quality/observation', { runId, observation })
  }

  recordCriterion(session: Session, runId: QualityRunId, criterion: QualityCriterion, justification?: string): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateQualityCriterion(criterion)
    const existing = run.criteria.get(criterion.id)
    if (existing !== undefined) {
      if (sameJson(existing, criterion)) return
      assertNonBlank(justification, `criterion ${criterion.id} revision justification`)
    } else if (run.criteria.size > 0) {
      assertNonBlank(justification, `criterion ${criterion.id} revision justification`)
    }
    session.append('quality/criterion', {
      runId,
      criterion,
      ...justification === undefined ? {} : { justification },
    })
  }

  recordEvidence(session: Session, runId: QualityRunId, evidence: EvidenceRecord): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateEvidenceRecord(evidence)
    if (evidence.workspaceRevision !== run.workspaceRevision || evidence.freshness !== 'fresh') {
      throw new Error(`quality evidence ${String(evidence.id)} is not fresh for the current workspace revision`)
    }
    assertEvidenceReferences(run, evidence)
    const existing = run.evidence.get(String(evidence.id))
    if (existing !== undefined) {
      if (sameJson(existing, evidence)) return
      throw new Error(`quality evidence ${String(evidence.id)} already exists with different content`)
    }
    session.append('quality/evidence', { runId, evidence })
  }

  /**
   * Append one explicit conflict that cites folded criteria and evidence.
   * @param session - session that owns the quality events.
   * @param runId - quality run receiving the conflict.
   * @param conflictRecord - conflict record to append.
   */
  recordConflict(session: Session, runId: QualityRunId, conflictRecord: EvidenceConflict): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    assertConflict(run, conflictRecord)
    const existing = run.conflicts.get(String(conflictRecord.id))
    if (existing !== undefined) {
      if (sameJson(existing, conflictRecord)) return
      if (canResolveConflict(existing, conflictRecord)) {
        session.append('quality/conflict', { runId, conflict: conflictRecord })
        return
      }
      throw new Error(`quality conflict ${String(conflictRecord.id)} already exists with different content`)
    }
    if (conflictRecord.status === 'resolved') {
      throw new Error(`quality conflict ${String(conflictRecord.id)} cannot be resolved before it is opened`)
    }
    session.append('quality/conflict', { runId, conflict: conflictRecord })
  }

  recordCritic(session: Session, runId: QualityRunId, critic: CriticReview): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateCriticReview(critic)
    if (critic.workspaceRevision !== run.workspaceRevision) throw new Error(`quality critic ${critic.id} is stale for the current workspace revision`)
    assertCriticReferences(run, critic)
    const existing = run.critics.get(critic.id)
    if (existing !== undefined) {
      if (sameJson(existing, critic)) return
      throw new Error(`quality critic ${critic.id} already exists with different content`)
    }
    session.append('quality/critic', { runId, critic })
  }

  recordRound(session: Session, runId: QualityRunId, metrics: RoundMetrics): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    assertRound(run, metrics)
    if (run.rounds.has(metrics.round)) throw new Error(`quality round ${metrics.round} already exists`)
    const latest = [...run.rounds.keys()].at(-1)
    if (latest !== undefined && metrics.round <= latest) throw new Error('quality rounds must be appended in increasing order')
    session.append('quality/round', { runId, metrics })
    // Resource limits are terminal facts, not planner suggestions. Append the
    // measured round first so replay retains the measurement that caused the
    // stop, then append the non-completable stop marker from the refreshed
    // folded state.
    const projected = [...run.rounds.values(), metrics]
    if (analyzeConvergence(projected, run.contract.convergence).state === 'runaway') {
      this.stop(session, runId, 'RESOURCE_LIMIT')
    }
  }

  reviewArtifact(session: Session, runId: QualityRunId, review: ArtifactReview): void {
    const run = this.expect(this.stateFor(session), runId)
    assertRunOpen(run)
    validateArtifactReview(review)
    if (review.workspaceRevision !== run.workspaceRevision) throw new Error('quality artifact review is stale for the current workspace revision')
    if (review.score.profile !== run.contract.profile) throw new Error('quality artifact profile does not match the quality contract')
    if (run.artifactReview !== null && sameJson(run.artifactReview, review)) return
    session.append('quality/artifact-review', { runId, review })
  }

  arbitrate(session: Session, runId: QualityRunId, blockers: readonly string[] = []): ArbitrationResult {
    const run = this.expect(this.stateFor(session), runId)
    const current = this.snapshot(run)
    if (current.arbitration !== null) {
      // The persisted result is a function of both folded facts and caller
      // blockers. Refusing a different blocker set prevents a stale result
      // from being presented as the answer to a new arbitration request.
      arbitrationInputFromSnapshot(current, blockers)
      if (!sameJson(current.arbitration.requestedBlockers, blockers)) {
        throw new Error(`quality arbitration for ${String(runId)} already exists for a different blocker set`)
      }
      return current.arbitration
    }
    assertRunOpen(run)
    const result = this.arbiter.arbitrate(arbitrationInputFromSnapshot(current, blockers))
    session.append('quality/arbitration', { runId, result })
    return result
  }

  nextAction(session: Session, runId: QualityRunId): string {
    return nextQualityAction(this.get(session, runId))
  }

  issueAttestation(session: Session, runId: QualityRunId): CompletionAttestation {
    let current = this.snapshot(this.expect(this.stateFor(session), runId))
    let arbitration = current.arbitration
    if (current.stopReason !== null) {
      if (!isCompletableQualityStopReason(current.stopReason)) {
        throw new Error(`cannot issue completion attestation after ${current.stopReason}`)
      }
      if (current.attestation === null) {
        throw new Error(`cannot issue completion attestation after ${current.stopReason} without a durable attestation`)
      }
      return current.attestation
    }
    if (arbitration === null) arbitration = this.arbitrate(session, runId)
    current = this.snapshot(this.expect(this.stateFor(session), runId))
    if (current.stopReason !== null) {
      throw new Error(`cannot issue completion attestation after ${current.stopReason}`)
    }
    if (arbitration.verdict !== 'PASS' && arbitration.verdict !== 'CONDITIONAL_PASS') {
      throw new Error(`cannot issue completion attestation for ${arbitration.verdict}`)
    }
    if (current.attestation !== null) {
      if (current.attestation.stopReason !== 'COMPLETED') {
        throw new Error(`quality attestation requests unsupported stop reason ${current.attestation.stopReason}`)
      }
      this.stop(session, runId, 'COMPLETED')
      const stopped = this.snapshot(this.expect(this.stateFor(session), runId))
      if (stopped.attestation === null) throw new Error('quality stop lost the pending attestation')
      return stopped.attestation
    }
    const attestation: CompletionAttestation = {
      attestationId: AttestationId(randomUUID()),
      goal: current.goal,
      qualityRunId: current.runId,
      workspaceRevision: current.workspaceRevision,
      artifactRevision: current.artifactReview?.artifact.hash ?? null,
      criterionSetRevision: qualityStateHash(current.contract.criteria),
      sourceStateHash: current.stateHash,
      arbiterVersion: ARBITER_VERSION,
      verdict: arbitration.verdict,
      qualityScore: arbitration.qualityScore,
      criterionResults: arbitration.criterionResults,
      evidenceIds: arbitration.evidenceIds,
      conflictIds: arbitration.conflictIds,
      findingIds: arbitration.findingIds,
      unresolvedRisks: arbitration.unresolvedRisks,
      blockers: arbitration.blockers,
      criticSignoffs: arbitration.criticSignoffs,
      arbiterDecision: arbitration.arbiterDecision,
      stopReason: 'COMPLETED',
      completedAt: Date.now(),
    }
    session.append('quality/attestation', { runId, attestation })
    this.stop(session, runId, 'COMPLETED')
    const stopped = this.snapshot(this.expect(this.stateFor(session), runId))
    if (stopped.attestation === null) throw new Error('quality stop lost the completion attestation')
    return stopped.attestation
  }

  stop(session: Session, runId: QualityRunId, reason: QualityStopReason): void {
    const run = this.expect(this.stateFor(session), runId)
    validateQualityStopReason(reason)
    if (run.stopReason === reason) return
    if (run.stopReason !== null) throw new Error(`quality run ${String(runId)} already stopped as ${run.stopReason}`)
    if (isCompletableQualityStopReason(reason)) {
      if (run.attestation === null) throw new Error(`quality run ${String(runId)} requires a completion attestation before ${reason}`)
      if (run.attestation.stopReason !== reason) throw new Error(`quality run ${String(runId)} attestation stop reason does not match ${reason}`)
    } else if (run.attestation !== null) {
      throw new Error(`quality run ${String(runId)} already has a completion attestation`)
    }
    session.append('quality/stop', { runId, reason })
  }

  recordOperational(session: Session, runId: QualityRunId, event: OperationalEvent): void {
    const run = this.expect(this.stateFor(session), runId)
    assertOperational(event)
    if (event.revision !== run.workspaceRevision) {
      throw new Error(`quality operational event ${event.id} is stale for workspace revision ${run.workspaceRevision}`)
    }
    const previous = run.operational.at(-1)
    if (previous !== undefined && event.at < previous.at) {
      throw new Error(`quality operational event ${event.id} is older than ${previous.id}`)
    }
    if (run.operational.some(previous => previous.id === event.id)) {
      throw new Error(`quality operational event ${event.id} already exists`)
    }
    session.append('quality/operational', { runId, event })
  }

  /** Rebuild a session's quality state from the authoritative event log. */
  private stateFor(session: Session): QualityState {
    const cached = this.cache.get(session)
    if (cached?.seq === session.seq) return cached.state
    const state = foldQualityEvents(session.events)
    this.cache.set(session, { seq: session.seq, state })
    return state
  }

  private expect(state: QualityState, runId: QualityRunId): MutableRun {
    const run = state.runs.get(String(runId))
    if (run === undefined) throw new Error(`unknown quality run ${String(runId)}`)
    return run
  }

  private snapshot(run: MutableRun): QualityRunSnapshot {
    return snapshotQualityRun(run, this.arbiter, this.artifactVerifier)
  }
}

/**
 * Fold quality events without constructing a Cordis provider.
 * @param events - validated session events to replay.
 * @param config - artifact-root configuration for strict attestation checks.
 * @returns immutable quality snapshots in durable run order.
 */
export function projectQualityEvents(
  events: readonly SessionEvent[],
  config: Config = {},
): readonly QualityRunSnapshot[] {
  const verifier: ArtifactVerifier = new FileArtifactVerifier(config.artifactRoot)
  const arbiter = new FinalArbiter(verifier)
  const state = foldQualityEvents(events)
  return Object.freeze([...state.runs.values()].map(run => snapshotQualityRun(run, arbiter, verifier)))
}

function snapshotQualityRun(
  run: MutableRun,
  arbiter: FinalArbiter,
  artifactVerifier: ArtifactVerifier,
): QualityRunSnapshot {
  const explicit = [...run.conflicts.values()]
  const detected = detectEvidenceConflicts(
    [...run.criteria.values()],
    [...run.evidence.values()],
    run.workspaceRevision,
    run.artifactReview?.artifact.hash ?? null,
  )
  const conflicts = mergeConflicts(detected, explicit)
  const evidence = Object.freeze([...run.evidence.values()])
  const criteria = Object.freeze([...run.criteria.values()].map(criterion => ({
    ...criterion,
    status: deriveCriterionVerdict(criterion, evidence, conflicts, run.workspaceRevision).status,
  })))
  const rounds = Object.freeze([...run.rounds.values()])
  const stateHash = stateHashForRun(run, conflicts, evidence)
  const snapshot = deepFreeze({
    runId: run.runId,
    goal: run.goal,
    ...run.goalId === undefined ? {} : { goalId: run.goalId },
    ...run.goalRevision === undefined ? {} : { goalRevision: run.goalRevision },
    revisionEpoch: run.revisionEpoch,
    workspaceRevision: run.workspaceRevision,
    contract: run.contract,
    capabilities: run.capabilities,
    claims: Object.freeze([...run.claims.values()]),
    staleClaimIds: Object.freeze([...run.staleClaimIds]),
    observations: Object.freeze([...run.observations.values()]),
    staleObservationIds: Object.freeze([...run.staleObservationIds]),
    criteria,
    evidence,
    conflicts: Object.freeze(conflicts),
    critics: Object.freeze([...run.critics.values()]),
    rounds,
    artifactReview: run.artifactReview,
    arbitration: run.arbitration,
    operational: Object.freeze([...run.operational]),
    convergence: rounds.length === 0 ? null : analyzeConvergence(rounds, run.contract.convergence),
    stopReason: run.stopReason,
    stateHash,
    attestation: run.attestation,
  })
  if (snapshot.arbitration !== null) {
    const expected = arbiter.arbitrate(
      arbitrationInputFromSnapshot(snapshot, snapshot.arbitration.requestedBlockers),
    )
    if (qualityStateHash(expected) !== qualityStateHash(snapshot.arbitration)) {
      throw new Error(`quality arbitration for ${String(run.runId)} does not match the current folded evidence`)
    }
  }
  if (snapshot.attestation !== null && snapshot.stopReason !== null
    && !verifyCompletionAttestation(snapshot.attestation, snapshot, artifactVerifier)) {
    throw new Error(`quality attestation for ${String(run.runId)} does not match the folded state`)
  }
  return snapshot
}

/** Reconstruct all quality runs and reject duplicate or malformed identities. */
function foldQualityEvents(events: readonly SessionEvent[]): QualityState {
  const runs = new Map<string, MutableRun>()
  for (const event of events) {
    switch (event.type) {
      case 'quality/run-start': {
        const data = event.data
        const key = String(data.runId)
        assertNonBlank(data.runId, 'quality run id')
        if (runs.has(key)) throw new Error(`quality log repeats run ${key}`)
        assertNonBlank(data.goal, 'quality goal')
        if (data.goalId !== undefined) assertNonBlank(data.goalId, 'quality goal id')
        if (data.goalId !== undefined) assertPositiveInteger(data.goalRevision, 'quality goal revision')
        if (data.goalId === undefined && data.goalRevision !== undefined) throw new Error('quality goal revision requires goalId')
        assertNonBlank(data.workspaceRevision, 'quality workspace revision')
        validateQualityContract(data.contract)
        validateCapabilitySnapshot(data.capabilities)
        if (data.capabilities.workspaceRevision !== data.workspaceRevision) {
          throw new Error(`quality run ${key} capability snapshot revision does not match the run revision`)
        }
        const criteria = new Map(data.contract.criteria.map(criterion => [criterion.id, criterion]))
        runs.set(key, {
          runId: data.runId,
          goal: data.goal,
          ...data.goalId === undefined ? {} : { goalId: data.goalId },
          ...data.goalRevision === undefined ? {} : { goalRevision: data.goalRevision },
          revisionEpoch: 0,
          workspaceRevision: data.workspaceRevision,
          contract: data.contract,
          capabilities: data.capabilities,
          claims: new Map(),
          staleClaimIds: new Set(),
          observations: new Map(),
          staleObservationIds: new Set(),
          criteria,
          evidence: new Map(),
          conflicts: new Map(),
          critics: new Map(),
          rounds: new Map(),
          operational: [],
          artifactReview: null,
          arbitration: null,
          attestation: null,
          stopReason: null,
        })
        break
      }
      case 'quality/claim': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const claim = event.data.claim
        validateClaim(claim)
        assertCriterionReferences(run, claim.criterionIds, `quality claim ${String(claim.id)}`)
        if (claim.workspaceRevision !== run.workspaceRevision) throw new Error(`quality claim ${String(claim.id)} is stale for the current workspace revision`)
        const key = String(claim.id)
        if (run.claims.has(key)) throw new Error(`quality log repeats claim ${key}`)
        run.claims.set(key, claim)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/observation': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const observation = event.data.observation
        validateObservation(observation)
        if (observation.workspaceRevision !== run.workspaceRevision) throw new Error(`quality observation ${String(observation.id)} is stale for the current workspace revision`)
        const key = String(observation.id)
        if (run.observations.has(key)) throw new Error(`quality log repeats observation ${key}`)
        run.observations.set(key, observation)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/revision': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        assertNonBlank(event.data.workspaceRevision, 'quality workspace revision')
        validateCapabilitySnapshot(event.data.capabilities)
        if (event.data.capabilities.workspaceRevision !== event.data.workspaceRevision) {
          throw new Error('quality capability snapshot revision does not match the new workspace revision')
        }
        for (const claimId of run.claims.keys()) run.staleClaimIds.add(claimId as Claim['id'])
        for (const observationId of run.observations.keys()) run.staleObservationIds.add(observationId as Observation['id'])
        for (const [evidenceId, evidence] of run.evidence) {
          run.evidence.set(evidenceId, { ...evidence, freshness: 'stale' })
        }
        run.revisionEpoch += 1
        run.workspaceRevision = event.data.workspaceRevision
        run.capabilities = event.data.capabilities
        run.rounds.clear()
        run.conflicts.clear()
        run.artifactReview = null
        run.critics.clear()
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/criterion': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        validateQualityCriterion(event.data.criterion)
        const previous = run.criteria.get(event.data.criterion.id)
        if (run.criteria.size > 0 && (previous === undefined || !sameJson(previous, event.data.criterion))) {
          assertNonBlank(event.data.justification, `criterion ${event.data.criterion.id} revision justification`)
          invalidateRunFacts(run)
        }
        run.criteria.set(event.data.criterion.id, event.data.criterion)
        run.contract = { ...run.contract, criteria: [...run.criteria.values()] }
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/evidence': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const evidence = event.data.evidence
        validateEvidenceRecord(evidence)
        if (evidence.workspaceRevision !== run.workspaceRevision || evidence.freshness !== 'fresh') {
          throw new Error(`quality evidence ${String(evidence.id)} is not fresh for the current workspace revision`)
        }
        assertEvidenceReferences(run, evidence)
        const key = String(evidence.id)
        if (run.evidence.has(key)) throw new Error(`quality log repeats evidence ${key}`)
        run.evidence.set(key, evidence)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/conflict': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const conflictRecord = event.data.conflict
        assertConflict(run, conflictRecord)
        const key = String(conflictRecord.id)
        const existing = run.conflicts.get(key)
        if (existing !== undefined) {
          if (canResolveConflict(existing, conflictRecord)) {
            run.conflicts.set(key, conflictRecord)
            run.arbitration = null
            run.attestation = null
            break
          }
          throw new Error(`quality log repeats conflict ${key}`)
        }
        if (conflictRecord.status === 'resolved') {
          throw new Error(`quality conflict ${key} cannot be resolved before it is opened`)
        }
        run.conflicts.set(key, conflictRecord)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/critic': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const critic = event.data.critic
        validateCriticReview(critic)
        if (critic.workspaceRevision !== run.workspaceRevision) throw new Error(`quality critic ${critic.id} is stale for the current workspace revision`)
        assertCriticReferences(run, critic)
        if (run.critics.has(critic.id)) throw new Error(`quality log repeats critic ${critic.id}`)
        run.critics.set(critic.id, critic)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/round': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        const metrics = event.data.metrics
        assertRound(run, metrics)
        if (run.rounds.has(metrics.round)) throw new Error(`quality log repeats round ${metrics.round}`)
        run.rounds.set(metrics.round, metrics)
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/artifact-review': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        validateArtifactReview(event.data.review)
        if (event.data.review.workspaceRevision !== run.workspaceRevision) throw new Error('quality artifact review is stale for the current workspace revision')
        if (event.data.review.score.profile !== run.contract.profile) throw new Error('quality artifact profile does not match the quality contract')
        let invalidatedEvidence = false
        for (const [evidenceId, evidence] of run.evidence) {
          if (evidence.artifactHash !== null && evidence.artifactHash !== event.data.review.artifact.hash) {
            run.evidence.set(evidenceId, { ...evidence, freshness: 'stale' })
            invalidatedEvidence = true
          }
        }
        if (invalidatedEvidence || (run.artifactReview !== null && !sameJson(run.artifactReview, event.data.review))) run.critics.clear()
        run.artifactReview = event.data.review
        run.arbitration = null
        run.attestation = null
        break
      }
      case 'quality/arbitration': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        if (run.arbitration !== null) throw new Error(`quality log repeats arbitration for ${String(run.runId)}`)
        validateArbitrationResult(event.data.result)
        run.arbitration = event.data.result
        run.attestation = null
        break
      }
      case 'quality/attestation': {
        const run = expectFoldRun(runs, event.data.runId)
        assertRunOpen(run)
        if (run.attestation !== null) throw new Error(`quality log repeats attestation for ${String(run.runId)}`)
        const attestation = event.data.attestation
        validateCompletionAttestation(attestation)
        if (run.arbitration === null) throw new Error('quality attestation requires an arbitration result')
        assertAttestationMatchesRun(run, attestation)
        run.attestation = attestation
        break
      }
      case 'quality/stop': {
        const run = expectFoldRun(runs, event.data.runId)
        validateQualityStopReason(event.data.reason)
        if (run.stopReason !== null) throw new Error(`quality log repeats stop for ${String(run.runId)}`)
        if (isCompletableQualityStopReason(event.data.reason)) {
          if (run.attestation === null) throw new Error(`quality run ${String(run.runId)} requires a completion attestation before ${event.data.reason}`)
          if (run.attestation.stopReason !== event.data.reason) throw new Error(`quality run ${String(run.runId)} attestation stop reason does not match ${event.data.reason}`)
        } else if (run.attestation !== null) {
          throw new Error(`quality run ${String(run.runId)} already has a completion attestation`)
        }
        run.stopReason = event.data.reason
        break
      }
      case 'quality/operational': {
        const run = expectFoldRun(runs, event.data.runId)
        assertOperational(event.data.event)
        if (run.operational.some(previous => previous.id === event.data.event.id)) {
          throw new Error(`quality log repeats operational event ${event.data.event.id}`)
        }
        if (event.data.event.revision !== run.workspaceRevision) {
          throw new Error(`quality operational event ${event.data.event.id} is stale for workspace revision ${run.workspaceRevision}`)
        }
        const previous = run.operational.at(-1)
        if (previous !== undefined && event.data.event.at < previous.at) {
          throw new Error(`quality operational event ${event.data.event.id} is older than ${previous.id}`)
        }
        run.operational.push(event.data.event)
        break
      }
      default:
        break
    }
  }
  return { runs }
}

function expectFoldRun(runs: Map<string, MutableRun>, runId: QualityRunId): MutableRun {
  const run = runs.get(String(runId))
  if (run === undefined) throw new Error(`quality event references unknown run ${String(runId)}`)
  return run
}

function mergeConflicts(...lists: readonly (readonly EvidenceConflict[])[]): EvidenceConflict[] {
  const merged = new Map<string, EvidenceConflict>()
  for (const [index, list] of lists.entries()) {
    for (const conflict of list) {
      const existing = merged.get(String(conflict.id))
      if (index > 0 && existing?.status === 'open' && existing.blocking) continue
      merged.set(String(conflict.id), conflict)
    }
  }
  return [...merged.values()]
}

function stateHashForRun(
  run: MutableRun,
  conflicts: readonly EvidenceConflict[] = mergeConflicts(
    detectEvidenceConflicts(
      [...run.criteria.values()],
      [...run.evidence.values()],
      run.workspaceRevision,
      run.artifactReview?.artifact.hash ?? null,
    ),
    [...run.conflicts.values()],
  ),
  evidence: readonly EvidenceRecord[] = [...run.evidence.values()],
): string {
  const criteria = [...run.criteria.values()].map(criterion => ({
    ...criterion,
    status: deriveCriterionVerdict(criterion, evidence, conflicts, run.workspaceRevision).status,
  }))
  return qualityStateHash({
    runId: run.runId,
    goal: run.goal,
    ...run.goalId === undefined ? {} : { goalId: run.goalId },
    ...run.goalRevision === undefined ? {} : { goalRevision: run.goalRevision },
    revisionEpoch: run.revisionEpoch,
    workspaceRevision: run.workspaceRevision,
    contract: run.contract,
    capabilities: run.capabilities,
    claims: [...run.claims.values()],
    staleClaimIds: [...run.staleClaimIds],
    observations: [...run.observations.values()],
    staleObservationIds: [...run.staleObservationIds],
    criteria,
    evidence,
    conflicts,
    critics: [...run.critics.values()],
    rounds: [...run.rounds.values()],
    artifactReview: run.artifactReview,
    // Operational diagnostics and the terminal marker do not change the facts
    // certified by an attestation.
  })
}

/** Keep a formally stopped quality run immutable; operational diagnostics remain appendable. */
function assertRunOpen(run: MutableRun): void {
  if (run.stopReason !== null) throw new Error(`quality run ${String(run.runId)} is stopped as ${run.stopReason}`)
}

function assertConflict(run: MutableRun, conflictRecord: EvidenceConflict): void {
  validateEvidenceConflict(conflictRecord)
  assertNonBlank(conflictRecord.id, 'quality conflict id')
  if (typeof conflictRecord.criterionId !== 'string' || conflictRecord.criterionId.trim().length === 0) throw new Error(`quality conflict ${String(conflictRecord.id)} criterionId must be non-blank`)
  if (!isArray(conflictRecord.evidenceIds) || conflictRecord.evidenceIds.length === 0) throw new Error(`quality conflict ${String(conflictRecord.id)} must cite evidence`)
  if (!run.criteria.has(conflictRecord.criterionId)) throw new Error(`quality conflict ${String(conflictRecord.id)} references unknown criterion ${conflictRecord.criterionId}`)
  const evidenceIds = new Set<string>()
  for (const evidenceId of conflictRecord.evidenceIds) {
    assertNonBlank(evidenceId, `quality conflict ${String(conflictRecord.id)} evidence id`)
    if (evidenceIds.has(evidenceId)) throw new Error(`quality conflict ${String(conflictRecord.id)} repeats evidence ${evidenceId}`)
    evidenceIds.add(evidenceId)
    if (!run.evidence.has(evidenceId)) throw new Error(`quality conflict ${String(conflictRecord.id)} references unknown evidence ${evidenceId}`)
  }
  if (!['contradictory_verdict', 'missing_provenance', 'stale_evidence', 'scope_mismatch', 'artifact_revision_mismatch'].includes(conflictRecord.type)) throw new Error(`quality conflict ${String(conflictRecord.id)} has invalid type`)
  const status: unknown = conflictRecord.status
  if (status !== 'open' && status !== 'resolved') throw new Error(`quality conflict ${String(conflictRecord.id)} has invalid status`)
  if (typeof conflictRecord.blocking !== 'boolean') throw new Error(`quality conflict ${String(conflictRecord.id)} blocking must be boolean`)
  assertNonBlank(conflictRecord.description, `quality conflict ${String(conflictRecord.id)} description`)
  if (conflictRecord.status === 'resolved' && conflictRecord.resolvedBy === undefined) throw new Error(`resolved conflict ${String(conflictRecord.id)} requires resolvedBy`)
}

function canResolveConflict(existing: EvidenceConflict, incoming: EvidenceConflict): boolean {
  return existing.status === 'open' && incoming.status === 'resolved'
    && existing.id === incoming.id
    && existing.criterionId === incoming.criterionId
    && existing.type === incoming.type
    && existing.blocking === incoming.blocking
    && existing.description === incoming.description
    && sameJson(existing.evidenceIds, incoming.evidenceIds)
}

function invalidateRunFacts(run: MutableRun): void {
  for (const claimId of run.claims.keys()) run.staleClaimIds.add(claimId as Claim['id'])
  for (const observationId of run.observations.keys()) run.staleObservationIds.add(observationId as Observation['id'])
  for (const [evidenceId, evidence] of run.evidence) {
    run.evidence.set(evidenceId, { ...evidence, freshness: 'stale' })
  }
  run.critics.clear()
  run.rounds.clear()
}

function assertAttestationMatchesRun(run: MutableRun, attestation: CompletionAttestation): void {
  const arbitration = run.arbitration
  if (arbitration === null) throw new Error('quality attestation requires an arbitration result')
  if (attestation.goal !== run.goal
    || attestation.qualityRunId !== run.runId
    || attestation.workspaceRevision !== run.workspaceRevision
    || attestation.artifactRevision !== (run.artifactReview?.artifact.hash ?? null)
    || attestation.criterionSetRevision !== qualityStateHash([...run.criteria.values()])
    || attestation.verdict !== arbitration.verdict
    || attestation.qualityScore !== arbitration.qualityScore
    || attestation.arbiterVersion !== ARBITER_VERSION
    || attestation.arbiterDecision !== arbitration.arbiterDecision
    || qualityStateHash(attestation.criterionResults) !== qualityStateHash(arbitration.criterionResults)
    || qualityStateHash(attestation.evidenceIds) !== qualityStateHash(arbitration.evidenceIds)
    || qualityStateHash(attestation.conflictIds) !== qualityStateHash(arbitration.conflictIds)
    || qualityStateHash(attestation.findingIds) !== qualityStateHash(arbitration.findingIds)
    || qualityStateHash(attestation.unresolvedRisks) !== qualityStateHash(arbitration.unresolvedRisks)
    || qualityStateHash(attestation.blockers) !== qualityStateHash(arbitration.blockers)
    || qualityStateHash(attestation.criticSignoffs) !== qualityStateHash(arbitration.criticSignoffs)
    || attestation.sourceStateHash !== stateHashForRun(run)) {
    throw new Error(`quality attestation for ${String(run.runId)} does not match the folded state`)
  }
}

/** Require optional evidence provenance references to resolve in this run. */
function assertEvidenceReferences(run: MutableRun, evidence: EvidenceRecord): void {
  for (const claimId of evidence.claimIds ?? []) {
    const claim = run.claims.get(String(claimId))
    if (claim === undefined || run.staleClaimIds.has(claim.id)
      || claim.workspaceRevision !== evidence.workspaceRevision
      || claim.workspaceRevision !== run.workspaceRevision) {
      throw new Error(`quality evidence ${String(evidence.id)} references unknown claim ${String(claimId)}`)
    }
  }
  for (const observationId of evidence.observationIds ?? []) {
    const observation = run.observations.get(String(observationId))
    if (observation === undefined || run.staleObservationIds.has(observation.id)
      || observation.workspaceRevision !== evidence.workspaceRevision
      || observation.workspaceRevision !== run.workspaceRevision) {
      throw new Error(`quality evidence ${String(evidence.id)} references unknown observation ${String(observationId)}`)
    }
  }
}

function assertCriterionReferences(run: MutableRun, criterionIds: readonly string[], owner: string): void {
  for (const criterionId of criterionIds) {
    if (!run.criteria.has(criterionId)) throw new Error(`${owner} references unknown criterion ${criterionId}`)
  }
}

function assertCriticReferences(run: MutableRun, critic: CriticReview): void {
  for (const evidenceId of critic.evidenceIds) {
    const evidence = run.evidence.get(String(evidenceId))
    if (evidence === undefined || !isCurrentEvidence(evidence, run.workspaceRevision)) {
      throw new Error(`quality critic ${critic.id} references stale or unknown evidence ${String(evidenceId)}`)
    }
  }
}

function assertRound(run: MutableRun, metrics: RoundMetrics): void {
  validateRoundMetrics(metrics)
  const latest = [...run.rounds.keys()].at(-1)
  if (latest !== undefined) {
    if (metrics.round !== latest + 1) throw new Error('quality rounds must be appended in consecutive order')
    const previous = run.rounds.get(latest)
    if (previous === undefined) throw new Error('quality round history is inconsistent')
    const expectedDelta = roundScore(metrics.qualityScore - previous.qualityScore)
    if (metrics.scoreDelta !== expectedDelta) throw new Error('quality round scoreDelta must equal the change in qualityScore')
  }
}

function isCurrentEvidence(evidence: EvidenceRecord, workspaceRevision: string): boolean {
  return evidence.freshness === 'fresh' && evidence.workspaceRevision === workspaceRevision
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100
}

function assertOperational(event: OperationalEvent): void {
  assertNonBlank(event.id, 'operational event id')
  if (!['INIT', 'RECOVERY', 'START', 'CHECKPOINT', 'DECISION', 'TEST', 'FAILURE', 'COMPLETE', 'BLOCK', 'REVIEW', 'CORRECTION'].includes(event.type)) throw new Error(`operational event ${event.id} has invalid type`)
  if (!Number.isSafeInteger(event.at) || event.at < 0) throw new Error(`operational event ${event.id} has invalid timestamp`)
  assertNonBlank(event.revision, `operational event ${event.id} revision`)
  assertNonBlank(event.message, `operational event ${event.id} message`)
}

function assertNonBlank(value: unknown, name: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${name} must be a non-empty string`)
}

function isArray(value: unknown): boolean {
  return Array.isArray(value)
}

function assertPositiveInteger(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive safe integer`)
}

function sameJson(left: unknown, right: unknown): boolean {
  return qualityStateHash(left) === qualityStateHash(right)
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
  return value
}

export default LocalQualityRuntime
