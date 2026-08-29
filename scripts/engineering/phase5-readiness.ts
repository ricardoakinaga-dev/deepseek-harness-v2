/** Validate and aggregate the target-scoped Phase 5 readiness ledger. */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { parseArgs } from 'node:util'
import { isAbsolute, resolve } from 'node:path'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from './state-of-the-art-check.ts'
import { jsonText, writeJsonAtomically } from './validation-utils.ts'
import { validatePhase5EnduranceReport } from '../quality/phase5-endurance.ts'
import { validatePhase5WebPerformanceReport } from '../quality/phase5-web-performance.ts'
import type { Phase5WebPerformanceReport } from '../quality/phase5-web-performance.ts'

/** The current Phase 5 readiness record schema. */
export const PHASE5_READINESS_SCHEMA_VERSION = 2 as const

/** The machine-readable Phase 5 readiness identifier. */
export const PHASE5_READINESS_PROGRAM = 'phase5-readiness' as const

/** The default readiness artifact path. */
export const DEFAULT_PHASE5_READINESS_PATH = 'artifacts/engineering/phase5/readiness.json' as const

/** Readiness scopes whose classifications are reported independently. */
export const PHASE5_READINESS_SCOPES = ['LINUX_READINESS', 'UNIVERSAL_READINESS'] as const

/** Target identities accepted by the universal ledger. */
export const PHASE5_TARGETS = ['linux-x64', 'windows-x64', 'macos-arm64', 'macos-x64', 'all'] as const

/** Evidence states used by the Phase 5 readiness ledger. */
export const PHASE5_READINESS_STATUSES = ['PROVEN', 'PARTIAL', 'FAILED', 'UNAVAILABLE', 'NOT_RUN', 'STALE', 'DEFERRED'] as const

/** Promotion levels exposed for each readiness scope. */
export const PHASE5_READINESS_LEVELS = ['MVP', 'Release Candidate', 'Production Candidate', 'Production Ready'] as const

/** A readiness scope. */
export type Phase5ReadinessScope = (typeof PHASE5_READINESS_SCOPES)[number]

/** A supported target identity. */
export type Phase5Target = (typeof PHASE5_TARGETS)[number]

/** A recorded evidence state. */
export type Phase5ReadinessStatus = (typeof PHASE5_READINESS_STATUSES)[number]

/** A promotion level. */
export type Phase5ReadinessLevel = (typeof PHASE5_READINESS_LEVELS)[number]

/** One target-scoped readiness dimension. */
export interface Phase5ReadinessDimension {
  /** Stable dimension identifier. */
  readonly id: string
  /** Scope in which this dimension is evaluated. */
  readonly scope: Phase5ReadinessScope
  /** Host or aggregate target that produced the evidence. */
  readonly target: Phase5Target
  /** Whether the dimension is required for its scope. */
  readonly required: boolean
  /** Current evidence state; `DEFERRED` is never proof. */
  readonly status: Phase5ReadinessStatus
  /** Evidence paths or ledger references supporting the state. */
  readonly evidenceRefs: readonly string[]
  /** SHA-256 of each referenced file, or null when the expected evidence is absent. */
  readonly evidenceHashes: readonly (string | null)[]
  /** Team or owner responsible for the next evidence. */
  readonly owner: string
  /** Required explanation for every non-proven state. */
  readonly reason?: string
  /** Recheck command or trigger for an unavailable/deferred lane. */
  readonly recheckCommand?: string
  /** Explicit condition that reopens a deferred lane. */
  readonly trigger?: string
}

/** Promotion evidence that is independent from dimension status. */
export interface Phase5PromotionEvidence {
  /** Whether an approved Release Candidate review exists. */
  readonly releaseCandidate: boolean
  /** Whether production-candidate evidence exists for this scope. */
  readonly productionCandidate: boolean
  /** Whether production-ready attestation exists for this scope. */
  readonly productionReady: boolean
}

/** Aggregated result for one readiness scope. */
export interface Phase5ScopeSummary {
  /** Scope being summarized. */
  readonly scope: Phase5ReadinessScope
  /** Conservative level computed from dimensions and promotion evidence. */
  readonly level: Phase5ReadinessLevel
  /** Required dimensions that prevent promotion. */
  readonly blockedDimensions: readonly string[]
  /** Dimensions with current executable proof. */
  readonly provenDimensions: readonly string[]
  /** Whether deferred dimensions were observed in this scope. */
  readonly hasDeferred: boolean
}

/** Host identity captured with a Phase 5 readiness record. */
export interface Phase5ReadinessHost {
  /** Operating system. */
  readonly os: string
  /** CPU architecture. */
  readonly arch: string
  /** Node runtime version. */
  readonly node: string
  /** pnpm version. */
  readonly pnpm: string
  /** Available parallelism. */
  readonly cpuCount: number
  /** Reported physical memory. */
  readonly memoryBytes: number
}

/** The machine-readable Phase 5 readiness record. */
export interface Phase5ReadinessRecord {
  /** Record schema version. */
  readonly schemaVersion: typeof PHASE5_READINESS_SCHEMA_VERSION
  /** Program identifier. */
  readonly program: typeof PHASE5_READINESS_PROGRAM
  /** Creation timestamp. */
  readonly createdAt: string
  /** Last update timestamp. */
  readonly updatedAt: string
  /** Checkout commit. */
  readonly commit: string
  /** Current non-ignored worktree fingerprint. */
  readonly worktreeFingerprint: string
  /** Fingerprint algorithm identifier. */
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  /** SHA-256 of the Phase 5 baseline, when present. */
  readonly baselineSha256: string | null
  /** Host that interpreted the local scope. */
  readonly host: Phase5ReadinessHost
  /** Target-scoped dimensions. */
  readonly dimensions: readonly Phase5ReadinessDimension[]
  /** Promotion evidence for each scope. */
  readonly promotionEvidence: Readonly<Record<Phase5ReadinessScope, Phase5PromotionEvidence>>
  /** Independent Linux classification. */
  readonly linux: Phase5ScopeSummary
  /** Conservative universal classification. */
  readonly universal: Phase5ScopeSummary
  /** Human-readable limitations that remain outside this record. */
  readonly limitations: readonly string[]
}

/** Result returned by the readiness checker. */
export interface Phase5ReadinessCheckReport {
  /** Validity marker. */
  readonly status: 'valid'
  /** Current commit. */
  readonly commit: string
  /** Current worktree fingerprint. */
  readonly worktreeFingerprint: string
  /** Linux summary. */
  readonly linux: Phase5ScopeSummary
  /** Universal summary. */
  readonly universal: Phase5ScopeSummary
}

const PHASE5_BASELINE_PATH = 'artifacts/engineering/phase5/baseline.json'
const PHASE5_AUTHORITY_REF = '.agent/authority.jsonl#AUTH-P5-001-LOCAL'
const REQUIRED_LINUX_DIMENSIONS = ['baseline', 'extension-isolation', 'workflow-recovery', 'endurance', 'data-security', 'web-performance'] as const
const REQUIRED_UNIVERSAL_DIMENSIONS = [
  'extension-isolation-windows',
  'extension-isolation-macos-arm64',
  'extension-isolation-macos-x64',
  'provider-all-targets',
  'release-signing-all-targets',
] as const

function now(): string {
  return new Date().toISOString()
}

function hashFile(path: string): string | null {
  if (!existsSync(path)) return null
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function referencePath(reference: string): { readonly path: string; readonly fragment: string | undefined } | null {
  if (reference.length === 0 || isAbsolute(reference) || reference.includes('\\')) return null
  const separator = reference.indexOf('#')
  const path = separator < 0 ? reference : reference.slice(0, separator)
  const fragment = separator < 0 ? undefined : reference.slice(separator + 1)
  if (path.length === 0 || path.split('/').some(part => part === '..' || part.length === 0 || part === '.')) return null
  if (fragment !== undefined && fragment.length === 0) return null
  return { path, fragment }
}

function evidenceReferenceHash(repoRoot: string, reference: string): string | null {
  const parsed = referencePath(reference)
  if (parsed === null) return null
  const path = resolve(repoRoot, parsed.path)
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink()) return null
    return hashFile(path)
  } catch {
    return null
  }
}

function bindEvidenceHashes(repoRoot: string, references: readonly string[]): readonly (string | null)[] {
  return references.map(reference => evidenceReferenceHash(repoRoot, reference))
}

function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be an object`)
  return value as Record<string, unknown>
}

function exactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[], context: string): void {
  const allowed = new Set([...required, ...optional])
  const missing = required.filter(key => !(key in value))
  const unexpected = Object.keys(value).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) throw new Error(`${context} has invalid fields`)
}

function nonEmptyString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${context} must be a non-empty string`)
  return value
}

function finiteNumber(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${context} must be finite`)
  return value
}

function nonnegativeNumber(value: unknown, context: string): number {
  const number = finiteNumber(value, context)
  if (number < 0) throw new Error(`${context} must be non-negative`)
  return number
}

function sha256(value: unknown, context: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) throw new Error(`${context} must be a SHA-256 digest`)
  return value
}

function commit(value: unknown, context: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/u.test(value)) throw new Error(`${context} must be a commit id`)
  return value
}

function timestamp(value: unknown, context: string): string {
  const result = nonEmptyString(value, context)
  if (!Number.isFinite(Date.parse(result))) throw new Error(`${context} must be an ISO timestamp`)
  return result
}

function stringArray(value: unknown, context: string): string[] {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) throw new Error(`${context} must be a string array`)
  return value as string[]
}

function boolean(value: unknown, context: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${context} must be boolean`)
  return value
}

function integer(value: unknown, context: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${context} must be a non-negative integer`)
  return value as number
}

function validateCommonEvidence(value: Record<string, unknown>, program: string, schemaVersion: number, context: string): void {
  if (value.schemaVersion !== schemaVersion || value.program !== program) throw new Error(`${context} schema or program is invalid`)
  commit(value.commit, `${context}.commit`)
  sha256(value.worktreeFingerprint, `${context}.worktreeFingerprint`)
  if (value.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error(`${context}.fingerprintAlgorithm is invalid`)
}

function validateBaselineEvidence(value: unknown): void {
  const record = objectRecord(value, 'baseline evidence')
  exactKeys(record, [
    'schemaVersion', 'program', 'createdAt', 'updatedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm',
    'configurationFingerprint', 'configurationPaths', 'host', 'command', 'commands', 'phase4ArtifactState', 'limitations',
  ], [], 'baseline evidence')
  validateCommonEvidence(record,  'phase5-linux-production-completion', 1, 'baseline evidence')
  timestamp(record.createdAt, 'baseline evidence.createdAt')
  timestamp(record.updatedAt, 'baseline evidence.updatedAt')
  sha256(record.configurationFingerprint, 'baseline evidence.configurationFingerprint')
  stringArray(record.configurationPaths, 'baseline evidence.configurationPaths')
  nonEmptyString(record.command, 'baseline evidence.command')
  stringArray(record.limitations, 'baseline evidence.limitations')
  const host = objectRecord(record.host, 'baseline evidence.host')
  exactKeys(host, [
    'os', 'arch', 'kernel', 'node', 'pnpm', 'cpuCount', 'logicalCpuCount', 'memoryBytes', 'filesystem', 'bwrap',
    'muslGcc', 'landlockLsm', 'userNamespaces', 'effectiveCapabilities', 'noNewPrivileges',
  ], [], 'baseline evidence.host')
  for (const key of ['os', 'arch', 'kernel', 'node', 'pnpm', 'filesystem', 'bwrap', 'muslGcc', 'landlockLsm', 'userNamespaces', 'effectiveCapabilities', 'noNewPrivileges']) {
    nonEmptyString(host[key], `baseline evidence.host.${key}`)
  }
  for (const key of ['cpuCount', 'logicalCpuCount', 'memoryBytes']) integer(host[key], `baseline evidence.host.${key}`)
  if (!Array.isArray(record.commands) || record.commands.length === 0) throw new Error('baseline evidence.commands must be non-empty')
  const commands = record.commands as unknown[]
  for (const id of ['node-version', 'pnpm-version', 'git-status']) {
    const command = commands.map(item => objectRecord(item, 'baseline evidence command')).find(item => item.id === id)
    if (command?.status !== 'passed') throw new Error(`baseline evidence command ${id} did not pass`)
  }
  for (const [index, item] of commands.entries()) {
    const command = objectRecord(item, `baseline evidence.commands[${String(index)}]`)
    exactKeys(command, [
      'id', 'command', 'status', 'startedAt', 'finishedAt', 'durationMs', 'exitCode', 'signal', 'timedOut', 'peakRssBytes',
      'childRssAvailable', 'outputBytes', 'outputSha256', 'warnings', 'tests', 'skips',
    ], ['reason'], `baseline evidence.commands[${String(index)}]`)
    nonEmptyString(command.id, `baseline evidence.commands[${String(index)}].id`)
    nonEmptyString(command.command, `baseline evidence.commands[${String(index)}].command`)
    if (!['passed', 'failed', 'unavailable', 'not-run'].includes(command.status as string)) throw new Error(`baseline evidence.commands[${String(index)}].status is invalid`)
    timestamp(command.startedAt, `baseline evidence.commands[${String(index)}].startedAt`)
    timestamp(command.finishedAt, `baseline evidence.commands[${String(index)}].finishedAt`)
    nonnegativeNumber(command.durationMs, `baseline evidence.commands[${String(index)}].durationMs`)
    if (command.exitCode !== null && !Number.isSafeInteger(command.exitCode)) throw new Error(`baseline evidence.commands[${String(index)}].exitCode is invalid`)
    if (command.signal !== null && typeof command.signal !== 'string') throw new Error(`baseline evidence.commands[${String(index)}].signal is invalid`)
    boolean(command.timedOut, `baseline evidence.commands[${String(index)}].timedOut`)
    nonnegativeNumber(command.peakRssBytes, `baseline evidence.commands[${String(index)}].peakRssBytes`)
    if (command.childRssAvailable !== false) throw new Error(`baseline evidence.commands[${String(index)}].childRssAvailable is invalid`)
    integer(command.outputBytes, `baseline evidence.commands[${String(index)}].outputBytes`)
    sha256(command.outputSha256, `baseline evidence.commands[${String(index)}].outputSha256`)
    stringArray(command.warnings, `baseline evidence.commands[${String(index)}].warnings`)
    stringArray(command.skips, `baseline evidence.commands[${String(index)}].skips`)
    const tests = objectRecord(command.tests, `baseline evidence.commands[${String(index)}].tests`)
    exactKeys(tests, ['passed', 'failed', 'skipped'], [], `baseline evidence.commands[${String(index)}].tests`)
    integer(tests.passed, `baseline evidence.commands[${String(index)}].tests.passed`)
    integer(tests.failed, `baseline evidence.commands[${String(index)}].tests.failed`)
    integer(tests.skipped, `baseline evidence.commands[${String(index)}].tests.skipped`)
    if ('reason' in command && typeof command.reason !== 'string') throw new Error(`baseline evidence.commands[${String(index)}].reason is invalid`)
  }
  const phase4 = objectRecord(record.phase4ArtifactState, 'baseline evidence.phase4ArtifactState')
  exactKeys(phase4, ['status', 'reason'], [], 'baseline evidence.phase4ArtifactState')
  if (phase4.status !== 'stale' && phase4.status !== 'not-checked') throw new Error('baseline evidence.phase4ArtifactState.status is invalid')
  nonEmptyString(phase4.reason, 'baseline evidence.phase4ArtifactState.reason')
}

function validateIsolationEvidence(value: unknown): void {
  const record = objectRecord(value, 'isolation evidence')
  exactKeys(record, ['schemaVersion', 'program', 'status', 'capturedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'assembledPathHostileFixtures', 'capabilities', 'cases', 'limitations', 'failures'], [], 'isolation evidence')
  validateCommonEvidence(record, 'phase5-linux-extension-isolation', 1, 'isolation evidence')
  timestamp(record.capturedAt, 'isolation evidence.capturedAt')
  if (!['PROVEN', 'PARTIAL', 'FAILED', 'UNAVAILABLE'].includes(record.status as string)) throw new Error('isolation evidence.status is invalid')
  boolean(record.assembledPathHostileFixtures, 'isolation evidence.assembledPathHostileFixtures')
  const capabilities = objectRecord(record.capabilities, 'isolation evidence.capabilities')
  exactKeys(capabilities, ['bwrap', 'filesystemRoots', 'networkDenied', 'processNamespace', 'processTreeCleanup', 'jsonlIpc', 'cpuLimit', 'memoryLimit'], [], 'isolation evidence.capabilities')
  for (const key of ['bwrap', 'filesystemRoots', 'networkDenied', 'processNamespace', 'processTreeCleanup', 'jsonlIpc', 'cpuLimit', 'memoryLimit']) boolean(capabilities[key], `isolation evidence.capabilities.${key}`)
  if (!Array.isArray(record.cases) || record.cases.length === 0) throw new Error('isolation evidence.cases must be non-empty')
  for (const [index, item] of record.cases.entries()) {
    const testCase = objectRecord(item, `isolation evidence.cases[${String(index)}]`)
    exactKeys(testCase, ['id', 'status', 'detail'], [], `isolation evidence.cases[${String(index)}]`)
    nonEmptyString(testCase.id, `isolation evidence.cases[${String(index)}].id`)
    if (!['PROVEN', 'FAILED', 'UNAVAILABLE'].includes(testCase.status as string)) throw new Error(`isolation evidence.cases[${String(index)}].status is invalid`)
    nonEmptyString(testCase.detail, `isolation evidence.cases[${String(index)}].detail`)
  }
  stringArray(record.limitations, 'isolation evidence.limitations')
  const failures = stringArray(record.failures, 'isolation evidence.failures')
  const cases = record.cases as unknown[]
  if (record.status === 'PROVEN' && (record.assembledPathHostileFixtures !== true || failures.length !== 0 || cases.some(item => objectRecord(item, 'isolation case').status !== 'PROVEN') || capabilities.cpuLimit !== true || capabilities.memoryLimit !== true)) {
    throw new Error('isolation evidence PROVEN status lacks complete enforced capabilities')
  }
}

function validateRecoveryEvidence(value: unknown): void {
  const record = objectRecord(value, 'recovery evidence')
  exactKeys(record, ['schemaVersion', 'program', 'status', 'writerExitCode', 'recoveryExitCode', 'persistedControlState', 'recoveryState', 'recoveryGeneration', 'capturedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'limitations'], [], 'recovery evidence')
  validateCommonEvidence(record, 'phase5-cold-workflow-recovery', 1, 'recovery evidence')
  if (record.status !== 'reattached' && record.status !== 'refused') throw new Error('recovery evidence.status is invalid')
  for (const key of ['writerExitCode', 'recoveryExitCode']) if (record[key] !== null && !Number.isSafeInteger(record[key])) throw new Error(`recovery evidence.${key} is invalid`)
  nonEmptyString(record.persistedControlState, 'recovery evidence.persistedControlState')
  nonEmptyString(record.recoveryState, 'recovery evidence.recoveryState')
  if (record.recoveryGeneration !== null && !Number.isSafeInteger(record.recoveryGeneration)) throw new Error('recovery evidence.recoveryGeneration is invalid')
  timestamp(record.capturedAt, 'recovery evidence.capturedAt')
  stringArray(record.limitations, 'recovery evidence.limitations')
}

function validateDataSecurityEvidence(value: unknown): void {
  const record = objectRecord(value, 'data-security evidence')
  exactKeys(record, ['schemaVersion', 'program', 'status', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'startedAt', 'finishedAt', 'durationMs', 'operations', 'limitations'], [], 'data-security evidence')
  validateCommonEvidence(record, 'phase5-data-security', 1, 'data-security evidence')
  if (record.status !== 'PARTIAL') throw new Error('data-security evidence.status is invalid')
  timestamp(record.startedAt, 'data-security evidence.startedAt')
  timestamp(record.finishedAt, 'data-security evidence.finishedAt')
  nonnegativeNumber(record.durationMs, 'data-security evidence.durationMs')
  const operations = objectRecord(record.operations, 'data-security evidence.operations')
  exactKeys(operations, ['archiveWritten', 'archiveValidated', 'dryRunValidated', 'restored'], [], 'data-security evidence.operations')
  for (const key of ['archiveWritten', 'archiveValidated', 'dryRunValidated', 'restored']) boolean(operations[key], `data-security evidence.operations.${key}`)
  stringArray(record.limitations, 'data-security evidence.limitations')
}

function validateWebEvidence(value: unknown): void {
  const record = objectRecord(value, 'web-performance evidence')
  exactKeys(record, ['schemaVersion', 'target', 'status', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm', 'startedAt', 'finishedAt', 'durationMs', 'parameters', 'startupMs', 'samples', 'latencyMs', 'rssBytes', 'heapUsedBytes', 'slopes', 'resourceUsage', 'eventLoopP95Ms', 'host', 'limitations'], [], 'web-performance evidence')
  if (record.schemaVersion !== 1 || record.target !== 'linux-x64-tsdown-watch') throw new Error('web-performance evidence schema or target is invalid')
  commit(record.commit, 'web-performance evidence.commit')
  sha256(record.worktreeFingerprint, 'web-performance evidence.worktreeFingerprint')
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error('web-performance evidence.fingerprintAlgorithm is invalid')
  if (record.status !== 'PROVEN' && record.status !== 'PARTIAL' && record.status !== 'FAILED' && record.status !== 'NOT_RUN') throw new Error('web-performance evidence.status is invalid')
  timestamp(record.startedAt, 'web-performance evidence.startedAt')
  timestamp(record.finishedAt, 'web-performance evidence.finishedAt')
  nonnegativeNumber(record.durationMs, 'web-performance evidence.durationMs')
  nonnegativeNumber(record.startupMs, 'web-performance evidence.startupMs')
  const parameters = objectRecord(record.parameters, 'web-performance evidence.parameters')
  exactKeys(parameters, ['iterations', 'pollIntervalMs', 'timeoutMs'], [], 'web-performance evidence.parameters')
  integer(parameters.iterations, 'web-performance evidence.parameters.iterations')
  if ((parameters.iterations as number) < 1) throw new Error('web-performance evidence.parameters.iterations must be positive')
  integer(parameters.pollIntervalMs, 'web-performance evidence.parameters.pollIntervalMs')
  integer(parameters.timeoutMs, 'web-performance evidence.parameters.timeoutMs')
  if (!Array.isArray(record.samples) || record.samples.length !== parameters.iterations) throw new Error('web-performance evidence.samples do not match iterations')
  for (const [index, item] of record.samples.entries()) {
    const sample = objectRecord(item, `web-performance evidence.samples[${String(index)}]`)
    exactKeys(sample, ['iteration', 'startedAt', 'finishedAt', 'durationMs', 'rssBytes', 'heapUsedBytes', 'externalBytes', 'activeResources'], [], `web-performance evidence.samples[${String(index)}]`)
    integer(sample.iteration, `web-performance evidence.samples[${String(index)}].iteration`)
    timestamp(sample.startedAt, `web-performance evidence.samples[${String(index)}].startedAt`)
    timestamp(sample.finishedAt, `web-performance evidence.samples[${String(index)}].finishedAt`)
    for (const key of ['durationMs', 'rssBytes', 'heapUsedBytes', 'externalBytes']) nonnegativeNumber(sample[key], `web-performance evidence.samples[${String(index)}].${key}`)
    stringArray(sample.activeResources, `web-performance evidence.samples[${String(index)}].activeResources`)
  }
  for (const key of ['latencyMs', 'rssBytes', 'heapUsedBytes']) {
    const percentiles = objectRecord(record[key], `web-performance evidence.${key}`)
    exactKeys(percentiles, ['p50', 'p95', 'p99', 'max'], [], `web-performance evidence.${key}`)
    for (const percentile of ['p50', 'p95', 'p99', 'max']) nonnegativeNumber(percentiles[percentile], `web-performance evidence.${key}.${percentile}`)
  }
  const slopes = objectRecord(record.slopes, 'web-performance evidence.slopes')
  exactKeys(slopes, ['latencyMsPerIteration', 'rssBytesPerIteration', 'heapBytesPerIteration'], [], 'web-performance evidence.slopes')
  for (const key of ['latencyMsPerIteration', 'rssBytesPerIteration', 'heapBytesPerIteration']) finiteNumber(slopes[key], `web-performance evidence.slopes.${key}`)
  const usage = objectRecord(record.resourceUsage, 'web-performance evidence.resourceUsage')
  exactKeys(usage, ['fsReadBefore', 'fsReadAfter', 'fsWriteBefore', 'fsWriteAfter', 'userCpuMicros', 'systemCpuMicros'], [], 'web-performance evidence.resourceUsage')
  for (const key of ['fsReadBefore', 'fsReadAfter', 'fsWriteBefore', 'fsWriteAfter', 'userCpuMicros', 'systemCpuMicros']) nonnegativeNumber(usage[key], `web-performance evidence.resourceUsage.${key}`)
  nonnegativeNumber(record.eventLoopP95Ms, 'web-performance evidence.eventLoopP95Ms')
  const host = objectRecord(record.host, 'web-performance evidence.host')
  exactKeys(host, ['os', 'arch', 'node', 'cpuCount', 'memoryBytes'], [], 'web-performance evidence.host')
  for (const key of ['os', 'arch', 'node']) nonEmptyString(host[key], `web-performance evidence.host.${key}`)
  integer(host.cpuCount, 'web-performance evidence.host.cpuCount')
  integer(host.memoryBytes, 'web-performance evidence.host.memoryBytes')
  stringArray(record.limitations, 'web-performance evidence.limitations')
  validatePhase5WebPerformanceReport(record as unknown as Phase5WebPerformanceReport)
}

function validateEvidenceReferences(repoRoot: string, dimension: Phase5ReadinessDimension): void {
  if (dimension.evidenceRefs.length === 0 || dimension.evidenceRefs.length !== dimension.evidenceHashes.length) throw new Error(`readiness dimension ${dimension.id} evidence references are not hash-bound`)
  for (const [index, reference] of dimension.evidenceRefs.entries()) {
    const parsed = referencePath(reference)
    if (parsed === null) throw new Error(`readiness dimension ${dimension.id} has an invalid evidence reference`)
    const absolute = resolve(repoRoot, parsed.path)
    const observed = evidenceReferenceHash(repoRoot, reference)
    const expected = dimension.evidenceHashes[index]
    if (expected !== observed) throw new Error(`readiness dimension ${dimension.id} evidence hash does not match ${reference}`)
    if (dimension.status === 'PROVEN' && observed === null) throw new Error(`readiness dimension ${dimension.id} PROVEN evidence is missing: ${reference}`)
    if (parsed.fragment !== undefined) {
      let content: string
      try { content = readFileSync(absolute, 'utf8') } catch { throw new Error(`readiness evidence reference cannot be read: ${reference}`) }
      if (!content.includes(parsed.fragment)) throw new Error(`readiness evidence reference fragment is missing: ${reference}`)
    }
  }
}

function validateEvidenceArtifact(repoRoot: string, relativePath: string, value: unknown): void {
  if (relativePath === PHASE5_BASELINE_PATH) validateBaselineEvidence(value)
  else if (relativePath.endsWith('/isolation.json')) validateIsolationEvidence(value)
  else if (relativePath.endsWith('/recovery/restart.json')) validateRecoveryEvidence(value)
  else if (relativePath.endsWith('/endurance.json')) validatePhase5EnduranceReport(value, { repoRoot })
  else if (relativePath.endsWith('/data-security.json')) validateDataSecurityEvidence(value)
  else if (relativePath.endsWith('/web-performance.json')) validateWebEvidence(value)
  else throw new Error(`readiness has no validator for ${relativePath}`)
}

function host(): Phase5ReadinessHost {
  const pnpm = awaitableVersion('pnpm')
  return {
    os: process.platform,
    arch: process.arch,
    node: process.version,
    pnpm,
    cpuCount: availableParallelism(),
    memoryBytes: totalmem(),
  }
}

function awaitableVersion(command: string): string {
  try {
    return execFileSync(command, ['--version'], { encoding: 'utf8', timeout: 10_000 }).trim().split(/\r?\n/, 1)[0] ?? 'unavailable'
  } catch {
    return 'unavailable'
  }
}

function defaultDimension(
  id: string,
  scope: Phase5ReadinessScope,
  target: Phase5Target,
  status: Phase5ReadinessStatus,
  reason: string,
  evidenceRefs: readonly string[] = [],
  repoRoot = process.cwd(),
): Phase5ReadinessDimension {
  return {
    id,
    scope,
    target,
    required: true,
    status,
    evidenceRefs,
    evidenceHashes: bindEvidenceHashes(repoRoot, evidenceRefs),
    owner: 'Phase 5 engineering',
    ...(status === 'PROVEN' ? {} : { reason }),
    recheckCommand: 'pnpm run phase5:readiness -- --write',
    ...(status === 'DEFERRED' ? { trigger: 'Explicit authority and a native target become available.' } : {}),
  }
}

function evidenceStatus(
  repoRoot: string,
  relativePath: string,
  fallbackReason: string,
): { readonly status: Phase5ReadinessStatus; readonly reason: string } {
  const path = resolve(repoRoot, relativePath)
  if (!existsSync(path)) return { status: 'NOT_RUN', reason: fallbackReason }
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    const identity = currentWorktreeIdentity(repoRoot)
    if (value.commit !== identity.commit || value.worktreeFingerprint !== identity.worktreeFingerprint) return { status: 'STALE', reason: `${relativePath} is stale against the current checkout.` }
    validateEvidenceArtifact(repoRoot, relativePath, value)
    if (relativePath.endsWith('/recovery/restart.json')) {
      if (value.status === 'reattached' && value.recoveryState === 'completed' && value.recoveryExitCode === 0) {
        return { status: 'PROVEN', reason: fallbackReason }
      }
      return { status: 'FAILED', reason: `${relativePath} did not reattach and complete a recovered step.` }
    }
    if (relativePath.endsWith('/endurance.json') && value.status === 'PROVEN') {
      if (value.runKind !== 'qualification' || !['1h', '4h', '8h', '24h'].includes(value.target as string)) {
        return { status: 'PARTIAL', reason: 'Only the short endurance mechanism test is current; a real wall-clock qualification is required.' }
      }
    }
    if (relativePath.endsWith('/data-security.json')) {
      const operations = objectRecord(value.operations, 'data-security evidence.operations')
      if (!['archiveWritten', 'archiveValidated', 'dryRunValidated', 'restored'].every(key => operations[key] === true)) {
        return { status: 'FAILED', reason: 'The local data-security exercise did not complete every archive operation.' }
      }
    }
    if (!PHASE5_READINESS_STATUSES.includes(value.status as Phase5ReadinessStatus)) return { status: 'NOT_RUN', reason: `${relativePath} does not expose a supported readiness status.` }
    const status = value.status as Phase5ReadinessStatus
    const limitations = Array.isArray(value.limitations) ? value.limitations.filter(item => typeof item === 'string').join(' ') : ''
    return { status, reason: limitations || fallbackReason }
  } catch {
    return { status: 'STALE', reason: `${relativePath} could not be parsed as current evidence.` }
  }
}

/** Create the conservative default dimension set for a fresh checkout. */
export function defaultPhase5Dimensions(baselineCurrent: boolean, repoRoot?: string): Phase5ReadinessDimension[] {
  const linuxReason = baselineCurrent ? 'The Phase 5 workstream evidence has not completed.' : 'The Phase 5 baseline is stale against the current checkout.'
  const root = repoRoot ?? process.cwd()
  const isolation = evidenceStatus(root, 'artifacts/engineering/phase5/isolation.json', linuxReason)
  const recovery = evidenceStatus(root, 'artifacts/engineering/phase5/recovery/restart.json', linuxReason)
  const endurance = evidenceStatus(root, 'artifacts/engineering/phase5/endurance.json', linuxReason)
  const dataSecurity = evidenceStatus(root, 'artifacts/engineering/phase5/data-security.json', linuxReason)
  const webPerformance = evidenceStatus(root, 'artifacts/engineering/phase5/web-performance.json', linuxReason)
  const dimensions: Phase5ReadinessDimension[] = [
    defaultDimension('baseline', 'LINUX_READINESS', 'linux-x64', baselineCurrent ? 'PROVEN' : 'STALE', baselineCurrent ? 'The baseline matches the current checkout.' : linuxReason, [PHASE5_BASELINE_PATH], root),
    defaultDimension('extension-isolation', 'LINUX_READINESS', 'linux-x64', isolation.status, isolation.reason, ['artifacts/engineering/phase5/isolation.json'], root),
    defaultDimension('workflow-recovery', 'LINUX_READINESS', 'linux-x64', recovery.status, recovery.reason, ['artifacts/engineering/phase5/recovery/restart.json'], root),
    defaultDimension('endurance', 'LINUX_READINESS', 'linux-x64', endurance.status, endurance.reason, ['artifacts/engineering/phase5/endurance.json'], root),
    defaultDimension('data-security', 'LINUX_READINESS', 'linux-x64', dataSecurity.status, dataSecurity.reason, ['artifacts/engineering/phase5/data-security.json'], root),
    defaultDimension('web-performance', 'LINUX_READINESS', 'linux-x64', webPerformance.status, webPerformance.reason, ['artifacts/engineering/phase5/web-performance.json'], root),
    defaultDimension('extension-isolation-windows', 'UNIVERSAL_READINESS', 'windows-x64', 'DEFERRED', 'Native Windows execution is outside the current authority and host capability.', [PHASE5_AUTHORITY_REF], root),
    defaultDimension('extension-isolation-macos-arm64', 'UNIVERSAL_READINESS', 'macos-arm64', 'DEFERRED', 'Native macOS arm64 execution is outside the current authority and host capability.', [PHASE5_AUTHORITY_REF], root),
    defaultDimension('extension-isolation-macos-x64', 'UNIVERSAL_READINESS', 'macos-x64', 'DEFERRED', 'Native macOS x64 execution is outside the current authority and host capability.', [PHASE5_AUTHORITY_REF], root),
    defaultDimension('provider-all-targets', 'UNIVERSAL_READINESS', 'all', 'DEFERRED', 'Credentialed provider traffic and provider authority are unavailable.', [PHASE5_AUTHORITY_REF], root),
    defaultDimension('release-signing-all-targets', 'UNIVERSAL_READINESS', 'all', 'DEFERRED', 'Signing and attestation identity are outside the current authority.', [PHASE5_AUTHORITY_REF], root),
  ]
  return dimensions
}

function blocked(dimensions: readonly Phase5ReadinessDimension[]): string[] {
  return dimensions.filter(dimension => dimension.required && dimension.status !== 'PROVEN').map(dimension => dimension.id).sort()
}

/** Compute one conservative scope summary without reading or writing an artifact. */
export function summarizePhase5Readiness(
  scope: Phase5ReadinessScope,
  dimensions: readonly Phase5ReadinessDimension[],
  promotion: Phase5PromotionEvidence,
): Phase5ScopeSummary {
  const relevant = scope === 'LINUX_READINESS'
    ? dimensions.filter(dimension => dimension.scope === 'LINUX_READINESS')
    : dimensions
  const blockedDimensions = blocked(relevant)
  const provenDimensions = relevant.filter(dimension => dimension.required && dimension.status === 'PROVEN').map(dimension => dimension.id).sort()
  const level: Phase5ReadinessLevel = blockedDimensions.length > 0
    ? 'MVP'
    : promotion.productionReady
      ? 'Production Ready'
      : promotion.productionCandidate
        ? 'Production Candidate'
        : promotion.releaseCandidate
          ? 'Release Candidate'
          : 'MVP'
  return {
    scope,
    level,
    blockedDimensions,
    provenDimensions,
    hasDeferred: relevant.some(dimension => dimension.status === 'DEFERRED'),
  }
}

function validateDimension(value: unknown, context: string): Phase5ReadinessDimension {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be an object`)
  const record = value as Record<string, unknown>
  const required = ['id', 'scope', 'target', 'required', 'status', 'evidenceRefs', 'evidenceHashes', 'owner']
  const allowed = new Set([...required, 'reason', 'recheckCommand', 'trigger'])
  const missing = required.filter(key => !(key in record))
  const unexpected = Object.keys(record).filter(key => !allowed.has(key))
  if (missing.length > 0 || unexpected.length > 0) throw new Error(`${context} has invalid fields`)
  if (typeof record.id !== 'string' || record.id.length === 0) throw new Error(`${context}.id must be non-empty`)
  if (!PHASE5_READINESS_SCOPES.includes(record.scope as Phase5ReadinessScope)) throw new Error(`${context}.scope is invalid`)
  if (!PHASE5_TARGETS.includes(record.target as Phase5Target)) throw new Error(`${context}.target is invalid`)
  if (typeof record.required !== 'boolean') throw new Error(`${context}.required must be boolean`)
  if (!PHASE5_READINESS_STATUSES.includes(record.status as Phase5ReadinessStatus)) throw new Error(`${context}.status is invalid`)
  if (!Array.isArray(record.evidenceRefs) || record.evidenceRefs.some(value => typeof value !== 'string' || value.length === 0)) throw new Error(`${context}.evidenceRefs must be string[]`)
  if (!Array.isArray(record.evidenceHashes) || record.evidenceHashes.length !== record.evidenceRefs.length || record.evidenceHashes.some(value => value !== null && (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)))) throw new Error(`${context}.evidenceHashes must match evidenceRefs`)
  if (typeof record.owner !== 'string' || record.owner.length === 0) throw new Error(`${context}.owner must be non-empty`)
  if (record.status !== 'PROVEN' && (typeof record.reason !== 'string' || record.reason.length === 0)) throw new Error(`${context}.reason is required for ${String(record.status)}`)
  if (record.status === 'DEFERRED' && (typeof record.trigger !== 'string' || record.trigger.length === 0)) throw new Error(`${context}.trigger is required for DEFERRED`)
  if (record.scope === 'LINUX_READINESS' && record.target !== 'linux-x64') throw new Error(`${context} Linux scope must target linux-x64`)
  return {
    id: record.id,
    scope: record.scope as Phase5ReadinessScope,
    target: record.target as Phase5Target,
    required: record.required,
    status: record.status as Phase5ReadinessStatus,
    evidenceRefs: record.evidenceRefs as string[],
    evidenceHashes: record.evidenceHashes as (string | null)[],
    owner: record.owner,
    ...(record.reason === undefined ? {} : { reason: record.reason as string }),
    ...(record.recheckCommand === undefined ? {} : { recheckCommand: record.recheckCommand as string }),
    ...(record.trigger === undefined ? {} : { trigger: record.trigger as string }),
  }
}

function validatePromotion(value: unknown, context: string): Phase5PromotionEvidence {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be an object`)
  const record = value as Record<string, unknown>
  if (Object.keys(record).some(key => !['releaseCandidate', 'productionCandidate', 'productionReady'].includes(key))) throw new Error(`${context} has invalid fields`)
  if (typeof record.releaseCandidate !== 'boolean' || typeof record.productionCandidate !== 'boolean' || typeof record.productionReady !== 'boolean') throw new Error(`${context} values must be boolean`)
  if (record.productionReady && ! record.productionCandidate) throw new Error(`${context}.productionCandidate is required for productionReady`)
  if (record.productionCandidate && ! record.releaseCandidate) throw new Error(`${context}.releaseCandidate is required for productionCandidate`)
  return {
    releaseCandidate: record.releaseCandidate,
    productionCandidate: record.productionCandidate,
    productionReady: record.productionReady,
  }
}

function validateSummary(value: unknown, expectedScope: Phase5ReadinessScope, expected: Phase5ScopeSummary): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${expectedScope} summary must be an object`)
  const record = value as Record<string, unknown>
  exactKeys(record, ['scope', 'level', 'blockedDimensions', 'provenDimensions', 'hasDeferred'], [], `${expectedScope} summary`)
  if (record.scope !== expectedScope || record.level !== expected.level || !Array.isArray(record.blockedDimensions) || !Array.isArray(record.provenDimensions) || record.blockedDimensions.some(item => typeof item !== 'string') || record.provenDimensions.some(item => typeof item !== 'string') || JSON.stringify(record.blockedDimensions) !== JSON.stringify(expected.blockedDimensions) || JSON.stringify(record.provenDimensions) !== JSON.stringify(expected.provenDimensions) || record.hasDeferred !== expected.hasDeferred) throw new Error(`${expectedScope} summary does not match its dimensions`)
}

function validateReadinessRecordHeader(record: Record<string, unknown>): void {
  exactKeys(record, [
    'schemaVersion', 'program', 'createdAt', 'updatedAt', 'commit', 'worktreeFingerprint', 'fingerprintAlgorithm',
    'baselineSha256', 'host', 'dimensions', 'promotionEvidence', 'linux', 'universal', 'limitations',
  ], [], 'Phase 5 readiness')
  if (record.schemaVersion !== PHASE5_READINESS_SCHEMA_VERSION || record.program !== PHASE5_READINESS_PROGRAM) throw new Error('Phase 5 readiness schema or program is invalid')
  timestamp(record.createdAt, 'Phase 5 readiness.createdAt')
  timestamp(record.updatedAt, 'Phase 5 readiness.updatedAt')
  commit(record.commit, 'Phase 5 readiness.commit')
  sha256(record.worktreeFingerprint, 'Phase 5 readiness.worktreeFingerprint')
  if (record.fingerprintAlgorithm !== FINGERPRINT_ALGORITHM) throw new Error('Phase 5 readiness.fingerprintAlgorithm is invalid')
  if (record.baselineSha256 !== null) sha256(record.baselineSha256, 'Phase 5 readiness.baselineSha256')
  const host = objectRecord(record.host, 'Phase 5 readiness.host')
  exactKeys(host, ['os', 'arch', 'node', 'pnpm', 'cpuCount', 'memoryBytes'], [], 'Phase 5 readiness.host')
  for (const key of ['os', 'arch', 'node', 'pnpm']) nonEmptyString(host[key], `Phase 5 readiness.host.${key}`)
  integer(host.cpuCount, 'Phase 5 readiness.host.cpuCount')
  integer(host.memoryBytes, 'Phase 5 readiness.host.memoryBytes')
  if (!Array.isArray(record.dimensions) || record.dimensions.length === 0) throw new Error('Phase 5 readiness must contain dimensions')
  stringArray(record.limitations, 'Phase 5 readiness.limitations')
}

function assertCanonicalDimensions(
  repoRoot: string,
  dimensions: readonly Phase5ReadinessDimension[],
): void {
  const ids = new Set<string>()
  for (const dimension of dimensions) {
    if (ids.has(dimension.id)) throw new Error(`duplicate readiness dimension ${dimension.id}`)
    ids.add(dimension.id)
    validateEvidenceReferences(repoRoot, dimension)
  }
  for (const id of [...REQUIRED_LINUX_DIMENSIONS, ...REQUIRED_UNIVERSAL_DIMENSIONS]) {
    if (!ids.has(id)) throw new Error(`missing required readiness dimension ${id}`)
  }
  const expected = defaultPhase5Dimensions(isCurrentBaseline(repoRoot), repoRoot)
  if (JSON.stringify(dimensions) !== JSON.stringify(expected)) throw new Error('Phase 5 readiness dimensions do not match current evidence')
}

/** Validate a readiness record against the current checkout and recompute both scopes. */
export function checkPhase5Readiness(repoRoot: string, record: Phase5ReadinessRecord): Phase5ReadinessCheckReport {
  const candidate = objectRecord(record, 'Phase 5 readiness')
  validateReadinessRecordHeader(candidate)
  const identity = currentWorktreeIdentity(repoRoot)
  if (record.commit !== identity.commit || record.worktreeFingerprint !== identity.worktreeFingerprint) throw new Error('Phase 5 readiness is stale against the current checkout')
  const dimensions = record.dimensions.map((value, index) => validateDimension(value, `dimensions[${String(index)}]`))
  assertCanonicalDimensions(repoRoot, dimensions)
  const promotionRecord = objectRecord(record.promotionEvidence, 'Phase 5 readiness.promotionEvidence')
  exactKeys(promotionRecord, ['LINUX_READINESS', 'UNIVERSAL_READINESS'], [], 'Phase 5 readiness.promotionEvidence')
  const promotionEvidence = {
    LINUX_READINESS: validatePromotion(promotionRecord.LINUX_READINESS, 'LINUX_READINESS promotion evidence'),
    UNIVERSAL_READINESS: validatePromotion(promotionRecord.UNIVERSAL_READINESS, 'UNIVERSAL_READINESS promotion evidence'),
  }
  const hasPromotionEvidence = Object.values(promotionEvidence).some(
    item => item.releaseCandidate || item.productionCandidate || item.productionReady,
  )
  if (hasPromotionEvidence) {
    throw new Error('Phase 5 readiness promotion evidence must be derived from an approved external record')
  }
  const baselinePath = resolve(repoRoot, PHASE5_BASELINE_PATH)
  const baselineHash = hashFile(baselinePath)
  if ((record.baselineSha256 ?? null) !== baselineHash) throw new Error('Phase 5 readiness baseline checksum does not match the current baseline')
  const linux = summarizePhase5Readiness('LINUX_READINESS', dimensions, promotionEvidence.LINUX_READINESS)
  const universal = summarizePhase5Readiness('UNIVERSAL_READINESS', dimensions, promotionEvidence.UNIVERSAL_READINESS)
  validateSummary(record.linux, 'LINUX_READINESS', linux)
  validateSummary(record.universal, 'UNIVERSAL_READINESS', universal)
  return { status: 'valid', commit: identity.commit, worktreeFingerprint: identity.worktreeFingerprint, linux, universal }
}

/** Build, validate, and atomically write a current Phase 5 readiness record. */
export function writePhase5Readiness(
  repoRoot: string,
  outputPath: string = DEFAULT_PHASE5_READINESS_PATH,
): Phase5ReadinessRecord {
  const identity = currentWorktreeIdentity(repoRoot)
  const timestamp = now()
  const dimensions = defaultPhase5Dimensions(isCurrentBaseline(repoRoot), repoRoot)
  const promotionEvidence: Readonly<Record<Phase5ReadinessScope, Phase5PromotionEvidence>> = {
    LINUX_READINESS: { releaseCandidate: false, productionCandidate: false, productionReady: false },
    UNIVERSAL_READINESS: { releaseCandidate: false, productionCandidate: false, productionReady: false },
  }
  const record: Phase5ReadinessRecord = {
    schemaVersion: PHASE5_READINESS_SCHEMA_VERSION,
    program: PHASE5_READINESS_PROGRAM,
    createdAt: timestamp,
    updatedAt: timestamp,
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    baselineSha256: hashFile(resolve(repoRoot, PHASE5_BASELINE_PATH)),
    host: host(),
    dimensions: dimensions.map(dimension => ({ ...dimension, evidenceRefs: [...dimension.evidenceRefs] })),
    promotionEvidence,
    linux: summarizePhase5Readiness('LINUX_READINESS', dimensions, promotionEvidence.LINUX_READINESS),
    universal: summarizePhase5Readiness('UNIVERSAL_READINESS', dimensions, promotionEvidence.UNIVERSAL_READINESS),
    limitations: [
      'DEFERRED dimensions are explicit scope decisions and never count as proof.',
      'Linux readiness does not include universal provider, signing, Windows, or macOS dimensions.',
      'The supplied Phase 5 brief is truncated after section 52 leak criteria begins.',
    ],
  }
  checkPhase5Readiness(repoRoot, record)
  writeJsonAtomically(resolve(repoRoot, outputPath), record)
  return record
}

function isCurrentBaseline(repoRoot: string): boolean {
  const path = resolve(repoRoot, PHASE5_BASELINE_PATH)
  if (!existsSync(path)) return false
  try {
    const record = JSON.parse(readFileSync(path, 'utf8')) as unknown
    validateBaselineEvidence(record)
    const baseline = objectRecord(record, 'baseline evidence')
    const identity = currentWorktreeIdentity(repoRoot)
    return baseline.commit === identity.commit && baseline.worktreeFingerprint === identity.worktreeFingerprint
  } catch {
    return false
  }
}

function main(): void {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const parsed = parseArgs({
    args,
    options: {
      output: { type: 'string', default: DEFAULT_PHASE5_READINESS_PATH },
      check: { type: 'boolean', default: false },
      write: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })
  const root = process.cwd()
  const output = parsed.values.output
  if (parsed.values.check &&  parsed.values.write) throw new Error('--check and --write are mutually exclusive')
  if (parsed.values.check) {
    const record = JSON.parse(readFileSync(resolve(root, output), 'utf8')) as Phase5ReadinessRecord
    process.stdout.write(jsonText(checkPhase5Readiness(root, record)))
    return
  }
  const record = writePhase5Readiness(root, output)
  process.stdout.write(jsonText({ status: 'written', path: output, linux: record.linux, universal: record.universal }))
}

if (import.meta.main) main()
