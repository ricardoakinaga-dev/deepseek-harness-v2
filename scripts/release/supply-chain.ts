/**
 * Generate and verify release SBOM and provenance records.
 *
 * The records are deliberately separate from npm tarballs: the tarball
 * evidence manifest binds artifact bytes, while this command binds that
 * manifest to the source commit, lockfile, toolchain, and a CycloneDX bill of
 * materials. It does not implement signing; a release may attach a platform
 * signing or Sigstore step without changing this unsigned evidence format.
 */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  createReadStream,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { load as parseYaml } from 'js-yaml'
import { releaseFamily } from './families.ts'
import { createEvidenceManifest, EVIDENCE_MANIFEST_FILE, verifyEvidenceManifest } from './evidence.ts'
import { isEntry } from './process.ts'

/** Current version of the release supply-chain record. */
export const SUPPLY_CHAIN_SCHEMA_VERSION = 1

/** Stable file name for the CycloneDX document. */
export const SBOM_FILE = 'sbom.cdx.json'

/** Stable file name for the build provenance document. */
export const PROVENANCE_FILE = 'provenance.json'

/** One digest and size for a source or generated release record. */
export interface SupplyChainFile {
  /** Repository- or output-relative path. */
  readonly path: string
  /** Lowercase SHA-256 digest. */
  readonly sha256: string
  /** Number of bytes. */
  readonly bytes: number
}

/** CycloneDX component emitted for one workspace or lockfile package. */
export interface CycloneDxComponent {
  /** CycloneDX component type. */
  readonly type: 'application' | 'library'
  /** Package name. */
  readonly name: string
  /** Resolved package version. */
  readonly version: string
  /** Package URL identifier. */
  readonly 'bom-ref': string
  /** Origin classification for this component. */
  readonly scope: 'required' | 'optional'
  /** Package URL. */
  readonly purl: string
}

/** Deterministic CycloneDX SBOM for one release family. */
export interface CycloneDxSbom {
  /** CycloneDX format marker. */
  readonly bomFormat: 'CycloneDX'
  /** CycloneDX schema version used by this generator. */
  readonly specVersion: '1.5'
  /** Deterministic identifier derived from family and commit. */
  readonly serialNumber: string
  /** Monotonic document revision. */
  readonly version: 1
  /** SBOM generation metadata. */
  readonly metadata: {
    readonly timestamp: string
    readonly component: CycloneDxComponent
    readonly properties: readonly { name: string; value: string }[]
  }
  /** Workspace and lockfile components. */
  readonly components: readonly CycloneDxComponent[]
}

/** Release provenance that references the exact artifact manifest and SBOM. */
export interface ReleaseProvenance {
  /** Versioned record marker. */
  readonly schemaVersion: typeof SUPPLY_CHAIN_SCHEMA_VERSION
  /** Release family. */
  readonly family: string
  /** Full source commit. */
  readonly commit: string
  /** UTC generation time. */
  readonly generatedAt: string
  /** Toolchain identity used by the generating job. */
  readonly toolchain: {
    readonly node: string
    readonly pnpm: string
    readonly platform: NodeJS.Platform
    readonly arch: string
  }
  /** Source dependency lockfile digest. */
  readonly lockfile: SupplyChainFile
  /** Artifact manifest digest. */
  readonly artifactManifest: SupplyChainFile
  /** SBOM digest. */
  readonly sbom: SupplyChainFile
  /** Tarball digests copied from the artifact evidence manifest. */
  readonly artifacts: readonly SupplyChainFile[]
  /** Explicit signing status; this implementation never claims a signature. */
  readonly signing: { readonly status: 'not-configured'; readonly reason: string }
}

interface LockfileDocument {
  readonly packages?: unknown
}

interface FileDigest {
  readonly sha256: string
  readonly bytes: number
}

const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/

/** Create a deterministic CycloneDX SBOM from the selected release family and lockfile. */
export function createCycloneDxSbom(options: {
  readonly repoRoot: string
  readonly family: string
  readonly commit: string
  readonly timestamp: string
}): CycloneDxSbom {
  const root = resolve(options.repoRoot)
  const family = releaseFamily(options.family)
  const members = family.members(root)
  const workspaceComponents = members.map(member => component('application', member.name, member.version, 'required'))
  const lock = parseYaml(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')) as LockfileDocument
  const lockComponents = lockfileComponents(lock)
  const components = dedupeComponents([...workspaceComponents, ...lockComponents])
  const rootComponent = component('application', `@deepseek-ai/${options.family}-release`, options.commit.slice(0, 12), 'required')
  const serial = createHash('sha256').update(`dsh-sbom\u0000${options.family}\u0000${options.commit}`).digest('hex')
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${serial.slice(0, 8)}-${serial.slice(8, 12)}-${serial.slice(12, 16)}-${serial.slice(16, 20)}-${serial.slice(20, 32)}`,
    version: 1,
    metadata: {
      timestamp: options.timestamp,
      component: rootComponent,
      properties: [
        { name: 'dsh:release-family', value: options.family },
        { name: 'dsh:source-commit', value: options.commit },
        { name: 'dsh:lockfile', value: 'pnpm-lock.yaml' },
      ],
    },
    components,
  }
}

/** Create provenance from a validated artifact evidence manifest and generated SBOM. */
export async function createReleaseProvenance(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly outputRoot: string
  readonly family: string
  readonly commit: string
  readonly timestamp: string
  readonly sbomPath: string
  readonly pnpmVersion?: string
}): Promise<ReleaseProvenance> {
  const root = resolve(options.repoRoot)
  const artifactRoot = resolve(options.artifactRoot)
  const manifestPath = join(artifactRoot, EVIDENCE_MANIFEST_FILE)
  validateOptions(options)
  await verifyEvidenceManifest({
    root: artifactRoot,
    family: options.family,
    expectedCommit: options.commit,
  })
  const manifest = await createEvidenceManifest({
    root: artifactRoot,
    family: options.family,
    commit: options.commit,
    checks: [{ name: 'supply-chain-input', command: 'internal evidence verification', status: 'passed' }],
  })
  const lockfile = await digestFile(join(root, 'pnpm-lock.yaml'))
  const artifactManifest = await digestFile(manifestPath)
  const sbom = await digestFile(resolve(options.outputRoot, options.sbomPath))
  return {
    schemaVersion: SUPPLY_CHAIN_SCHEMA_VERSION,
    family: options.family,
    commit: options.commit,
    generatedAt: options.timestamp,
    toolchain: {
      node: process.versions.node,
      pnpm: options.pnpmVersion ?? pnpmVersion(),
      platform: process.platform,
      arch: process.arch,
    },
    lockfile: { path: 'pnpm-lock.yaml', ...lockfile },
    artifactManifest: { path: EVIDENCE_MANIFEST_FILE, ...artifactManifest },
    sbom: { path: options.sbomPath, ...sbom },
    artifacts: manifest.artifacts,
    signing: {
      status: 'not-configured',
      reason: 'No signing key or Sigstore identity was configured for this local evidence job; checksum and provenance records are not signatures.',
    },
  }
}

/** Write the SBOM and provenance pair after release artifact evidence exists. */
export async function writeSupplyChainEvidence(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly outputRoot: string
  readonly family: string
  readonly commit: string
  readonly timestamp?: string
  readonly pnpmVersion?: string
}): Promise<{ readonly sbom: CycloneDxSbom; readonly provenance: ReleaseProvenance }> {
  const timestamp = options.timestamp ?? new Date().toISOString()
  const outputRoot = resolve(options.outputRoot)
  mkdirSync(outputRoot, { recursive: true })
  const sbom = createCycloneDxSbom({
    repoRoot: options.repoRoot,
    family: options.family,
    commit: options.commit,
    timestamp,
  })
  const sbomPath = join(outputRoot, SBOM_FILE)
  writeJsonAtomically(sbomPath, sbom)
  const provenance = await createReleaseProvenance({
    ...options,
    outputRoot,
    timestamp,
    sbomPath: SBOM_FILE,
  })
  writeJsonAtomically(join(outputRoot, PROVENANCE_FILE), provenance)
  return { sbom, provenance }
}

/** Verify the SBOM/provenance pair against the current source and artifact manifest. */
export async function verifySupplyChainEvidence(options: {
  readonly repoRoot: string
  readonly artifactRoot: string
  readonly outputRoot: string
  readonly family: string
  readonly expectedCommit: string
}): Promise<void> {
  const root = resolve(options.repoRoot)
  const outputRoot = resolve(options.outputRoot)
  const provenance = parseProvenance(JSON.parse(readFileSync(join(outputRoot, PROVENANCE_FILE), 'utf8')))
  const sbom = parseSbom(JSON.parse(readFileSync(join(outputRoot, SBOM_FILE), 'utf8')))
  if (provenance.family !== options.family || provenance.commit !== options.expectedCommit) {
    throw new Error('supply-chain provenance family or commit does not match the requested release')
  }
  const sbomProperties = new Map(sbom.metadata.properties.map(property => [property.name, property.value]))
  if (sbomProperties.get('dsh:release-family') !== options.family || sbomProperties.get('dsh:source-commit') !== options.expectedCommit) {
    throw new Error('supply-chain SBOM source commit does not match the requested release')
  }
  await verifyEvidenceManifest({
    root: options.artifactRoot,
    family: options.family,
    expectedCommit: options.expectedCommit,
  })
  await verifyFile(root, provenance.lockfile)
  await verifyFile(resolve(options.artifactRoot), provenance.artifactManifest)
  await verifyFile(outputRoot, provenance.sbom)
  if (provenance.lockfile.path !== 'pnpm-lock.yaml') throw new Error('supply-chain provenance points at an unexpected lockfile')
  if (provenance.artifactManifest.path !== EVIDENCE_MANIFEST_FILE) throw new Error('supply-chain provenance points at an unexpected artifact manifest')
  if (provenance.sbom.path !== SBOM_FILE) throw new Error('supply-chain provenance points at an unexpected SBOM path')
  const currentManifest = await createEvidenceManifest({
    root: options.artifactRoot,
    family: options.family,
    commit: options.expectedCommit,
    checks: [{ name: 'supply-chain-input', command: 'internal evidence verification', status: 'passed' }],
  })
  compareArtifacts(provenance.artifacts, currentManifest.artifacts)
  console.log(`supply-chain evidence: verified ${String(provenance.artifacts.length)} artifact(s), SBOM, and provenance for ${provenance.family}`)
}

function parseProvenance(value: unknown): ReleaseProvenance {
  const record = jsonRecord(value, 'supply-chain provenance')
  exactKeys(record, ['schemaVersion', 'family', 'commit', 'generatedAt', 'toolchain', 'lockfile', 'artifactManifest', 'sbom', 'artifacts', 'signing'], 'supply-chain provenance')
  if (record.schemaVersion !== SUPPLY_CHAIN_SCHEMA_VERSION) throw new Error('unsupported supply-chain provenance schema')
  const toolchain = jsonRecord(record.toolchain, 'supply-chain provenance.toolchain')
  exactKeys(toolchain, ['node', 'pnpm', 'platform', 'arch'], 'supply-chain provenance.toolchain')
  const platform = requiredString(toolchain.platform, 'supply-chain provenance.toolchain.platform')
  const platforms = new Set<NodeJS.Platform>(['aix', 'android', 'cygwin', 'darwin', 'freebsd', 'haiku', 'linux', 'netbsd', 'openbsd', 'sunos', 'win32'])
  if (!platforms.has(platform as NodeJS.Platform)) throw new Error('supply-chain provenance.toolchain.platform is unsupported')
  const signing = jsonRecord(record.signing, 'supply-chain provenance.signing')
  exactKeys(signing, ['status', 'reason'], 'supply-chain provenance.signing')
  if (signing.status !== 'not-configured') throw new Error('supply-chain provenance has an unknown signing status')
  const artifacts = record.artifacts
  if (!Array.isArray(artifacts) || artifacts.length === 0) throw new Error('supply-chain provenance.artifacts must contain at least one file')
  return {
    schemaVersion: SUPPLY_CHAIN_SCHEMA_VERSION,
    family: releaseToken(record.family, 'supply-chain provenance.family'),
    commit: commitSha(record.commit, 'supply-chain provenance.commit'),
    generatedAt: requiredString(record.generatedAt, 'supply-chain provenance.generatedAt'),
    toolchain: {
      node: requiredString(toolchain.node, 'supply-chain provenance.toolchain.node'),
      pnpm: requiredString(toolchain.pnpm, 'supply-chain provenance.toolchain.pnpm'),
      platform: platform as NodeJS.Platform,
      arch: requiredString(toolchain.arch, 'supply-chain provenance.toolchain.arch'),
    },
    lockfile: parseSupplyChainFile(record.lockfile, 'supply-chain provenance.lockfile'),
    artifactManifest: parseSupplyChainFile(record.artifactManifest, 'supply-chain provenance.artifactManifest'),
    sbom: parseSupplyChainFile(record.sbom, 'supply-chain provenance.sbom'),
    artifacts: artifacts.map((entry, index) => parseSupplyChainFile(entry, `supply-chain provenance.artifacts[${String(index)}]`)),
    signing: { status: 'not-configured', reason: requiredString(signing.reason, 'supply-chain provenance.signing.reason') },
  }
}

function parseSbom(value: unknown): CycloneDxSbom {
  const record = jsonRecord(value, 'supply-chain SBOM')
  exactKeys(record, ['bomFormat', 'specVersion', 'serialNumber', 'version', 'metadata', 'components'], 'supply-chain SBOM')
  if (record.bomFormat !== 'CycloneDX' || record.specVersion !== '1.5' || record.version !== 1) {
    throw new Error('supply-chain SBOM is not CycloneDX 1.5')
  }
  const metadata = jsonRecord(record.metadata, 'supply-chain SBOM.metadata')
  exactKeys(metadata, ['timestamp', 'component', 'properties'], 'supply-chain SBOM.metadata')
  if (!Array.isArray(metadata.properties)) throw new Error('supply-chain SBOM.metadata.properties must be an array')
  const components = record.components
  if (!Array.isArray(components)) throw new Error('supply-chain SBOM.components must be an array')
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: requiredString(record.serialNumber, 'supply-chain SBOM.serialNumber'),
    version: 1,
    metadata: {
      timestamp: requiredString(metadata.timestamp, 'supply-chain SBOM.metadata.timestamp'),
      component: parseComponent(metadata.component, 'supply-chain SBOM.metadata.component'),
      properties: metadata.properties.map((entry, index) => {
        const property = jsonRecord(entry, `supply-chain SBOM.metadata.properties[${String(index)}]`)
        exactKeys(property, ['name', 'value'], `supply-chain SBOM.metadata.properties[${String(index)}]`)
        return {
          name: requiredString(property.name, `supply-chain SBOM.metadata.properties[${String(index)}].name`),
          value: requiredString(property.value, `supply-chain SBOM.metadata.properties[${String(index)}].value`),
        }
      }),
    },
    components: components.map((entry, index) => parseComponent(entry, `supply-chain SBOM.components[${String(index)}]`)),
  }
}

function parseComponent(value: unknown, context: string): CycloneDxComponent {
  const record = jsonRecord(value, context)
  exactKeys(record, ['type', 'name', 'version', 'bom-ref', 'scope', 'purl'], context)
  if (record.type !== 'application' && record.type !== 'library') throw new Error(`${context}.type is unsupported`)
  if (record.scope !== 'required' && record.scope !== 'optional') throw new Error(`${context}.scope is unsupported`)
  return {
    type: record.type,
    name: requiredString(record.name, `${context}.name`),
    version: requiredString(record.version, `${context}.version`),
    'bom-ref': requiredString(record['bom-ref'], `${context}.bom-ref`),
    scope: record.scope,
    purl: requiredString(record.purl, `${context}.purl`),
  }
}

function parseSupplyChainFile(value: unknown, context: string): SupplyChainFile {
  const record = jsonRecord(value, context)
  exactKeys(record, ['path', 'sha256', 'bytes'], context)
  const path = requiredString(record.path, `${context}.path`)
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\\') || path.includes('\u0000') || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(`${context}.path must be a normalized relative POSIX path`)
  }
  const sha256 = requiredString(record.sha256, `${context}.sha256`)
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${context}.sha256 must be a lowercase SHA-256 digest`)
  if (!Number.isSafeInteger(record.bytes) || (record.bytes as number) < 0) throw new Error(`${context}.bytes must be a non-negative safe integer`)
  return { path, sha256, bytes: record.bytes as number }
}

function jsonRecord(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${context} must be a JSON object`)
  return value as Record<string, unknown>
}

function exactKeys(record: Record<string, unknown>, expected: readonly string[], context: string): void {
  const actual = Object.keys(record).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${context} has unexpected or missing fields`)
}

function requiredString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${context} must be a non-empty string`)
  return value
}

function releaseToken(value: unknown, context: string): string {
  const token = requiredString(value, context)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token)) throw new Error(`${context} contains unsupported characters`)
  return token
}

function commitSha(value: unknown, context: string): string {
  const commit = requiredString(value, context)
  if (!COMMIT_PATTERN.test(commit)) throw new Error(`${context} must be a full Git commit SHA`)
  return commit
}

function validateOptions(options: { readonly family: string; readonly commit: string }): void {
  releaseFamily(options.family)
  commitSha(options.commit, 'commit')
}

function compareArtifacts(expected: readonly SupplyChainFile[], actual: readonly SupplyChainFile[]): void {
  if (expected.length !== actual.length) throw new Error('supply-chain provenance artifact list does not match the release manifest')
  for (const [index, artifact] of actual.entries()) {
    const recorded = expected[index]
    if (recorded === undefined
      || recorded.path !== artifact.path
      || recorded.sha256 !== artifact.sha256
      || recorded.bytes !== artifact.bytes) {
      throw new Error(`supply-chain provenance artifact list mismatch: ${artifact.path}`)
    }
  }
}

function component(
  type: CycloneDxComponent['type'],
  name: string,
  version: string,
  scope: CycloneDxComponent['scope'],
): CycloneDxComponent {
  const encoded = name.startsWith('@') ? `%40${name.slice(1).replace('/', '%2F')}` : name
  return {
    type,
    name,
    version,
    'bom-ref': `pkg:npm/${encoded}@${version}`,
    scope,
    purl: `pkg:npm/${encoded}@${version}`,
  }
}

function lockfileComponents(lock: LockfileDocument): CycloneDxComponent[] {
  if (lock.packages === undefined || typeof lock.packages !== 'object' || lock.packages === null || Array.isArray(lock.packages)) {
    throw new Error('pnpm-lock.yaml has no package snapshot map')
  }
  const components: CycloneDxComponent[] = []
  for (const key of Object.keys(lock.packages)) {
    const parsed = parseLockPackageKey(key)
    if (parsed === undefined) continue
    components.push(component('library', parsed.name, parsed.version, 'required'))
  }
  return components
}

function parseLockPackageKey(raw: string): { readonly name: string; readonly version: string } | undefined {
  const key = raw.startsWith('/') ? raw.slice(1) : raw
  const at = key.lastIndexOf('@')
  if (at <= 0 || at === key.length - 1) return undefined
  const name = key.slice(0, at)
  const version = key.slice(at + 1).split('(')[0]?.split('_')[0]
  if (version === undefined || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) return undefined
  return { name, version }
}

function dedupeComponents(components: readonly CycloneDxComponent[]): CycloneDxComponent[] {
  const unique = new Map(components.map(entry => [entry['bom-ref'], entry]))
  return [...unique.values()].sort((left, right) => left['bom-ref'].localeCompare(right['bom-ref']))
}

async function digestFile(path: string): Promise<FileDigest> {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`supply-chain input is not a regular file: ${path}`)
  const hash = createHash('sha256')
  let bytes = 0
  const stream = createReadStream(path)
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    bytes += chunk.byteLength
    hash.update(chunk)
  }
  return { sha256: hash.digest('hex'), bytes }
}

async function verifyFile(root: string, expected: SupplyChainFile): Promise<void> {
  const actual = await digestFile(join(root, ...expected.path.split('/')))
  if (actual.sha256 !== expected.sha256 || actual.bytes !== expected.bytes) {
    throw new Error(`supply-chain checksum mismatch: ${expected.path}`)
  }
}

function pnpmVersion(): string {
  try {
    return execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim()
  } catch (error) {
    throw new Error(`unable to record pnpm version: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function writeJsonAtomically(path: string, value: unknown): void {
  const temporary = `${path}.tmp-${String(process.pid)}`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8' })
  renameSync(temporary, path)
}

function currentCommit(repoRoot: string): string {
  const commit = execFileSync('git', ['-C', resolve(repoRoot), 'rev-parse', '--verify', 'HEAD^{commit}'], { encoding: 'utf8' }).trim()
  if (!COMMIT_PATTERN.test(commit)) throw new Error('Git HEAD is not a full commit SHA')
  return commit
}

function usage(): never {
  throw new Error(
    'usage: supply-chain.ts <write|verify> --family <dsh|vendor> --root <artifact directory> --out <evidence directory>'
    + ' [--repo-root <checkout>]',
  )
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const forwarded = argv[0] === '--' ? argv.slice(1) : argv
  const { positionals, values } = parseArgs({
    options: {
      family: { type: 'string' },
      root: { type: 'string' },
      out: { type: 'string' },
      'repo-root': { type: 'string' },
    },
    allowPositionals: true,
    args: forwarded,
  })
  const operation = positionals.length === 1 ? positionals[0] : undefined
  if ((operation !== 'write' && operation !== 'verify') || values.family === undefined || values.root === undefined || values.out === undefined) usage()
  const repoRoot = values['repo-root'] ?? process.cwd()
  const commit = currentCommit(repoRoot)
  if (operation === 'write') {
    const result = await writeSupplyChainEvidence({
      repoRoot,
      artifactRoot: values.root,
      outputRoot: values.out,
      family: values.family,
      commit,
    })
    console.log(`supply-chain evidence: wrote ${String(result.sbom.components.length)} SBOM component(s) and provenance`)
  } else {
    await verifySupplyChainEvidence({
      repoRoot,
      artifactRoot: values.root,
      outputRoot: values.out,
      family: values.family,
      expectedCommit: commit,
    })
  }
}

if (isEntry(import.meta.url)) await main()
