import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkEncryptedDataEvidenceArchive,
  Phase5DataSecurityError,
  restoreEncryptedDataEvidenceArchive,
  writeEncryptedDataEvidenceArchive,
} from './phase5-data-security.ts'

const roots: string[] = []
const key = randomBytes(32)

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-phase5-data-security-'))
  roots.push(value)
  return value
}

function source(rootPath: string): string {
  const value = join(rootPath, 'source')
  mkdirSync(join(value, 'nested'), { recursive: true })
  writeFileSync(join(value, 'alpha.txt'), 'phase5 alpha\n')
  writeFileSync(join(value, 'nested', 'state.json'), '{"kind":"phase5","id":"fixture-1"}\n')
  return value
}

function writeArchive(rootPath: string): string {
  const archivePath = join(rootPath, 'encrypted')
  writeEncryptedDataEvidenceArchive({
    repoRoot: rootPath,
    sourcePath: source(rootPath),
    archivePath,
    sourceIdentity: 'phase5-fixture',
    schemaVersion: 8,
    keyId: 'test-key-v1',
    resolveKey: id => id === 'test-key-v1' ? key : undefined,
    createdAt: '2026-08-29T12:00:00.000Z',
  })
  return archivePath
}

function expectError(action: () => unknown, code: Phase5DataSecurityError['code']): void {
  try {
    action()
  } catch (error) {
    expect(error).toBeInstanceOf(Phase5DataSecurityError)
    expect((error as Phase5DataSecurityError).code).toBe(code)
    return
  }
  throw new Error(`expected ${code}`)
}

afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true })
})

describe('phase 5 encrypted data security', () => {
  it('writes an authenticated envelope without persisting key bytes and validates it', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const manifest = readFileSync(join(archivePath, 'manifest.json'), 'utf8')
    expect(manifest).toContain('test-key-v1')
    expect(manifest).not.toContain(key.toString('base64'))
    expect(checkEncryptedDataEvidenceArchive({
      repoRoot,
      archivePath,
      sourceIdentity: 'phase5-fixture',
      schemaVersion: 8,
      resolveKey: id => id === 'test-key-v1' ? key : undefined,
    })).toMatchObject({ status: 'valid', keyId: 'test-key-v1', fileCount: 2, totalBytes: 48 })
  })

  it('restores through dry-run and atomic staging while preserving the source', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    const targetPath = join(repoRoot, 'restored')
    const dryRun = restoreEncryptedDataEvidenceArchive({
      repoRoot,
      archivePath,
      targetPath,
      dryRun: true,
      resolveKey: () => key,
    })
    expect(dryRun).toMatchObject({ status: 'validated', published: false })
    expect(existsSync(targetPath)).toBe(false)
    const restored = restoreEncryptedDataEvidenceArchive({ repoRoot, archivePath, targetPath, resolveKey: () => key })
    expect(restored).toMatchObject({ status: 'restored', published: true })
    expect(readFileSync(join(targetPath, 'alpha.txt'), 'utf8')).toBe('phase5 alpha\n')
    expect(readFileSync(join(targetPath, 'nested', 'state.json'), 'utf8')).toContain('phase5')
    expect(existsSync(join(repoRoot, 'source'))).toBe(true)
  })

  it('rejects missing or wrong keys, tampered ciphertext, active targets, and non-empty targets', () => {
    const repoRoot = root()
    const archivePath = writeArchive(repoRoot)
    expectError(() => checkEncryptedDataEvidenceArchive({ repoRoot, archivePath, resolveKey: () => undefined }), 'PHASE5_KEY_UNAVAILABLE')
    expectError(() => checkEncryptedDataEvidenceArchive({ repoRoot, archivePath, resolveKey: () => randomBytes(32) }), 'PHASE5_INTEGRITY_FAILURE')
    const active = join(repoRoot, 'active')
    mkdirSync(active)
    expectError(() => restoreEncryptedDataEvidenceArchive({ repoRoot, archivePath, targetPath: active, active: true, resolveKey: () => key }), 'PHASE5_TARGET_ACTIVE')
    const nonEmpty = join(repoRoot, 'non-empty')
    mkdirSync(nonEmpty)
    writeFileSync(join(nonEmpty, 'sentinel'), 'keep')
    expectError(() => restoreEncryptedDataEvidenceArchive({ repoRoot, archivePath, targetPath: nonEmpty, resolveKey: () => key }), 'PHASE5_TARGET_NOT_EMPTY')
    writeFileSync(join(archivePath, 'payload.bin'), Buffer.concat([readFileSync(join(archivePath, 'payload.bin')), Buffer.from('tamper')]))
    expectError(() => checkEncryptedDataEvidenceArchive({ repoRoot, archivePath, resolveKey: () => key }), 'PHASE5_INTEGRITY_FAILURE')
  })

  it('does not accept a sensitive key identifier or an invalid key size', () => {
    const repoRoot = root()
    expectError(() => writeEncryptedDataEvidenceArchive({
      repoRoot,
      sourcePath: source(repoRoot),
      archivePath: join(repoRoot, 'bad-id'),
      sourceIdentity: 'phase5-fixture',
      schemaVersion: 8,
      keyId: 'secret-key',
      resolveKey: () => key,
    }), 'PHASE5_KEY_INVALID')
    expectError(() => writeEncryptedDataEvidenceArchive({
      repoRoot,
      sourcePath: source(repoRoot),
      archivePath: join(repoRoot, 'bad-size'),
      sourceIdentity: 'phase5-fixture',
      schemaVersion: 8,
      keyId: 'key-v1',
      resolveKey: () => Buffer.alloc(16),
    }), 'PHASE5_KEY_INVALID')
  })
})
