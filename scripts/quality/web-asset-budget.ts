/**
 * Inspect the built Web output and apply local initial-entry byte budgets.
 * The report is deterministic: paths are sorted, and it contains no clock or
 * host fields. It is evidence for one build, not a universal performance claim.
 */

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const REPOSITORY_ROOT = resolve(import.meta.dirname, '../..')
const WEB_DIST = 'apps/web/dist'
const REPORT_SCHEMA_VERSION = 1
const GZIP_LEVEL = 9
const BROTLI_QUALITY = 5
const COMPRESSIBLE_EXTENSIONS = new Set(['.css', '.html', '.js', '.json', '.svg', '.webmanifest'])

/** A raw and compressed byte ceiling for one stable asset selector. */
export interface WebAssetBudget {
  /** Stable report name for this budget. */
  readonly name: string
  /** One `*` wildcard may stand for a hashed filename segment. */
  readonly selector: string
  /** Maximum uncompressed bytes for every matching asset. */
  readonly maxRawBytes: number
  /** Maximum gzip-compressed bytes for every matching asset. */
  readonly maxGzipBytes: number
  /** Maximum Brotli-compressed bytes for every matching asset. */
  readonly maxBrotliBytes: number
}

/** Local budgets for the initial Web entry chunks; lazy chunks remain inventory evidence. */
export const WEB_ASSET_BUDGETS: readonly WebAssetBudget[] = [
  {
    name: 'initial-js',
    selector: 'assets/index-*.js',
    maxRawBytes: 512 * 1024,
    maxGzipBytes: 192 * 1024,
    maxBrotliBytes: 160 * 1024,
  },
  {
    name: 'initial-css',
    selector: 'assets/index-*.css',
    maxRawBytes: 64 * 1024,
    maxGzipBytes: 16 * 1024,
    maxBrotliBytes: 16 * 1024,
  },
]

/** One built file in the sorted Web asset inventory. */
export interface WebAssetEvidence {
  /** POSIX path relative to the Web dist root. */
  readonly path: string
  /** Uncompressed file size in bytes. */
  readonly rawBytes: number
  /** gzip size, or `null` for binary/debug files not compressed by this check. */
  readonly gzipBytes: number | null
  /** Brotli size, or `null` for binary/debug files not compressed by this check. */
  readonly brotliBytes: number | null
}

/** Measurements and violations for one matched budget asset. */
export interface WebAssetBudgetMatch {
  /** POSIX path of the matched asset. */
  readonly path: string
  /** Measured bytes for the matched asset. */
  readonly observed: {
    readonly rawBytes: number
    readonly gzipBytes: number | null
    readonly brotliBytes: number | null
  }
  /** Metric diagnostics for this asset, empty when it passes. */
  readonly failures: readonly string[]
  /** Whether every metric for this asset is within its budget. */
  readonly passed: boolean
}

/** Result of applying one budget selector to the built inventory. */
export interface WebAssetBudgetCheck {
  /** Stable budget name. */
  readonly name: string
  /** Stable selector used to find hashed output names. */
  readonly selector: string
  /** Maximum values applied to every matching asset. */
  readonly limits: {
    readonly rawBytes: number
    readonly gzipBytes: number
    readonly brotliBytes: number
  }
  /** Matching assets and their metric results. */
  readonly matches: readonly WebAssetBudgetMatch[]
  /** Selector or metric diagnostics, empty when this budget passes. */
  readonly failures: readonly string[]
  /** Whether the selector matched at least one asset and all matches passed. */
  readonly passed: boolean
}

/** Complete deterministic report for one built Web output directory. */
export interface WebAssetReport {
  /** Report format version. */
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION
  /** Compression settings used for the recorded byte counts. */
  readonly compression: {
    readonly gzipLevel: typeof GZIP_LEVEL
    readonly brotliQuality: typeof BROTLI_QUALITY
  }
  /** Every file emitted under the Web dist root, sorted by relative path. */
  readonly assets: readonly WebAssetEvidence[]
  /** The targeted initial-entry budget results. */
  readonly budgets: readonly WebAssetBudgetCheck[]
  /** Whether the complete inventory and every declared budget passed. */
  readonly passed: boolean
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function relativePosixPath(root: string, path: string): string {
  return relative(root, path).split(sep).join('/')
}

function walkFiles(root: string, directory = root): string[] {
  const files: string[] = []
  const entries = readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => comparePaths(left.name, right.name))
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isSymbolicLink()) {
      throw new Error(`web-asset-budget: built Web output contains unsupported symbolic link ${path}`)
    }
    if (entry.isDirectory()) {
      files.push(...walkFiles(root, path))
      continue
    }
    if (!entry.isFile()) {
      throw new Error(`web-asset-budget: built Web output contains unsupported non-file ${path}`)
    }
    files.push(path)
  }
  return files
}

function isCompressible(path: string): boolean {
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase()
  return COMPRESSIBLE_EXTENSIONS.has(extension)
}

function evidenceFor(root: string, path: string): WebAssetEvidence {
  const relativePath = relativePosixPath(root, path)
  if (!isCompressible(relativePath)) {
    return { path: relativePath, rawBytes: statSync(path).size, gzipBytes: null, brotliBytes: null }
  }
  const contents = readFileSync(path)
  return {
    path: relativePath,
    rawBytes: contents.byteLength,
    gzipBytes: gzipSync(contents, { level: GZIP_LEVEL }).byteLength,
    brotliBytes: brotliCompressSync(contents, {
      params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
    }).byteLength,
  }
}

function selectorMatches(path: string, selector: string): boolean {
  const wildcard = selector.indexOf('*')
  if (wildcard === -1) return path === selector
  if (selector.indexOf('*', wildcard + 1) !== -1) {
    throw new Error(`web-asset-budget: selector ${JSON.stringify(selector)} contains more than one wildcard`)
  }
  const prefix = selector.slice(0, wildcard)
  const suffix = selector.slice(wildcard + 1)
  const middle = path.slice(prefix.length, path.length - suffix.length)
  return path.startsWith(prefix) && path.endsWith(suffix) && middle.length > 0 && !middle.includes('/')
}

function metricFailure(label: string, observed: number, limit: number): string {
  return `${label} bytes ${String(observed)} exceeds ${String(limit)}`
}

function checkMatch(asset: WebAssetEvidence, budget: WebAssetBudget): WebAssetBudgetMatch {
  const failures: string[] = []
  if (asset.rawBytes > budget.maxRawBytes) failures.push(metricFailure('raw', asset.rawBytes, budget.maxRawBytes))
  if (asset.gzipBytes === null) failures.push('gzip bytes are unavailable')
  else if (asset.gzipBytes > budget.maxGzipBytes) failures.push(metricFailure('gzip', asset.gzipBytes, budget.maxGzipBytes))
  if (asset.brotliBytes === null) failures.push('Brotli bytes are unavailable')
  else if (asset.brotliBytes > budget.maxBrotliBytes) failures.push(metricFailure('Brotli', asset.brotliBytes, budget.maxBrotliBytes))
  return {
    path: asset.path,
    observed: {
      rawBytes: asset.rawBytes,
      gzipBytes: asset.gzipBytes,
      brotliBytes: asset.brotliBytes,
    },
    failures,
    passed: failures.length === 0,
  }
}

function checkBudget(assets: readonly WebAssetEvidence[], budget: WebAssetBudget): WebAssetBudgetCheck {
  const matches = assets.filter(asset => selectorMatches(asset.path, budget.selector)).map(asset => checkMatch(asset, budget))
  const failures = matches.flatMap(match => match.failures.map(failure => `${match.path}: ${failure}`))
  if (matches.length === 0) failures.push(`no built asset matched selector ${JSON.stringify(budget.selector)}`)
  return {
    name: budget.name,
    selector: budget.selector,
    limits: {
      rawBytes: budget.maxRawBytes,
      gzipBytes: budget.maxGzipBytes,
      brotliBytes: budget.maxBrotliBytes,
    },
    matches,
    failures,
    passed: failures.length === 0,
  }
}

/**
 * Inspect one built Web output directory and apply the supplied local budgets.
 *
 * @param distRoot - Web dist directory, usually `apps/web/dist`.
 * @param budgets - stable selectors and byte ceilings to evaluate.
 * @returns Sorted inventory evidence and budget results.
 * @throws When the build directory is absent, unreadable, empty, or malformed.
 */
export function inspectWebAssets(
  distRoot: string,
  budgets: readonly WebAssetBudget[] = WEB_ASSET_BUDGETS,
): WebAssetReport {
  const resolvedRoot = resolve(distRoot)
  let rootIsDirectory: boolean
  try {
    rootIsDirectory = statSync(resolvedRoot).isDirectory()
  } catch (error: unknown) {
    throw new Error(
      `web-asset-budget: built Web output is missing or unreadable at ${resolvedRoot}; run \`pnpm run build:web\` first`,
      { cause: error },
    )
  }
  if (!rootIsDirectory) {
    throw new Error(`web-asset-budget: built Web output path ${resolvedRoot} is not a directory; run \`pnpm run build:web\` first`)
  }
  const files = walkFiles(resolvedRoot)
  if (files.length === 0) {
    throw new Error(`web-asset-budget: built Web output at ${resolvedRoot} contains no files; run \`pnpm run build:web\` first`)
  }
  const assets = files.map(path => evidenceFor(resolvedRoot, path))
  const checks = budgets.map(budget => checkBudget(assets, budget))
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    compression: { gzipLevel: GZIP_LEVEL, brotliQuality: BROTLI_QUALITY },
    assets,
    budgets: checks,
    passed: checks.every(check => check.passed),
  }
}

/**
 * Fail with the targeted budget diagnostics from a Web asset report.
 *
 * @param report - report returned by {@link inspectWebAssets}.
 * @throws When one or more selectors are missing or exceed a byte ceiling.
 */
export function assertWebAssetBudgets(report: WebAssetReport): void {
  const failures = report.budgets.flatMap(check => check.failures.map(failure => `${check.name}: ${failure}`))
  if (failures.length > 0) throw new Error(`web-asset-budget: ${failures.join('; ')}`)
}

/**
 * Write a report as stable, human-readable JSON.
 *
 * @param outputPath - destination file, normally under ignored engineering artifacts.
 * @param report - deterministic report to write.
 */
export function writeWebAssetReport(outputPath: string, report: WebAssetReport): void {
  mkdirSync(dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`)
}

function usage(): string {
  return [
    'Usage: pnpm exec tsx scripts/quality/web-asset-budget.ts [options]',
    '',
    `  --dist-root=PATH  built Web directory relative to the repository (default: ${WEB_DIST})`,
    '  --write=PATH      write the JSON evidence report to a path relative to the repository',
    '  --help            show this help',
  ].join('\n')
}

function parseCliOptions(argv: readonly string[]): { distRoot: string; writePath?: string; help: boolean } {
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : [...argv],
    options: {
      'dist-root': { type: 'string' },
      write: { type: 'string' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
    strict: true,
  })
  return {
    distRoot: resolve(REPOSITORY_ROOT, values['dist-root'] ?? WEB_DIST),
    ...(values.write === undefined ? {} : { writePath: resolve(REPOSITORY_ROOT, values.write) }),
    help: values.help ?? false,
  }
}

function diagnostic(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.startsWith('web-asset-budget:') ? message : `web-asset-budget: ${message}`
}

function main(): number {
  try {
    const options = parseCliOptions(process.argv.slice(2))
    if (options.help) {
      console.log(usage())
      return 0
    }
    const report = inspectWebAssets(options.distRoot)
    if (options.writePath !== undefined) writeWebAssetReport(options.writePath, report)
    console.log(JSON.stringify(report, null, 2))
    assertWebAssetBudgets(report)
    return 0
  } catch (error: unknown) {
    console.error(diagnostic(error))
    return 1
  }
}

if (import.meta.main) process.exitCode = main()
