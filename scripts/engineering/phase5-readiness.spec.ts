import { describe, expect, it } from 'vitest'
import {
  checkPhase5Readiness,
  defaultPhase5Dimensions,
  summarizePhase5Readiness,
  type Phase5ReadinessDimension,
  type Phase5PromotionEvidence,
  type Phase5ReadinessRecord,
} from './phase5-readiness.ts'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from './state-of-the-art-check.ts'

const promotion: Phase5PromotionEvidence = { releaseCandidate: false, productionCandidate: false, productionReady: false }

function recordFor(dimensions: readonly Phase5ReadinessDimension[]): Phase5ReadinessRecord {
  const identity = currentWorktreeIdentity(process.cwd())
  return {
    schemaVersion: 2,
    program: 'phase5-readiness',
    createdAt: '2026-08-29T00:00:00.000Z',
    updatedAt: '2026-08-29T00:00:00.000Z',
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    baselineSha256: null,
    host: { os: 'linux', arch: 'x64', node: 'test', pnpm: 'test', cpuCount: 1, memoryBytes: 1 },
    dimensions,
    promotionEvidence: { LINUX_READINESS: promotion, UNIVERSAL_READINESS: promotion },
    linux: summarizePhase5Readiness('LINUX_READINESS', dimensions, promotion),
    universal: summarizePhase5Readiness('UNIVERSAL_READINESS', dimensions, promotion),
    limitations: [],
  }
}

function linuxDimensions(status: Phase5ReadinessDimension['status']): Phase5ReadinessDimension[] {
  return defaultPhase5Dimensions(true).map(dimension => dimension.scope === 'LINUX_READINESS'
    ? status === 'PROVEN' ? { ...dimension, status } : { ...dimension, status, reason: 'synthetic test state' }
    : dimension)
}

describe('phase 5 readiness aggregation', () => {
  it('keeps universal deferred lanes out of Linux readiness while retaining them in universal blockers', () => {
    const dimensions = defaultPhase5Dimensions(true).map(dimension => dimension.scope === 'LINUX_READINESS'
      ? { ...dimension, status: 'PROVEN' as const }
      : dimension)
    const linux = summarizePhase5Readiness('LINUX_READINESS', dimensions, { ...promotion, productionCandidate: true, releaseCandidate: true })
    const universal = summarizePhase5Readiness('UNIVERSAL_READINESS', dimensions, promotion)

    expect(linux.level).toBe('Production Candidate')
    expect(linux.blockedDimensions).toEqual([])
    expect(linux.hasDeferred).toBe(false)
    expect(universal.level).toBe('MVP')
    expect(universal.hasDeferred).toBe(true)
    expect(universal.blockedDimensions).toContain('provider-all-targets')
  })

  it('treats DEFERRED, partial, failed, unavailable, not-run, and stale as blockers in scope', () => {
    for (const status of ['DEFERRED', 'PARTIAL', 'FAILED', 'UNAVAILABLE', 'NOT_RUN', 'STALE'] as const) {
      const result = summarizePhase5Readiness('LINUX_READINESS', linuxDimensions(status), promotion)
      expect(result.level).toBe('MVP')
      expect(result.blockedDimensions.length).toBeGreaterThan(0)
    }
  })

  it('rejects a record whose checkout identity is stale', () => {
    const record = recordFor(defaultPhase5Dimensions(false))
    expect(() => checkPhase5Readiness(process.cwd(), { ...record, commit: '0000000000000000000000000000000000000000' })).toThrow('stale')
  })

  it('does not accept current-identity dimensions or references that are not derived from evidence', () => {
    const dimensions = defaultPhase5Dimensions(false).map(dimension => dimension.id === 'extension-isolation'
      ? (() => {
        const { reason: _reason, ...withoutReason } = dimension
        return { ...withoutReason, status: 'PROVEN' as const, evidenceRefs: ['does-not-exist'], evidenceHashes: [null] }
      })()
      : dimension) as Phase5ReadinessDimension[]
    expect(() => checkPhase5Readiness(process.cwd(), recordFor(dimensions))).toThrow(/PROVEN evidence is missing|current evidence/)
  })

  it('requires the complete universal dimension set', () => {
    const dimensions = defaultPhase5Dimensions(false).filter(dimension => dimension.scope !== 'UNIVERSAL_READINESS')
    expect(() => checkPhase5Readiness(process.cwd(), recordFor(dimensions))).toThrow('missing required readiness dimension')
  })
})
