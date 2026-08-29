/**
 * Generate and verify the release evidence manifest carried beside packed
 * artifacts. The manifest binds one artifact directory to a commit, its exact
 * file bytes, and the checks that the release workflow completed.
 */

import { createHash } from 'node:crypto'
import {
  createReadStream,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync, execSync } from 'node:child_process'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { isEntry } from './process.ts'

/** The file name carried beside every release artifact set. */
export const EVIDENCE_MANIFEST_FILE = 'evidence-manifest.json'

/** The current on-disk evidence manifest version. */
export const EVIDENCE_SCHEMA_VERSION = 1

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const GIT_COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/

/** One regular file covered by a release evidence manifest. */
export interface EvidenceArtifact {
  /** POSIX path relative to the packed artifact directory. */
  readonly path: string
  /** Lowercase SHA-256 digest of the file bytes. */
  readonly sha256: string
  /** Number of bytes hashed. */
  readonly bytes: number
}

/** One release check that the evidence writer executes and records as passed. */
export interface EvidenceCheck {
  /** Stable check identifier. */
  readonly name: string
  /** Exact command represented by the check step. */
  readonly command: string
  /** The only status accepted by a release evidence manifest. */
  readonly status: 'passed'
}

/** The versioned release evidence format written beside packed artifacts. */
export interface EvidenceManifest {
  /** Format version for future readers. */
  readonly schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
  /** Release family that owns the artifact directory. */
  readonly family: string
  /** Full Git commit used to produce the artifacts. */
  readonly commit: string
  /** Every regular file in the artifact directory except this manifest. */
  readonly artifacts: readonly EvidenceArtifact[]
  /** Checks completed before the manifest was generated. */
  readonly checks: readonly EvidenceCheck[]
}

/** Inputs for creating a release evidence manifest. */
export interface CreateEvidenceManifestOptions {
  /** Artifact directory to enumerate. */
  readonly root: string
  /** Full Git commit used to produce the artifacts. */
  readonly commit: string
  /** Release family that owns the artifact directory. */
  readonly family: string
  /** Checks completed before the manifest was generated. */
  readonly checks: readonly EvidenceCheck[]
}

/** Inputs for verifying an evidence manifest against the current checkout. */
export interface VerifyEvidenceManifestOptions {
  /** Artifact directory containing the manifest. */
  readonly root: string
  /** Release family expected by the caller. */
  readonly family: string
  /** Full Git commit checked out by the caller. */
  readonly expectedCommit: string
}

interface FileDigest {
  readonly sha256: string
  readonly bytes: number
}

/** Parse a JSON object for a release evidence record.
 * @param value - Parsed JSON value.
 * @param context - Human-readable record name.
 * @returns The value narrowed to a JSON object.
 */
export function objectRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${context} must be a JSON object`)
  }
  return value as Record<string, unknown>
}

/** Require exactly the declared fields on a release evidence object.
 * @param record - Object to inspect.
 * @param expected - Exact allowed field names.
 * @param context - Human-readable record name.
 * @returns Nothing when the field set is valid.
 */
export function exactKeys(record: Record<string, unknown>, expected: readonly string[], context: string): void {
  const actual = Object.keys(record).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    throw new Error(`${context} has unexpected or missing fields`)
  }
}

/** Validate a non-empty release metadata string.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @returns The validated string.
 */
export function requiredString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${context} must be a non-empty string`)
  return value
}

/** Validate a release-family or package token.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @returns The validated token.
 */
export function releaseToken(value: unknown, context: string): string {
  const token = requiredString(value, context)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token)) throw new Error(`${context} contains unsupported characters`)
  return token
}

/** Validate a full Git commit digest in release evidence.
 * @param value - Value to validate.
 * @param context - Human-readable field name.
 * @returns The validated commit digest.
 */
export function commitSha(value: unknown, context: string): string {
  const commit = requiredString(value, context)
  if (!GIT_COMMIT_PATTERN.test(commit)) throw new Error(`${context} must be a full Git commit SHA`)
  return commit
}

function assertArtifactPath(value: unknown, context: string): string {
  const path = requiredString(value, context)
  if (path.startsWith('/') || path.includes('\\') || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(`${context} must be a normalized relative POSIX path`)
  }
  return path
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function validateChecks(checks: unknown, context: string): EvidenceCheck[] {
  if (!Array.isArray(checks) || checks.length === 0) throw new Error(`${context} must contain at least one check`)
  const names = new Set<string>()
  return checks.map((value, index) => {
    const checkContext = `${context}[${String(index)}]`
    const record = objectRecord(value, checkContext)
    exactKeys(record, ['name', 'command', 'status'], checkContext)
    const name = requiredString(record.name, `${checkContext}.name`)
    const command = requiredString(record.command, `${checkContext}.command`)
    if (record.status !== 'passed') throw new Error(`${checkContext}.status must be "passed"`)
    if (names.has(name)) throw new Error(`${context} contains duplicate check ${JSON.stringify(name)}`)
    names.add(name)
    return { name, command, status: 'passed' }
  })
}

function validateManifest(value: unknown): EvidenceManifest {
  const record = objectRecord(value, 'evidence manifest')
  exactKeys(record, ['schemaVersion', 'family', 'commit', 'artifacts', 'checks'], 'evidence manifest')
  if (record.schemaVersion !== EVIDENCE_SCHEMA_VERSION) {
    throw new Error(`evidence manifest has unsupported schemaVersion ${JSON.stringify(record.schemaVersion)}`)
  }
  const family = releaseToken(record.family, 'evidence manifest.family')
  const commit = commitSha(record.commit, 'evidence manifest.commit')
  if (!Array.isArray(record.artifacts) || record.artifacts.length === 0) {
    throw new Error('evidence manifest.artifacts must contain at least one file')
  }
  const paths = new Set<string>()
  const artifacts = record.artifacts.map((value, index) => {
    const artifactContext = `evidence manifest.artifacts[${String(index)}]`
    const artifact = objectRecord(value, artifactContext)
    exactKeys(artifact, ['path', 'sha256', 'bytes'], artifactContext)
    const path = assertArtifactPath(artifact.path, `${artifactContext}.path`)
    const sha256 = requiredString(artifact.sha256, `${artifactContext}.sha256`)
    if (!SHA256_PATTERN.test(sha256)) throw new Error(`${artifactContext}.sha256 must be a lowercase SHA-256 digest`)
    if (!Number.isSafeInteger(artifact.bytes) || (artifact.bytes as number) < 0) {
      throw new Error(`${artifactContext}.bytes must be a non-negative safe integer`)
    }
    if (paths.has(path)) throw new Error(`evidence manifest contains duplicate artifact ${JSON.stringify(path)}`)
    paths.add(path)
    return { path, sha256, bytes: artifact.bytes as number }
  })
  const sortedPaths = artifacts.map(artifact => artifact.path).sort(comparePaths)
  if (artifacts.some((artifact, index) => artifact.path !== sortedPaths[index])) {
    throw new Error('evidence manifest.artifacts must be sorted by path')
  }
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    family,
    commit,
    artifacts,
    checks: validateChecks(record.checks, 'evidence manifest.checks'),
  }
}

function artifactRoot(root: string): string {
  const resolved = resolve(root)
  const stat = lstatSync(resolved)
  if (!stat.isDirectory()) throw new Error(`artifact root ${resolved} is not a directory`)
  return resolved
}

function walkFiles(root: string, directory = root): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => comparePaths(left.name, right.name))) {
    const absolute = join(directory, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`artifact root contains unsupported symbolic link ${absolute}`)
    if (entry.isDirectory()) {
      files.push(...walkFiles(root, absolute))
      continue
    }
    if (!entry.isFile()) throw new Error(`artifact root contains unsupported non-file ${absolute}`)
    const path = relative(root, absolute).replaceAll('\\', '/')
    if (path !== EVIDENCE_MANIFEST_FILE) files.push(path)
  }
  return files
}

async function digestFile(path: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0
  const stream = createReadStream(path)
  for await (const buffer of stream as AsyncIterable<Buffer>) {
    bytes += buffer.byteLength
    hash.update(buffer)
  }
  return { sha256: hash.digest('hex'), bytes }
}

async function artifactsFor(root: string): Promise<EvidenceArtifact[]> {
  const resolvedRoot = artifactRoot(root)
  const paths = walkFiles(resolvedRoot)
  if (paths.length === 0) throw new Error(`artifact root ${resolvedRoot} contains no files`)
  const artifacts = await Promise.all(paths.map(async (path) => {
    const digest = await digestFile(join(resolvedRoot, ...path.split('/')))
    return { path, ...digest }
  }))
  return artifacts.sort((left, right) => comparePaths(left.path, right.path))
}

function validateCreateOptions(options: CreateEvidenceManifestOptions): void {
  commitSha(options.commit, 'commit')
  releaseToken(options.family, 'family')
  validateChecks(options.checks, 'checks')
}

/**
 * Build an evidence manifest from the current bytes in an artifact directory.
 * @param options - artifact directory, commit, family, and completed checks.
 * @returns The canonical manifest that can be serialized or verified.
 */
export async function createEvidenceManifest(options: CreateEvidenceManifestOptions): Promise<EvidenceManifest> {
  validateCreateOptions(options)
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    family: options.family,
    commit: options.commit,
    artifacts: await artifactsFor(options.root),
    checks: options.checks.map(check => ({ name: check.name, command: check.command, status: 'passed' })),
  }
}

/**
 * Write the canonical evidence manifest into an artifact directory.
 * @param options - artifact directory, commit, family, and completed checks.
 * @returns The manifest written to disk.
 */
export async function writeEvidenceManifest(options: CreateEvidenceManifestOptions): Promise<EvidenceManifest> {
  const manifest = await createEvidenceManifest(options)
  const root = artifactRoot(options.root)
  const target = join(root, EVIDENCE_MANIFEST_FILE)
  const temporary = `${target}.tmp-${String(process.pid)}`
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8' })
  renameSync(temporary, target)
  return manifest
}

/**
 * Verify one evidence manifest against a checkout and its artifact directory.
 * @param options - artifact directory, expected family, and checked-out commit.
 */
export async function verifyEvidenceManifest(options: VerifyEvidenceManifestOptions): Promise<void> {
  const root = artifactRoot(options.root)
  const manifestPath = join(root, EVIDENCE_MANIFEST_FILE)
  const manifest = validateManifest(JSON.parse(readFileSync(manifestPath, 'utf8')))
  const expectedCommit = commitSha(options.expectedCommit, 'expectedCommit')
  const expectedFamily = releaseToken(options.family, 'family')
  if (manifest.family !== expectedFamily) {
    throw new Error(`evidence family mismatch: manifest has ${manifest.family}, expected ${expectedFamily}`)
  }
  if (manifest.commit !== expectedCommit) {
    throw new Error(`evidence commit mismatch: manifest has ${manifest.commit}, expected ${expectedCommit}`)
  }

  const actual = await artifactsFor(root)
  const actualByPath = new Map(actual.map(artifact => [artifact.path, artifact]))
  const expectedPaths = new Set(manifest.artifacts.map(artifact => artifact.path))
  for (const artifact of manifest.artifacts) {
    const observed = actualByPath.get(artifact.path)
    if (observed === undefined) throw new Error(`evidence artifact missing: ${artifact.path}`)
    if (observed.bytes !== artifact.bytes || observed.sha256 !== artifact.sha256) {
      throw new Error(`evidence artifact checksum mismatch: ${artifact.path}`)
    }
  }
  for (const artifact of actual) {
    if (!expectedPaths.has(artifact.path)) throw new Error(`evidence artifact unexpected: ${artifact.path}`)
  }
  console.log(`release evidence: ${String(actual.length)} artifact(s), commit ${manifest.commit}, checks passed`)
}

function currentCommit(repoRoot: string): string {
  const repository = resolve(repoRoot)
  const status = execFileSync('git', ['-C', repository, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' }).trim()
  if (status !== '') throw new Error(`release evidence requires a clean checkout, including untracked source files:\n${status}`)
  return commitSha(execFileSync('git', ['-C', repository, 'rev-parse', '--verify', 'HEAD^{commit}'], { encoding: 'utf8' }).trim(), 'HEAD')
}

/** Execute the release commands represented by a manifest check. */
function executeChecks(checks: readonly EvidenceCheck[], cwd: string): void {
  for (const check of checks) {
    console.log(`release evidence: running ${check.name}: ${check.command}`)
    try {
      execSync(check.command, { cwd, stdio: 'inherit' })
    } catch (error: unknown) {
      throw new Error(`release evidence check ${JSON.stringify(check.name)} failed`, { cause: error })
    }
  }
}

/** Execute checks and write an evidence manifest for one clean checkout.
 * @param options - checkout, artifact directory, release family, and checks to execute.
 * @returns The manifest written after every check succeeds.
 */
export async function writeReleaseEvidence(options: {
  readonly repoRoot: string
  readonly root: string
  readonly family: string
  readonly checks: readonly EvidenceCheck[]
}): Promise<EvidenceManifest> {
  const commit = currentCommit(options.repoRoot)
  executeChecks(options.checks, resolve(options.repoRoot))
  const afterChecks = currentCommit(options.repoRoot)
  if (afterChecks !== commit) throw new Error(`release evidence commit changed while checks ran: ${commit} -> ${afterChecks}`)
  return writeEvidenceManifest({
    root: options.root,
    family: options.family,
    commit,
    checks: options.checks,
  })
}

function parseCheck(value: string): EvidenceCheck {
  const separator = value.indexOf('=')
  if (separator <= 0 || separator === value.length - 1) {
    throw new Error(`--check must use <name>=<command>, got ${JSON.stringify(value)}`)
  }
  const name = value.slice(0, separator).trim()
  const command = value.slice(separator + 1).trim()
  if (name === '' || command === '') throw new Error(`--check must use non-empty name and command, got ${JSON.stringify(value)}`)
  return { name, command, status: 'passed' }
}

function usage(): never {
  // Release evidence commands intentionally keep their CLI parsing scaffolding parallel.
  /* jscpd:ignore-start */
  throw new Error(
    'usage: evidence.ts <write|verify> --family <dsh|vendor> --root <artifact directory>'
    + ' [--repo-root <checkout>] [--check <name>=<command>]...',
  )
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const forwarded = argv[0] === '--' ? argv.slice(1) : argv
  const { positionals, values } = parseArgs({
    options: {
      family: { type: 'string' },
      root: { type: 'string' },
      'repo-root': { type: 'string' },
      check: { type: 'string', multiple: true },
    },
    allowPositionals: true,
    args: forwarded,
  })
  /* jscpd:ignore-end */
  const command = positionals.length === 1 ? positionals[0] : undefined
  if (command !== 'write' && command !== 'verify' || values.family === undefined || values.root === undefined) usage()
  const root = resolve(values.root)
  const repository = resolve(values['repo-root'] ?? process.cwd())
  if (command === 'write') {
    const rawChecks = values.check ?? []
    if (rawChecks.length === 0) throw new Error('evidence write requires at least one --check')
    const checks = rawChecks.map(parseCheck)
    const manifest = await writeReleaseEvidence({
      repoRoot: repository,
      root,
      family: values.family,
      checks,
    })
    console.log(`release evidence: wrote ${join(root, EVIDENCE_MANIFEST_FILE)} for ${String(manifest.artifacts.length)} artifact(s)`)
    return
  }
  if (values.check !== undefined) throw new Error('evidence verify does not accept --check')
  const commit = currentCommit(repository)
  await verifyEvidenceManifest({ root, family: values.family, expectedCommit: commit })
}

if (isEntry(import.meta.url)) await main()
