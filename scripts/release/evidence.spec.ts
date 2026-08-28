import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  EVIDENCE_MANIFEST_FILE,
  createEvidenceManifest,
  verifyEvidenceManifest,
  writeEvidenceManifest,
  writeReleaseEvidence,
  type EvidenceCheck,
} from './evidence.ts'

const roots: string[] = []
const commit = 'a'.repeat(40)
const checks: readonly EvidenceCheck[] = [
  { name: 'build', command: 'pnpm run build', status: 'passed' },
  { name: 'packed-install', command: 'pnpm run release:verify-packed-install', status: 'passed' },
]

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-release-evidence-'))
  roots.push(root)
  mkdirSync(join(root, 'nested'))
  writeFileSync(join(root, 'package.tgz'), 'package bytes\n')
  writeFileSync(join(root, 'nested', 'publish-order.txt'), 'package.tgz\n')
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('release evidence manifest', () => {
  it('records a canonical artifact set and verifies unchanged bytes', async () => {
    const root = fixture()
    const manifest = await writeEvidenceManifest({ root, family: 'dsh', commit, checks })

    expect(manifest.artifacts.map(artifact => artifact.path)).toEqual(['nested/publish-order.txt', 'package.tgz'])
    expect(manifest.artifacts[1]?.sha256).toBe(createHash('sha256').update('package bytes\n').digest('hex'))
    expect(JSON.parse(readFileSync(join(root, EVIDENCE_MANIFEST_FILE), 'utf8'))).toEqual(manifest)
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).resolves.toBeUndefined()
  })

  it('rejects a missing manifest, a missing file, changed bytes, and an extra file', async () => {
    const root = fixture()
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).rejects.toThrow(/evidence-manifest\.json|ENOENT/)
    await writeEvidenceManifest({ root, family: 'dsh', commit, checks })

    rmSync(join(root, 'package.tgz'))
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).rejects.toThrow(/artifact missing/)

    writeFileSync(join(root, 'package.tgz'), 'changed\n')
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).rejects.toThrow(/checksum mismatch/)

    writeFileSync(join(root, 'unexpected.txt'), 'unexpected\n')
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).rejects.toThrow(/checksum mismatch|unexpected/)
  })

  it('rejects commit and family divergence before accepting artifact bytes', async () => {
    const root = fixture()
    await writeEvidenceManifest({ root, family: 'dsh', commit, checks })

    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: 'b'.repeat(40) })).rejects.toThrow(/commit mismatch/)
    await expect(verifyEvidenceManifest({ root, family: 'vendor', expectedCommit: commit })).rejects.toThrow(/family mismatch/)
  })

  it('rejects a manifest whose check was changed from passed', async () => {
    const root = fixture()
    await writeEvidenceManifest({ root, family: 'dsh', commit, checks })
    const path = join(root, EVIDENCE_MANIFEST_FILE)
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as { checks: Array<{ status: string }> }
    manifest.checks[0]!.status = 'failed'
    writeFileSync(path, `${JSON.stringify(manifest)}\n`)

    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).rejects.toThrow(/status must be "passed"/)
  })

  it('refuses to create evidence for an empty artifact directory', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-release-evidence-empty-'))
    roots.push(root)
    await expect(createEvidenceManifest({ root, family: 'dsh', commit, checks })).rejects.toThrow(/contains no files/)
  })

  it('keeps the Git checkout separate from the artifact directory', async () => {
    const root = fixture()
    const manifest = await writeEvidenceManifest({ root, family: 'dsh', commit, checks })
    expect(manifest.artifacts).toHaveLength(2)
    await expect(verifyEvidenceManifest({ root, family: 'dsh', expectedCommit: commit })).resolves.toBeUndefined()
  })

  it('executes every CLI check before writing the manifest', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'dsh-release-evidence-repo-'))
    const artifacts = fixture()
    const marker = join(repo, '..', `dsh-release-evidence-marker-${String(process.pid)}-${String(roots.length)}`)
    roots.push(repo, marker)
    writeFileSync(join(repo, 'source.txt'), 'source\n')
    execFileSync('git', ['-C', repo, 'init', '--quiet'])
    execFileSync('git', ['-C', repo, 'config', 'user.email', 'evidence@example.test'])
    execFileSync('git', ['-C', repo, 'config', 'user.name', 'Evidence Test'])
    execFileSync('git', ['-C', repo, 'add', 'source.txt'])
    execFileSync('git', ['-C', repo, 'commit', '-qm', 'initial'])
    const command = `${process.execPath} -e "require('node:fs').writeFileSync('${marker}', 'executed\\n')"`

    const manifest = await writeReleaseEvidence({
      repoRoot: repo,
      root: artifacts,
      family: 'dsh',
      checks: [{ name: 'marker', command, status: 'passed' }],
    })

    expect(readFileSync(marker, 'utf8')).toBe('executed\n')
    expect(manifest.checks[0]?.name).toBe('marker')
  })
})
