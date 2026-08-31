/** Hash-bound analysis, validation, and stale-evidence records. */

import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { UpdateV2Error } from './errors.ts'
import { currentBranch, currentCommit, dirtyPaths, resolveCommit } from './git.ts'
import { analysisDigest, renderDeltaMarkdown, renderDivergenceMarkdown } from './analysis.ts'
import {
  documentDigest,
  assertNoSymlinkPath,
  assertUpdateLockOwner,
  toolchainIdentity,
  updaterOwnedPaths,
  writeJsonFile,
  type RepositoryDocuments,
} from './state.ts'
import type {
  AnalysisReport,
  EvidenceManifest,
  IntegrationState,
  ValidationReport,
} from './types.ts'

const ANALYSIS_CACHE_DIRECTORY = 'cache'

/**
 * Load a cached analysis for an exact commit and policy identity.
 * @param documents - loaded repository documents and updater paths.
 * @param cacheKey - identity produced by {@link analysisCacheKey}.
 * @returns the cached report, or null when no usable cache entry exists.
 */
export async function loadAnalysisCache(
  documents: RepositoryDocuments,
  cacheKey: string,
): Promise<AnalysisReport | null> {
  await assertUpdateLockOwner(documents)
  if (!/^[0-9a-f]{64}$/u.test(cacheKey)) return null
  const cacheDirectory = join(documents.evidenceDirectory, ANALYSIS_CACHE_DIRECTORY)
  const cachePath = join(documents.evidenceDirectory, ANALYSIS_CACHE_DIRECTORY, `${cacheKey}.json`)
  await assertNoSymlinkPath(documents.evidenceDirectory, cacheDirectory, 'analysis cache directory')
  await assertNoSymlinkPath(documents.evidenceDirectory, cachePath, 'analysis cache entry')
  try {
    const value = JSON.parse(await readFile(cachePath, 'utf8')) as {
      schemaVersion?: unknown
      cacheKey?: unknown
      report?: unknown
    }
    if (value.schemaVersion !== 1 || value.cacheKey !== cacheKey
      || typeof value.report !== 'object' || value.report === null || Array.isArray(value.report)) return null
    const report = value.report as AnalysisReport
    return report.cacheKey === cacheKey ? report : null
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    // A corrupt cache is ignored; the immutable per-integration evidence remains authoritative.
    return null
  }
}

/**
 * Store an analysis result for reuse by a later identical operation.
 * @param documents - loaded repository documents and updater paths.
 * @param report - exact report to cache.
 */
export async function writeAnalysisCache(documents: RepositoryDocuments, report: AnalysisReport): Promise<void> {
  await assertUpdateLockOwner(documents)
  if (!/^[0-9a-f]{64}$/u.test(report.cacheKey)) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'analysis cache key is not a SHA-256 digest')
  }
  const directory = join(documents.evidenceDirectory, ANALYSIS_CACHE_DIRECTORY)
  await assertNoSymlinkPath(documents.evidenceDirectory, directory, 'analysis cache directory')
  await mkdir(directory, { recursive: true, mode: 0o755 })
  await writeJsonFile(join(directory, `${report.cacheKey}.json`), {
    schemaVersion: 1,
    cacheKey: report.cacheKey,
    report,
  })
}

/**
 * Write the immutable analysis artifacts for one integration identity.
 * @param documents - loaded repository documents and updater paths.
 * @param report - exact analysis report to persist.
 * @returns the hash-bound evidence manifest.
 */
export async function writeAnalysisEvidence(
  documents: RepositoryDocuments,
  report: AnalysisReport,
): Promise<EvidenceManifest> {
  await assertUpdateLockOwner(documents)
  const directory = resolve(documents.evidenceDirectory, report.integrationId)
  await mkdir(directory, { recursive: true, mode: 0o755 })
  await writeJsonFile(join(directory, 'delta.json'), report)
  await writeJsonFile(join(directory, 'risk.json'), report.risk)
  await writeJsonFile(join(directory, 'impact.json'), report.impact)
  await writeText(join(directory, 'delta.md'), renderDeltaMarkdown(report))
  await writeText(join(directory, 'report.md'), renderDivergenceMarkdown(report))
  const manifest = await createEvidenceManifest(documents, report, null, null, null)
  await writeJsonFile(join(directory, 'manifest.json'), manifest)
  return manifest
}

/**
 * Replace the validation slot in one evidence manifest after candidate checks.
 * @param documents - loaded repository documents and updater paths.
 * @param report - exact analysis report associated with the candidate.
 * @param previous - existing manifest whose candidate identity is retained.
 * @param validation - validation report to persist and bind.
 * @returns the updated hash-bound evidence manifest.
 */
export async function writeValidationEvidence(
  documents: RepositoryDocuments,
  report: AnalysisReport,
  previous: EvidenceManifest,
  validation: ValidationReport,
): Promise<EvidenceManifest> {
  await assertUpdateLockOwner(documents)
  const directory = resolve(documents.evidenceDirectory, report.integrationId)
  await writeJsonFile(join(directory, 'gates.json'), validation)
  const manifest = await createEvidenceManifest(documents, report, validation, previous.candidateCommit, previous.candidateMergeCommit)
  await writeJsonFile(join(directory, 'manifest.json'), manifest)
  return manifest
}

/**
 * Write an explicit conflict bundle without attempting a resolution.
 * @param documents - loaded repository documents and updater paths.
 * @param report - exact analysis report associated with the conflicts.
 * @param conflicts - repository-relative paths with unresolved conflicts.
 */
export async function writeConflictEvidence(
  documents: RepositoryDocuments,
  report: AnalysisReport,
  conflicts: readonly string[],
): Promise<void> {
  await assertUpdateLockOwner(documents)
  const directory = resolve(documents.evidenceDirectory, report.integrationId, 'conflicts')
  await mkdir(directory, { recursive: true, mode: 0o755 })
  const simulationPaths = report.mergeSimulation?.conflictedPaths ?? []
  const paths = [...new Set([...conflicts, ...simulationPaths])].sort()
  await writeJsonFile(join(directory, 'conflicts.json'), {
    schemaVersion: 1,
    integrationId: report.integrationId,
    generatedAt: new Date().toISOString(),
    paths,
    simulationPaths: [...simulationPaths].sort(),
    simulationOutput: report.mergeSimulation?.output ?? null,
    risk: report.risk,
    protectedPaths: report.paths.filter(path => paths.includes(path.path)),
    invariants: report.impact,
  })
}

/**
 * Load one evidence manifest from a state record.
 * @param state - durable integration state containing the evidence location.
 * @returns the parsed evidence manifest.
 */
export async function loadEvidenceManifest(
  state: IntegrationState,
): Promise<EvidenceManifest> {
  if (state.evidenceDirectory === null || state.integrationId === null) {
    throw new UpdateV2Error('UPSTREAM_NOT_FOUND', 'integration has no evidence directory')
  }
  try {
    return JSON.parse(await readFile(resolve(state.evidenceDirectory, 'manifest.json'), 'utf8')) as EvidenceManifest
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'integration evidence manifest is missing or invalid', {}, cause)
  }
}

/**
 * Verify all mutable identities that can make a candidate evidence stale.
 * @param root - custom repository root to inspect.
 * @param documents - current repository documents and policy.
 * @param state - durable integration state bound to the evidence.
 * @param manifest - evidence manifest to verify.
 * @param expectedRootHead - custom commit expected by the caller.
 * @param expectedBaseCommit - integrated base expected by the caller.
 */
export async function verifyEvidenceFresh(
  root: string,
  documents: RepositoryDocuments,
  state: IntegrationState,
  manifest: EvidenceManifest,
  expectedRootHead = state.customHead,
  expectedBaseCommit = state.baseCommit,
): Promise<void> {
  if (state.integrationId === null || state.customHead === null || state.upstream === null || state.evidenceDirectory === null) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'integration state does not contain exact identity fields')
  }
  const manifestSchemaVersion: unknown = manifest.schemaVersion
  if (manifestSchemaVersion !== 1 || manifest.integrationId !== state.integrationId
    || manifest.customHead !== state.customHead || manifest.baseCommit !== state.baseCommit
    || manifest.upstream.url !== state.upstream.url || manifest.upstream.ref !== state.upstream.ref
    || manifest.upstream.commit !== state.upstream.commit
    || manifest.candidateMergeCommit !== state.candidateMergeCommit
    || manifest.candidateCommit !== state.candidateCommit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'evidence identity does not match integration state')
  }
  const current = await currentCommit(root)
  if (current !== expectedRootHead) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'custom repository HEAD moved after analysis')
  }
  const dirty = await dirtyPaths(root, updaterOwnedPaths(documents.config))
  if (dirty.length > 0) {
    throw new UpdateV2Error('UPSTREAM_DIRTY_WORKTREE', `custom repository worktree is dirty: ${dirty.slice(0, 8).join(', ')}`)
  }
  if (documents.base.integratedCommit !== expectedBaseCommit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'integrated base changed after analysis')
  }
  if (documentDigest(documents.config) !== manifest.configDigest
    || documentDigest(documents.invariants) !== manifest.invariantDigest
    || documentDigest(documents.ledger) !== manifest.ledgerDigest
    || documentDigest(documents.protectedPaths) !== manifest.protectedPathsDigest
    || documentDigest(documents.migrations) !== manifest.migrationsDigest) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'configuration or policy changed after analysis')
  }
  let analysis: unknown
  try {
    analysis = JSON.parse(await readFile(resolve(state.evidenceDirectory, 'delta.json'), 'utf8')) as unknown
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'analysis evidence is missing or invalid', {}, cause)
  }
  if (documentDigest(analysis) !== manifest.analysisDigest) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'analysis evidence digest changed after verification')
  }
  if (manifest.validationDigest !== null) {
    let validation: unknown
    try {
      validation = JSON.parse(await readFile(resolve(state.evidenceDirectory, 'gates.json'), 'utf8')) as unknown
    } catch (cause) {
      throw new UpdateV2Error('UPSTREAM_STALE', 'validation evidence is missing or invalid', {}, cause)
    }
    if (documentDigest(validation) !== manifest.validationDigest) {
      throw new UpdateV2Error('UPSTREAM_STALE', 'validation evidence digest changed after verification')
    }
    if (state.status === 'VERIFIED' || state.status === 'PROMOTED') assertPassedValidation(validation, state)
  } else if (state.status === 'VERIFIED' || state.status === 'PROMOTED') {
    throw new UpdateV2Error('UPSTREAM_NOT_VERIFIED', 'verified integration is missing validation evidence')
  }
  await resolveCommit(root, state.upstream.commit)
  if (state.candidateWorktree !== null && state.candidateCommit !== null) {
    const candidateBranch = await currentBranch(state.candidateWorktree)
    if (candidateBranch !== state.candidateBranch) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree branch moved')
    const candidate = await currentCommit(state.candidateWorktree)
    if (candidate !== state.candidateCommit) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree HEAD moved')
    const candidateDirty = await dirtyPaths(state.candidateWorktree)
    if (candidateDirty.length > 0) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree has uncommitted changes')
  }
}

/**
 * Create the evidence binding before or after validation.
 * @param documents - loaded repository documents and updater paths.
 * @param report - exact analysis report to bind.
 * @param validation - optional candidate validation report.
 * @param candidateCommit - candidate worktree commit, if one exists.
 * @param candidateMergeCommit - simulated merge commit, if one exists.
 * @returns the new hash-bound evidence manifest.
 */
export async function createEvidenceManifest(
  documents: RepositoryDocuments,
  report: AnalysisReport,
  validation: ValidationReport | null,
  candidateCommit: string | null,
  candidateMergeCommit: string | null,
): Promise<EvidenceManifest> {
  return {
    schemaVersion: 1,
    integrationId: report.integrationId,
    generatedAt: new Date().toISOString(),
    customHead: report.delta.customHead,
    baseCommit: report.delta.integratedBase,
    upstream: report.source,
    candidateMergeCommit,
    candidateCommit,
    configDigest: documentDigest(documents.config),
    invariantDigest: documentDigest(documents.invariants),
    ledgerDigest: documentDigest(documents.ledger),
    protectedPathsDigest: documentDigest(documents.protectedPaths),
    migrationsDigest: documentDigest(documents.migrations),
    analysisDigest: analysisDigest(report),
    validationDigest: validation === null ? null : documentDigest(validation),
    toolchain: await toolchainIdentity(report.repositoryRoot, documents.config.maxCommandMs),
  }
}

/**
 * Reject missing, tampered, or non-passing validation evidence for promotion.
 * @param validation - untrusted decoded validation evidence.
 * @param state - durable state containing the expected candidate identity.
 * @returns does not return when validation is not complete and passing.
 */
export function assertPassedValidation(validation: unknown, state: IntegrationState): asserts validation is ValidationReport {
  if (!isValidationReport(validation)
    || state.candidateCommit === null
    || validation.candidateCommit !== state.candidateCommit
    || !validation.passed
    || validation.gates.length === 0
    || !['repository-integrity', 'static-typecheck', 'focused-tests', 'full-suite', 'linux-primary'].every(id => validation.gates.some(gate => gate.id === id))
    || !validation.gates.some(gate => gate.layer === 'G3')
    || validation.gates.some(gate => gate.status !== 'PASS')) {
    throw new UpdateV2Error('UPSTREAM_NOT_VERIFIED', 'validation evidence is not a complete passing record for the exact candidate')
  }
}

/**
 * Write a small audit record associated with one integration.
 * @param documents - loaded repository documents and updater paths.
 * @param state - integration state to include in the history record.
 * @param message - operator-facing audit message.
 */
export async function writeHistoryRecord(
  documents: RepositoryDocuments,
  state: IntegrationState,
  message: string,
): Promise<void> {
  await assertUpdateLockOwner(documents)
  if (state.integrationId === null) return
  await writeJsonFile(join(documents.historyDirectory, `${state.integrationId}.json`), {
    schemaVersion: 1,
    integrationId: state.integrationId,
    status: state.status,
    updatedAt: state.updatedAt,
    message,
    state,
  })
}

async function writeText(path: string, content: string): Promise<void> {
  await writeFileAtomic(path, content, { mode: 0o644, dirMode: 0o755 })
}

function isValidationReport(value: unknown): value is ValidationReport {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const report = value as Record<string, unknown>
  return report.schemaVersion === 1
    && typeof report.candidateCommit === 'string'
    && typeof report.passed === 'boolean'
    && Array.isArray(report.gates)
    && report.gates.every((gate: unknown) => {
      if (typeof gate !== 'object' || gate === null || Array.isArray(gate)) return false
      const record = gate as Record<string, unknown>
      return typeof record.layer === 'string'
        && typeof record.id === 'string'
        && Array.isArray(record.command)
        && typeof record.status === 'string'
        && ['PASS', 'FAIL', 'MISSING'].includes(record.status)
        && (typeof record.exitCode === 'number' || record.exitCode === null)
        && typeof record.durationMs === 'number'
        && typeof record.stdout === 'string'
        && typeof record.stderr === 'string'
    })
}
