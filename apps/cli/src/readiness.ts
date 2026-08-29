/** Read-only CLI projection of the target-scoped Phase 5 readiness artifact. */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { DshInvocation } from './args.ts'
import { CLI_EXIT_CODES } from './exit-codes.ts'

const DEFAULT_ARTIFACT = 'artifacts/engineering/phase5/readiness.json'

interface ScopeSummary {
  readonly scope: string
  readonly level: string
  readonly blockedDimensions: readonly string[]
  readonly provenDimensions: readonly string[]
  readonly hasDeferred: boolean
}

interface ReadinessArtifact {
  readonly schemaVersion: number
  readonly program: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: string
  readonly updatedAt: string
  readonly linux: ScopeSummary
  readonly universal: ScopeSummary
}

function parseArtifact(path: string): ReadinessArtifact {
  if (!existsSync(path)) throw new Error(`readiness artifact does not exist: ${path}`)
  const value = JSON.parse(readFileSync(path, 'utf8')) as unknown
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('readiness artifact must be a JSON object')
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 2 || record.program !== 'phase5-readiness' || typeof record.commit !== 'string' || typeof record.worktreeFingerprint !== 'string' || typeof record.fingerprintAlgorithm !== 'string' || typeof record.updatedAt !== 'string') {
    throw new Error('readiness artifact has an unsupported schema')
  }
  const linux = parseScope(record.linux, 'LINUX_READINESS')
  const universal = parseScope(record.universal, 'UNIVERSAL_READINESS')
  return { schemaVersion: 2, program: 'phase5-readiness', commit: record.commit, worktreeFingerprint: record.worktreeFingerprint, fingerprintAlgorithm: record.fingerprintAlgorithm, updatedAt: record.updatedAt, linux, universal }
}

function currentCleanIdentity(): { readonly commit: string; readonly worktreeFingerprint: string } {
  const commit = execFileSync('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
  const status = execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: process.cwd(), encoding: 'utf8' })
  if (status.length > 0) throw new Error('readiness is stale: the checkout has non-ignored changes')
  const diff = execFileSync('git', ['diff', '--no-ext-diff', '--binary', 'HEAD', '--'], { cwd: process.cwd(), encoding: 'utf8' })
  const hash = createHash('sha256')
  hash.update(`git-head-diff-untracked-sha256-v1\u0000${commit}\u0000`)
  hash.update(status)
  hash.update(diff)
  return { commit, worktreeFingerprint: hash.digest('hex') }
}

function parseScope(value: unknown, expected: string): ScopeSummary {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${expected} summary is invalid`)
  const record = value as Record<string, unknown>
  if (record.scope !== expected || typeof record.level !== 'string' || !Array.isArray(record.blockedDimensions) || !Array.isArray(record.provenDimensions) || typeof record.hasDeferred !== 'boolean') throw new Error(`${expected} summary is invalid`)
  if (record.blockedDimensions.some(item => typeof item !== 'string') || record.provenDimensions.some(item => typeof item !== 'string')) throw new Error(`${expected} summary dimensions are invalid`)
  return {
    scope: expected,
    level: record.level,
    blockedDimensions: record.blockedDimensions as string[],
    provenDimensions: record.provenDimensions as string[],
    hasDeferred: record.hasDeferred,
  }
}

function selected(artifact: ReadinessArtifact, scope: 'linux' | 'universal' | 'both'): Record<string, ScopeSummary> {
  if (scope === 'linux') return { linux: artifact.linux }
  if (scope === 'universal') return { universal: artifact.universal }
  return { linux: artifact.linux, universal: artifact.universal }
}

/** Print a previously validated Phase 5 readiness record without booting a profile. */
export function runReadiness(invocation: Extract<DshInvocation, { mode: 'readiness' }>): number {
  const path = resolve(process.cwd(), invocation.artifact ?? DEFAULT_ARTIFACT)
  try {
    const artifact = parseArtifact(path)
    const identity = currentCleanIdentity()
    if (artifact.commit !== identity.commit || artifact.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error('readiness is stale against the current checkout')
    const report = {
      schemaVersion: 2,
      operation: 'readiness',
      artifact: invocation.artifact ?? DEFAULT_ARTIFACT,
      commit: artifact.commit,
      updatedAt: artifact.updatedAt,
      scopes: selected(artifact, invocation.scope),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh readiness — ${artifact.commit.slice(0, 12)} — updated ${artifact.updatedAt}\n`)
      for (const [name, summary] of Object.entries(report.scopes)) {
        process.stdout.write(`${name}: ${summary.level}; blocked=${String(summary.blockedDimensions.length)}; proven=${String(summary.provenDimensions.length)}; deferred=${String(summary.hasDeferred)}\n`)
      }
    }
    return CLI_EXIT_CODES.success
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`dsh readiness: ${message}\n`)
    return CLI_EXIT_CODES.validation
  }
}
