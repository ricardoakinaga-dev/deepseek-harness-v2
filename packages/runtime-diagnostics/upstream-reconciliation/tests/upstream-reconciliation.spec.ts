import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  analyzeDelta,
  defaultConfig,
  loadDocuments,
  runCustomInvariantGates,
  runProcess,
  runUpdateV2,
  resolveRepositoryPath,
  updaterOwnedPaths,
  validateSource,
  writeDefaultDocuments,
} from '../src/index.ts'
import { gitText, parseMergeSimulationConflictPaths, runGit } from '../src/git.ts'
import { UpdateV2Error } from '../src/errors.ts'
import { safeGateEnvironment } from '../src/invariants.ts'
import { writeJsonFile } from '../src/state.ts'
import type { CustomInvariantManifest, FetchedTarget, ProtectedPathPolicy } from '../src/types.ts'

const roots: string[] = []

afterEach(async () => {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }
})

describe('upstream reconciliation safety contracts', () => {
  it('keeps the custom repository identity distinct from the upstream source', () => {
    expect(defaultConfig().repository).toBe('ricardoakinaga-dev/deepseek-harness-v2')
    expect(defaultConfig().upstream.url).toBe('https://github.com/ricardoakinaga-dev/deepseek-harness.git')
    expect(updaterOwnedPaths({ ...defaultConfig(), stateDirectory: 'var/upstream' })).toContain('var/upstream/state.json')
  })

  it('rejects unsafe source refs and repository escapes', () => {
    expect(() => { validateSource({ url: 'https://example.com/repo.git', ref: 'refs/heads/main' }) }).not.toThrow()
    expect(() => { validateSource({ url: 'javascript:alert(1)', ref: 'refs/heads/main' }) }).toThrow(UpdateV2Error)
    expect(() => { validateSource({ url: 'https://example.com/repo.git', ref: 'main' }) }).toThrow(UpdateV2Error)
    expect(() => { resolveRepositoryPath('/tmp/repository', '../outside', 'stateDirectory') }).toThrow(UpdateV2Error)
    expect(() => { resolveRepositoryPath('/tmp/repository', '/tmp/outside', 'stateDirectory') }).toThrow(UpdateV2Error)
    expect(() => { resolveRepositoryPath('/tmp/repository', '.git/config', 'stateDirectory') }).toThrow(UpdateV2Error)
  })

  it('rejects a symlinked configured worktree before candidate creation', async () => {
    const root = await fixtureRoot('dsh-upstream-symlink-')
    await writeDefaultDocuments(root)
    await mkdir(join(root, '.worktrees'), { recursive: true })
    await mkdir(join(root, 'outside'), { recursive: true })
    await symlink(join(root, 'outside'), join(root, '.worktrees', 'upstream-v2'), 'dir')
    await expect(loadDocuments(root)).rejects.toMatchObject({ code: 'UPSTREAM_CONFIG_INVALID' })
  })

  it('rejects symlinked control-plane leaves and a symlinked repository root', async () => {
    const root = await fixtureRoot('dsh-upstream-symlink-leaf-')
    await writeDefaultDocuments(root)
    const configPath = join(root, '.upstream', 'config.json')
    const realConfig = join(root, '.upstream', 'config.real.json')
    await rename(configPath, realConfig)
    await symlink(realConfig, configPath, 'file')
    await expect(loadDocuments(root)).rejects.toMatchObject({ code: 'UPSTREAM_CONFIG_INVALID' })

    const realRoot = join(root, 'real-repository')
    await writeDefaultDocuments(realRoot)
    const linkedRoot = join(root, 'linked-repository')
    await symlink(realRoot, linkedRoot, 'dir')
    await expect(loadDocuments(linkedRoot)).rejects.toMatchObject({ code: 'UPSTREAM_CONFIG_INVALID' })
  })

  it('rebases owned state paths when a checked-in record comes from another worktree', async () => {
    const root = await fixtureRoot('dsh-upstream-relocated-state-')
    await writeDefaultDocuments(root)
    await writeJsonFile(join(root, '.upstream', 'state.json'), {
      schemaVersion: 1,
      integrationId: 'relocated-test',
      status: 'ANALYZED',
      customHead: null,
      baseCommit: null,
      upstream: null,
      mergeBase: null,
      candidateBranch: 'integration/upstream/relocated-test',
      candidateWorktree: '/old-worktree/.worktrees/upstream-v2/relocated-test',
      candidateMergeCommit: null,
      candidateCommit: null,
      evidenceDirectory: '/old-worktree/.upstream/evidence/relocated-test',
      conflicts: [],
      staleReason: null,
      updatedAt: new Date().toISOString(),
    })

    const documents = await loadDocuments(root)
    expect(documents.state?.evidenceDirectory).toBe(join(root, '.upstream', 'evidence', 'relocated-test'))
    expect(documents.state?.candidateWorktree).toBe(join(root, '.worktrees', 'upstream-v2', 'relocated-test'))
  })

  it('continues rejecting state paths that do not identify an owned relocation', async () => {
    const root = await fixtureRoot('dsh-upstream-invalid-state-path-')
    await writeDefaultDocuments(root)
    await writeJsonFile(join(root, '.upstream', 'state.json'), {
      schemaVersion: 1,
      integrationId: 'invalid-path-test',
      status: 'ANALYZED',
      customHead: null,
      baseCommit: null,
      upstream: null,
      mergeBase: null,
      candidateBranch: null,
      candidateWorktree: null,
      candidateMergeCommit: null,
      candidateCommit: null,
      evidenceDirectory: '/outside/not-evidence/invalid-path-test',
      conflicts: [],
      staleReason: null,
      updatedAt: new Date().toISOString(),
    })

    await expect(loadDocuments(root)).rejects.toMatchObject({ code: 'UPSTREAM_CONFIG_INVALID' })
  })

  it('passes argv data without shell interpretation', async () => {
    const root = await fixtureRoot('dsh-upstream-argv-')
    const marker = join(root, 'must-not-exist')
    const payload = `$(touch ${marker})`
    const result = await runProcess(process.execPath, ['-e', 'process.stdout.write(process.argv[1] ?? "")', payload], {
      cwd: root,
      timeoutMs: 5_000,
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe(payload)
    await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('records Git and merge-driver conflict paths from simulation diagnostics', () => {
    expect(parseMergeSimulationConflictPaths([
      'CONFLICT (content): Merge conflict in packages/core/session/src/types.ts',
      '      packages/core/session/src/types.ts',
      'merge-translation-pairing: fixtures/merge-guide.txt has content conflicts',
      'merge-translation-pairing: fixtures/manual.txt and fixtures/manual.zh.txt clean merges diverge structurally: heading count',
      'merge-translation-pairing: ancestor fixtures/manual.i18n.yaml is not a valid two-hash pairing record',
    ].join('\n'))).toEqual([
      'fixtures/manual.i18n.yaml',
      'fixtures/manual.txt',
      'fixtures/manual.zh.txt',
      'fixtures/merge-guide.txt',
      'packages/core/session/src/types.ts',
    ])
  })

  it('removes credential and user-tool configuration from validation environments', () => {
    const previous = {
      apiKey: process.env.DEEPSEEK_API_KEY,
      token: process.env.GITHUB_TOKEN,
      userConfig: process.env.NPM_CONFIG_USERCONFIG,
    }
    process.env.DEEPSEEK_API_KEY = 'test-secret'
    process.env.GITHUB_TOKEN = 'test-token'
    process.env.NPM_CONFIG_USERCONFIG = '/home/user/.npmrc'
    const environment = safeGateEnvironment('/tmp/dsh-validation-home')
    if (previous.apiKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previous.apiKey
    if (previous.token === undefined) delete process.env.GITHUB_TOKEN
    else process.env.GITHUB_TOKEN = previous.token
    if (previous.userConfig === undefined) delete process.env.NPM_CONFIG_USERCONFIG
    else process.env.NPM_CONFIG_USERCONFIG = previous.userConfig
    expect(environment.DEEPSEEK_API_KEY).toBeUndefined()
    expect(environment.GITHUB_TOKEN).toBeUndefined()
    expect(environment.NPM_CONFIG_USERCONFIG).toBeUndefined()
    expect(environment.HOME).toBe('/tmp/dsh-validation-home')
    expect(environment.npm_config_ignore_scripts).toBe('true')
  })

  it('returns MISSING rather than PASS when a critical invariant test disappears', async () => {
    const root = await fixtureRoot('dsh-upstream-invariant-')
    const manifest: CustomInvariantManifest = {
      schemaVersion: 1,
      entries: [{
        id: 'TEST-001',
        description: 'missing fixture',
        severity: 'critical',
        area: 'TEST',
        owner: 'test',
        status: 'active',
        command: ['node', '-e', 'process.exit(0)'],
        testFiles: ['missing.spec.ts'],
        protectedPaths: ['src'],
        critical: true,
      }],
    }
    await expect(runCustomInvariantGates(root, manifest, 5_000)).resolves.toMatchObject({
      passed: false,
      results: [{ id: 'TEST-001', status: 'MISSING' }],
    })
  })

  it('classifies shared session changes as semantic critical overlap', async () => {
    const root = await fixtureRoot('dsh-upstream-analysis-')
    await initRepository(root)
    await writeFile(join(root, 'README.md'), 'base\n')
    await runGit(['add', 'README.md'], { cwd: root })
    await commit(root, 'base')
    const base = await gitText(['rev-parse', 'HEAD'], root)
    await runGit(['checkout', '-b', 'custom'], { cwd: root })
    await mkdir(join(root, 'packages/core/session/src'), { recursive: true })
    await writeFile(join(root, 'packages/core/session/src/types.ts'), 'custom\n', { flag: 'w' })
    await runGit(['add', 'packages/core/session/src/types.ts'], { cwd: root })
    await commit(root, 'custom session behavior')
    await runGit(['branch', 'upstream', base], { cwd: root })
    await runGit(['checkout', 'upstream'], { cwd: root })
    await mkdir(join(root, 'packages/core/session/src'), { recursive: true })
    await writeFile(join(root, 'packages/core/session/src/types.ts'), 'upstream\n')
    await runGit(['add', 'packages/core/session/src/types.ts'], { cwd: root })
    await commit(root, 'upstream session behavior')
    const upstream = await gitText(['rev-parse', 'HEAD'], root)
    await runGit(['checkout', 'custom'], { cwd: root })
    const policy: ProtectedPathPolicy = {
      schemaVersion: 1,
      entries: [{ prefix: 'packages/core/session', severity: 'critical', reason: 'session data' }],
    }
    const target: FetchedTarget = {
      url: 'file:///tmp/upstream.git',
      ref: 'refs/heads/master',
      commit: upstream,
      fetchedAt: new Date().toISOString(),
    }
    const report = await analyzeDelta({
      root,
      config: defaultConfig(),
      baseCommit: base,
      customHead: await gitText(['rev-parse', 'HEAD'], root),
      target,
      integrationId: 'upstream-test-analysis',
      invariants: { schemaVersion: 1, entries: [] },
      ledger: { schemaVersion: 1, entries: [] },
      protectedPaths: policy,
      migrations: { schemaVersion: 1, entries: [] },
      simulate: true,
    })
    expect(report.delta.customOnlyCommits).toBe(1)
    expect(report.delta.upstreamOnlyCommits).toBe(1)
    expect(report.delta.overlappingFiles).toBe(1)
    expect(report.risk.level).toBe('CRITICAL')
    expect(report.risk.semanticOverlaps).toContain('packages/core/session/src/types.ts')
    expect(report.mergeSimulation?.clean).toBe(false)
  })

  it('check fetches an exact local target, records analysis, and never changes HEAD', async () => {
    const root = await fixtureRoot('dsh-upstream-check-')
    const source = join(root, 'source')
    const workspace = join(root, 'workspace')
    await initRepository(source)
    await writeFile(join(source, 'README.md'), 'base\n')
    await runGit(['add', 'README.md'], { cwd: source })
    await commit(source, 'base')
    await runGit(['clone', source, workspace], { cwd: root })
    await runGit(['config', 'user.email', 'upstream-tests@example.invalid'], { cwd: workspace })
    await runGit(['config', 'user.name', 'upstream tests'], { cwd: workspace })
    await writeDefaultDocuments(workspace)
    await runGit(['add', '.upstream'], { cwd: workspace })
    await commit(workspace, 'initialize updater documents')
    const before = await gitText(['rev-parse', 'HEAD'], workspace)
    await mkdir(join(source, 'docs'), { recursive: true })
    await writeFile(join(source, 'docs', 'architecture.md'), 'new\n')
    await runGit(['add', 'docs/architecture.md'], { cwd: source })
    await commit(source, 'upstream change')
    const result = await runUpdateV2({
      root: workspace,
      operation: 'check',
      upstreamUrl: pathToFileURL(source).href,
      upstreamRef: 'refs/heads/master',
    })
    expect(result.status).toBe('INITIALIZATION_REQUIRED')
    expect(result.report?.source.commit).toBe(await gitText(['rev-parse', 'HEAD'], source))
    expect(await gitText(['rev-parse', 'HEAD'], workspace)).toBe(before)
    expect(result.report?.initializationRequired).toBe(true)
    expect(result.report?.waves.map(wave => wave.id)).toContain('W9')
    const state = await loadDocuments(workspace)
    await expect(readFile(join(state.evidenceDirectory, result.integrationId ?? '', 'delta.md'), 'utf8')).resolves.toContain('# Upstream delta')
    await expect(readdir(join(state.evidenceDirectory, 'cache'))).resolves.toHaveLength(1)
    await expect(runUpdateV2({ root: workspace, operation: 'status' })).resolves.toMatchObject({
      status: 'INITIALIZATION_REQUIRED',
      blocked: true,
      latestKnownUpstream: result.report?.source.commit,
      commitsBehind: null,
      updateAvailable: true,
      customInvariantVersion: 1,
      activeInvariantCount: 0,
    })
  }, 15_000)
})

async function fixtureRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

async function initRepository(root: string): Promise<void> {
  await mkdir(root, { recursive: true })
  await runGit(['init', '--initial-branch=master'], { cwd: root })
  await runGit(['config', 'user.email', 'upstream-tests@example.invalid'], { cwd: root })
  await runGit(['config', 'user.name', 'upstream tests'], { cwd: root })
}

async function commit(root: string, message: string): Promise<void> {
  await runGit(['commit', '--no-verify', '-m', message], { cwd: root })
}
