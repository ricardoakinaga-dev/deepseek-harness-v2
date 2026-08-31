/** Read-only analysis and isolated candidate lifecycle for update-v2. */

import { randomBytes } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { analysisCacheKey, analyzeDelta, renderDivergenceMarkdown, renderDivergenceMarkdownZh, type AnalysisInput } from './analysis.ts'
import { UpdateV2Error } from './errors.ts'
import {
  addWorktree,
  commitCount,
  currentBranch,
  currentCommit,
  deleteBranch,
  dirtyPaths,
  fetchTarget,
  gitText,
  isAncestor,
  removeWorktree,
  resolveRefCommit,
  runGit,
  runGitResult,
  runProcess,
  unmergedPaths,
  worktreeDirty,
} from './git.ts'
import {
  runCustomInvariantGates,
  safeGateEnvironment,
} from './invariants.ts'
import {
  createEvidenceManifest,
  loadAnalysisCache,
  loadEvidenceManifest,
  verifyEvidenceFresh,
  writeAnalysisEvidence,
  writeAnalysisCache,
  writeConflictEvidence,
  writeHistoryRecord,
  writeValidationEvidence,
} from './evidence.ts'
import {
  assertIntegratedBaseBinding,
  assertUpdateLockOwner,
  loadDocuments,
  overrideConfig,
  reconciliationControlPlaneFiles,
  resolveWorktreePath,
  assertNoSymlinkPath,
  withUpdateLock,
  writeBase,
  writeIntegrationState,
  writeJsonFile,
  updaterOwnedPaths,
  type RepositoryDocuments,
} from './state.ts'
import type {
  AnalysisReport,
  BaseDocument,
  EvidenceManifest,
  FetchedTarget,
  GateResult,
  GateLayer,
  IntegrationState,
  UpdateV2Config,
  UpdateV2Operation,
  UpdateV2Request,
  UpdateV2Result,
  ValidationReport,
} from './types.ts'

const DISABLED_HOOKS_PATH = process.platform === 'win32' ? 'NUL' : '/dev/null'

interface ValidationScriptSpec {
  readonly layer: GateLayer
  readonly id: string
  readonly script: string
}

const FULL_VALIDATION_SPECS: readonly ValidationScriptSpec[] = [
  { layer: 'G0', id: 'workspace-consistency', script: 'constraints' },
  { layer: 'G0', id: 'package-paths', script: 'verify-package-paths' },
  { layer: 'G0', id: 'generated-file-consistency', script: 'verify-cordis-catalog' },
  { layer: 'G0', id: 'duplicate-artifacts', script: 'duplication' },
  { layer: 'G1', id: 'lint', script: 'lint' },
  { layer: 'G1', id: 'static-contracts', script: 'check:ci:static' },
  { layer: 'G2', id: 'affected-tests', script: 'test:affected' },
  { layer: 'G4', id: 'full-suite', script: 'test' },
  { layer: 'G4', id: 'coverage', script: 'test:coverage' },
  { layer: 'G4', id: 'snapshots', script: 'test:snapshot' },
  { layer: 'G4', id: 'e2e', script: 'test:e2e' },
  { layer: 'G4', id: 'build', script: 'build' },
  { layer: 'G4', id: 'hygiene', script: 'hygiene' },
  { layer: 'G4', id: 'documentation', script: 'doc-sync' },
  { layer: 'G4', id: 'artifact-tests', script: 'check:ci:artifacts' },
  { layer: 'G5', id: 'linux-primary', script: 'check:ci:linux-primary' },
  { layer: 'G5', id: 'security', script: 'security:check' },
  { layer: 'G5', id: 'readiness', script: 'phase5:readiness' },
  { layer: 'G5', id: 'recovery', script: 'phase5:recovery' },
  { layer: 'G5', id: 'isolation', script: 'phase5:isolation' },
  { layer: 'G5', id: 'data-security', script: 'phase5:data-security' },
  { layer: 'G5', id: 'release', script: 'release:check' },
]

/**
 * Execute one public update-v2 operation.
 * @param request - requested operation and optional source or integration inputs.
 * @returns the durable operation result.
 */
export async function runUpdateV2(request: UpdateV2Request = {}): Promise<UpdateV2Result> {
  const operation = request.operation ?? 'run'
  const requestedRoot = resolve(request.root ?? process.cwd())
  const documents = await loadDocuments(requestedRoot)
  if ((request.upstreamUrl !== undefined || request.upstreamRef !== undefined)
    && operation !== 'check' && operation !== 'dry-run') {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'upstream URL/ref overrides are allowed only for read-only check and dry-run operations')
  }
  const config = overrideConfig(documents.config, request.upstreamUrl, request.upstreamRef)
  const effectiveDocuments: RepositoryDocuments = { ...documents, config }
  await assertIntegratedBaseBinding(requestedRoot, effectiveDocuments)
  const root = requestedRoot
  switch (operation) {
    case 'status':
      return statusResult(root, effectiveDocuments, operation)
    case 'report':
      return reportResult(root, effectiveDocuments, operation)
    case 'check':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'check'), () => analyzeResult(root, effectiveDocuments, operation, false))
    case 'dry-run':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'dry-run'), () => analyzeResult(root, effectiveDocuments, operation, true))
    case 'initialize':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'initialize'), () => initializeResult(root, effectiveDocuments, request))
    case 'run':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'run'), () => runCandidate(root, effectiveDocuments, request))
    case 'resume':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'resume'), () => resumeCandidate(root, effectiveDocuments, request))
    case 'verify-candidate':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'verify-candidate'), () => verifyCandidate(root, effectiveDocuments, request))
    case 'promote':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'promote'), () => promoteCandidate(root, effectiveDocuments, request))
    case 'abort':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'abort'), () => abortCandidate(root, effectiveDocuments, request))
    case 'rollback':
      return withUpdateLock(effectiveDocuments, operationId(request.integrationId, 'rollback'), () => rollbackPromotion(root, effectiveDocuments, request))
    default:
      return assertNever(operation)
  }
}

/**
 * Render a result in the compact human format used by the CLI adapter.
 * @param result - update-v2 result to render.
 * @returns the compact human-readable result text.
 */
export function renderUpdateV2Result(result: UpdateV2Result): string {
  const target = result.report?.source.commit ?? null
  const lines = [
    `update-v2: ${result.status}`,
    result.message,
    result.currentHead === null ? 'custom HEAD: unavailable' : `custom HEAD: ${result.currentHead}`,
    target === null ? '' : `upstream target: ${target}`,
    result.latestKnownUpstream === null ? '' : `latest known upstream: ${result.latestKnownUpstream}`,
    result.commitsBehind === null ? '' : `commits behind: ${String(result.commitsBehind)}`,
    result.updateAvailable === null ? '' : `update: ${result.updateAvailable ? 'AVAILABLE' : 'CURRENT'}`,
    result.customInvariantVersion === null
      ? ''
      : `custom invariants: v${String(result.customInvariantVersion)} / ${String(result.activeInvariantCount ?? 0)} active`,
    result.integrationId === null ? '' : `integration: ${result.integrationId}`,
  ].filter(Boolean)
  if (result.report !== null) {
    lines.push(`delta: ${String(result.report.delta.customOnlyCommits)} custom-only / ${String(result.report.delta.upstreamOnlyCommits)} upstream-only commits; ${String(result.report.delta.overlappingFiles)} overlapping paths`)
    lines.push(`risk: ${result.report.risk.level}`)
  }
  if (result.validation !== null) lines.push(`validation: ${result.validation.passed ? 'PASS' : 'FAIL'}`)
  return `${lines.join('\n')}\n`
}

/** Return the current local status without fetching or writing any file. */
async function statusResult(
  root: string,
  documents: RepositoryDocuments,
  operation: UpdateV2Operation,
): Promise<UpdateV2Result> {
  const head = await currentCommit(root)
  const branch = await currentBranch(root)
  const dirty = (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0
  const state = documents.state
  const status = documents.base.integratedCommit === null
    ? 'INITIALIZATION_REQUIRED'
    : state?.status ?? 'NO_STATE'
  const statusFacts = await statusFactsFor(root, head, state?.upstream?.commit ?? null)
  return resultFor(root, operation, status, {
    currentHead: head,
    branch,
    dirty,
    latestKnownUpstream: statusFacts.latestKnownUpstream,
    commitsBehind: statusFacts.commitsBehind,
    updateAvailable: statusFacts.updateAvailable,
    customInvariantVersion: documents.invariants.schemaVersion,
    activeInvariantCount: documents.invariants.entries.filter(entry => entry.status === 'active').length,
    integrationId: state?.integrationId ?? null,
    message: status === 'INITIALIZATION_REQUIRED'
      ? 'no integrated upstream base is recorded; run dsh update-v2 --initialize to review a proposal'
      : state === null
        ? 'no reconciliation integration has been recorded'
        : `latest integration is ${state.status}`,
    blocked: status === 'INITIALIZATION_REQUIRED' || dirty,
  })
}

/** Return the latest persisted report without fetching or merging. */
async function reportResult(
  root: string,
  documents: RepositoryDocuments,
  operation: UpdateV2Operation,
): Promise<UpdateV2Result> {
  const state = documents.state
  if (state === null || state.integrationId === null || state.evidenceDirectory === null) {
    return resultFor(root, operation, 'NO_STATE', {
      currentHead: await currentCommit(root),
      branch: await currentBranch(root),
      dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
      message: 'no persisted reconciliation report exists',
      blocked: false,
    })
  }
  const report = await readEvidenceReport(state.evidenceDirectory)
  const manifest = await loadEvidenceManifest(state)
  return resultFor(root, operation, state.status, {
    currentHead: await currentCommit(root),
    branch: await currentBranch(root),
    dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
    integrationId: state.integrationId,
    message: `report loaded from ${manifest.integrationId}`,
    report,
    evidence: manifest,
    validation: await readValidation(state.evidenceDirectory),
    blocked: state.status === 'REJECTED' || state.status === 'CONFLICTED' || state.status === 'STALE',
  })
}

/** Fetch and persist one analysis, never creating a branch or candidate worktree. */
async function analyzeResult(
  root: string,
  documents: RepositoryDocuments,
  operation: 'check' | 'dry-run',
  simulate: boolean,
): Promise<UpdateV2Result> {
  const customHead = requireHead(await currentCommit(root))
  const target = await fetchExactTarget(root, documents.config)
  const integrationId = validIntegrationId(operationId(undefined, target.commit))
  const report = await analyzeCached(documents, {
    root,
    config: documents.config,
    baseCommit: documents.base.integratedCommit,
    customHead,
    target,
    integrationId,
    invariants: documents.invariants,
    ledger: documents.ledger,
    protectedPaths: documents.protectedPaths,
    migrations: documents.migrations,
    simulate,
  })
  const evidence = await writeAnalysisEvidence(documents, report)
  await writeDivergenceDocument(root, documents, report)
  await persistAnalysisState(documents, report)
  const blocked = report.initializationRequired || report.risk.level === 'CRITICAL'
    || report.mergeSimulation?.clean === false
  return resultFor(root, operation, report.initializationRequired ? 'INITIALIZATION_REQUIRED' : 'ANALYZED', {
    currentHead: customHead,
    branch: await currentBranch(root),
    dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
    integrationId,
    message: report.initializationRequired
      ? 'analysis is informational until an explicit upstream base initialization is confirmed'
      : blocked ? 'analysis found protected, critical, or conflicting changes; no candidate was created' : 'analysis completed without a critical stop',
    report,
    evidence,
    blocked,
  })
}

/** Propose a common-ancestor base and accept it only after explicit confirmation. */
async function initializeResult(
  root: string,
  documents: RepositoryDocuments,
  request: UpdateV2Request,
): Promise<UpdateV2Result> {
  const analyzed = await analyzeResult(root, documents, 'dry-run', true)
  const report = analyzed.report
  if (report === null) throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'initialization analysis did not return a report')
  if (documents.base.integratedCommit !== null) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'upstream base is already initialized')
  }
  const proposedBase = report.delta.comparisonBase
  if (request.yes !== true) {
    return { ...analyzed, operation: 'initialize', status: 'INITIALIZATION_REQUIRED', message: `proposed integrated base is ${proposedBase}; rerun with --yes to accept this exact common ancestor`, blocked: true }
  }
  if ((await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0) throw new UpdateV2Error('UPSTREAM_DIRTY_WORKTREE', 'initialization with --yes requires a clean custom worktree')
  const base: BaseDocument = {
    schemaVersion: 1,
    repository: documents.config.repository,
    branch: documents.config.branch,
    integratedCommit: proposedBase,
    integratedAt: new Date().toISOString(),
    integrationCommit: null,
    customHeadAtIntegration: report.delta.customHead,
    upstream: documents.config.upstream,
  }
  await writeBase(documents, base)
  const state = documents.state
  if (state !== null) {
    const stale = { ...state, status: 'STALE' as const, baseCommit: proposedBase, staleReason: 'analysis preceded explicit base initialization', updatedAt: new Date().toISOString() }
    await writeIntegrationState(documents, stale)
    await writeHistoryRecord(documents, stale, 'explicitly initialized the integrated upstream base')
  }
  return { ...analyzed, operation: 'initialize', status: 'DISCOVERED', message: `initialized integrated upstream base at ${proposedBase}; no candidate was created`, blocked: false }
}

/** Build one isolated candidate after preflight, risk, and merge simulation. */
async function runCandidate(
  root: string,
  documents: RepositoryDocuments,
  request: UpdateV2Request,
): Promise<UpdateV2Result> {
  const dirtyBefore = await dirtyPaths(root, updaterOwnedPaths(documents.config))
  if (dirtyBefore.length > 0) throw new UpdateV2Error('UPSTREAM_DIRTY_WORKTREE', `custom worktree is dirty: ${dirtyBefore.slice(0, 8).join(', ')}`)
  if (documents.base.integratedCommit === null) throw new UpdateV2Error('UPSTREAM_BASE_REQUIRED', 'run --initialize first; the updater will not infer an integrated base')
  const existing = documents.state
  if (existing !== null && (existing.candidateBranch !== null || existing.candidateWorktree !== null
    || existing.candidateMergeCommit !== null || existing.candidateCommit !== null)) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `integration ${existing.integrationId ?? 'unknown'} already owns candidate resources; use --resume, --verify-candidate, --abort, or --rollback`)
  }
  const customHead = requireHead(await currentCommit(root))
  const target = await fetchExactTarget(root, documents.config)
  const integrationId = validIntegrationId(request.integrationId ?? operationId(undefined, target.commit))
  const report = await analyzeCached(documents, {
    root,
    config: documents.config,
    baseCommit: documents.base.integratedCommit,
    customHead,
    target,
    integrationId,
    invariants: documents.invariants,
    ledger: documents.ledger,
    protectedPaths: documents.protectedPaths,
    migrations: documents.migrations,
    simulate: true,
  })
  const evidence = await writeAnalysisEvidence(documents, report)
  if (report.risk.level === 'CRITICAL' || report.mergeSimulation?.clean === false || riskRank(report.risk.level) > riskRank(documents.config.maxAutoRisk)) {
    const rejected = stateForReport(report, 'REJECTED', null, null, null, resolve(documents.evidenceDirectory, report.integrationId), report.mergeSimulation?.conflictedPaths ?? [], 'critical or above-policy risk prevents automatic candidate creation')
    await writeIntegrationState(documents, rejected)
    if (report.mergeSimulation?.clean === false) await writeConflictEvidence(documents, report, report.mergeSimulation.conflictedPaths)
    await writeHistoryRecord(documents, rejected, 'candidate creation stopped by risk or merge simulation')
    return resultFor(root, 'run', 'REJECTED', {
      currentHead: customHead,
      branch: await currentBranch(root),
      dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
      integrationId,
      message: rejected.staleReason ?? 'candidate creation stopped by risk policy',
      report,
      evidence,
      blocked: true,
    })
  }
  const candidateRoot = resolve(resolveWorktreePath(root, documents.config), integrationId)
  await assertNoSymlinkPath(root, candidateRoot, 'candidate worktree')
  await ensureAbsent(candidateRoot, 'candidate worktree')
  const branch = `${documents.config.integrationBranchPrefix}/${integrationId}`
  validateBranchName(branch)
  if (await refExists(root, `refs/heads/${branch}`)) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `candidate branch already exists: ${branch}`)
  let worktreeCreated = false
  let mergeAttempted = false
  let state = stateForReport(report, 'PLANNED', branch, candidateRoot, null, null, [], null)
  await writeIntegrationState(documents, state)
  try {
    await addWorktree(root, branch, candidateRoot, customHead)
    worktreeCreated = true
    state = { ...state, status: 'MERGING', updatedAt: new Date().toISOString() }
    await writeIntegrationState(documents, state)
    mergeAttempted = true
    const merge = await runGitResult(['-c', `core.hooksPath=${DISABLED_HOOKS_PATH}`, 'merge', '--no-ff', '--no-edit', '--no-stat', '--no-verify', target.commit], { cwd: candidateRoot, timeoutMs: documents.config.maxCommandMs })
    if (merge.exitCode !== 0) {
      const conflicts = await unmergedPaths(candidateRoot)
      const mergeReason = merge.stderr.trim() || 'controlled merge stopped with conflicts'
      if (conflicts.length === 0) {
        const rejected = { ...state, status: 'REJECTED' as const, conflicts: [], staleReason: mergeReason, updatedAt: new Date().toISOString() }
        await writeIntegrationState(documents, rejected)
        await writeHistoryRecord(documents, rejected, 'controlled merge failed without an unresolved index; candidate resources were cleaned')
        const cleanup = await cleanupCandidateResources(
          root,
          branch,
          candidateRoot,
          state.candidateCommit ?? state.candidateMergeCommit ?? state.customHead,
        )
        if (cleanup.length > 0) {
          const recovery = { ...rejected, status: 'STALE' as const, staleReason: `candidate cleanup failed: ${cleanup.join('; ')}`, updatedAt: new Date().toISOString() }
          await writeIntegrationState(documents, recovery)
          await writeHistoryRecord(documents, recovery, 'manual cleanup is required after controlled merge failure')
          throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', recovery.staleReason)
        }
        const cleaned = {
          ...rejected,
          candidateBranch: null,
          candidateWorktree: null,
          candidateMergeCommit: null,
          candidateCommit: null,
          updatedAt: new Date().toISOString(),
        }
        await writeIntegrationState(documents, cleaned)
        await writeHistoryRecord(documents, cleaned, 'controlled merge failed and candidate resources were removed')
        return resultFor(root, 'run', 'REJECTED', {
          currentHead: customHead,
          branch: await currentBranch(root),
          dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
          integrationId,
          message: mergeReason,
          report,
          evidence,
          blocked: true,
        })
      }
      const conflictState = { ...state, status: 'CONFLICTED' as const, conflicts, staleReason: mergeReason, updatedAt: new Date().toISOString() }
      await writeIntegrationState(documents, conflictState)
      await writeConflictEvidence(documents, report, conflicts)
      await writeHistoryRecord(documents, conflictState, 'controlled merge stopped; manual reconciliation is required')
      return resultFor(root, 'run', 'CONFLICTED', {
        currentHead: customHead,
        branch: await currentBranch(root),
        dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
        integrationId,
        message: conflictState.staleReason,
        report,
        evidence,
        blocked: true,
      })
    }
    const candidateMergeCommit = requireHead(await currentCommit(candidateRoot))
    state = { ...state, status: 'RECONCILED', candidateMergeCommit, evidenceDirectory: resolve(documents.evidenceDirectory, integrationId), updatedAt: new Date().toISOString() }
    await writeIntegrationState(documents, state)
    await verifyCandidateControlPlane(root, candidateRoot, documents)
    await writeCandidateBase(candidateRoot, documents, report, candidateMergeCommit)
    const basePath = `${documents.config.stateDirectory.replaceAll('\\', '/').replace(/\/+$/u, '')}/base.json`
    await runGit(['add', '--', basePath], { cwd: candidateRoot, timeoutMs: documents.config.maxCommandMs })
    await runGit(['-c', `core.hooksPath=${DISABLED_HOOKS_PATH}`, 'commit', '--no-verify', '-m', `chore: record upstream base ${integrationId}`], { cwd: candidateRoot, timeoutMs: documents.config.maxCommandMs })
    const candidateCommit = requireHead(await currentCommit(candidateRoot))
    state = { ...state, status: 'RECONCILED', candidateMergeCommit, candidateCommit, evidenceDirectory: resolve(documents.evidenceDirectory, integrationId), updatedAt: new Date().toISOString() }
    await writeIntegrationState(documents, state)
    const candidateEvidence = await createEvidenceManifest(documents, report, null, candidateCommit, candidateMergeCommit)
    await writeJsonFile(join(documents.evidenceDirectory, integrationId, 'manifest.json'), candidateEvidence)
    return await verifyCandidateWithState(root, documents, state, report, candidateEvidence)
  } catch (cause) {
    if (mergeAttempted) {
      // Once Git has attempted the merge, preserve the candidate for inspection
      // and make recovery explicit. A failed evidence or validation write must
      // not silently discard the merge result.
      const preserved = {
        ...state,
        status: state.status === 'VERIFYING' ? 'VERIFYING' as const : 'STALE' as const,
        staleReason: cause instanceof Error ? cause.message : String(cause),
        updatedAt: new Date().toISOString(),
      }
      await writeIntegrationState(documents, preserved).catch(() => undefined)
      await writeHistoryRecord(documents, preserved, 'candidate was preserved after a post-merge failure').catch(() => undefined)
    } else if (worktreeCreated) {
      const cleanup = await cleanupCandidateResources(
        root,
        branch,
        candidateRoot,
        state.candidateCommit ?? state.candidateMergeCommit ?? state.customHead,
      )
      if (cleanup.length > 0) {
        const recovery = { ...state, status: 'STALE' as const, staleReason: `candidate cleanup failed: ${cleanup.join('; ')}`, updatedAt: new Date().toISOString() }
        await writeIntegrationState(documents, recovery).catch(() => undefined)
        await writeHistoryRecord(documents, recovery, 'manual cleanup is required after candidate setup failure').catch(() => undefined)
        throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', recovery.staleReason)
      }
      const aborted = { ...state, status: 'ABORTED' as const, candidateBranch: null, candidateWorktree: null, candidateMergeCommit: null, candidateCommit: null, staleReason: 'candidate setup failed before merge', updatedAt: new Date().toISOString() }
      await writeIntegrationState(documents, aborted).catch(() => undefined)
      await writeHistoryRecord(documents, aborted, 'candidate setup failed and resources were cleaned').catch(() => undefined)
    } else {
      const aborted = { ...state, status: 'ABORTED' as const, candidateBranch: null, candidateWorktree: null, candidateMergeCommit: null, candidateCommit: null, staleReason: cause instanceof Error ? cause.message : String(cause), updatedAt: new Date().toISOString() }
      await writeIntegrationState(documents, aborted).catch(() => undefined)
      await writeHistoryRecord(documents, aborted, 'candidate setup failed before worktree creation').catch(() => undefined)
    }
    if (cause instanceof UpdateV2Error) throw cause
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'candidate creation failed', {}, cause)
  }
}

/** Ensure upstream did not replace trusted reconciliation policy files in the candidate. */
async function verifyCandidateControlPlane(root: string, candidateRoot: string, documents: RepositoryDocuments): Promise<void> {
  const invariantTests = documents.invariants.entries
    .filter(entry => entry.status === 'active')
    .flatMap(entry => entry.testFiles)
  for (const path of new Set([...reconciliationControlPlaneFiles(documents.config), ...invariantTests])) {
    const trustedPath = resolve(root, path)
    const candidatePath = resolve(candidateRoot, path)
    await assertNoSymlinkPath(root, trustedPath, `trusted control-plane file ${path}`)
    await assertNoSymlinkPath(candidateRoot, candidatePath, `candidate control-plane file ${path}`)
    let trusted: Buffer
    let candidate: Buffer
    try {
      trusted = await readFile(trustedPath)
      candidate = await readFile(candidatePath)
    } catch (cause) {
      throw new UpdateV2Error('UPSTREAM_CRITICAL_FINDING', `candidate control-plane file is missing: ${path}`, {}, cause)
    }
    if (!trusted.equals(candidate)) throw new UpdateV2Error('UPSTREAM_CRITICAL_FINDING', `candidate changed custom-owned control-plane file: ${path}`)
  }
}

/** Add the prospective integrated base to the candidate before its final validation commit. */
async function writeCandidateBase(
  candidateRoot: string,
  documents: RepositoryDocuments,
  report: AnalysisReport,
  candidateMergeCommit: string,
): Promise<void> {
  const stateDirectory = resolve(candidateRoot, documents.config.stateDirectory)
  const basePath = resolve(stateDirectory, 'base.json')
  await assertNoSymlinkPath(candidateRoot, stateDirectory, 'candidate state directory')
  await assertNoSymlinkPath(candidateRoot, basePath, 'candidate base.json')
  const base: BaseDocument = {
    schemaVersion: 1,
    repository: documents.config.repository,
    branch: documents.config.branch,
    integratedCommit: report.source.commit,
    integratedAt: new Date().toISOString(),
    integrationCommit: candidateMergeCommit,
    customHeadAtIntegration: report.delta.customHead,
    upstream: documents.config.upstream,
  }
  await writeJsonFile(basePath, base)
}

/** Verify the base committed by the candidate before promotion records success. */
function assertPromotedBase(base: BaseDocument, config: UpdateV2Config, state: IntegrationState): void {
  if (state.upstream === null || state.customHead === null || state.candidateMergeCommit === null || state.candidateCommit === null
    || base.integratedCommit !== state.upstream.commit
    || base.integrationCommit !== state.candidateMergeCommit
    || base.customHeadAtIntegration !== state.customHead
    || base.repository !== config.repository
    || base.branch !== config.branch
    || base.upstream === null
    || base.upstream.url !== config.upstream.url
    || base.upstream.ref !== config.upstream.ref) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'candidate did not commit the exact promoted base metadata')
  }
}

/** Remove only the candidate resources named by the current state. */
async function cleanupCandidateResources(root: string, branch: string, worktree: string, expectedCommit: string | null): Promise<string[]> {
  const failures: string[] = []
  try {
    await removeWorktree(root, worktree)
  } catch (cause) {
    failures.push(`worktree: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
  if (failures.length === 0) {
    try {
      if (expectedCommit === null) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate branch has no ownership anchor')
      await deleteBranch(root, branch, expectedCommit)
    } catch (cause) {
      failures.push(`branch: ${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }
  return failures
}

/** Resume a durable candidate only through a fresh exact verification. */
async function resumeCandidate(root: string, documents: RepositoryDocuments, request: UpdateV2Request): Promise<UpdateV2Result> {
  const state = requireState(documents, request.integrationId)
  if (state.status === 'CONFLICTED') {
    return resultFor(root, 'resume', state.status, {
      currentHead: await currentCommit(root),
      branch: await currentBranch(root),
      dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
      integrationId: state.integrationId,
      message: 'candidate is conflicted; inspect the conflict bundle and use --abort after manual review; implicit resolution is unavailable',
      blocked: true,
    })
  }
  return verifyCandidateFromState(root, documents, state)
}

/** Verify a candidate selected by the durable state record. */
async function verifyCandidate(root: string, documents: RepositoryDocuments, request: UpdateV2Request): Promise<UpdateV2Result> {
  return verifyCandidateFromState(root, documents, requireState(documents, request.integrationId))
}

async function verifyCandidateFromState(root: string, documents: RepositoryDocuments, state: IntegrationState): Promise<UpdateV2Result> {
  if (state.candidateWorktree === null || state.candidateCommit === null || state.evidenceDirectory === null) {
    throw new UpdateV2Error('UPSTREAM_NOT_FOUND', 'candidate state is incomplete')
  }
  const report = await readEvidenceReport(state.evidenceDirectory)
  const evidence = await loadEvidenceManifest(state)
  return verifyCandidateWithState(root, documents, state, report, evidence)
}

/** Run layered candidate validation and persist VERIFIED or REJECTED. */
async function verifyCandidateWithState(
  root: string,
  documents: RepositoryDocuments,
  state: IntegrationState,
  report: AnalysisReport,
  evidence: EvidenceManifest,
): Promise<UpdateV2Result> {
  if (state.candidateWorktree === null || state.candidateCommit === null || state.integrationId === null) {
    throw new UpdateV2Error('UPSTREAM_NOT_FOUND', 'candidate state is incomplete')
  }
  const candidateWorktree = state.candidateWorktree
  const currentCandidate = await currentCommit(candidateWorktree)
  if (currentCandidate !== state.candidateCommit) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree commit moved')
  await verifyEvidenceFresh(root, documents, state, evidence)
  await verifyCandidateControlPlane(root, candidateWorktree, documents)
  const verifyingState = { ...state, status: 'VERIFYING' as const, updatedAt: new Date().toISOString(), staleReason: null }
  await writeIntegrationState(documents, verifyingState)
  const validation = await runValidation(state.candidateWorktree, documents, report, state.candidateCommit)
  const nextStatus = validation.passed ? 'VERIFIED' as const : 'REJECTED' as const
  const nextEvidence = await writeValidationEvidence(documents, report, evidence, validation)
  const nextState = { ...state, status: nextStatus, updatedAt: new Date().toISOString(), staleReason: validation.passed ? null : 'one or more validation gates failed' }
  await writeIntegrationState(documents, nextState)
  await writeHistoryRecord(documents, nextState, validation.passed ? 'candidate passed layered validation' : 'candidate failed layered validation')
  return resultFor(root, 'verify-candidate', nextStatus, {
    currentHead: await currentCommit(root),
    branch: await currentBranch(root),
    dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
    integrationId: state.integrationId,
    message: validation.passed ? 'candidate is VERIFIED and awaits explicit promotion' : 'candidate is REJECTED by validation gates',
    report,
    validation,
    evidence: nextEvidence,
    blocked: !validation.passed,
  })
}

/** Promote exactly one verified candidate with a ref compare-and-swap. */
async function promoteCandidate(root: string, documents: RepositoryDocuments, request: UpdateV2Request): Promise<UpdateV2Result> {
  const state = requireState(documents, request.integrationId)
  if (state.status !== 'VERIFIED' && state.status !== 'PROMOTED') throw new UpdateV2Error('UPSTREAM_NOT_VERIFIED', `integration is ${state.status}; only VERIFIED candidates can be promoted`)
  if (request.yes !== true) {
    return resultFor(root, 'promote', state.status, {
      currentHead: await currentCommit(root),
      branch: await currentBranch(root),
      dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
      integrationId: state.integrationId,
      message: 'promotion requires --yes and is bound to the exact verified candidate and evidence manifest',
      blocked: true,
    })
  }
  if (state.candidateMergeCommit === null || state.candidateCommit === null || state.candidateBranch === null
    || state.upstream === null || state.integrationId === null) {
    throw new UpdateV2Error('UPSTREAM_NOT_VERIFIED', 'verified candidate lacks exact promotion identity')
  }
  const current = requireHead(await currentCommit(root))
  if (await currentBranch(root) !== documents.config.branch) throw new UpdateV2Error('UPSTREAM_STALE', `promotion requires branch ${documents.config.branch}`)
  const dirty = await dirtyPaths(root, updaterOwnedPaths(documents.config))
  if (dirty.length > 0) throw new UpdateV2Error('UPSTREAM_DIRTY_WORKTREE', `promotion worktree is dirty: ${dirty.slice(0, 8).join(', ')}`)
  const rollbackRef = `refs/dsh/pre-upstream-update/${state.integrationId}`
  const anchorExists = await refExists(root, rollbackRef)
  const promotionRecovery = current === state.candidateCommit && anchorExists
  if (state.status === 'PROMOTED' && !promotionRecovery) throw new UpdateV2Error('UPSTREAM_STALE', 'promoted state does not match the current branch and rollback anchor')
  if (!promotionRecovery && current !== state.customHead) throw new UpdateV2Error('UPSTREAM_STALE', 'custom branch moved before promotion')
  const evidence = await loadEvidenceManifest(state)
  const recoveredBase = documents.base.integratedCommit === state.upstream.commit
    && documents.base.integrationCommit === state.candidateMergeCommit
    && documents.base.customHeadAtIntegration === state.customHead
    && documents.base.repository === documents.config.repository
    && documents.base.branch === documents.config.branch
  await verifyEvidenceFresh(
    root,
    documents,
    state,
    evidence,
    promotionRecovery ? state.candidateCommit : state.customHead,
    recoveredBase ? documents.base.integratedCommit : state.baseCommit,
  )
  if (state.candidateWorktree === null) throw new UpdateV2Error('UPSTREAM_NOT_VERIFIED', 'verified candidate lacks a candidate worktree')
  await verifyCandidateControlPlane(root, state.candidateWorktree, documents)
  const latestTarget = await fetchExactTarget(root, documents.config)
  if (latestTarget.commit !== state.upstream.commit) throw new UpdateV2Error('UPSTREAM_STALE', 'upstream target moved after candidate verification')
  const branchCommit = await resolveRefCommit(root, `refs/heads/${state.candidateBranch}`)
  if (branchCommit !== state.candidateCommit) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate branch moved after verification')
  if (anchorExists) {
    const anchorCommit = await resolveRefCommit(root, rollbackRef)
    if (anchorCommit !== state.customHead) throw new UpdateV2Error('UPSTREAM_STALE', 'rollback anchor does not identify the verified pre-promotion HEAD')
  } else {
    if (current !== state.customHead) throw new UpdateV2Error('UPSTREAM_STALE', 'promotion lost its pre-promotion compare-and-swap anchor')
    await runGit(['update-ref', rollbackRef, current, '0000000000000000000000000000000000000000'], { cwd: root, timeoutMs: documents.config.maxCommandMs })
  }
  if (!promotionRecovery) {
    try {
      await runGit(['-c', `core.hooksPath=${DISABLED_HOOKS_PATH}`, 'merge', '--ff-only', '--no-edit', '--no-stat', '--no-verify', state.candidateCommit], { cwd: root, timeoutMs: documents.config.maxCommandMs })
    } catch (cause) {
      throw new UpdateV2Error('UPSTREAM_STALE', 'promotion compare-and-swap failed; master was not changed', {}, cause)
    }
  }
  if (await currentCommit(root) !== state.candidateCommit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'promotion did not land the exact verified candidate')
  }
  const promoted = { ...state, status: 'PROMOTED' as const, updatedAt: new Date().toISOString(), staleReason: null }
  try {
    const promotedDocuments = await loadDocuments(root, documents.config)
    assertPromotedBase(promotedDocuments.base, documents.config, state)
    await writeIntegrationState(documents, promoted)
    await writeHistoryRecord(documents, promoted, `promoted with rollback anchor ${rollbackRef}`)
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', `master is at ${state.candidateCommit}, but promotion records were not fully written; rerun promotion or use rollback anchor ${rollbackRef}`, {}, cause)
  }
  return resultFor(root, 'promote', 'PROMOTED', {
    currentHead: state.candidateCommit,
    branch: documents.config.branch,
    dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0,
    integrationId: state.integrationId,
    message: `promoted verified candidate; rollback anchor is ${rollbackRef}`,
    evidence,
    blocked: false,
  })
}

/** Abort an unpromoted candidate after checking branch ownership. */
async function abortCandidate(root: string, documents: RepositoryDocuments, request: UpdateV2Request): Promise<UpdateV2Result> {
  const state = requireState(documents, request.integrationId)
  if (state.status === 'PROMOTED') throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'a promoted integration cannot be aborted; use rollback')
  if (state.candidateBranch === null || state.candidateWorktree === null || state.integrationId === null) {
    const aborted = { ...state, status: 'ABORTED' as const, updatedAt: new Date().toISOString() }
    await writeIntegrationState(documents, aborted)
    return resultFor(root, 'abort', 'ABORTED', { currentHead: await currentCommit(root), branch: await currentBranch(root), dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0, integrationId: state.integrationId, message: 'integration had no candidate resources; evidence was preserved', blocked: false })
  }
  const expectedBranchCommit = state.candidateCommit ?? state.candidateMergeCommit ?? state.customHead
  if (expectedBranchCommit === null) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'candidate has no ownership anchor')
  }
  let ownedCandidateCommit = expectedBranchCommit
  const worktreeCommit = await currentCommit(state.candidateWorktree)
  if (state.candidateCommit === null && state.candidateMergeCommit !== null && worktreeCommit !== expectedBranchCommit) {
    if (worktreeCommit === null) throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree has no commit; refusing ownership-unsafe cleanup')
    const parents = await commitParents(root, worktreeCommit)
    if (parents.length !== 1 || parents[0] !== state.candidateMergeCommit) {
      throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree moved; refusing ownership-unsafe cleanup')
    }
    ownedCandidateCommit = worktreeCommit
  }
  if (await resolveRefCommit(root, `refs/heads/${state.candidateBranch}`) !== ownedCandidateCommit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'candidate branch moved; refusing ownership-unsafe cleanup')
  }
  if (await currentBranch(state.candidateWorktree) !== state.candidateBranch
    || worktreeCommit !== ownedCandidateCommit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'candidate worktree identity moved; refusing ownership-unsafe cleanup')
  }
  await removeWorktree(root, state.candidateWorktree)
  await deleteBranch(root, state.candidateBranch, ownedCandidateCommit)
  const aborted = { ...state, status: 'ABORTED' as const, candidateBranch: null, candidateWorktree: null, candidateMergeCommit: null, candidateCommit: null, updatedAt: new Date().toISOString(), staleReason: null }
  await writeIntegrationState(documents, aborted)
  await writeHistoryRecord(documents, aborted, 'candidate worktree and branch were explicitly aborted; evidence was preserved')
  return resultFor(root, 'abort', 'ABORTED', { currentHead: await currentCommit(root), branch: await currentBranch(root), dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0, integrationId: state.integrationId, message: 'candidate resources were removed and evidence was preserved', blocked: false })
}

/** Revert promoted commits through ordinary Git commits; never reset master. */
async function rollbackPromotion(root: string, documents: RepositoryDocuments, request: UpdateV2Request): Promise<UpdateV2Result> {
  const state = requireState(documents, request.integrationId)
  if (state.status !== 'PROMOTED' || state.integrationId === null || state.candidateMergeCommit === null || state.candidateCommit === null) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'rollback requires a PROMOTED integration with an exact candidate merge')
  if (request.yes !== true) return resultFor(root, 'rollback', state.status, { currentHead: await currentCommit(root), branch: await currentBranch(root), dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0, integrationId: state.integrationId, message: 'rollback requires --yes and creates a new revert commit; it never resets master', blocked: true })
  const expectedAnchor = `refs/dsh/pre-upstream-update/${state.integrationId}`
  const anchor = request.rollbackRef === undefined
    ? expectedAnchor
    : request.rollbackRef.startsWith('refs/') ? request.rollbackRef : `refs/${request.rollbackRef}`
  if (anchor !== expectedAnchor) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `rollbackRef must identify the generated anchor ${expectedAnchor}`)
  const anchorCommit = await resolveRefCommit(root, anchor)
  const current = requireHead(await currentCommit(root))
  if (anchorCommit === current) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'rollback anchor is already current')
  if (anchorCommit !== state.customHead) throw new UpdateV2Error('UPSTREAM_STALE', 'rollback anchor is not the exact pre-promotion HEAD')
  if (current !== state.candidateCommit) throw new UpdateV2Error('UPSTREAM_STALE', 'custom branch moved after promotion; refusing to guess which commits to revert')
  if (await currentBranch(root) !== documents.config.branch) throw new UpdateV2Error('UPSTREAM_STALE', `rollback requires branch ${documents.config.branch}`)
  const dirty = await dirtyPaths(root, updaterOwnedPaths(documents.config))
  if (dirty.length > 0) throw new UpdateV2Error('UPSTREAM_DIRTY_WORKTREE', `rollback worktree is dirty: ${dirty.slice(0, 8).join(', ')}`)
  const parents = await commitParents(root, current)
  const mergeParents = await commitParents(root, state.candidateMergeCommit)
  if (parents.length !== 1 || parents[0] !== state.candidateMergeCommit
    || mergeParents.length !== 2 || mergeParents[0] !== state.customHead || mergeParents[1] !== state.upstream?.commit) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'promoted candidate history no longer matches the exact recorded merge')
  }
  for (const [commit, mainline] of [[current, undefined], [state.candidateMergeCommit, '1']] as const) {
    const args = ['revert', '--no-edit', '--no-commit']
    if (mainline !== undefined) args.push('-m', mainline)
    args.push(commit)
    const revert = await runGitResult(args, { cwd: root, timeoutMs: documents.config.maxCommandMs })
    if (revert.exitCode !== 0) {
      await runGit(['revert', '--abort'], { cwd: root, timeoutMs: documents.config.maxCommandMs }).catch(() => undefined)
      throw new UpdateV2Error('UPSTREAM_ROLLBACK_CONFLICT', 'rollback could not be applied without conflicts', {}, new Error(revert.stderr))
    }
  }
  await runGit(['-c', `core.hooksPath=${DISABLED_HOOKS_PATH}`, 'commit', '-m', `revert: upstream reconciliation ${state.integrationId}`], { cwd: root, timeoutMs: documents.config.maxCommandMs })
  const cleanup = state.candidateBranch !== null && state.candidateWorktree !== null
    ? await cleanupCandidateResources(root, state.candidateBranch, state.candidateWorktree, state.candidateCommit)
    : []
  if (cleanup.length > 0) {
    const stale = { ...state, status: 'STALE' as const, updatedAt: new Date().toISOString(), staleReason: `rollback completed but candidate cleanup failed: ${cleanup.join('; ')}` }
    await writeIntegrationState(documents, stale)
    await writeHistoryRecord(documents, stale, 'rollback committed; manual candidate cleanup is required')
    throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', stale.staleReason)
  }
  const rolledBack = { ...state, status: 'ABORTED' as const, candidateBranch: null, candidateWorktree: null, candidateMergeCommit: null, candidateCommit: null, updatedAt: new Date().toISOString(), staleReason: `rolled back through ${anchor}` }
  await writeIntegrationState(documents, rolledBack)
  await writeHistoryRecord(documents, rolledBack, `created a revert commit using rollback anchor ${anchor}`)
  return resultFor(root, 'rollback', 'ABORTED', { currentHead: await currentCommit(root), branch: await currentBranch(root), dirty: (await dirtyPaths(root, updaterOwnedPaths(documents.config))).length > 0, integrationId: state.integrationId, message: `rollback created a new revert commit from ${anchor}`, blocked: false })
}

async function analyzeCached(documents: RepositoryDocuments, input: AnalysisInput): Promise<AnalysisReport> {
  const cacheKey = analysisCacheKey(input)
  const cached = await loadAnalysisCache(documents, cacheKey)
  if (cached !== null) {
    return {
      ...cached,
      integrationId: input.integrationId,
      generatedAt: new Date().toISOString(),
      repositoryRoot: input.root,
      cacheKey,
    }
  }
  const report = await analyzeDelta({ ...input, cacheKey })
  await writeAnalysisCache(documents, report)
  return report
}

async function runValidation(
  candidateRoot: string,
  documents: RepositoryDocuments,
  report: AnalysisReport,
  candidateCommit: string,
): Promise<ValidationReport> {
  const validationHome = await mkdtemp(join(tmpdir(), 'dsh-upstream-validation-'))
  const environment = safeGateEnvironment(validationHome)
  try {
    const gates: GateResult[] = []
    const clean = !(await worktreeDirty(candidateRoot))
    gates.push(internalGate('G0', 'repository-integrity', clean, clean ? '' : 'candidate worktree is dirty'))
    gates.push(await scriptGate('G1', 'static-typecheck', 'typecheck', candidateRoot, documents.config.maxCommandMs, environment))
    gates.push(await processGate('G0', 'git-diff-check', ['git', 'diff', '--check'], candidateRoot, documents.config.maxCommandMs, environment))
    const focused = report.impact.focusedTests.filter(path => path.endsWith('/tests'))
    gates.push(focused.length === 0
      ? missingGate('G2', 'focused-tests', ['pnpm', 'exec', 'vitest', 'run'])
      : await processGate('G2', 'focused-tests', ['pnpm', 'exec', 'vitest', 'run', ...focused], candidateRoot, documents.config.maxCommandMs, environment))
    const invariant = await runCustomInvariantGates(candidateRoot, documents.invariants, documents.config.maxCommandMs, environment)
    gates.push(...invariant.results)
    if (documents.config.validationProfile === 'full') {
      for (const spec of FULL_VALIDATION_SPECS) {
        if (spec.id === 'linux-primary' && process.platform !== 'linux') {
          gates.push(missingGate(spec.layer, spec.id, ['pnpm', 'run', spec.script], 'Linux-primary validation is unavailable on this host'))
          continue
        }
        gates.push(await scriptGate(spec.layer, spec.id, spec.script, candidateRoot, documents.config.maxCommandMs, environment))
      }
    } else {
      for (const spec of FULL_VALIDATION_SPECS) {
        gates.push(missingGate(spec.layer, spec.id, ['pnpm', 'run', spec.script], 'full validation profile is not enabled'))
      }
    }
    return { schemaVersion: 1, generatedAt: new Date().toISOString(), candidateCommit, gates, passed: gates.length > 0 && gates.every(gate => gate.status === 'PASS') }
  } finally {
    try {
      await rm(validationHome, { recursive: true, force: true })
    } catch {
      // Validation-home cleanup is best effort; the candidate remains available for inspection.
    }
  }
}

async function processGate(
  layer: GateLayer,
  id: string,
  command: readonly string[],
  cwd: string,
  timeoutMs: number,
  environment: NodeJS.ProcessEnv,
): Promise<GateResult> {
  const started = Date.now()
  const executable = command[0]
  if (executable === undefined) return missingGate(layer, id, command)
  try {
    const result = await runProcess(executable, command.slice(1), { cwd, timeoutMs, env: environment })
    return { layer, id, command, status: result.exitCode === 0 && !result.timedOut ? 'PASS' : 'FAIL', exitCode: result.exitCode, durationMs: Date.now() - started, stdout: result.stdout, stderr: result.timedOut ? `${result.stderr}\nprocess timed out` : result.stderr }
  } catch (cause) {
    return {
      layer,
      id,
      command,
      status: 'FAIL',
      exitCode: null,
      durationMs: Date.now() - started,
      stdout: '',
      stderr: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

async function scriptGate(
  layer: GateLayer,
  id: string,
  script: string,
  cwd: string,
  timeoutMs: number,
  environment: NodeJS.ProcessEnv,
): Promise<GateResult> {
  const command = ['pnpm', 'run', script]
  if (!await packageScriptExists(cwd, script)) {
    return missingGate(layer, id, command, `candidate package.json does not declare script ${JSON.stringify(script)}`)
  }
  return processGate(layer, id, command, cwd, timeoutMs, environment)
}

async function packageScriptExists(cwd: string, script: string): Promise<boolean> {
  try {
    const value = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8')) as { scripts?: unknown }
    if (typeof value.scripts !== 'object' || value.scripts === null || Array.isArray(value.scripts)) return false
    return typeof (value.scripts as Record<string, unknown>)[script] === 'string'
  } catch (cause) {
    // A malformed candidate package manifest is represented as a missing validation script.
    void cause
    return false
  }
}

function internalGate(layer: GateLayer, id: string, passed: boolean, stderr: string): GateResult {
  return { layer, id, command: [], status: passed ? 'PASS' : 'FAIL', exitCode: passed ? 0 : 1, durationMs: 0, stdout: '', stderr }
}

function missingGate(layer: GateLayer, id: string, command: readonly string[], stderr = 'gate was not configured or could not select a test'): GateResult {
  return { layer, id, command, status: 'MISSING', exitCode: null, durationMs: 0, stdout: '', stderr }
}

async function persistAnalysisState(documents: RepositoryDocuments, report: AnalysisReport): Promise<void> {
  const existing = documents.state
  if (existing !== null && existing.integrationId !== null
    && existing.integrationId !== report.integrationId
    && (existing.candidateBranch !== null || existing.candidateWorktree !== null
      || existing.candidateMergeCommit !== null || existing.candidateCommit !== null)) return
  const state = stateForReport(report, 'ANALYZED', null, null, null, resolve(documents.evidenceDirectory, report.integrationId), report.mergeSimulation?.conflictedPaths ?? [], null)
  await writeIntegrationState(documents, state)
  await writeHistoryRecord(documents, state, 'recorded immutable delta, impact, overlap, and risk analysis')
}

function stateForReport(
  report: AnalysisReport,
  status: IntegrationState['status'],
  candidateBranch: string | null,
  candidateWorktree: string | null,
  candidateCommit: string | null,
  evidenceDirectory: string | null,
  conflicts: readonly string[],
  staleReason: string | null,
): IntegrationState {
  return {
    schemaVersion: 1,
    integrationId: report.integrationId,
    status,
    customHead: report.delta.customHead,
    baseCommit: report.delta.integratedBase,
    upstream: report.source,
    mergeBase: report.delta.comparisonBase,
    candidateBranch,
    candidateWorktree,
    candidateMergeCommit: null,
    candidateCommit,
    evidenceDirectory,
    conflicts: [...conflicts].sort(),
    staleReason,
    updatedAt: new Date().toISOString(),
  }
}

async function fetchExactTarget(root: string, config: UpdateV2Config): Promise<FetchedTarget> {
  const commit = await fetchTarget(root, config.upstream)
  return { ...config.upstream, commit, fetchedAt: new Date().toISOString() }
}

async function writeDivergenceDocument(root: string, documents: RepositoryDocuments, report: AnalysisReport): Promise<void> {
  await assertUpdateLockOwner(documents)
  const docsRoot = resolve(root, 'docs')
  try {
    await access(docsRoot)
  } catch {
    return
  }
  const directory = resolve(docsRoot, 'engineering', 'upstream-reconciliation')
  await assertNoSymlinkPath(root, directory, 'divergence report directory')
  await mkdir(directory, { recursive: true, mode: 0o755 })
  await writeFileAtomic(join(directory, 'current-divergence.md'), renderDivergenceMarkdown(report), { mode: 0o644, dirMode: 0o755 })
  await writeFileAtomic(join(directory, 'current-divergence.zh.md'), renderDivergenceMarkdownZh(report), { mode: 0o644, dirMode: 0o755 })
}

async function refExists(root: string, ref: string): Promise<boolean> {
  const result = await runGitResult(['show-ref', '--verify', '--quiet', ref], { cwd: root })
  return result.exitCode === 0
}

async function ensureAbsent(path: string, label: string): Promise<void> {
  try {
    await access(path)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `${label} cannot be inspected`, {}, cause)
  }
  throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `${label} already exists: ${path}`)
}

function requireHead(head: string | null): string {
  if (head === null) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', 'repository has no commit at HEAD')
  return head
}

function requireState(documents: RepositoryDocuments, requestedId: string | undefined): IntegrationState {
  const state = documents.state
  if (state === null || state.integrationId === null) throw new UpdateV2Error('UPSTREAM_NOT_FOUND', 'no active reconciliation integration exists')
  if (requestedId !== undefined && requestedId !== state.integrationId) throw new UpdateV2Error('UPSTREAM_NOT_FOUND', `integration ${requestedId} is not the recorded integration`)
  return state
}

function operationId(requested: string | undefined, suffix: string): string {
  if (requested !== undefined) return validIntegrationId(requested)
  return `upstream-${new Date().toISOString().replace(/[^0-9]/gu, '').slice(0, 14)}-${suffix.slice(0, 8)}-${randomBytes(4).toString('hex')}`
}

function validIntegrationId(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u.test(value)) throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `integrationId is not safe: ${JSON.stringify(value)}`)
  return value
}

function validateBranchName(value: string): void {
  if (!/^[A-Za-z0-9._/-]{1,200}$/u.test(value) || value.includes('..') || value.includes('@{') || value.endsWith('/') || value.includes('//')) {
    throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `candidate branch is not safe: ${JSON.stringify(value)}`)
  }
}

function riskRank(value: UpdateV2Config['maxAutoRisk']): number {
  return value === 'LOW' ? 0 : value === 'MEDIUM' ? 1 : value === 'HIGH' ? 2 : 3
}

async function commitParents(root: string, commit: string): Promise<string[]> {
  const output = await gitText(['rev-list', '--parents', '-n', '1', commit], root)
  const values = output.split(/\s+/u).filter(Boolean)
  return values.slice(1)
}

function resultFor(
  root: string,
  operation: UpdateV2Operation,
  status: UpdateV2Result['status'],
  values: Partial<Omit<UpdateV2Result, 'schemaVersion' | 'operation' | 'status' | 'root'>>,
): UpdateV2Result {
  return {
    schemaVersion: 1,
    operation,
    status,
    root,
    currentHead: values.currentHead ?? null,
    branch: values.branch ?? null,
    dirty: values.dirty ?? null,
    latestKnownUpstream: values.latestKnownUpstream ?? null,
    commitsBehind: values.commitsBehind ?? null,
    updateAvailable: values.updateAvailable ?? null,
    customInvariantVersion: values.customInvariantVersion ?? null,
    activeInvariantCount: values.activeInvariantCount ?? null,
    message: values.message ?? '',
    blocked: values.blocked ?? false,
    integrationId: values.integrationId ?? null,
    report: values.report ?? null,
    validation: values.validation ?? null,
    evidence: values.evidence ?? null,
  }
}

interface StatusFacts {
  readonly latestKnownUpstream: string | null
  readonly commitsBehind: number | null
  readonly updateAvailable: boolean | null
}

async function statusFactsFor(root: string, head: string | null, knownUpstream: string | null): Promise<StatusFacts> {
  if (knownUpstream === null || head === null) {
    return { latestKnownUpstream: knownUpstream, commitsBehind: null, updateAvailable: null }
  }
  if (knownUpstream === head) return { latestKnownUpstream: knownUpstream, commitsBehind: 0, updateAvailable: false }
  const upstreamContainsHead = await isAncestor(root, head, knownUpstream)
  if (upstreamContainsHead) {
    return {
      latestKnownUpstream: knownUpstream,
      commitsBehind: await commitCount(root, knownUpstream, head),
      updateAvailable: true,
    }
  }
  const headContainsUpstream = await isAncestor(root, knownUpstream, head)
  return {
    latestKnownUpstream: knownUpstream,
    commitsBehind: headContainsUpstream ? 0 : null,
    updateAvailable: !headContainsUpstream,
  }
}

async function readEvidenceReport(directory: string): Promise<AnalysisReport> {
  try {
    return JSON.parse(await readFile(join(directory, 'delta.json'), 'utf8')) as AnalysisReport
  } catch (cause) {
    throw new UpdateV2Error('UPSTREAM_STALE', 'analysis evidence is missing or malformed', {}, cause)
  }
}

async function readValidation(directory: string): Promise<ValidationReport | null> {
  try {
    return JSON.parse(await readFile(join(directory, 'gates.json'), 'utf8')) as ValidationReport
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    throw new UpdateV2Error('UPSTREAM_STALE', 'validation evidence is malformed', {}, cause)
  }
}

function assertNever(value: never): never {
  throw new UpdateV2Error('UPSTREAM_INVALID_INPUT', `unsupported update operation ${String(value)}`)
}
