import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_ARTIFACT_ROOT,
  READINESS_CATEGORIES,
  checkStateOfArt,
  currentWorktreeIdentity,
  updateStateOfArtLedger,
  writeStateOfArtLedger,
  type StateOfArtWriteInput,
} from './state-of-the-art-check.ts'

const repoRoot = join(import.meta.dirname, '..', '..')
const roots: string[] = []
const timestamp = '2026-08-27T12:00:00.000Z'

function outputRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-state-of-art-'))
  roots.push(root)
  return root
}

function inputWithPassedCommands(): StateOfArtWriteInput {
  const commands = READINESS_CATEGORIES.map(category => ({
    id: category.toLowerCase().replaceAll('-', '_'),
    category,
    command: `pnpm run evidence:${category.toLowerCase().replaceAll('-', '-')}`,
    status: 'passed' as const,
    startedAt: timestamp,
    finishedAt: timestamp,
    evidence: [`sanitized ${category} result`],
    artifactPaths: [],
  }))
  return {
    commands,
    artifacts: [],
    skippedCategories: [],
    readiness: {
      classification: 'MVP',
      claims: commands.map(command => ({
        category: command.category,
        status: 'proven' as const,
        evidenceRefs: [`command:${command.id}`],
      })),
      limitations: [],
    },
  }
}

function inputWithNonProvenClaim(
  status: Exclude<StateOfArtWriteInput['readiness']['claims'][number]['status'], 'proven'>,
): StateOfArtWriteInput {
  const input = inputWithPassedCommands()
  const target = input.commands[0]!
  return {
    ...input,
    commands: input.commands.map(command => command.id === target.id
      ? { ...command, status, reason: `the ${status} result is explicitly recorded` }
      : command),
    readiness: {
      ...input.readiness,
      claims: input.readiness.claims.map(claim => claim.category === target.category
        ? { ...claim, status }
        : claim),
      limitations: [`The ${target.category} claim is ${status}.`],
    },
  }
}

function rewriteJson(path: string, mutate: (value: Record<string, unknown>) => void): void {
  const value = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  mutate(value)
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('state-of-the-art evidence gate', () => {
  it('writes and checks a score-free, current ledger without running a gate', async () => {
    const root = outputRoot()
    const result = await writeStateOfArtLedger({
      repoRoot,
      artifactRoot: root,
      input: inputWithPassedCommands(),
      now: timestamp,
    })

    expect(result.evidence.artifacts).toHaveLength(42)
    expect(result.readiness.classification).toBe('MVP')
    const report = await checkStateOfArt({ repoRoot, artifactRoot: root })
    expect(report.status).toBe('valid')
    expect(report.classification).toBe('MVP')
    expect(report.commandCounts.passed).toBe(9)
    expect(report.commandCounts.failed).toBe(0)
  })

  it('accepts an explicit update that records a failed command and matching claim', async () => {
    const root = outputRoot()
    await writeStateOfArtLedger({ repoRoot, artifactRoot: root, input: inputWithPassedCommands(), now: timestamp })
    const input = inputWithPassedCommands()
    const failed = input.commands[0]!
    const commands = input.commands.map(command => command.id === failed.id
      ? { ...command, status: 'failed' as const, reason: 'the explicitly recorded command failed' }
      : command)
    const claims = input.readiness.claims.map(claim => claim.category === failed.category
      ? { ...claim, status: 'failed' as const }
      : claim)
    await updateStateOfArtLedger({
      repoRoot,
      artifactRoot: root,
      input: {
        commands: [commands[0]!],
        readiness: { ...input.readiness, claims, limitations: ['The architecture command is failed in this recorded run.'] },
      },
      now: '2026-08-27T12:01:00.000Z',
    })

    const report = await checkStateOfArt({ repoRoot, artifactRoot: root })
    expect(report.classification).toBe('MVP')
    expect(report.commandCounts.passed).toBe(8)
    expect(report.commandCounts.failed).toBe(1)
  })

  it.each(['Release Candidate', 'Production Candidate', 'Production Ready'] as const)(
    'rejects %s when a category is unavailable',
    async (classification) => {
      const root = outputRoot()
      const result = await writeStateOfArtLedger({
        repoRoot,
        artifactRoot: root,
        input: inputWithNonProvenClaim('unavailable'),
        now: timestamp,
      })
      rewriteJson(join(root, 'readiness.json'), (value) => {
        value.classification = classification
      })

      await expect(checkStateOfArt({
        repoRoot,
        artifactRoot: root,
        identity: {
          commit: result.evidence.commit,
          worktreeFingerprint: result.evidence.worktreeFingerprint,
        },
      })).rejects.toThrow(
        `${classification} requires proven evidence for every scorecard category`,
      )
    },
  )

  it.each(['unavailable', 'not-run'] as const)('accepts MVP with a %s category claim', async (status) => {
    const root = outputRoot()
    await writeStateOfArtLedger({
      repoRoot,
      artifactRoot: root,
      input: inputWithNonProvenClaim(status),
      now: timestamp,
    })

    const report = await checkStateOfArt({ repoRoot, artifactRoot: root })
    expect(report.classification).toBe('MVP')
    expect(report.commandCounts[status]).toBe(1)
  })

  it.each(['os', 'arch', 'node'] as const)('rejects a ledger recorded with a different host %s', async (field) => {
    const root = outputRoot()
    const foreignPlatform = {
      os: process.platform,
      arch: process.arch,
      node: process.versions.node,
      [field]: field === 'os'
        ? (process.platform === 'linux' ? 'darwin' : 'linux')
        : field === 'arch' ? (process.arch === 'x64' ? 'arm64' : 'x64') : '0.0.0',
    }
    const result = await writeStateOfArtLedger({
      repoRoot,
      artifactRoot: root,
      input: inputWithPassedCommands(),
      now: timestamp,
    })
    const evidencePath = join(root, 'evidence.json')
    const readinessPath = join(root, 'readiness.json')
    rewriteJson(evidencePath, (value) => {
      value.platform = foreignPlatform
    })
    const evidenceText = readFileSync(evidencePath, 'utf8')
    rewriteJson(readinessPath, (value) => {
      value.platform = foreignPlatform
      value.evidenceSha256 = createHash('sha256').update(evidenceText).digest('hex')
    })

    await expect(checkStateOfArt({
      repoRoot,
      artifactRoot: root,
      identity: { commit: result.evidence.commit, worktreeFingerprint: result.evidence.worktreeFingerprint },
    })).rejects.toThrow(
      `evidence is stale: platform does not match the current host (${field}=`,
    )
  })

  it('refuses to write evidence for a different host', async () => {
    const root = outputRoot()
    await expect(writeStateOfArtLedger({
      repoRoot,
      artifactRoot: root,
      input: inputWithPassedCommands(),
      now: timestamp,
      platform: { os: process.platform, arch: process.arch, node: '0.0.0' },
    })).rejects.toThrow('evidence is stale: platform does not match the current host (node=')
  })

  it('rejects a fingerprint changed for the current checkout', async () => {
    const root = outputRoot()
    await writeStateOfArtLedger({ repoRoot, artifactRoot: root, input: inputWithPassedCommands(), now: timestamp })
    const evidencePath = join(root, 'evidence.json')
    const readinessPath = join(root, 'readiness.json')
    rewriteJson(evidencePath, (value) => {
      value.worktreeFingerprint = '0'.repeat(64)
    })
    const evidenceText = readFileSync(evidencePath, 'utf8')
    rewriteJson(readinessPath, (value) => {
      value.worktreeFingerprint = '0'.repeat(64)
      value.evidenceSha256 = createHash('sha256').update(evidenceText).digest('hex')
    })

    await expect(checkStateOfArt({ repoRoot, artifactRoot: root })).rejects.toThrow(/stale: worktree fingerprint/)
  })

  it('rejects an artifact whose bytes no longer match the recorded hash', async () => {
    const root = outputRoot()
    await writeStateOfArtLedger({ repoRoot, artifactRoot: root, input: inputWithPassedCommands(), now: timestamp })
    const evidencePath = join(root, 'evidence.json')
    const readinessPath = join(root, 'readiness.json')
    rewriteJson(evidencePath, (value) => {
      const artifacts = value.artifacts as Array<Record<string, unknown>>
      artifacts[0]!.sha256 = '0'.repeat(64)
    })
    const evidenceText = readFileSync(evidencePath, 'utf8')
    rewriteJson(readinessPath, (value) => {
      value.evidenceSha256 = createHash('sha256').update(evidenceText).digest('hex')
    })

    await expect(checkStateOfArt({ repoRoot, artifactRoot: root })).rejects.toThrow(/artifact checksum mismatch/)
  })

  it('includes untracked non-ignored files in the worktree fingerprint', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-fingerprint-'))
    roots.push(root)
    execFileSync('git', ['init', '-q', root])
    writeFileSync(join(root, 'tracked.txt'), 'tracked\n')
    execFileSync('git', ['-C', root, 'add', 'tracked.txt'])
    execFileSync('git', ['-C', root, '-c', 'user.name=State Test', '-c', 'user.email=state@example.test', 'commit', '-qm', 'initial'])
    const before = currentWorktreeIdentity(root)
    writeFileSync(join(root, 'untracked.txt'), 'untracked\n')
    const after = currentWorktreeIdentity(root)
    expect(after.commit).toBe(before.commit)
    expect(after.worktreeFingerprint).not.toBe(before.worktreeFingerprint)
  })

  it('uses the documented generated output default', () => {
    expect(DEFAULT_ARTIFACT_ROOT).toBe('artifacts/engineering')
  })
})
