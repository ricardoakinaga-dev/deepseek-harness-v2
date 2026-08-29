import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  QUALIFICATION_ROOT,
  checkPhase4Qualification,
  realProviderLaneAvailable,
  validatePhase4QualificationRecord,
  writePhase4QualificationRecord,
  type QualificationHost,
  type Phase4QualificationInput,
} from './phase4-qualification-evidence.ts'

const roots: string[] = []
const timestamp = '2026-08-28T22:00:00.000Z'
const host: QualificationHost = {
  os: 'linux',
  version: '7.0.0',
  arch: 'x64',
  runner: 'test',
  node: '22.19.0',
  pnpm: '11.7.0',
  cpuCount: 4,
  memoryBytes: 1024,
}

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-phase4-qualification-'))
  mkdirSync(join(value, QUALIFICATION_ROOT), { recursive: true })
  roots.push(value)
  return value
}

function input(overrides: Partial<Phase4QualificationInput> = {}): Phase4QualificationInput {
  return {
    kind: 'platform',
    target: 'linux-x64',
    status: 'PARTIAL',
    capturedAt: timestamp,
    host,
    commands: [{
      id: 'native-probe',
      command: 'pnpm run native-probe',
      status: 'skipped',
      startedAt: timestamp,
      finishedAt: timestamp,
      durationMs: 1,
      exitCode: null,
      evidence: ['no release isolation helper was available'],
    }],
    artifacts: [],
    limitations: ['The local host lacks complete release-platform evidence.'],
    cases: ['filesystem', 'process-tree'],
    ...overrides,
  }
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true })
})

describe('Phase 4 qualification evidence', () => {
  it('writes and checks a current non-proven record', () => {
    const repoRoot = root()
    const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }
    const path = join(repoRoot, QUALIFICATION_ROOT, 'linux-x64.json')
    writePhase4QualificationRecord({ repoRoot, path, input: input(), identity })
    expect(checkPhase4Qualification({ repoRoot, path, identity })).toMatchObject({
      status: 'valid', kind: 'platform', target: 'linux-x64', qualificationStatus: 'PARTIAL',
    })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ program: 'phase4-qualification', status: 'PARTIAL' })
  })

  it('binds proven records to passed commands and hashed regular artifacts', () => {
    const repoRoot = root()
    const artifactPath = join(repoRoot, QUALIFICATION_ROOT, 'provider.log')
    const content = Buffer.from('case=completion\nstatus=passed\n')
    writeFileSync(artifactPath, content)
    const record = writePhase4QualificationRecord({
      repoRoot,
      path: join(repoRoot, QUALIFICATION_ROOT, 'provider.json'),
      input: input({
        kind: 'provider',
        target: 'deepseek',
        status: 'PROVEN',
        commands: [{
          id: 'completion', command: 'pnpm run provider-conformance', status: 'passed', startedAt: timestamp,
          finishedAt: timestamp, durationMs: 10, exitCode: 0, evidence: ['provider.log'],
        }],
        artifacts: [{ path: `${QUALIFICATION_ROOT}provider.log`, bytes: content.byteLength, sha256: createHash('sha256').update(content).digest('hex') }],
        limitations: [],
      }),
      identity: { commit: 'c'.repeat(40), worktreeFingerprint: 'd'.repeat(64) },
    })
    expect(record.status).toBe('PROVEN')
  })

  it('rejects secrets, stale records, and proven records without proof', () => {
    expect(() => validatePhase4QualificationRecord({
      schemaVersion: 1, program: 'phase4-qualification', kind: 'provider', target: 'deepseek', status: 'UNAVAILABLE',
      capturedAt: timestamp, commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64), fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host, commands: [], artifacts: [], limitations: ['missing authority'], cases: ['DEEPSEEK_API_KEY=secret'],
    })).toThrow(/credential-looking/)
    expect(() => validatePhase4QualificationRecord({
      schemaVersion: 1, program: 'phase4-qualification', kind: 'provider', target: 'deepseek', status: 'PROVEN',
      capturedAt: timestamp, commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64), fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      host, commands: [], artifacts: [], limitations: [], cases: [],
    })).toThrow(/PROVEN/)
    expect(realProviderLaneAvailable({ DSH_REAL_PROVIDER_TESTS: '1', DEEPSEEK_API_KEY: 'safe-key' })).toBe(true)
    expect(realProviderLaneAvailable({ DSH_REAL_PROVIDER_TESTS: '1', DEEPSEEK_API_KEY: 'contains whitespace' })).toBe(false)
  })

  it('rejects qualification symlink traversal and output replacement', () => {
    const repoRoot = root()
    const outside = join(repoRoot, 'outside')
    mkdirSync(outside)
    const artifact = join(outside, 'evidence.log')
    const content = Buffer.from('evidence\n')
    writeFileSync(artifact, content)
    symlinkSync(outside, join(repoRoot, QUALIFICATION_ROOT, 'linked'))
    expect(() => writePhase4QualificationRecord({
      repoRoot,
      path: join(repoRoot, QUALIFICATION_ROOT, 'linked', 'record.json'),
      input: input({
        status: 'PROVEN',
        commands: [{
          id: 'proof', command: 'pnpm run proof', status: 'passed', startedAt: timestamp,
          finishedAt: timestamp, durationMs: 1, exitCode: 0, evidence: ['evidence.log'],
        }],
        artifacts: [{
          path: `${QUALIFICATION_ROOT}linked/evidence.log`,
          bytes: content.byteLength,
          sha256: createHash('sha256').update(content).digest('hex'),
        }],
        limitations: [],
      }),
      identity: { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) },
    })).toThrow(/real directory|symbolic link/)

    const output = join(repoRoot, QUALIFICATION_ROOT, 'record.json')
    writePhase4QualificationRecord({
      repoRoot,
      path: output,
      input: input(),
      identity: { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) },
    })
    expect(() => writePhase4QualificationRecord({
      repoRoot,
      path: output,
      input: input(),
      identity: { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) },
    })).toThrow(/never overwritten/)
  })
})
