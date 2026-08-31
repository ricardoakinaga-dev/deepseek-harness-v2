import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  loadDocuments,
  runUpdateV2,
  withUpdateLock,
  writeDefaultDocuments,
} from '../src/index.ts'
import { commitCount, dirtyPaths, gitText, runGit } from '../src/git.ts'
import { writeJsonFile } from '../src/state.ts'

const roots: string[] = []

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }
})

describe('upstream reconciliation lifecycle', () => {
  it('promotes a verified candidate cleanly and rolls back the exact merge safely', async () => {
    const fixture = await candidateFixture('full')
    const fakeBin = join(fixture.container, 'fake-bin')
    await mkdir(fakeBin, { recursive: true })
    const fakePnpm = join(fakeBin, 'pnpm')
    await writeFile(fakePnpm, '#!/usr/bin/env node\nprocess.exit(0)\n')
    await chmod(fakePnpm, 0o755)
    const previousPath = process.env.PATH
    process.env.PATH = `${fakeBin}:${previousPath ?? ''}`
    try {
      const candidate = await runUpdateV2({ root: fixture.workspace, operation: 'run', integrationId: 'promote-test' })
      expect(candidate.status).toBe('VERIFIED')
      expect(candidate.validation?.passed).toBe(true)
      expect(candidate.validation?.gates.filter(gate => gate.status === 'PASS').length).toBeGreaterThanOrEqual(20)
      expect(candidate.validation?.gates.map(gate => gate.id)).toEqual(expect.arrayContaining([
        'repository-integrity', 'git-diff-check', 'static-typecheck', 'lint', 'affected-tests',
        'full-suite', 'coverage', 'snapshots', 'e2e', 'build', 'hygiene', 'documentation',
        'artifact-tests', 'linux-primary', 'security', 'readiness', 'recovery', 'isolation',
        'data-security', 'release',
      ]))
      const candidateState = await loadDocuments(fixture.workspace)
      expect(candidateState.state?.candidateMergeCommit).not.toBeNull()
      expect(candidateState.state?.candidateCommit).not.toBeNull()

      const promoted = await runUpdateV2({ root: fixture.workspace, operation: 'promote', integrationId: 'promote-test', yes: true })
      expect(promoted.status).toBe('PROMOTED')
      expect(promoted.dirty).toBe(false)
      const promotedState = await loadDocuments(fixture.workspace)
      expect(promotedState.base.integratedCommit).toBe(promotedState.state?.upstream?.commit)
      expect(promotedState.base.integrationCommit).toBe(promotedState.state?.candidateMergeCommit)
      expect(await dirtyPaths(fixture.workspace, ['.upstream/state.json', '.upstream/evidence/', '.upstream/history/', '.upstream/lock.json', '.worktrees/upstream-v2/'])).toEqual([])

      const gatesPath = join(promotedState.evidenceDirectory, 'promote-test', 'gates.json')
      const gates = await readFile(gatesPath, 'utf8')
      const tamperedGates = JSON.parse(gates) as { passed: boolean }
      tamperedGates.passed = false
      await writeFile(gatesPath, `${JSON.stringify(tamperedGates)}\n`)
      await expect(runUpdateV2({ root: fixture.workspace, operation: 'promote', integrationId: 'promote-test', yes: true })).rejects.toMatchObject({ code: 'UPSTREAM_STALE' })
      await writeFile(gatesPath, gates)
      await expect(runUpdateV2({ root: fixture.workspace, operation: 'rollback', integrationId: 'promote-test', rollbackRef: 'refs/heads/master', yes: true })).rejects.toMatchObject({ code: 'UPSTREAM_INVALID_INPUT' })

      const rolledBack = await runUpdateV2({ root: fixture.workspace, operation: 'rollback', integrationId: 'promote-test', yes: true })
      expect(rolledBack.status).toBe('ABORTED')
      expect(rolledBack.dirty).toBe(false)
      const afterRollback = await loadDocuments(fixture.workspace)
      expect(afterRollback.base.integratedCommit).toBe(fixture.base)
      expect(afterRollback.base.integrationCommit).toBeNull()
      expect(afterRollback.state?.candidateCommit).toBeNull()
      expect(await dirtyPaths(fixture.workspace, ['.upstream/state.json', '.upstream/evidence/', '.upstream/history/', '.upstream/lock.json', '.worktrees/upstream-v2/'])).toEqual([])
    } finally {
      process.env.PATH = previousPath
    }
  }, 60_000)

  it('creates an isolated candidate, retains failed-gate evidence, and aborts it explicitly', async () => {
    const fixture = await candidateFixture()
    const result = await runUpdateV2({ root: fixture.workspace, operation: 'run', integrationId: 'candidate-test' })

    expect(result.status).toBe('REJECTED')
    expect(result.blocked).toBe(true)
    expect(result.validation?.gates.some(gate => gate.status === 'MISSING')).toBe(true)
    const afterRun = await loadDocuments(fixture.workspace)
    expect(afterRun.state?.candidateBranch).toBe('integration/upstream/candidate-test')
    expect(afterRun.state?.candidateWorktree).not.toBeNull()
    await expect(stat(afterRun.state?.candidateWorktree ?? '')).resolves.toBeTruthy()
    await expect(readFile(join(afterRun.evidenceDirectory, 'candidate-test', 'gates.json'), 'utf8')).resolves.toContain('MISSING')
    const beforePromotion = await gitText(['rev-parse', 'HEAD'], fixture.workspace)
    await expect(runUpdateV2({ root: fixture.workspace, operation: 'check', integrationId: 'new-analysis' })).resolves.toMatchObject({
      status: 'ANALYZED',
    })
    const afterCheck = await loadDocuments(fixture.workspace)
    expect(afterCheck.state?.integrationId).toBe('candidate-test')
    expect(afterCheck.state?.candidateBranch).toBe('integration/upstream/candidate-test')
    await expect(runUpdateV2({ root: fixture.workspace, operation: 'promote', integrationId: 'candidate-test', yes: true })).rejects.toMatchObject({
      code: 'UPSTREAM_NOT_VERIFIED',
    })
    await expect(gitText(['rev-parse', 'HEAD'], fixture.workspace)).resolves.toBe(beforePromotion)

    await writeFile(join(afterRun.state?.candidateWorktree ?? '', 'candidate-uncommitted.txt'), 'stale\n')
    await expect(runUpdateV2({ root: fixture.workspace, operation: 'verify-candidate', integrationId: 'candidate-test' })).rejects.toMatchObject({
      code: 'UPSTREAM_STALE',
    })

    const aborted = await runUpdateV2({ root: fixture.workspace, operation: 'abort', integrationId: 'candidate-test' })
    expect(aborted.status).toBe('ABORTED')
    expect(await gitText(['show-ref', '--verify', '--quiet', 'refs/heads/integration/upstream/candidate-test'], fixture.workspace).catch(() => 'missing')).toBe('missing')
    await expect(stat(join(fixture.workspace, '.worktrees', 'upstream-v2', 'candidate-test'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(join(fixture.workspace, '.upstream', 'evidence', 'candidate-test', 'manifest.json'), 'utf8')).resolves.toContain('candidate-test')
  }, 60_000)

  it('fails closed on a pre-existing lock owned by another integration', async () => {
    const fixture = await candidateFixture()
    const documents = await loadDocuments(fixture.workspace)
    await writeJsonFile(join(documents.stateDirectory, 'lock.json'), {
      schemaVersion: 1,
      integrationId: 'other-integration',
      pid: 999999,
      host: 'test-host',
      createdAt: new Date().toISOString(),
    }, 0o600)

    await expect(withUpdateLock(documents, 'candidate-test', async () => 'unreachable')).rejects.toMatchObject({
      code: 'UPSTREAM_LOCK_HELD',
    })
    await expect(readFile(join(documents.stateDirectory, 'lock.json'), 'utf8')).resolves.toContain('other-integration')
  }, 15_000)

  it('rejects upstream attempts to replace the reconciliation control plane', async () => {
    const fixture = await candidateFixture()
    await mkdir(join(fixture.source, '.upstream'), { recursive: true })
    await writeFile(join(fixture.source, '.upstream', 'config.json'), '{"schemaVersion":1}\n')
    await writeFile(join(fixture.source, '.upstream', 'custom-invariants.json'), '{"schemaVersion":1,"entries":[]}\n')
    await runGit(['add', '.upstream'], { cwd: fixture.source })
    await commit(fixture.source, 'replace reconciliation control plane')

    const result = await runUpdateV2({ root: fixture.workspace, operation: 'run', integrationId: 'control-plane-test' })
    expect(result.status).toBe('REJECTED')
    expect(result.report?.risk.level).toBe('CRITICAL')
    expect(result.report?.paths.filter(path => path.path.startsWith('.upstream/')).length).toBeGreaterThan(0)
    expect((await loadDocuments(fixture.workspace)).state?.candidateBranch).toBeNull()
  }, 30_000)

  it('requires explicit base reinitialization when the configured source changes', async () => {
    const fixture = await candidateFixture()
    const alternate = join(fixture.container, 'alternate')
    await initRepository(alternate)
    await writeFile(join(alternate, 'README.md'), 'alternate\n')
    await runGit(['add', 'README.md'], { cwd: alternate })
    await commit(alternate, 'alternate source')
    const configPath = join(fixture.workspace, '.upstream', 'config.json')
    const config = JSON.parse(await readFile(configPath, 'utf8')) as Record<string, unknown>
    config.upstream = { url: pathToFileURL(alternate).href, ref: 'refs/heads/master' }
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`)

    await expect(runUpdateV2({ root: fixture.workspace, operation: 'status' })).rejects.toMatchObject({ code: 'UPSTREAM_BASE_REQUIRED' })
  }, 15_000)

  it('counts a thousand-plus commit history without a per-commit tree scan', async () => {
    const root = await fixtureRoot('dsh-upstream-many-')
    await initRepository(root)
    await writeFile(join(root, 'README.md'), 'base\n')
    await runGit(['add', 'README.md'], { cwd: root })
    await commit(root, 'base')
    const base = await gitText(['rev-parse', 'HEAD'], root)
    for (let index = 0; index < 1_001; index += 1) {
      await runGit(['commit', '--allow-empty', '-m', `history ${String(index)}`], { cwd: root })
    }
    const head = await gitText(['rev-parse', 'HEAD'], root)
    await expect(commitCount(root, head, base)).resolves.toBe(1_001)
  }, 60_000)
})

interface CandidateFixture {
  readonly container: string
  readonly source: string
  readonly workspace: string
  readonly base: string
}

async function candidateFixture(validationProfile: 'local-focused' | 'full' = 'local-focused'): Promise<CandidateFixture> {
  const container = await fixtureRoot('dsh-upstream-lifecycle-')
  const source = join(container, 'source')
  const workspace = join(container, 'workspace')
  await initRepository(source)
  await writeFile(join(source, 'README.md'), 'base\n')
  await writeFile(join(source, 'package.json'), JSON.stringify({
    name: 'temporary-upstream-fixture',
    private: true,
    scripts: {
      typecheck: 'node -e "process.exit(0)"',
      test: 'node -e "process.exit(0)"',
      lint: 'node -e "process.exit(0)"',
      constraints: 'node -e "process.exit(0)"',
      'verify-package-paths': 'node -e "process.exit(0)"',
      'verify-cordis-catalog': 'node -e "process.exit(0)"',
      duplication: 'node -e "process.exit(0)"',
      'check:ci:static': 'node -e "process.exit(0)"',
      'test:affected': 'node -e "process.exit(0)"',
      'test:coverage': 'node -e "process.exit(0)"',
      'test:snapshot': 'node -e "process.exit(0)"',
      'test:e2e': 'node -e "process.exit(0)"',
      build: 'node -e "process.exit(0)"',
      hygiene: 'node -e "process.exit(0)"',
      'doc-sync': 'node -e "process.exit(0)"',
      'check:ci:artifacts': 'node -e "process.exit(0)"',
      'check:ci:linux-primary': 'node -e "process.exit(0)"',
      'security:check': 'node -e "process.exit(0)"',
      'phase5:readiness': 'node -e "process.exit(0)"',
      'phase5:recovery': 'node -e "process.exit(0)"',
      'phase5:isolation': 'node -e "process.exit(0)"',
      'phase5:data-security': 'node -e "process.exit(0)"',
      'release:check': 'node -e "process.exit(0)"',
    },
  }, null, 2) + '\n')
  await mkdir(join(source, 'packages', 'demo', 'src', 'tests'), { recursive: true })
  await writeFile(join(source, 'packages', 'demo', 'package.json'), JSON.stringify({ name: '@fixture/demo', private: true }, null, 2) + '\n')
  await writeFile(join(source, 'packages', 'demo', 'src', 'code.ts'), 'export const value = 1\n')
  await writeFile(join(source, 'packages', 'demo', 'src', 'tests', 'fixture.spec.ts'), 'export {}\n')
  await runGit(['add', '.'], { cwd: source })
  await commit(source, 'base')
  const base = await gitText(['rev-parse', 'HEAD'], source)
  await runGit(['clone', source, workspace], { cwd: container })
  await configureIdentity(workspace)
  await writeDefaultDocuments(workspace)
  const config = JSON.parse(await readFile(join(workspace, '.upstream', 'config.json'), 'utf8')) as Record<string, unknown>
  config.repository = 'temporary-upstream-fixture'
  config.upstream = { url: pathToFileURL(source).href, ref: 'refs/heads/master' }
  config.validationProfile = validationProfile
  await writeFile(join(workspace, '.upstream', 'config.json'), `${JSON.stringify(config, null, 2)}\n`)
  await writeFile(join(workspace, '.upstream', 'base.json'), `${JSON.stringify({
    schemaVersion: 1,
    repository: 'temporary-upstream-fixture',
    branch: 'master',
    integratedCommit: base,
    integratedAt: new Date().toISOString(),
    integrationCommit: null,
    customHeadAtIntegration: base,
    upstream: config.upstream,
  }, null, 2)}\n`)
  await writeFile(join(workspace, '.upstream', 'custom-invariants.json'), `${JSON.stringify({
    schemaVersion: 1,
    entries: [{
      id: 'FIXTURE-001',
      description: 'fixture invariant',
      severity: 'critical',
      area: 'TEST',
      owner: 'test',
      status: 'active',
      command: ['node', '-e', 'process.exit(0)'],
      testFiles: ['fixture.spec.ts'],
      protectedPaths: ['fixture.spec.ts'],
      critical: true,
    }],
  }, null, 2)}\n`)
  await writeFile(join(workspace, 'fixture.spec.ts'), 'export {}\n')
  await writeFile(join(workspace, 'custom.txt'), 'custom\n')
  await runGit(['add', '.'], { cwd: workspace })
  await commit(workspace, 'custom change')
  await writeFile(join(source, 'packages', 'demo', 'src', 'code.ts'), 'export const value = 2\n')
  await runGit(['add', 'packages/demo/src/code.ts'], { cwd: source })
  await commit(source, 'upstream change')
  return { container, source, workspace, base }
}

async function fixtureRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

async function initRepository(root: string): Promise<void> {
  await mkdir(root, { recursive: true })
  await runGit(['init', '--initial-branch=master'], { cwd: root })
  await configureIdentity(root)
}

async function configureIdentity(root: string): Promise<void> {
  await runGit(['config', 'user.email', 'upstream-tests@example.invalid'], { cwd: root })
  await runGit(['config', 'user.name', 'upstream tests'], { cwd: root })
}

async function commit(root: string, message: string): Promise<void> {
  await runGit(['commit', '--no-verify', '-m', message], { cwd: root })
}
