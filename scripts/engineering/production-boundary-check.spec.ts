import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BASELINE_CLASSIFICATIONS,
  BASELINE_SCHEMA_VERSION,
  DEFAULT_BASELINE_PATH,
  DEFAULT_READINESS_PATH,
  GENERATED_EVIDENCE_ROOT,
  WORKSTREAMS,
  checkProductionBoundaryBaseline,
  checkProductionBoundaryReadiness,
  validateProductionBoundaryBaseline,
  writeProductionBoundaryBaseline,
  writeProductionBoundaryRecords,
  writeProductionBoundaryReadiness,
  type ProductionBoundaryBaselineInput,
  type ProductionBoundaryHost,
} from './production-boundary-check.ts'

const roots: string[] = []
const timestamp = '2026-08-28T12:00:00.000Z'
const evidenceContent = Buffer.from([
  'production-boundary-evidence: v1',
  'commandId=lane-p3-1',
  'status=passed',
  'testsPassed=1',
  '',
].join('\n'))
const evidenceFile = {
  path: `${GENERATED_EVIDENCE_ROOT}evidence.log`,
  sha256: createHash('sha256').update(evidenceContent).digest('hex'),
  bytes: evidenceContent.byteLength,
  kind: 'test-log' as const,
}
const host: ProductionBoundaryHost = {
  os: process.platform,
  arch: process.arch,
  node: process.versions.node,
  pnpm: '11.7.0',
  cpuCount: 4,
  memoryBytes: 1_000_000,
}

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-production-boundary-'))
  mkdirSync(join(value, GENERATED_EVIDENCE_ROOT), { recursive: true })
  mkdirSync(join(value, 'local'))
  writeFileSync(join(value, 'local/evidence.txt'), evidenceContent)
  writeFileSync(join(value, evidenceFile.path), evidenceContent)
  roots.push(value)
  return value
}

function input(overrides: Partial<ProductionBoundaryBaselineInput> = {}): ProductionBoundaryBaselineInput {
  const commands = WORKSTREAMS.map((workstream, index) => ({
    id: `lane-${workstream.toLowerCase().replace('.', '-')}`,
    workstream,
    command: `pnpm run phase-${workstream}`,
    status: index === 0 ? 'passed' as const : 'unavailable' as const,
    startedAt: timestamp,
    finishedAt: timestamp,
    durationMs: index + 1,
    exitCode: index === 0 ? 0 : null,
    peakRssBytes: 100,
    tests: { passed: index === 0 ? 1 : 0, failed: 0, skipped: index === 0 ? 0 : 1 },
    skips: index === 0 ? [] : [`${workstream} requires external authority`],
    warnings: [],
    evidence: [`local/${workstream}`],
    evidenceFiles: [evidenceFile],
    environment: { lane: 'unit' },
    ...(index === 0 ? {} : { reason: `${workstream} is unavailable in this local run` }),
  }))
  return {
    capturedAt: timestamp,
    commands,
    readiness: {
      classification: 'MVP',
      limitations: ['External provider and native platform lanes were not available.'],
    },
    ...overrides,
  }
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true })
})

describe('production-boundary baseline validator', () => {
  it('writes a current six-workstream baseline and checks it', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const path = join(repoRoot, 'baseline.json')
    const record = writeProductionBoundaryBaseline({
      repoRoot,
      baselinePath: path,
      input: input(),
      identity,
      host,
    })
    expect(record.schemaVersion).toBe(BASELINE_SCHEMA_VERSION)
    expect(record.program).toBe('production-boundary')
    expect(record.commands).toHaveLength(6)
    const report = checkProductionBoundaryBaseline({ repoRoot, baselinePath: path, identity, host })
    expect(report.status).toBe('valid')
    expect(report.classification).toBe('MVP')
    expect(report.workstreams['P3.1'].passed).toBe(1)
    expect(DEFAULT_BASELINE_PATH).toContain('production-boundary/baseline.json')
    expect(BASELINE_CLASSIFICATIONS).toContain('MVP')
  })

  it('writes and checks a readiness companion bound to the baseline bytes', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const baselinePath = join(repoRoot, 'baseline.json')
    const readinessPath = join(repoRoot, 'production-readiness.json')
    writeProductionBoundaryBaseline({ repoRoot, baselinePath, input: input(), identity, host })
    const record = writeProductionBoundaryReadiness({ repoRoot, baselinePath, readinessPath, identity, host })
    expect(record.program).toBe('production-boundary-readiness')
    expect(record.workstreams['P3.1'].status).toBe('passed')
    expect(record.workstreams['P3.2'].status).toBe('incomplete')
    expect(checkProductionBoundaryReadiness({ repoRoot, baselinePath, readinessPath, identity, host }).readiness.classification).toBe('MVP')
    expect(DEFAULT_READINESS_PATH).toContain('production-boundary/production-readiness.json')

    writeFileSync(join(repoRoot, evidenceFile.path), 'changed evidence\n')
    expect(() => checkProductionBoundaryReadiness({ repoRoot, baselinePath, readinessPath, identity, host })).toThrow(/checksum mismatch/)
  })

  it('writes the baseline and readiness companion through one recoverable pair operation', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const result = writeProductionBoundaryRecords({
      repoRoot,
      baselinePath: join(repoRoot, 'baseline.json'),
      readinessPath: join(repoRoot, 'readiness.json'),
      input: input(),
      identity,
      host,
    })
    expect(result.baseline.program).toBe('production-boundary')
    expect(result.readiness.baselineSha256).toBe(createHash('sha256').update(readFileSync(result.baselinePath)).digest('hex'))
    expect(checkProductionBoundaryReadiness({
      repoRoot,
      baselinePath: result.baselinePath,
      readinessPath: result.readinessPath,
      identity,
      host,
    }).capturedAt).toBe(timestamp)

    const baselineBackup = `${result.baselinePath}.bak-test`
    const readinessBackup = `${result.readinessPath}.bak-test`
    const baselineTemporary = `${result.baselinePath}.tmp-test`
    const readinessTemporary = `${result.readinessPath}.tmp-test`
    renameSync(result.baselinePath, baselineBackup)
    renameSync(result.readinessPath, readinessBackup)
    writeFileSync(baselineTemporary, 'discarded baseline')
    writeFileSync(readinessTemporary, 'discarded readiness')
    writeFileSync(`${result.baselinePath}.transaction.json`, JSON.stringify({
      schemaVersion: 1,
      phase: 'prepared',
      baselinePath: result.baselinePath,
      readinessPath: result.readinessPath,
      baselineTemporary,
      readinessTemporary,
      baselineBackup,
      readinessBackup,
    }))
    expect(checkProductionBoundaryBaseline({ repoRoot, baselinePath: result.baselinePath, identity, host }).status).toBe('valid')
    expect(checkProductionBoundaryReadiness({
      repoRoot,
      baselinePath: result.baselinePath,
      readinessPath: result.readinessPath,
      identity,
      host,
    }).readiness.classification).toBe('MVP')
  })

  it('rejects a missing workstream, duplicate id, and passed non-zero exit', () => {
    const valid = input()
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: valid.commands.slice(0, 5),
      readiness: valid.readiness,
    })).toThrow(/missing workstreams/)

    const duplicate = [...valid.commands]
    duplicate[1] = { ...duplicate[1]!, id: duplicate[0]!.id }
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: duplicate,
      readiness: valid.readiness,
    })).toThrow(/duplicate command id/)

    const badExit = { ...valid.commands[0]!, exitCode: 2 }
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: [badExit, ...valid.commands.slice(1)],
      readiness: valid.readiness,
    })).toThrow(/marked passed/)
  })

  it('rejects skipped work from a passed command', () => {
    const valid = input()
    const skippedTests = { ...valid.commands[0]!, tests: { passed: 1, failed: 0, skipped: 1 } }
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: [skippedTests, ...valid.commands.slice(1)],
      readiness: valid.readiness,
    })).toThrow(/tests.skipped/)

    const skippedCategory = { ...valid.commands[0]!, skips: ['external lane'] }
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: [skippedCategory, ...valid.commands.slice(1)],
      readiness: valid.readiness,
    })).toThrow(/skips is not empty/)
  })

  it('requires passed commands to reference current checksum-bound files', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const commands = input().commands.map(command => ({
      ...command,
      status: 'passed' as const,
      exitCode: 0,
      tests: { passed: 1, failed: 0, skipped: 0 },
      skips: [],
      evidenceFiles: [{ ...evidenceFile, path: `${GENERATED_EVIDENCE_ROOT}fabricated.log` }],
    }))
    expect(() => writeProductionBoundaryBaseline({
      repoRoot,
      baselinePath: join(repoRoot, 'baseline.json'),
      input: input({ commands }),
      identity,
      host,
    })).toThrow(/evidence file is missing/)
  })

  it('rejects a passed command with no successful assertion or generated proof marker', () => {
    const valid = input()
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: [{ ...valid.commands[0]!, tests: { passed: 0, failed: 0, skipped: 0 } }, ...valid.commands.slice(1)],
      readiness: valid.readiness,
    })).toThrow(/tests.passed/)

    const repoRoot = root()
    expect(() => writeProductionBoundaryBaseline({
      repoRoot,
      baselinePath: join(repoRoot, 'baseline.json'),
      input: input({ commands: [{
        ...valid.commands[0]!,
        evidenceFiles: [{ ...evidenceFile, path: 'local/evidence.txt' }],
      }, ...valid.commands.slice(1)] }),
      identity: { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) },
      host,
    })).toThrow(/generated under/)
  })

  it('rejects credentials in command metadata and current identity drift', () => {
    const repoRoot = root()
    const path = join(repoRoot, 'baseline.json')
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const secret = input({ commands: [{ ...input().commands[0]!, evidence: ['DEEPSEEK_API_KEY=secret'] }, ...input().commands.slice(1)] })
    expect(() => writeProductionBoundaryBaseline({ repoRoot, baselinePath: path, input: secret, identity, host })).toThrow(/credential/)
    writeProductionBoundaryBaseline({ repoRoot, baselinePath: path, input: input(), identity, host })
    expect(() => checkProductionBoundaryBaseline({ repoRoot, baselinePath: path, identity: { ...identity, worktreeFingerprint: createHash('sha256').update('different').digest('hex') }, host })).toThrow(/stale: worktree fingerprint/)
  })

  it('rejects sensitive environment keys even when their values are redacted', () => {
    const repoRoot = root()
    expect(() => writeProductionBoundaryBaseline({
      repoRoot,
      baselinePath: join(repoRoot, 'baseline.json'),
      input: input({ commands: [{ ...input().commands[0]!, environment: { DEEPSEEK_API_KEY: '<redacted>' } }, ...input().commands.slice(1)] }),
      identity: { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) },
      host,
    })).toThrow(/sensitive/)
  })

  it('rejects a modified JSON record and refuses overwrite without force', () => {
    const repoRoot = root()
    const path = join(repoRoot, 'baseline.json')
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    writeProductionBoundaryBaseline({ repoRoot, baselinePath: path, input: input(), identity, host })
    expect(() => writeProductionBoundaryBaseline({
      repoRoot,
      baselinePath: path,
      input: input(),
      identity,
      host,
    })).toThrow(/already exists/)
    const value = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    value.schemaVersion = BASELINE_SCHEMA_VERSION + 1
    writeFileSync(path, `${JSON.stringify(value)}\n`)
    expect(() => checkProductionBoundaryBaseline({ repoRoot, baselinePath: path, identity, host })).toThrow(/schemaVersion/)
  })

  it('rejects drift in the measured host identity', () => {
    const repoRoot = root()
    const path = join(repoRoot, 'baseline.json')
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    writeProductionBoundaryBaseline({ repoRoot, baselinePath: path, input: input(), identity, host })
    expect(() => checkProductionBoundaryBaseline({
      repoRoot,
      baselinePath: path,
      identity,
      host: { ...host, cpuCount: host.cpuCount + 1 },
    })).toThrow(/host identity does not match/)
  })

  it('rejects a readiness companion whose captured timestamp drifts', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const baselinePath = join(repoRoot, 'baseline.json')
    const readinessPath = join(repoRoot, 'readiness.json')
    writeProductionBoundaryBaseline({ repoRoot, baselinePath, input: input(), identity, host })
    writeProductionBoundaryReadiness({ repoRoot, baselinePath, readinessPath, identity, host })
    const readiness = JSON.parse(readFileSync(readinessPath, 'utf8')) as Record<string, unknown>
    readiness.capturedAt = '2026-08-28T12:00:01.000Z'
    writeFileSync(readinessPath, `${JSON.stringify(readiness)}\n`)
    expect(() => checkProductionBoundaryReadiness({ repoRoot, baselinePath, readinessPath, identity, host })).toThrow(/capturedAt/)
  })

  it('rejects a higher readiness classification with an incomplete command lane', () => {
    const value = input({ readiness: {
      classification: 'Production Candidate',
      limitations: ['Native and provider lanes remain unavailable.'],
    } })
    expect(() => validateProductionBoundaryBaseline({
      schemaVersion: BASELINE_SCHEMA_VERSION,
      program: 'production-boundary',
      capturedAt: timestamp,
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host,
      commands: value.commands,
      readiness: value.readiness,
    })).toThrow(/requires every command result to be passed/)
  })
})
