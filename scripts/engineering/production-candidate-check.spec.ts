import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CATEGORY_STATUSES,
  DEFAULT_BASELINE_PATH,
  DEFAULT_READINESS_PATH,
  PHASE4_ARTIFACT_ROOT,
  PHASE4_EVIDENCE_ROOT,
  REQUIRED_CATEGORIES,
  checkProductionCandidate,
  currentConfigurationFingerprint,
  type Phase4CandidateInput,
  type Phase4Category,
  type Phase4CategoryInput,
  type Phase4Evidence,
  type Phase4EvidenceKind,
  type Phase4Host,
  type Phase4Status,
  validateProductionCandidateBaseline,
  writeProductionCandidateRecords,
} from './phase4-production-candidate-check.ts'

const roots: string[] = []
const timestamp = '2026-08-28T12:00:00.000Z'
const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
const configurationFingerprint = 'c'.repeat(64)
const host: Phase4Host = {
  os: 'linux',
  arch: 'x64',
  node: '22.19.0',
  pnpm: '11.7.0',
  cpuCount: 4,
  memoryBytes: 1_000_000,
}

interface MutableTestInput {
  categories: Phase4CategoryInput[]
  readiness: Phase4CandidateInput['readiness']
}

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-production-candidate-'))
  mkdirSync(join(value, PHASE4_EVIDENCE_ROOT), { recursive: true })
  roots.push(value)
  return value
}

function evidenceFile(
  repoRoot: string,
  category: Phase4Category,
  kind: Phase4EvidenceKind = 'test-log',
  path = `${PHASE4_EVIDENCE_ROOT}${category}.log`,
): Phase4Evidence {
  const lines = [
    'phase4-production-candidate-evidence: v1',
    `category=${category}`,
    'status=PROVEN',
  ]
  if (category === 'provider') lines.push('provider=real')
  if (category === 'releaseSigning') lines.push('signature=verified')
  if (category === 'supplyChain') lines.push('attestation=verified')
  const content = `${lines.join('\n')}\n`
  const absolute = join(repoRoot, ...path.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return {
    path,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: Buffer.byteLength(content),
    kind,
  }
}

function inputFor(repoRoot: string, overrides: Partial<Record<Phase4Category, Phase4Status>> = {}): MutableTestInput {
  const categories: Phase4CategoryInput[] = REQUIRED_CATEGORIES.map((category) => {
    const status = overrides[category] ?? (category === 'architecture' ? 'PROVEN' : 'UNAVAILABLE')
    return {
      category,
      status,
      evidence: status === 'PROVEN' ? [evidenceFile(repoRoot, category)] : [],
      ...(status === 'PROVEN' ? {} : { reason: `${category} evidence is not available in this local run` }),
    }
  })
  return {
    categories,
    readiness: {
      classification: 'MVP',
      limitations: ['Native, provider, and release-authority evidence is not available locally.'],
    },
  }
}

function writeOptions(repoRoot: string, input: Phase4CandidateInput = inputFor(repoRoot)) {
  return {
    repoRoot,
    input,
    identity,
    host,
    configurationFingerprint,
    now: timestamp,
  }
}

function checkOptions(repoRoot: string) {
  return {
    repoRoot,
    identity,
    host,
    configurationFingerprint,
  }
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true })
})

describe('Phase 4 production-candidate evidence gate', () => {
  it('writes and checks a current pair while keeping the promotion at MVP', () => {
    const repoRoot = root()
    const result = writeProductionCandidateRecords(writeOptions(repoRoot))

    expect(result.baseline.program).toBe('phase4-production-candidate')
    expect(result.baseline.createdAt).toBe(timestamp)
    expect(result.readiness.baselineSha256).toBe(createHash('sha256').update(readFileSync(result.baselinePath)).digest('hex'))
    expect(result.baselinePath).toBe(join(repoRoot, DEFAULT_BASELINE_PATH))
    expect(result.readinessPath).toBe(join(repoRoot, DEFAULT_READINESS_PATH))

    const report = checkProductionCandidate(writeOptions(repoRoot))
    expect(report.status).toBe('valid')
    expect(report.classification).toBe('MVP')
    expect(report.promotion.classification).toBe('MVP')
    expect(report.promotion.blockedCategories).toContain('windows')
    expect(report.categories.architecture).toBe('PROVEN')
    expect(report.categories.provider).toBe('UNAVAILABLE')
  })

  it('rejects stale evidence bytes and a stale configuration fingerprint', () => {
    const repoRoot = root()
    const input = inputFor(repoRoot)
    writeProductionCandidateRecords(writeOptions(repoRoot, input))
    writeFileSync(join(repoRoot, ...`${PHASE4_EVIDENCE_ROOT}architecture.log`.split('/')), 'changed evidence\n')

    expect(() => checkProductionCandidate(checkOptions(repoRoot))).toThrow(/evidence file checksum mismatch/)
    const freshEvidenceRoot = root()
    const freshInput = inputFor(freshEvidenceRoot)
    writeProductionCandidateRecords(writeOptions(freshEvidenceRoot, freshInput))
    expect(() => checkProductionCandidate({
      ...checkOptions(freshEvidenceRoot),
      configurationFingerprint: 'd'.repeat(64),
    })).toThrow(/configuration fingerprint/)
  })

  it('rejects zero-byte evidence as qualifying execution proof', () => {
    const repoRoot = root()
    const input = inputFor(repoRoot)
    const path = `${PHASE4_EVIDENCE_ROOT}architecture.log`
    const absolute = join(repoRoot, ...path.split('/'))
    writeFileSync(absolute, '')
    input.categories[0] = {
      ...input.categories[0]!,
      evidence: [{
        ...input.categories[0]!.evidence[0]!,
        bytes: 0,
        sha256: createHash('sha256').update('').digest('hex'),
      }],
    }

    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, input))).toThrow(/qualifying Phase 4 execution evidence/)
  })

  it('rejects an unsupported status and missing required categories', () => {
    const repoRoot = root()
    const unsupported = inputFor(repoRoot)
    unsupported.categories[0] = {
      ...unsupported.categories[0]!,
      status: 'proven' as unknown as Phase4Status,
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, unsupported))).toThrow(/must be one of PROVEN/)

    const missing = inputFor(repoRoot)
    missing.categories = missing.categories.slice(0, -1)
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, missing))).toThrow(/missing categories.*DX/)
  })

  it('hard-caps self-authored evidence at MVP until trusted release receipts exist', () => {
    const repoRoot = root()
    const result = writeProductionCandidateRecords(writeOptions(repoRoot))
    expect(() => validateProductionCandidateBaseline({
      ...result.baseline,
      readiness: { ...result.baseline.readiness, classification: 'Production Ready' },
    })).toThrow(/capped at MVP.*trusted signed release receipt/)
  })

  it('rejects duplicate and extra category fields', () => {
    const repoRoot = root()
    const duplicate = inputFor(repoRoot)
    duplicate.categories[1] = { ...duplicate.categories[0]! }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, duplicate))).toThrow(/duplicate categories/)

    const extra = inputFor(repoRoot)
    extra.categories[0] = { ...extra.categories[0]!, comment: 'not part of the record' } as Phase4CategoryInput
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, extra))).toThrow(/unexpected comment/)
  })

  it('rejects credential-looking input and evidence content', () => {
    const repoRoot = root()
    const credential = inputFor(repoRoot)
    const syntheticProviderKey = ['sk', 'this-must-not-be-recorded'].join('-')
    credential.categories[1] = {
      ...credential.categories[1]!,
      reason: `DEEPSEEK_API_KEY=${syntheticProviderKey}`,
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, credential))).toThrow(/credential/)

    const evidence = inputFor(repoRoot)
    const path = `${PHASE4_EVIDENCE_ROOT}architecture.log`
    const absolute = join(repoRoot, ...path.split('/'))
    const syntheticKeyName = ['DEEPSEEK', 'API', 'KEY'].join('_')
    writeFileSync(absolute, `phase4-production-candidate-evidence: v1\n${syntheticKeyName}=secret\n`)
    evidence.categories[0] = {
      ...evidence.categories[0]!,
      evidence: [{
        ...evidence.categories[0]!.evidence[0]!,
        bytes: readFileSync(absolute).byteLength,
        sha256: createHash('sha256').update(readFileSync(absolute)).digest('hex'),
      }],
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, evidence))).toThrow(/credential/)
  })

  it.each([
    ['source evidence', 'source' as const, `${PHASE4_ARTIFACT_ROOT}/source.ts`],
    ['old Phase 3 evidence', 'test-log' as const, 'artifacts/engineering/production-boundary/old.log'],
    ['mock provider evidence', 'mock-provider' as const, `${PHASE4_ARTIFACT_ROOT}/mock-provider.log`],
    ['checksum evidence', 'checksum' as const, `${PHASE4_ARTIFACT_ROOT}/architecture.sha256`],
    ['Wine evidence', 'wine' as const, `${PHASE4_ARTIFACT_ROOT}/wine.log`],
    ['unsigned provenance', 'provenance' as const, `${PHASE4_ARTIFACT_ROOT}/provenance.json`],
  ])('does not accept %s as PROVEN evidence', (_label, kind, path) => {
    const repoRoot = root()
    const input = inputFor(repoRoot)
    const evidence = evidenceFile(repoRoot, 'architecture', kind, path)
    input.categories[0] = { ...input.categories[0]!, status: 'PROVEN', evidence: [evidence] }

    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, input))).toThrow(/PROVEN|qualifying|Phase 4/)
  })

  it('rejects bad paths, hashes, and symlink evidence', () => {
    const repoRoot = root()
    const badPath = inputFor(repoRoot)
    badPath.categories[0] = {
      ...badPath.categories[0]!,
      evidence: [{ ...badPath.categories[0]!.evidence[0]!, path: '../outside.log' }],
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, badPath))).toThrow(/normalized repository-relative/)

    const badHash = inputFor(repoRoot)
    badHash.categories[0] = {
      ...badHash.categories[0]!,
      evidence: [{ ...badHash.categories[0]!.evidence[0]!, sha256: 'not-a-sha256' }],
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, badHash))).toThrow(/lowercase SHA-256/)

    const outside = join(repoRoot, 'outside.log')
    writeFileSync(outside, 'outside\n')
    const linkPath = join(repoRoot, ...`${PHASE4_EVIDENCE_ROOT}link.log`.split('/'))
    symlinkSync(outside, linkPath)
    const symlinkEvidence = inputFor(repoRoot)
    symlinkEvidence.categories[0] = {
      ...symlinkEvidence.categories[0]!,
      evidence: [{
        ...symlinkEvidence.categories[0]!.evidence[0]!,
        path: `${PHASE4_EVIDENCE_ROOT}link.log`,
        sha256: createHash('sha256').update(readFileSync(outside)).digest('hex'),
        bytes: readFileSync(outside).byteLength,
      }],
    }
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot, symlinkEvidence))).toThrow(/regular file/)
  })

  it('refuses to overwrite an existing pair and validates the exported baseline parser', () => {
    const repoRoot = root()
    const result = writeProductionCandidateRecords(writeOptions(repoRoot))
    expect(() => writeProductionCandidateRecords(writeOptions(repoRoot))).toThrow(/never overwritten/)
    expect(validateProductionCandidateBaseline(result.baseline).configurationFingerprint).toBe(configurationFingerprint)
  })

  it('computes a configuration fingerprint from the repository configuration set', () => {
    expect(currentConfigurationFingerprint(join(import.meta.dirname, '..', '..'))).toMatch(/^[0-9a-f]{64}$/)
    expect(CATEGORY_STATUSES).toEqual(['PROVEN', 'PARTIAL', 'FAILED', 'UNAVAILABLE', 'STALE', 'NOT_RUN'])
  })
})
