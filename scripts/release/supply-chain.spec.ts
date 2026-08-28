import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeEvidenceManifest } from './evidence.ts'
import {
  createCycloneDxSbom,
  verifySupplyChainEvidence,
  writeSupplyChainEvidence,
} from './supply-chain.ts'

const ROOT = resolve(import.meta.dirname, '../..')

function head(): string {
  return execFileSync('git', ['-C', ROOT, 'rev-parse', '--verify', 'HEAD^{commit}'], { encoding: 'utf8' }).trim()
}

describe('release supply-chain evidence', () => {
  it('builds a deterministic CycloneDX inventory from workspace and lockfile members', () => {
    const commit = head()
    const first = createCycloneDxSbom({
      repoRoot: ROOT,
      family: 'dsh',
      commit,
      timestamp: '2026-08-27T12:00:00.000Z',
    })
    const second = createCycloneDxSbom({
      repoRoot: ROOT,
      family: 'dsh',
      commit,
      timestamp: '2026-08-27T12:00:00.000Z',
    })
    expect(first).toEqual(second)
    expect(first.bomFormat).toBe('CycloneDX')
    expect(first.components.length).toBeGreaterThan(100)
    expect(first.metadata.properties).toContainEqual({ name: 'dsh:source-commit', value: commit })
  })

  it('binds provenance to the release manifest, lockfile, and SBOM bytes', async () => {
    const artifactRoot = await mkdtemp(join(tmpdir(), 'dsh-supply-chain-artifacts-'))
    const outputRoot = await mkdtemp(join(tmpdir(), 'dsh-supply-chain-output-'))
    try {
      await writeFile(join(artifactRoot, 'package.tgz'), 'packed bytes')
      await writeEvidenceManifest({
        root: artifactRoot,
        family: 'dsh',
        commit: head(),
        checks: [{ name: 'pack', command: 'test', status: 'passed' }],
      })
      const result = await writeSupplyChainEvidence({
        repoRoot: ROOT,
        artifactRoot,
        outputRoot,
        family: 'dsh',
        commit: head(),
        timestamp: '2026-08-27T12:00:00.000Z',
        pnpmVersion: '11.7.0',
      })
      expect(result.provenance.signing.status).toBe('not-configured')
      expect(result.provenance.artifacts).toHaveLength(1)
      await verifySupplyChainEvidence({
        repoRoot: ROOT,
        artifactRoot,
        outputRoot,
        family: 'dsh',
        expectedCommit: head(),
      })
    } finally {
      await rm(artifactRoot, { recursive: true, force: true })
      await rm(outputRoot, { recursive: true, force: true })
    }
  })
})
