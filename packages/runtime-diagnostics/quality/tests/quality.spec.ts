import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  ARBITER_VERSION,
  CAPABILITY_NAMES,
  ArtifactDirector,
  CapabilityPreflight,
  ContextBudgetController,
  FinalArbiter,
  FileArtifactVerifier,
  analyzeConvergence,
  chooseMultimodalFallback,
  createCapabilitySnapshot,
  detectEvidenceConflicts,
  evidenceFromExecution,
  firstImpressionScore,
  nextQualityAction,
  priorityScore,
  qualityStateHash,
  qualityTierFor,
  scoreArtifact,
  summarizeToolResult,
  validateArtifactReference,
  validateArtifactReview,
  validateArtifactVerification,
  validateClaim,
  validateCompletionAttestation,
  validateEvidenceRecord,
  validateObservation,
  validateQualityContract,
  validateCriticReview,
  validateRoundMetrics,
} from '@deepseek-ai/dsh-quality'
import { ExecutionId, assertExecutionResult, finishExecution, startExecution } from '@deepseek-ai/dsh-execution-result'
import { ArtifactId, EvidenceId } from '@deepseek-ai/dsh-quality'
import type {
  ArtifactReference,
  ArtifactReview,
  CriticReview,
  EvidenceRecord,
  Claim,
  Observation,
  QualityContract,
  QualityCriterion,
  RoundMetrics,
} from '@deepseek-ai/dsh-quality'

function criterion(id: string, required = true): QualityCriterion {
  return {
    id,
    category: 'functional',
    description: `criterion ${id}`,
    required,
    severity: 'high',
    verificationMethods: ['unit'],
    requiredEvidence: ['unit'],
    status: 'unverified',
    confidence: 'high',
  }
}

function contract(...criteria: QualityCriterion[]): QualityContract {
  return { profile: 'software_library', criteria, artifactVerification: 'advisory' }
}

function artifact(hash = 'artifact-hash'): ArtifactReference {
  return {
    artifactId: ArtifactId('artifact-1'),
    kind: 'report',
    path: '/tmp/report.json',
    hash,
    summaries: {},
  }
}

function evidence(
  id: string,
  result: EvidenceRecord['result'],
  workspaceRevision = 'rev-1',
  artifactHash: string | null = 'artifact-hash',
): EvidenceRecord {
  const execution = finishExecution(startExecution('pnpm test', 90, ExecutionId(`execution-${id}`)), {
    finishedAt: 100,
    exitCode: result === 'pass' ? 0 : 1,
  })
  return {
    id: EvidenceId(id),
    executionId: execution.executionId,
    execution,
    criterionIds: ['correctness'],
    evidenceType: 'unit',
    producer: 'vitest',
    workspaceRevision,
    artifactHash,
    generatedAt: 100,
    command: 'pnpm test',
    exitCode: result === 'pass' ? 0 : 1,
    result,
    confidence: 'high',
    artifacts: [artifact(artifactHash ?? 'artifact-hash')],
    freshness: 'fresh',
  }
}

function critic(
  evidenceId = 'correctness-pass',
  role: CriticReview['role'] = 'architecture',
  id = 'architecture-critic',
  producer = 'independent-reviewer',
): CriticReview {
  return {
    id,
    role,
    producer,
    workspaceRevision: 'rev-1',
    independent: true,
    result: 'pass',
    findings: [],
    evidenceIds: [EvidenceId(evidenceId)],
  }
}

function review(): ArtifactReview {
  return {
    artifact: artifact(),
    reviewer: 'product-director',
    workspaceRevision: 'rev-1',
    reviewedAt: 100,
    score: scoreArtifact('software_library', {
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
    }, 'high'),
  }
}

function round(roundNumber: number, scoreDelta: number, changesBySubsystem: Record<string, number> = {}): RoundMetrics {
  return {
    round: roundNumber,
    openBlockers: 0,
    openMajors: 0,
    newFindings: 0,
    regressions: 0,
    qualityScore: 80 + scoreDelta,
    perceptualScore: 80,
    evidenceCoverage: 1,
    toolCalls: 2,
    tokenUsage: 100,
    wallClockMs: 100,
    scoreDelta,
    changesBySubsystem,
  }
}

describe('quality kernel', () => {
  it('requires a complete capability snapshot and keeps unavailable reasons', () => {
    const snapshot = createCapabilitySnapshot('rev-1', Object.fromEntries(CAPABILITY_NAMES.map(name => [name, {
      available: name === 'browser',
      reason: name === 'browser' ? 'verified' : 'not installed',
      verifiedAt: 10,
    }])), 20, 'cap-1')
    expect(Object.keys(snapshot.capabilities)).toHaveLength(CAPABILITY_NAMES.length)
    expect(snapshot.capabilities.browser.available).toBe(true)
    expect(snapshot.capabilities.python.reason).toBe('not installed')
    expect(() => createCapabilitySnapshot('rev-1', {})).toThrow('omitted webSearch')
    expect(() => createCapabilitySnapshot('rev-1', {
      ...Object.fromEntries(CAPABILITY_NAMES.map(name => [name, {
        available: true,
        reason: 'verified',
        verifiedAt: 10,
      }])),
      extra: { available: true, reason: 'unexpected', verifiedAt: 10 },
    } as never)).toThrow('unknown capability')
  })

  it('rejects missing durable identities instead of stringifying undefined', () => {
    expect(() => { validateClaim({ criterionIds: ['correctness'] } as unknown as Claim) }).toThrow('quality claim id')
    expect(() => { validateObservation({ source: 'test' } as unknown as Observation) }).toThrow('quality observation id')
    expect(() => { validateEvidenceRecord({ criterionIds: ['correctness'] } as unknown as EvidenceRecord) }).toThrow('quality evidence id')
    expect(() => { validateArtifactReference({ kind: 'report', path: '/tmp/report', hash: 'hash', summaries: {} } as never) })
      .toThrow('quality artifact id')
    expect(() => { validateCompletionAttestation({} as never) }).toThrow('quality attestation id')
  })

  it('requires host-owned artifact verification for strict contracts and rechecks bytes', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-quality-artifact-'))
    try {
      const path = join(root, 'report.json')
      const bytes = Buffer.from('{"ok":true}\n')
      writeFileSync(path, bytes)
      const digest = createHash('sha256').update(readFileSync(path)).digest('hex')
      const reference = { ...artifact(digest), path, bytes: bytes.byteLength }
      const verifier = new FileArtifactVerifier(root)
      const checked = verifier.verify(reference)
      if (checked === null) throw new Error('expected file verification facts')
      validateArtifactVerification(checked)
      expect(checked.matches).toBe(true)
      expect(checked.bytes).toBe(bytes.byteLength)

      const strictContract = { ...contract(criterion('correctness')), artifactVerification: 'required' as const }
      const result = new FinalArbiter(verifier).arbitrate({
        goal: 'verify artifact bytes',
        contract: strictContract,
        evidence: [evidence('artifact-check', 'pass', 'rev-1', digest)],
        conflicts: [],
        critics: [critic('artifact-check')],
        workspaceRevision: 'rev-1',
        artifactReview: { ...review(), artifact: reference },
        blockers: [],
        convergence: null,
        currentRound: 1,
      })
      expect(result.verdict).toBe('PASS')

      writeFileSync(path, '{"ok":false}\n')
      const changed = new FinalArbiter(verifier).arbitrate({
        goal: 'reject changed artifact bytes',
        contract: strictContract,
        evidence: [evidence('artifact-check', 'pass', 'rev-1', digest)],
        conflicts: [],
        critics: [critic('artifact-check')],
        workspaceRevision: 'rev-1',
        artifactReview: { ...review(), artifact: reference },
        blockers: [],
        convergence: null,
        currentRound: 1,
      })
      expect(changed.verdict).toBe('BLOCKED')
      expect(changed.blockers).toContain('artifact bytes do not match the declared hash')

      const missingVerifier = new FinalArbiter().arbitrate({
        goal: 'reject unverified artifact',
        contract: strictContract,
        evidence: [evidence('artifact-check', 'pass', 'rev-1', digest)],
        conflicts: [],
        critics: [critic('artifact-check')],
        workspaceRevision: 'rev-1',
        artifactReview: { ...review(), artifact: reference },
        blockers: [],
        convergence: null,
        currentRound: 1,
      })
      expect(missingVerifier.verdict).toBe('BLOCKED')
      expect(missingVerifier.blockers).toContain('artifact byte verifier is missing')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('caches unavailable capability probes until the caller invalidates the revision', async () => {
    const preflight = new CapabilityPreflight()
    let checks = 0
    const probe = { check: () => { checks += 1; return { available: false, reason: 'credentials missing' } } }
    const first = await preflight.capture('rev-1', { webSearch: probe }, 10, 'cap-first')
    const second = await preflight.capture('rev-1', { webSearch: probe }, 20, 'cap-second')
    expect(checks).toBe(1)
    expect(first.capabilities.webSearch.reason).toBe('credentials missing')
    expect(second.capabilities.webSearch.reason).toBe('credentials missing')
    preflight.invalidate('rev-1')
    await preflight.capture('rev-1', { webSearch: probe }, 30, 'cap-third')
    expect(checks).toBe(2)
  })

  it('rejects duplicate criteria and undeclared evidence methods', () => {
    expect(() => EvidenceId('')).toThrow('non-empty')
    expect(() => { validateQualityContract(contract(criterion('same'), criterion('same'))) }).toThrow('repeats criterion same')
    expect(() => {
      validateQualityContract(contract({
        ...criterion('bad'),
        verificationMethods: ['unit'],
        requiredEvidence: ['browser_probe'],
      }))
    }).toThrow('undeclared evidence method browser_probe')
    expect(() => {
      validateQualityContract({ ...contract(criterion('visual')), profile: 'web_application' })
    }).toThrow('requires minimumPerceptualScore')
  })

  it('validates and enforces every configured independent critic role', () => {
    expect(() => {
      validateQualityContract({ ...contract(criterion('correctness')), requiredCriticRoles: [] })
    }).toThrow('requiredCriticRoles must be a non-empty array')
    expect(() => {
      validateQualityContract({ ...contract(criterion('correctness')), requiredCriticRoles: ['reviewer' as never] })
    }).toThrow('invalid required critic role reviewer')
    expect(() => {
      validateQualityContract({
        ...contract(criterion('correctness')),
        requiredCriticRoles: ['architecture', 'architecture'],
      })
    }).toThrow('repeats required critic role architecture')

    const missingRole = new FinalArbiter().arbitrate({
      goal: 'require configured critics',
      contract: { ...contract(criterion('correctness')), requiredCriticRoles: ['architecture', 'evidence-integrity'] },
      evidence: [evidence('role-pass', 'pass')],
      conflicts: [],
      critics: [critic('role-pass')],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(missingRole.verdict).toBe('BLOCKED')
    expect(missingRole.blockers).toContain('required independent critic role evidence-integrity is missing')

    const nonIndependent = new FinalArbiter().arbitrate({
      goal: 'require independent critics',
      contract: { ...contract(criterion('correctness')), requiredCriticRoles: ['architecture'] },
      evidence: [evidence('non-independent-evidence', 'pass')],
      conflicts: [],
      critics: [
        { ...critic('non-independent-evidence'), independent: false },
      ],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(nonIndependent.verdict).toBe('BLOCKED')
    expect(nonIndependent.blockers).toContain('required independent critic role architecture is missing')

    const complete = new FinalArbiter().arbitrate({
      goal: 'require configured critics',
      contract: { ...contract(criterion('correctness')), requiredCriticRoles: ['architecture', 'evidence-integrity'] },
      evidence: [evidence('architecture-evidence', 'pass'), evidence('integrity-evidence', 'pass')],
      conflicts: [],
      critics: [
        critic('architecture-evidence', 'architecture', 'architecture-critic', 'architecture-reviewer'),
        critic('integrity-evidence', 'evidence-integrity', 'integrity-critic', 'integrity-reviewer'),
      ],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(complete.verdict).toBe('PASS')
    expect(complete.criticSignoffs).toEqual(['architecture-critic', 'integrity-critic'])

    const duplicateProducer = new FinalArbiter().arbitrate({
      goal: 'reject duplicate critic provenance',
      contract: { ...contract(criterion('correctness')), requiredCriticRoles: ['architecture', 'evidence-integrity'] },
      evidence: [evidence('shared-architecture-evidence', 'pass'), evidence('shared-integrity-evidence', 'pass')],
      conflicts: [],
      critics: [
        critic('shared-architecture-evidence', 'architecture', 'architecture-critic', 'same-reviewer'),
        critic('shared-integrity-evidence', 'evidence-integrity', 'integrity-critic', 'same-reviewer'),
      ],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(duplicateProducer.verdict).toBe('BLOCKED')
    expect(duplicateProducer.blockers).toContain('independent critic producer same-reviewer supplied multiple sign-offs')
  })

  it('requires evidence provenance references to resolve before arbitration', () => {
    expect(() => new FinalArbiter().arbitrate({
      goal: 'reject unknown evidence provenance',
      contract: contract(criterion('correctness')),
      evidence: [{ ...evidence('unknown-claim', 'pass'), claimIds: ['claim-that-was-never-recorded' as never] }],
      conflicts: [],
      critics: [],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })).toThrow('references unknown claim')
  })

  it('detects stale, contradictory, out-of-scope, and artifact-revision evidence', () => {
    const criteria = [criterion('correctness')]
    const stale = evidence('stale', 'pass', 'old-revision')
    const pass = evidence('pass', 'pass')
    const fail = evidence('fail', 'fail')
    const outOfScope = { ...evidence('scope', 'pass'), criterionIds: ['unknown'] }
    const conflicts = detectEvidenceConflicts(criteria, [stale, pass, fail, outOfScope], 'rev-1', 'new-artifact')
    expect(conflicts.map(conflict => conflict.type)).toEqual(expect.arrayContaining([
      'stale_evidence',
      'contradictory_verdict',
      'scope_mismatch',
      'artifact_revision_mismatch',
    ]))
    expect(conflicts.filter(conflict => conflict.type === 'stale_evidence').every(conflict => !conflict.blocking)).toBe(true)
    expect(conflicts.some(conflict => conflict.blocking)).toBe(true)
  })

  it('does not let a caller-resolved record hide a currently detected blocker', () => {
    const passEvidence = evidence('pass', 'pass')
    const failEvidence = evidence('fail', 'fail')
    const detected = detectEvidenceConflicts(
      [criterion('correctness')],
      [passEvidence, failEvidence],
      'rev-1',
    ).find(conflict => conflict.type === 'contradictory_verdict')
    if (detected === undefined) throw new Error('expected a contradictory evidence conflict')
    const result = new FinalArbiter().arbitrate({
      goal: 'reject a forged resolution',
      contract: contract(criterion('correctness')),
      evidence: [passEvidence, failEvidence],
      conflicts: [{ ...detected, status: 'resolved', resolvedBy: 'untrusted-caller' }],
      critics: [],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 0,
    })
    expect(result.conflictIds).toContain(detected.id)
    expect(result.verdict).toBe('BLOCKED')

    const weakened = new FinalArbiter().arbitrate({
      goal: 'reject a weakened conflict',
      contract: contract(criterion('correctness')),
      evidence: [passEvidence, failEvidence],
      conflicts: [{ ...detected, blocking: false }],
      critics: [],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 0,
    })
    expect(weakened.conflictIds).toContain(detected.id)
    expect(weakened.verdict).toBe('BLOCKED')
  })

  it('derives evidence from execution facts rather than output words', () => {
    const successful = finishExecution(startExecution('bash', 100, ExecutionId('execution-pass')), {
      finishedAt: 110,
      exitCode: 0,
      stdout: 'failure timeout wording',
    })
    const passed = evidenceFromExecution(successful, {
      id: EvidenceId('execution-evidence-pass'),
      criterionIds: ['correctness'],
      evidenceType: 'runtime_trace',
      producer: 'bash-local',
      workspaceRevision: 'rev-1',
    })
    expect(passed.result).toBe('pass')
    expect(passed.executionId).toBe(successful.executionId)
    expect(passed.execution).toEqual(successful)
    expect(passed.metadata).toEqual(expect.objectContaining({ executionStatus: 'completed' }))

    const failed = finishExecution(startExecution('bash', 100, ExecutionId('execution-fail')), {
      finishedAt: 115,
      exitCode: 1,
    })
    expect(evidenceFromExecution(failed, {
      id: EvidenceId('execution-evidence-fail'),
      criterionIds: ['correctness'],
      evidenceType: 'runtime_trace',
      producer: 'bash-local',
      workspaceRevision: 'rev-1',
    }).result).toBe('fail')
    expect(() => { assertExecutionResult({ ...failed, semanticStatus: 'success' }) }).toThrow('failed execution')
  })

  it('rejects a passing evidence claim that contradicts its execution exit code or lacks provenance', () => {
    expect(() => { validateEvidenceRecord({
      ...evidence('contradictory', 'pass'),
      exitCode: 17,
    }) }).toThrow('does not match execution facts')
    expect(() => { validateEvidenceRecord({
      ...evidence('unproven', 'pass'),
      command: null,
      exitCode: null,
      artifacts: [],
      artifactHash: null,
    }) }).toThrow('unproven exitCode does not match execution facts')
    expect(() => { validateEvidenceRecord({
      ...evidence('forged-execution-id', 'pass'),
      executionId: ExecutionId('forged-execution-id'),
      execution: undefined,
      command: null,
      exitCode: null,
      artifacts: [],
      artifactHash: null,
    } as unknown as EvidenceRecord) }).toThrow('requires complete execution facts')
  })

  it('rejects unsupported critic attestations and incomplete round measurements', () => {
    expect(() => { validateCriticReview({ ...critic(), evidenceIds: [] }) }).toThrow('must cite evidence')
    expect(() => { validateRoundMetrics({ round: 2, changesBySubsystem: {} } as never) }).toThrow('openBlockers')
    expect(() => { validateRoundMetrics({ ...round(2, -1) }) }).not.toThrow()
    expect(() => {
      validateCompletionAttestation({
        attestationId: 'attestation-1' as never,
        qualityRunId: 'run-1' as never,
        goal: 'goal',
        workspaceRevision: 'rev-1',
        artifactRevision: null,
        criterionSetRevision: 'criteria',
        sourceStateHash: 'state',
        arbiterVersion: ARBITER_VERSION,
        verdict: 'PASS',
        qualityScore: 100,
        criterionResults: [{ criterionId: 'correctness', status: 'pass', evidenceIds: [EvidenceId('evidence-1')], reason: 'pass' }],
        evidenceIds: [EvidenceId('evidence-1')],
        conflictIds: [],
        findingIds: [],
        unresolvedRisks: [],
        blockers: [],
        criticSignoffs: [],
        arbiterDecision: 'PASS',
        stopReason: 'RESOURCE_LIMIT',
        completedAt: 1,
      })
    }).toThrow('cannot use stop reason')
  })

  it('does not allow a score or advisory evidence to override required proof', () => {
    const arbiter = new FinalArbiter()
    const blocked = arbiter.arbitrate({
      goal: 'ship kernel',
      contract: contract(criterion('correctness')),
      evidence: [],
      conflicts: [],
      critics: [],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(blocked.verdict).toBe('BLOCKED')
    expect(blocked.criterionResults[0]?.status).toBe('unverified')

    const pass = arbiter.arbitrate({
      goal: 'ship kernel',
      contract: contract(criterion('correctness')),
      evidence: [{ ...evidence('correctness-pass', 'pass') }],
      conflicts: [],
      critics: [critic()],
      workspaceRevision: 'rev-1',
      artifactReview: review(),
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(pass.verdict).toBe('PASS')
    expect(pass.criticSignoffs).toEqual(['architecture-critic'])
    expect(pass.arbiterDecision).toContain('PASS')
  })

  it('makes missing artifact dimensions explicit and applies profile/tier policy', () => {
    const partial = scoreArtifact('game', { correctness: 100 })
    expect(partial.complete).toBe(false)
    expect(partial.dimensions.visual).toBeNull()
    expect(partial.missingDimensions).toContain('visual')
    expect(qualityTierFor('premium quality', 85)).toBe('premium')
    expect(priorityScore({ severity: 1, userVisibility: 1, qualityGap: 1, confidence: 1, implementationCost: 1 })).toBe(1)
    expect(priorityScore({ severity: 1, userVisibility: 1, qualityGap: 1, confidence: 1, implementationCost: 0.1 })).toBe(1)
    expect(firstImpressionScore({ clarity: 80, coherence: 90, hierarchy: 70, trust: 100 }).score).toBe(85)
    expect(nextQualityAction({ attestation: { verdict: 'CONDITIONAL_PASS' }, stopReason: 'COMPLETED', convergence: null, conflicts: [], criteria: [], artifactReview: null } as never)).toBe('complete')
    expect(nextQualityAction({ attestation: null, stopReason: null, convergence: { nextAction: 'rollback' }, conflicts: [], criteria: [], artifactReview: null } as never)).toBe('rollback')
    expect(nextQualityAction({ attestation: null, stopReason: null, convergence: { nextAction: 'reduce-scope' }, conflicts: [], criteria: [], artifactReview: null } as never)).toBe('reduce-scope')
    expect(nextQualityAction({ attestation: null, stopReason: null, convergence: { nextAction: 'checkpoint' }, conflicts: [], criteria: [], artifactReview: null } as never)).toBe('checkpoint')
    expect(nextQualityAction({ attestation: null, stopReason: null, convergence: { nextAction: 'stop' }, conflicts: [], criteria: [], artifactReview: null } as never)).toBe('stop')
    expect(ARBITER_VERSION).toContain('dsh-quality-arbiter')
    const director = new ArtifactDirector()
    const review = director.review({
      profile: 'web_application',
      artifact: artifact(),
      reviewer: 'product-director',
      workspaceRevision: 'rev-1',
      reviewedAt: 100,
      dimensions: {
        correctness: 100,
        reliability: 100,
        performance: 100,
        maintainability: 100,
        security: 100,
        usability: 100,
        accessibility: 100,
        product_coherence: 100,
        visual: 20,
        polish: 30,
        completeness: 100,
      },
      firstImpression: { clarity: 80, coherence: 80, hierarchy: 80, trust: 80 },
      delight: { craft: 80, responsiveness: 80, memorability: 80, completeness: 80 },
    })
    expect(director.highestImpactGap(review)).toBe('visual')
    expect(() => {
      validateArtifactReview({
        ...review,
        score: { ...review.score, missingDimensions: ['visual', 'visual'] },
      })
    }).toThrow('repeats missing dimension visual')
    expect(() => {
      validateArtifactReview({
        ...review,
        score: { ...review.score, missingDimensions: ['unknown' as never] },
      })
    }).toThrow('unknown missing dimension unknown')
    expect(() => {
      validateArtifactReview({
        ...review,
        score: { ...review.score, overall: 0 },
      })
    }).toThrow('aggregate fields')
  })

  it('includes perceptual reviews in the authoritative artifact score and gap selection', () => {
    const director = new ArtifactDirector()
    const perceptualGap = director.review({
      profile: 'web_application',
      artifact: artifact(),
      reviewer: 'product-director',
      workspaceRevision: 'rev-1',
      reviewedAt: 100,
      dimensions: {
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
      },
      firstImpression: { clarity: 0, coherence: 0, hierarchy: 0, trust: 0 },
      delight: { craft: 0, responsiveness: 0, memorability: 0, completeness: 0 },
    })
    expect(director.highestImpactGap(perceptualGap)).toBe('visual')

    const result = new FinalArbiter().arbitrate({
      goal: 'ship the web surface',
      contract: {
        ...contract(criterion('correctness')),
        profile: 'web_application',
        minimumScore: 90,
        minimumPerceptualScore: 70,
      },
      evidence: [evidence('web-pass', 'pass')],
      conflicts: [],
      critics: [critic('web-pass')],
      workspaceRevision: 'rev-1',
      artifactReview: perceptualGap,
      blockers: [],
      convergence: null,
      currentRound: 1,
    })
    expect(result.qualityScore).toBe(75)
    expect(result.verdict).toBe('BLOCKED')
    expect(result.blockers).toContain('artifact score is below the minimum 90')
  })

  it('keeps externalized tool-result summaries within their declared bound', () => {
    const summary = summarizeToolResult('a'.repeat(100), 10)
    expect(summary.omitted).toBe(true)
    expect(summary.summary.length).toBeLessThanOrEqual(10)
    expect(summarizeToolResult('a'.repeat(100), 0).summary).toBe('')
  })

  it('detects local optimum, oscillation, regression, and runaway rounds', () => {
    expect(analyzeConvergence([round(1, 0, {})], { maxTotalToolCalls: 1 }).state).toBe('runaway')
    expect(analyzeConvergence([
      round(1, 0),
      round(2, 0, { shell: 9, quality: 1 }),
    ] as readonly RoundMetrics[]).state).toBe('plateau')
    expect(analyzeConvergence([
      round(1, 1),
      round(2, 0, { shell: 9, quality: 1 }),
    ].map(item => ({ ...item, openMajors: 1 }))).state).toBe('local-optimum')
    expect(analyzeConvergence([round(1, 1), round(2, -1), round(3, 1)]).state).toBe('oscillating')
    expect(analyzeConvergence([round(1, 1), round(2, -2)]).state).toBe('regression')
    expect(analyzeConvergence([round(1, 1), { ...round(2, 1), toolCalls: 10_001 }]).state).toBe('runaway')
    expect(analyzeConvergence([
      { ...round(1, 1), toolCalls: 5 },
      { ...round(2, 1), toolCalls: 5 },
    ], { maxTotalToolCalls: 9 }).state).toBe('runaway')
  })

  it('bounds context allocations and chooses a finite multimodal fallback', () => {
    const controller = new ContextBudgetController({
      maxInputTokens: 100,
      operationalTokens: 20,
      conversationTokens: 50,
      evidenceTokens: 20,
      toolResultTokens: 10,
    })
    expect(controller.reserve('conversationTokens', 45).remainingTokens).toBe(55)
    expect(controller.snapshot().maxInputTokens).toBe(100)
    expect(() => controller.reserve('conversationTokens', 6)).toThrow('conversationTokens budget exceeded')
    controller.reset()
    expect(controller.snapshot().usedTokens).toBe(0)
    expect(chooseMultimodalFallback({
      supportsMultimodal: false,
      hasHeavyArtifacts: true,
      canExternalize: true,
      canCheckpoint: true,
      restartCount: 0,
      maxRestarts: 1,
    }).action).toBe('externalize-artifact')
    expect(qualityStateHash({ b: 1, a: 2 })).toBe(qualityStateHash({ a: 2, b: 1 }))
  })
})
