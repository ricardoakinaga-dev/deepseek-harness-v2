import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DATA_EVIDENCE_MANIFEST_VERSION,
  DataEvidenceError,
  checkDataEvidenceArchive,
  reportDataEvidenceRetention,
  restoreDataEvidenceArchive,
  writeDataEvidenceArchive,
} from './phase4-data-evidence.ts'

const roots: string[] = []
const sourceIdentity = 'synthetic-phase4-fixture'
const schemaVersion = 7
const createdAt = '2026-08-20T12:00:00.000Z'

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-phase4-data-evidence-'))
  roots.push(value)
  return value
}

function source(rootPath: string): string {
  const sourcePath = join(rootPath, 'source')
  mkdirSync(join(sourcePath, 'nested'), { recursive: true })
  writeFileSync(join(sourcePath, 'alpha.txt'), 'synthetic alpha\n')
  writeFileSync(join(sourcePath, 'nested', 'state.json'), '{"kind":"synthetic","id":"fixture-1"}\n')
  return sourcePath
}

function writeArchive(rootPath: string, archiveName = 'archive', archiveCreatedAt = createdAt): string {
  const archivePath = join(rootPath, archiveName)
  writeDataEvidenceArchive({
    repoRoot: rootPath,
    sourcePath: source(rootPath),
    archivePath,
    sourceIdentity,
    schemaVersion,
    createdAt: archiveCreatedAt,
  })
  return archivePath
}

function expectDataError(action: () => unknown, code: DataEvidenceError['code']): DataEvidenceError {
  try {
    action()
  } catch (error) {
    expect(error).toBeInstanceOf(DataEvidenceError)
    expect((error as DataEvidenceError).code).toBe(code)
    return error as DataEvidenceError
  }
  throw new Error(`expected ${code}`)
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true })
})
describe('phase 4 data evidence', () => {
  it('writes a versioned manifest and validates normalized file evidence', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const result = checkDataEvidenceArchive({
      repoRoot,
      archivePath,
      sourceIdentity,
      schemaVersion,
    })

    expect(result.status).toBe('valid')
    expect(result.manifest.manifestVersion).toBe(DATA_EVIDENCE_MANIFEST_VERSION)
    expect(result.manifest.sourceIdentity).toBe(sourceIdentity)
    expect(result.manifest.schemaVersion).toBe(schemaVersion)
    expect(result.manifest.files.map(file => file.path)).toEqual(['alpha.txt', 'nested/state.json'])
    expect(result.manifest.files[0]).toEqual({
      path: 'alpha.txt',
      bytes: Buffer.byteLength('synthetic alpha\n'),
      sha256: createHash('sha256').update('synthetic alpha\n').digest('hex'),
    })
    expect(result.totalBytes).toBe(result.manifest.files.reduce((sum, file) => sum + file.bytes, 0))
  })

  it('rejects traversal paths introduced into a manifest', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const manifestPath = join(archivePath, 'manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { files: Array<{ path: string }> }
    manifest.files[0]!.path = '../outside.txt'
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

    expectDataError(() => checkDataEvidenceArchive({ repoRoot, archivePath }), 'DATA_PATH_INVALID')
    expect(existsSync(join(repoRoot, 'outside.txt'))).toBe(false)
  })

  it('rejects symlinks in the source tree', () => {
    const repoRoot = root()
    const sourcePath = source(repoRoot)
    try {
      symlinkSync(join(sourcePath, 'alpha.txt'), join(sourcePath, 'link.txt'))
    } catch {
      return
    }

    expectDataError(() => writeDataEvidenceArchive({
      repoRoot,
      sourcePath,
      archivePath: join(repoRoot, 'archive'),
      sourceIdentity,
      schemaVersion,
    }), 'DATA_SYMLINK_REJECTED')
  })

  it('rejects secret-looking source content without archiving it', () => {
    const repoRoot = root()
    const sourcePath = source(repoRoot)
    writeFileSync(join(sourcePath, 'credentials.env'), 'DEEPSEEK_API_KEY=synthetic-placeholder-1234567890\n')
    writeFileSync(join(sourcePath, 'ci.env'), 'NPM_TOKEN=synthetic-npm-token-1234567890\nAWS_SECRET_ACCESS_KEY=synthetic-aws-secret-1234567890\n')

    expectDataError(() => writeDataEvidenceArchive({
      repoRoot,
      sourcePath,
      archivePath: join(repoRoot, 'archive'),
      sourceIdentity,
      schemaVersion,
    }), 'DATA_SECRET_REJECTED')
    expect(existsSync(join(repoRoot, 'archive'))).toBe(false)
  })

  it('reports tampered payloads as a typed integrity failure before restore', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    writeFileSync(join(archivePath, 'files', 'alpha.txt'), 'tampered\n')
    const targetPath = join(repoRoot, 'restored')

    expectDataError(() => checkDataEvidenceArchive({ repoRoot, archivePath }), 'DATA_INTEGRITY_FAILURE')
    expectDataError(() => restoreDataEvidenceArchive({ repoRoot, archivePath, targetPath }), 'DATA_INTEGRITY_FAILURE')
    expect(existsSync(targetPath)).toBe(false)
  })

  it('refuses a non-empty restore target and preserves its existing data', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const targetPath = join(repoRoot, 'restored')
    mkdirSync(targetPath)
    writeFileSync(join(targetPath, 'sentinel.txt'), 'keep this synthetic file\n')

    expectDataError(() => restoreDataEvidenceArchive({ repoRoot, archivePath, targetPath }), 'DATA_TARGET_NOT_EMPTY')
    expect(readFileSync(join(targetPath, 'sentinel.txt'), 'utf8')).toBe('keep this synthetic file\n')
  })

  it('refuses an incompatible schema before creating a target', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const targetPath = join(repoRoot, 'restored')

    expectDataError(() => restoreDataEvidenceArchive({
      repoRoot,
      archivePath,
      targetPath,
      schemaVersion: schemaVersion + 1,
    }), 'DATA_SCHEMA_MISMATCH')
    expect(existsSync(targetPath)).toBe(false)
  })

  it('supports dry-run restore validation without creating or changing the target', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const targetPath = join(repoRoot, 'restored')
    const report = restoreDataEvidenceArchive({
      repoRoot,
      archivePath,
      targetPath,
      sourceIdentity,
      schemaVersion,
      dryRun: true,
    })

    expect(report.status).toBe('validated')
    expect(report.dryRun).toBe(true)
    expect(report.published).toBe(false)
    expect(existsSync(targetPath)).toBe(false)
  })

  it('refuses an explicitly active target and publishes into an empty target atomically', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const activeTarget = join(repoRoot, 'active-target')
    mkdirSync(activeTarget)
    expectDataError(() => restoreDataEvidenceArchive({
      repoRoot,
      archivePath,
      targetPath: activeTarget,
      activeTarget: true,
    }), 'DATA_TARGET_ACTIVE')

    const targetPath = join(repoRoot, 'restored')
    mkdirSync(targetPath)
    const report = restoreDataEvidenceArchive({ repoRoot, archivePath, targetPath })
    expect(report.status).toBe('restored')
    expect(report.published).toBe(true)
    expect(readFileSync(join(targetPath, 'alpha.txt'), 'utf8')).toBe('synthetic alpha\n')
    expect(readFileSync(join(targetPath, 'nested', 'state.json'), 'utf8')).toContain('fixture-1')
  })

  it('returns a report-only retention assessment and never deletes eligible archives', () => {
    const repoRoot = root()
    const oldArchive = writeArchive(repoRoot, 'old-archive', '2020-01-01T00:00:00.000Z')
    const currentArchive = writeArchive(repoRoot, 'current-archive', '2026-08-28T12:00:00.000Z')
    const report = reportDataEvidenceRetention({
      repoRoot,
      archiveRoot: repoRoot,
      now: '2026-08-28T12:00:00.000Z',
      retentionDays: 1,
      sourceIdentity,
    })

    expect(report.status).toBe('report-only')
    expect(report.dryRun).toBe(true)
    expect(report.deletionAttempted).toBe(false)
    expect(report.deleted).toEqual([])
    expect(report.eligible.map(item => item.archivePath)).toEqual([oldArchive])
    expect(report.retained.map(item => item.archivePath)).toEqual([currentArchive])
    expect(existsSync(oldArchive)).toBe(true)
    expect(existsSync(currentArchive)).toBe(true)
  })
})
