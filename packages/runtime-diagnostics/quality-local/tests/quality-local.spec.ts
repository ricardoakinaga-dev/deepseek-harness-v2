import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SessionId, Session, SessionStore } from '@deepseek-ai/dsh-session'
import {
  ArtifactId as QualityArtifactId,
  CAPABILITY_NAMES,
  ClaimId as QualityClaimId,
  ConflictId as QualityConflictId,
  createCapabilitySnapshot,
  EvidenceId as QualityEvidenceId,
  ObservationId as QualityObservationId,
  scoreArtifact,
  verifyCompletionAttestation,
} from '@deepseek-ai/dsh-quality'
import { ExecutionId, finishExecution, startExecution } from '@deepseek-ai/dsh-execution-result'
import type {
  ArtifactReference,
  ArtifactReview,
  Claim,
  CriticReview,
  EvidenceRecord,
  Observation,
  QualityContract,
  QualityCriterion,
  QualityRunId,
} from '@deepseek-ai/dsh-quality'
import LocalQualityRuntime, {
  projectQualityEvents,
  type Config as QualityLocalConfig,
} from '@deepseek-ai/dsh-quality-local'

const dimensions = {
  correctness: 100,
  reliability: 100,
  performance: 100,
  maintainability: 100,
  security: 100,
  usability: 100,
  accessibility: 100,
  product_coherence: 100,
  visual: 100,
  polish: 100,
  completeness: 100,
}

function criterion(id = 'correctness'): QualityCriterion {
  return {
    id,
    category: 'functional',
    description: 'The implementation behaves as specified.',
    required: true,
    severity: 'critical',
    verificationMethods: ['unit'],
    requiredEvidence: ['unit'],
    status: 'unverified',
    confidence: 'high',
  }
}

function qualityContract(
  convergence?: QualityContract['convergence'],
  requiredCriticRoles?: QualityContract['requiredCriticRoles'],
): QualityContract {
  return {
    profile: 'software_library',
    criteria: [criterion()],
    minimumScore: 90,
    artifactVerification: 'advisory',
    ...convergence === undefined ? {} : { convergence },
    ...requiredCriticRoles === undefined ? {} : { requiredCriticRoles },
  }
}

function capabilities(revision = 'rev-1', snapshotId = `cap-${revision}`) {
  return createCapabilitySnapshot(revision, Object.fromEntries(CAPABILITY_NAMES.map(name => [name, {
    available: true,
    reason: 'test probe',
    verifiedAt: 1,
  }])), 1, snapshotId)
}

function artifact(hash = 'artifact-1'): ArtifactReference {
  return {
    artifactId: QualityArtifactId('artifact-1'),
    kind: 'report',
    path: '/tmp/quality-report.json',
    hash,
    summaries: { semantic: 'complete report' },
  }
}

function evidence(hash = 'artifact-1', id = 'evidence-1', workspaceRevision = 'rev-1'): EvidenceRecord {
  const execution = finishExecution(startExecution('pnpm exec vitest run', 90, ExecutionId(`execution-${id}`)), {
    finishedAt: 100,
    exitCode: 0,
  })
  return {
    id: QualityEvidenceId(id),
    executionId: execution.executionId,
    execution,
    criterionIds: ['correctness'],
    evidenceType: 'unit',
    producer: 'vitest',
    workspaceRevision,
    artifactHash: hash,
    generatedAt: 100,
    command: 'pnpm exec vitest run',
    exitCode: 0,
    result: 'pass',
    confidence: 'high',
    artifacts: [artifact(hash)],
    freshness: 'fresh',
  }
}

function critic(workspaceRevision = 'rev-1', evidenceId = 'evidence-1'): CriticReview {
  return {
    id: 'independent-critic',
    role: 'evidence-integrity',
    producer: 'reviewer-b',
    workspaceRevision,
    independent: true,
    result: 'pass',
    findings: [],
    evidenceIds: [QualityEvidenceId(evidenceId)],
  }
}

function review(hash = 'artifact-1', workspaceRevision = 'rev-1'): ArtifactReview {
  return {
    artifact: artifact(hash),
    reviewer: 'artifact-director',
    workspaceRevision,
    reviewedAt: 100,
    score: scoreArtifact('software_library', dimensions, 'high'),
  }
}

async function setup(config: QualityLocalConfig = {}): Promise<{ ctx: Context; session: Session }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(LocalQualityRuntime, config)
  return { ctx, session: Session.create(SessionId('quality-local-test')) }
}

function start(ctx: Context, session: Session): QualityRunId {
  return ctx.quality.createRun(session, {
    goal: 'validate the quality runtime',
    workspaceRevision: 'rev-1',
    contract: qualityContract(),
    capabilities: capabilities(),
  })
}

function startWithContract(ctx: Context, session: Session, contract: QualityContract): QualityRunId {
  return ctx.quality.createRun(session, {
    goal: 'validate the quality runtime',
    workspaceRevision: 'rev-1',
    contract,
    capabilities: capabilities(),
  })
}

describe('LocalQualityRuntime', () => {
  it('persists required critic roles with the run and enforces them after replay', async () => {
    const { ctx, session } = await setup()
    const runId = startWithContract(ctx, session, qualityContract(undefined, ['architecture', 'evidence-integrity']))
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, {
      ...critic(),
      id: 'architecture-critic',
      role: 'architecture',
    })

    expect(session.events[0]).toMatchObject({
      type: 'quality/run-start',
      data: { contract: { requiredCriticRoles: ['architecture', 'evidence-integrity'] } },
    })
    expect(ctx.quality.get(session, runId).contract.requiredCriticRoles)
      .toEqual(['architecture', 'evidence-integrity'])

    const replay = Session.create(SessionId('quality-critic-policy-replay'), [...session.events])
    const result = ctx.quality.arbitrate(replay, runId)
    expect(replay.events[0]).toMatchObject({
      type: 'quality/run-start',
      data: { contract: { requiredCriticRoles: ['architecture', 'evidence-integrity'] } },
    })
    expect(ctx.quality.get(replay, runId).contract.requiredCriticRoles)
      .toEqual(['architecture', 'evidence-integrity'])
    expect(result.verdict).toBe('BLOCKED')
    expect(result.blockers).toContain('required independent critic role evidence-integrity is missing')
  })

  it('persists arbitration separately and issues only a completable attestation', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    ctx.quality.recordOperational(session, runId, {
      id: 'start-1', type: 'START', at: 100, revision: 'rev-1', message: 'quality run started',
    })

    const arbitration = ctx.quality.arbitrate(session, runId)
    expect(arbitration.verdict).toBe('PASS')
    expect(() => ctx.quality.arbitrate(session, runId, ['new external blocker']))
      .toThrow('different blocker set')
    expect(session.events.map(event => event.type)).toEqual([
      'quality/run-start', 'quality/evidence', 'quality/artifact-review',
      'quality/critic', 'quality/operational', 'quality/arbitration',
    ])
    const attestation = ctx.quality.issueAttestation(session, runId)
    expect(session.events.map(event => event.type).slice(-2)).toEqual([
      'quality/attestation', 'quality/stop',
    ])
    const snapshot = ctx.quality.get(session, runId)
    expect(attestation.verdict).toBe('PASS')
    expect(snapshot.arbitration).toEqual(arbitration)
    expect(snapshot.operational).toHaveLength(1)
    expect(snapshot.stopReason).toBe('COMPLETED')
    expect(attestation.stopReason).toBe('COMPLETED')
    expect(verifyCompletionAttestation(attestation, snapshot)).toBe(true)
    expect(snapshot.stateHash).toBe(attestation.sourceStateHash)

    ctx.quality.recordOperational(session, runId, {
      id: 'complete-1', type: 'COMPLETE', at: 101, revision: 'rev-1', message: 'quality attestation issued',
    })
    const withDiagnostic = ctx.quality.get(session, runId)
    expect(withDiagnostic.stateHash).toBe(snapshot.stateHash)
    expect(verifyCompletionAttestation(attestation, withDiagnostic)).toBe(true)

    const tampered = {
      ...withDiagnostic,
      arbitration: { ...arbitration, qualityScore: 0 },
    }
    expect(verifyCompletionAttestation(attestation, tampered)).toBe(false)
    expect(verifyCompletionAttestation(attestation, {
      ...withDiagnostic,
      stopReason: 'QUALITY_BAR_REACHED',
    })).toBe(false)
  })

  it('keeps claims and observations separate and requires durable provenance references', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    const claim: Claim = {
      id: QualityClaimId('claim-1'),
      criterionIds: ['correctness'],
      producer: 'agent-a',
      statement: 'The implementation should pass the unit check.',
      workspaceRevision: 'rev-1',
      createdAt: 100,
      status: 'verified',
    }
    const observation: Observation = {
      id: QualityObservationId('observation-1'),
      source: 'test-runner',
      producer: 'vitest',
      subject: 'unit suite',
      workspaceRevision: 'rev-1',
      observedAt: 101,
      facts: { exitCode: 0 },
    }
    ctx.quality.recordClaim(session, runId, claim)
    ctx.quality.recordObservation(session, runId, observation)
    expect(ctx.quality.get(session, runId).criteria[0]?.status).toBe('unverified')
    expect(() => {
      ctx.quality.recordEvidence(session, runId, {
        ...evidence('missing-provenance-ref', 'pass'),
        claimIds: [QualityClaimId('missing-claim')],
      })
    }).toThrow('references unknown claim missing-claim')

    ctx.quality.recordEvidence(session, runId, {
      ...evidence('claim-backed', 'pass'),
      claimIds: [claim.id],
      observationIds: [observation.id],
    })
    const snapshot = ctx.quality.get(session, runId)
    expect(snapshot.claims).toEqual([claim])
    expect(snapshot.observations).toEqual([observation])
    expect(snapshot.evidence[0]?.claimIds).toEqual([claim.id])
    expect(snapshot.criteria[0]?.status).toBe('pass')
  })

  it('applies cumulative convergence limits across the complete round history', async () => {
    const { ctx, session } = await setup()
    const runId = startWithContract(ctx, session, qualityContract({ maxTotalToolCalls: 9 }))
    ctx.quality.recordRound(session, runId, {
      round: 1,
      openBlockers: 0,
      openMajors: 0,
      newFindings: 0,
      regressions: 0,
      qualityScore: 50,
      perceptualScore: 50,
      evidenceCoverage: 1,
      toolCalls: 5,
      tokenUsage: 5,
      wallClockMs: 5,
      scoreDelta: 0,
      changesBySubsystem: {},
    })
    ctx.quality.recordRound(session, runId, {
      round: 2,
      openBlockers: 0,
      openMajors: 0,
      newFindings: 0,
      regressions: 0,
      qualityScore: 50,
      perceptualScore: 50,
      evidenceCoverage: 1,
      toolCalls: 5,
      tokenUsage: 5,
      wallClockMs: 5,
      scoreDelta: 0,
      changesBySubsystem: {},
    })
    expect(ctx.quality.get(session, runId).convergence).toMatchObject({
      state: 'runaway',
      nextAction: 'reduce-scope',
    })
    expect(ctx.quality.get(session, runId).stopReason).toBe('RESOURCE_LIMIT')
    expect(() => { ctx.quality.recordRound(session, runId, {
      round: 3,
      openBlockers: 0,
      openMajors: 0,
      newFindings: 0,
      regressions: 0,
      qualityScore: 50,
      perceptualScore: 50,
      evidenceCoverage: 1,
      toolCalls: 1,
      tokenUsage: 1,
      wallClockMs: 1,
      scoreDelta: 0,
      changesBySubsystem: {},
    }) }).toThrow('stopped as RESOURCE_LIMIT')
    expect(ctx.quality.nextAction(session, runId)).toBe('reduce-scope')
  })

  it('starts convergence history over after a workspace revision change', async () => {
    const { ctx, session } = await setup()
    const runId = startWithContract(ctx, session, qualityContract())
    ctx.quality.recordRound(session, runId, {
      round: 1,
      openBlockers: 0,
      openMajors: 0,
      newFindings: 0,
      regressions: 0,
      qualityScore: 50,
      perceptualScore: 50,
      evidenceCoverage: 1,
      toolCalls: 1,
      tokenUsage: 1,
      wallClockMs: 1,
      scoreDelta: 0,
      changesBySubsystem: {},
    })
    ctx.quality.updateRevision(session, runId, 'rev-2', capabilities('rev-2'))
    const revised = ctx.quality.get(session, runId)
    expect(revised.rounds).toEqual([])
    expect(revised.convergence).toBeNull()
    ctx.quality.recordRound(session, runId, {
      round: 1,
      openBlockers: 0,
      openMajors: 0,
      newFindings: 0,
      regressions: 0,
      qualityScore: 60,
      perceptualScore: 60,
      evidenceCoverage: 1,
      toolCalls: 1,
      tokenUsage: 1,
      wallClockMs: 1,
      scoreDelta: 0,
      changesBySubsystem: {},
    })
    expect(ctx.quality.get(session, runId).rounds[0]?.round).toBe(1)
  })

  it('requires explicit conflicts to cite folded criteria and evidence', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    const conflict = {
      id: QualityConflictId('conflict-1'),
      criterionId: 'correctness',
      evidenceIds: [QualityEvidenceId('evidence-1')],
      type: 'stale_evidence' as const,
      status: 'open' as const,
      blocking: true,
      description: 'The evidence must be rerun.',
    }
    ctx.quality.recordConflict(session, runId, conflict)
    expect(ctx.quality.get(session, runId).conflicts).toEqual([conflict])
    expect(() => {
      ctx.quality.recordConflict(session, runId, {
        ...conflict,
        id: QualityConflictId('conflict-unknown-evidence'),
        evidenceIds: [QualityEvidenceId('missing-evidence')],
      })
    }).toThrow('references unknown evidence missing-evidence')
    expect(() => {
      ctx.quality.recordConflict(session, runId, {
        ...conflict,
        id: QualityConflictId('conflict-unknown-criterion'),
        criterionId: 'missing-criterion',
      })
    }).toThrow('references unknown criterion missing-criterion')
  })

  it('resolves an explicit conflict by appending a status transition', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    const open = {
      id: QualityConflictId('resolvable-conflict'),
      criterionId: 'correctness',
      evidenceIds: [QualityEvidenceId('evidence-1')],
      type: 'stale_evidence' as const,
      status: 'open' as const,
      blocking: true,
      description: 'The evidence must be rerun.',
    }
    expect(() => {
      ctx.quality.recordConflict(session, runId, { ...open, status: 'resolved', resolvedBy: 'reviewer-b' })
    }).toThrow('cannot be resolved before it is opened')
    ctx.quality.recordConflict(session, runId, open)
    expect(ctx.quality.get(session, runId).criteria[0]?.status).toBe('blocked')
    const resolved = { ...open, status: 'resolved' as const, resolvedBy: 'reviewer-b' }
    ctx.quality.recordConflict(session, runId, resolved)
    expect(ctx.quality.get(session, runId).conflicts).toEqual([resolved])
    expect(ctx.quality.get(session, runId).criteria[0]?.status).toBe('pass')
  })

  it('does not allow a successful stop before its durable attestation', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    expect(() => { ctx.quality.stop(session, runId, 'COMPLETED') })
      .toThrow('requires a completion attestation')
    expect(session.events.map(event => event.type)).toEqual(['quality/run-start'])
  })

  it('binds operational recovery events to revision and append order', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordOperational(session, runId, {
      id: 'operation-1', type: 'START', at: 100, revision: 'rev-1', message: 'started',
    })
    expect(() => { ctx.quality.recordOperational(session, runId, {
      id: 'operation-old', type: 'CHECKPOINT', at: 99, revision: 'rev-1', message: 'old',
    }) }).toThrow('older than operation-1')
    expect(() => { ctx.quality.recordOperational(session, runId, {
      id: 'operation-stale', type: 'CHECKPOINT', at: 101, revision: 'rev-2', message: 'stale',
    }) }).toThrow('stale for workspace revision rev-1')
  })

  it('requires justification for criterion changes and invalidates a prior decision', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    ctx.quality.arbitrate(session, runId)
    const changed = { ...criterion(), confidence: 'medium' as const }
    expect(() => { ctx.quality.recordCriterion(session, runId, changed) }).toThrow('revision justification')
    ctx.quality.recordCriterion(session, runId, changed, 'tighten confidence after independent review')
    expect(ctx.quality.get(session, runId).arbitration).toBeNull()
    expect(ctx.quality.get(session, runId).contract.criteria[0]?.confidence).toBe('medium')
  })

  it('invalidates artifact-bound evidence when the reviewed artifact changes', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence('artifact-1'))
    ctx.quality.reviewArtifact(session, runId, review('artifact-1'))
    ctx.quality.recordCritic(session, runId, critic())
    ctx.quality.reviewArtifact(session, runId, review('artifact-2'))
    const stale = ctx.quality.get(session, runId)
    expect(stale.evidence[0]?.freshness).toBe('stale')
    expect(stale.critics).toEqual([])
    expect(stale.criteria[0]?.status).toBe('blocked')
    ctx.quality.recordEvidence(session, runId, evidence('artifact-2', 'evidence-2'))
    expect(ctx.quality.get(session, runId).criteria[0]?.status).toBe('pass')
  })

  it('replays the same durable terminal state and rejects post-attestation mutation', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    const attestation = ctx.quality.issueAttestation(session, runId)
    const before = ctx.quality.get(session, runId)
    const replay = Session.create(SessionId('quality-replay'), [...session.events])
    const replayed = ctx.quality.get(replay, runId)
    expect(replayed.stateHash).toBe(before.stateHash)
    expect(replayed.attestation).toEqual(attestation)
    expect(replayed.operational).toEqual(before.operational)
    const projected = projectQualityEvents(replay.events)
    expect(projected).toHaveLength(1)
    expect(projected[0]?.attestation).toEqual(attestation)
    expect(verifyCompletionAttestation(attestation, { ...before, stateHash: 'forged-state-hash' })).toBe(false)

    const duplicateBefore = session.seq
    expect(() => { ctx.quality.recordEvidence(session, runId, evidence()) }).toThrow('stopped as COMPLETED')
    expect(session.seq).toBe(duplicateBefore)
    expect(ctx.quality.get(session, runId).attestation).toEqual(attestation)
  })

  it('rechecks strict artifact bytes while replaying a completed run', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-quality-local-artifact-'))
    try {
      const path = join(root, 'report.json')
      writeFileSync(path, '{"ok":true}\n')
      const hash = createHash('sha256').update(readFileSync(path)).digest('hex')
      const { ctx, session } = await setup({ artifactRoot: root })
      const runId = startWithContract(ctx, session, {
        ...qualityContract(),
        artifactVerification: 'required',
      })
      const artifactReference: ArtifactReference = {
        ...artifact(hash),
        path,
        bytes: readFileSync(path).byteLength,
      }
      const executionEvidence = evidence(hash)
      ctx.quality.recordEvidence(session, runId, {
        ...executionEvidence,
        artifacts: [artifactReference],
      })
      ctx.quality.reviewArtifact(session, runId, { ...review(hash), artifact: artifactReference })
      ctx.quality.recordCritic(session, runId, critic())
      const attestation = ctx.quality.issueAttestation(session, runId)
      const replay = Session.create(SessionId('quality-local-strict-replay'), [...session.events])
      expect(ctx.quality.get(replay, runId).attestation).toEqual(attestation)

      writeFileSync(path, '{"ok":false}\n')
      expect(() => ctx.quality.get(replay, runId)).toThrow(/does not match (?:the folded state|the current folded evidence)/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('resumes safely when the process ends between attestation and terminal stop', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    const attestation = ctx.quality.issueAttestation(session, runId)
    const interrupted = Session.create(SessionId('quality-interrupted'), session.events.slice(0, -1))
    expect(ctx.quality.get(interrupted, runId)).toMatchObject({ stopReason: null, attestation })
    const resumed = ctx.quality.issueAttestation(interrupted, runId)
    expect(resumed).toEqual(attestation)
    expect(ctx.quality.get(interrupted, runId).stopReason).toBe('COMPLETED')
  })

  it('makes revision and malformed-event paths fail closed', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    ctx.quality.updateRevision(session, runId, 'rev-2', capabilities('rev-2'))
    const revised = ctx.quality.get(session, runId)
    expect(revised.criteria[0]?.status).toBe('blocked')
    expect(revised.conflicts.some(conflict => conflict.type === 'stale_evidence')).toBe(true)
    expect(() => ctx.quality.issueAttestation(session, runId)).toThrow('cannot issue completion attestation')

    const duplicateSeed = [...session.events, {
      ...session.events[0]!,
      seq: session.events.length,
    }]
    const malformed = Session.create(SessionId('malformed-quality'), duplicateSeed)
    expect(() => ctx.quality.get(malformed, runId)).toThrow('repeats run')
  })

  it('does not revive evidence or provenance references when a revision label is reused', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    const claim: Claim = {
      id: QualityClaimId('revision-claim'),
      criterionIds: ['correctness'],
      producer: 'agent-a',
      statement: 'The first revision is correct.',
      workspaceRevision: 'rev-1',
      createdAt: 100,
      status: 'verified',
    }
    const observation: Observation = {
      id: QualityObservationId('revision-observation'),
      source: 'test-runner',
      producer: 'vitest',
      subject: 'first revision',
      workspaceRevision: 'rev-1',
      observedAt: 100,
      facts: { exitCode: 0 },
    }
    ctx.quality.recordClaim(session, runId, claim)
    ctx.quality.recordObservation(session, runId, observation)
    ctx.quality.recordEvidence(session, runId, {
      ...evidence('artifact-1', 'revision-evidence-1'),
      claimIds: [claim.id],
      observationIds: [observation.id],
    })
    ctx.quality.updateRevision(session, runId, 'rev-2', capabilities('rev-2'))
    expect(ctx.quality.get(session, runId).revisionEpoch).toBe(1)
    expect(ctx.quality.get(session, runId).conflicts.some(conflict => conflict.type === 'stale_evidence' && conflict.blocking)).toBe(true)
    expect(() => {
      ctx.quality.recordEvidence(session, runId, {
        ...evidence('artifact-1', 'revision-evidence-forged', 'rev-2'),
        claimIds: [claim.id],
        observationIds: [observation.id],
      })
    }).toThrow('unknown claim')

    ctx.quality.recordEvidence(session, runId, evidence('artifact-1', 'revision-evidence-2', 'rev-2'))
    expect(ctx.quality.get(session, runId).criteria[0]?.status).toBe('pass')
    expect(ctx.quality.get(session, runId).conflicts.filter(conflict => conflict.type === 'stale_evidence').every(conflict => !conflict.blocking)).toBe(true)

    ctx.quality.updateRevision(session, runId, 'rev-1', capabilities('rev-1', 'cap-return'))
    const returned = ctx.quality.get(session, runId)
    expect(returned.revisionEpoch).toBe(2)
    expect(returned.evidence.filter(item => item.freshness === 'fresh')).toHaveLength(0)
    ctx.quality.recordEvidence(session, runId, evidence('artifact-1', 'revision-evidence-3', 'rev-1'))
    const replacement = ctx.quality.get(session, runId)
    expect(replacement.criteria[0]?.status).toBe('pass')
    expect(replacement.evidence.filter(item => item.freshness === 'fresh').map(item => item.id)).toEqual([QualityEvidenceId('revision-evidence-3')])
  })

  it('rejects durable quality facts appended after a formal stop', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.stop(session, runId, 'RESOURCE_LIMIT')
    session.append('quality/claim', {
      runId,
      claim: {
        id: QualityClaimId('post-stop-claim'),
        criterionIds: ['correctness'],
        producer: 'forged-replay',
        statement: 'This event must not reopen the run.',
        workspaceRevision: 'rev-1',
        createdAt: 100,
        status: 'verified',
      },
    })
    expect(() => ctx.quality.get(session, runId)).toThrow('stopped as RESOURCE_LIMIT')
  })

  it('rejects a tampered durable arbitration event during replay', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, review())
    ctx.quality.recordCritic(session, runId, critic())
    ctx.quality.arbitrate(session, runId)
    const tamperedEvents = session.events.map(event => event.type === 'quality/arbitration'
      ? { ...event, data: { ...event.data, result: { ...event.data.result, qualityScore: 0 } } }
      : event)
    const tampered = Session.create(SessionId('tampered-arbitration'), tamperedEvents)
    expect(() => ctx.quality.get(tampered, runId)).toThrow('does not match the current folded evidence')
  })

  it('does not attest an incomplete artifact review', async () => {
    const { ctx, session } = await setup()
    const runId = start(ctx, session)
    ctx.quality.recordEvidence(session, runId, evidence())
    ctx.quality.reviewArtifact(session, runId, {
      ...review(),
      score: scoreArtifact('software_library', { correctness: 100 }),
    })
    ctx.quality.recordCritic(session, runId, critic())
    expect(ctx.quality.arbitrate(session, runId).verdict).toBe('BLOCKED')
    expect(() => ctx.quality.issueAttestation(session, runId)).toThrow('cannot issue completion attestation')
    expect(session.events.some(event => event.type === 'quality/attestation')).toBe(false)
  })
})
