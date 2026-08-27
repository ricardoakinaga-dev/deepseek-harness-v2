/** Select the smallest deterministic validation set for the current change. */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { pnpmInvocation } from './pnpm-invocation.ts'

type Operation = 'report' | 'test' | 'lint' | 'typecheck'

interface WorkspacePackage {
  readonly name: string
  readonly directory: string
  readonly relativeDirectory: string
  readonly dependencies: readonly string[]
}

interface AffectedSelection {
  readonly operation: Operation
  readonly changedPaths: readonly string[]
  readonly affectedPackages: readonly string[]
  readonly testFiles: readonly string[]
  readonly lintPaths: readonly string[]
  readonly typecheckProjects: readonly string[]
  readonly fullValidationRequired: boolean
}

const root = resolve(import.meta.dirname, '..')
const TEST_FILE = /(?:^|\/)(?:[^/]+\.)?(?:spec|test|e2e|snapshot|compat|perf|stress)\.(?:ts|tsx|js|mjs|cjs)$/u
const CODE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs|json|yml|yaml)$/u
const GLOBAL_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'tsconfig.host.json',
  'tsconfig.client.json',
  'vitest.config.ts',
  'vitest.e2e.config.ts',
  'vitest.snapshot.config.ts',
])

function readManifest(path: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`affected: ${path} must contain a JSON object`)
  }
  return parsed as Record<string, unknown>
}

function stringRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function workspacePackage(directory: string): WorkspacePackage | undefined {
  const manifestPath = join(directory, 'package.json')
  if (!existsSync(manifestPath)) return undefined
  const manifest = readManifest(manifestPath)
  if (typeof manifest.name !== 'string') return undefined
  const dependencies = new Set<string>()
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(stringRecord(manifest[field]))) dependencies.add(name)
  }
  return {
    name: manifest.name,
    directory,
    relativeDirectory: toRepoPath(relative(root, directory)),
    dependencies: [...dependencies].sort(),
  }
}

function collectWorkspacePackages(): WorkspacePackage[] {
  const packages: WorkspacePackage[] = []
  const roots = [join(root, 'packages'), join(root, 'apps'), join(root, 'examples')]
  for (const workspaceRoot of roots) {
    if (!existsSync(workspaceRoot)) continue
    for (const firstLevel of readdirSync(workspaceRoot, { withFileTypes: true })) {
      if (!firstLevel.isDirectory() || firstLevel.name === 'node_modules') continue
      const firstPath = join(workspaceRoot, firstLevel.name)
      const direct = workspacePackage(firstPath)
      if (direct !== undefined) {
        packages.push(direct)
        continue
      }
      for (const secondLevel of readdirSync(firstPath, { withFileTypes: true })) {
        if (!secondLevel.isDirectory() || secondLevel.name === 'node_modules') continue
        const nested = workspacePackage(join(firstPath, secondLevel.name))
        if (nested !== undefined) packages.push(nested)
      }
    }
  }
  return packages.sort((a, b) => a.relativeDirectory.localeCompare(b.relativeDirectory))
}

function toRepoPath(path: string): string {
  return path.split('\\').join('/')
}

function parseNulPaths(output: Buffer): string[] {
  return output.toString('utf8').split('\0').filter(Boolean).map(toRepoPath)
}

function gitPaths(args: readonly string[]): string[] {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'buffer' })
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`affected: Git path query failed: ${result.error?.message ?? String(result.stderr)}`)
  }
  return parseNulPaths(result.stdout)
}

function changedPaths(): string[] {
  const worktree = gitPaths(['diff', '--name-only', '-z', 'HEAD', '--'])
  const untracked = gitPaths(['ls-files', '--others', '--exclude-standard', '-z', '--'])
  const current = [...new Set([...worktree, ...untracked])].sort()
  if (current.length > 0) return current
  try {
    return gitPaths(['diff', '--name-only', '-z', 'HEAD^', 'HEAD', '--'])
  } catch {
    return []
  }
}

function pathBelongsTo(path: string, directory: string): boolean {
  return path === directory || path.startsWith(`${directory}/`)
}

function packageForPath(path: string, packages: readonly WorkspacePackage[]): WorkspacePackage | undefined {
  return packages
    .filter(pkg => pathBelongsTo(path, pkg.relativeDirectory))
    .sort((a, b) => b.relativeDirectory.length - a.relativeDirectory.length)[0]
}

function reverseDependencyClosure(
  seeds: readonly WorkspacePackage[],
  packages: readonly WorkspacePackage[],
): WorkspacePackage[] {
  const byDependency = new Map<string, WorkspacePackage[]>()
  for (const pkg of packages) {
    for (const dependency of pkg.dependencies) {
      const consumers = byDependency.get(dependency) ?? []
      consumers.push(pkg)
      byDependency.set(dependency, consumers)
    }
  }
  const selected = new Map(seeds.map(pkg => [pkg.name, pkg]))
  const queue = [...seeds]
  while (queue.length > 0) {
    const dependency = queue.shift() as WorkspacePackage
    for (const consumer of byDependency.get(dependency.name) ?? []) {
      if (selected.has(consumer.name)) continue
      selected.set(consumer.name, consumer)
      queue.push(consumer)
    }
  }
  return [...selected.values()].sort((a, b) => a.relativeDirectory.localeCompare(b.relativeDirectory))
}

function hasGlobalChange(paths: readonly string[]): boolean {
  return paths.some((path) => {
    if (GLOBAL_FILES.has(path)) return true
    return path.startsWith('vendor/') || path.startsWith('native/')
  })
}

function hasBehaviorChange(path: string): boolean {
  if (GLOBAL_FILES.has(path) || path.startsWith('vendor/') || path.startsWith('native/')) return true
  if (path.startsWith('scripts/')) return true
  const packagePath = path.split('/').slice(0, -1).join('/')
  return path.includes('/src/') || path.includes('/tests/') || path.endsWith('/package.json')
    || path.endsWith('/tsconfig.json') || packagePath === 'apps' || packagePath === 'examples'
}

function collectFiles(directory: string, predicate: (path: string) => boolean): string[] {
  if (!existsSync(directory)) return []
  const result: string[] = []
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'lib' || entry.name === 'dist') continue
      const absolute = join(current, entry.name)
      if (entry.isDirectory()) visit(absolute)
      else {
        const path = toRepoPath(relative(root, absolute))
        if (predicate(path)) result.push(path)
      }
    }
  }
  visit(directory)
  return result.sort()
}

function selectTests(
  paths: readonly string[],
  affected: readonly WorkspacePackage[],
  fullValidationRequired: boolean,
): string[] {
  const directTests = paths.filter(path => TEST_FILE.test(path))
  if (!fullValidationRequired && !paths.some(hasBehaviorChange)) {
    return directTests
  }
  if (fullValidationRequired) {
    return [
      ...collectFiles(join(root, 'packages'), path => TEST_FILE.test(path)),
      ...collectFiles(join(root, 'apps'), path => TEST_FILE.test(path)),
      ...collectFiles(join(root, 'examples'), path => TEST_FILE.test(path)),
      ...collectFiles(join(root, 'scripts'), path => TEST_FILE.test(path)),
    ].sort()
  }
  const packageTests = affected.flatMap(pkg => collectFiles(pkg.directory, path => TEST_FILE.test(path)))
  const scriptTests = paths.some(path => path.startsWith('scripts/'))
    ? collectFiles(join(root, 'scripts'), path => TEST_FILE.test(path))
    : []
  return [...new Set([...directTests, ...packageTests, ...scriptTests])].sort()
}

function selectLintPaths(paths: readonly string[], fullValidationRequired: boolean): string[] {
  if (fullValidationRequired) return ['.']
  return paths.filter(path => CODE_FILE.test(path) && !path.startsWith('artifacts/'))
}

function selectTypecheckProjects(
  affected: readonly WorkspacePackage[],
  fullValidationRequired: boolean,
): string[] {
  if (fullValidationRequired) return ['tsconfig.host.json', 'tsconfig.client.json']
  return affected
    .map(pkg => toRepoPath(relative(root, join(pkg.directory, 'tsconfig.json'))))
    .filter(path => existsSync(join(root, path)))
}

function select(operation: Operation, paths: readonly string[]): AffectedSelection {
  const packages = collectWorkspacePackages()
  const fullValidationRequired = hasGlobalChange(paths)
  const seeds = paths.map(path => packageForPath(path, packages)).filter((pkg): pkg is WorkspacePackage => pkg !== undefined)
  const affected = fullValidationRequired ? packages : reverseDependencyClosure(seeds, packages)
  return {
    operation,
    changedPaths: paths,
    affectedPackages: affected.map(pkg => pkg.relativeDirectory),
    testFiles: selectTests(paths, affected, fullValidationRequired),
    lintPaths: selectLintPaths(paths, fullValidationRequired),
    typecheckProjects: selectTypecheckProjects(affected, fullValidationRequired),
    fullValidationRequired,
  }
}

function parseOperation(args: readonly string[]): Operation {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { base: { type: 'string' } } })
  if (values.base !== undefined) throw new Error('affected: --base is reserved for a future explicit comparison')
  const operation = positionals[0] ?? 'report'
  if (operation !== 'report' && operation !== 'test' && operation !== 'lint' && operation !== 'typecheck') {
    throw new Error(`affected: expected report, test, lint, or typecheck; got ${JSON.stringify(operation)}`)
  }
  return operation
}

function runPnpm(args: readonly string[]): number {
  const invocation = pnpmInvocation(args)
  const result = spawnSync(invocation.command, invocation.args, { cwd: root, env: process.env, stdio: 'inherit' })
  if (result.error !== undefined) throw result.error
  return result.status ?? 1
}

function runSelection(selection: AffectedSelection): number {
  console.log(`affected: ${String(selection.changedPaths.length)} changed path(s), ${String(selection.affectedPackages.length)} package(s).`)
  if (selection.operation === 'report') {
    console.log(JSON.stringify(selection, null, 2))
    return 0
  }
  if (selection.operation === 'test') {
    if (selection.testFiles.length === 0) {
      console.log('affected: no test files selected; source changes are covered by the owning static gate.')
      return 0
    }
    return runPnpm(['exec', 'vitest', 'run', ...selection.testFiles])
  }
  if (selection.operation === 'lint') {
    if (selection.lintPaths.length === 0) {
      console.log('affected: no lintable files selected.')
      return 0
    }
    return runPnpm(['exec', 'tsx', 'scripts/run-oxlint.ts', ...selection.lintPaths])
  }
  if (selection.typecheckProjects.length === 0) {
    console.log('affected: no package TypeScript projects selected.')
    return 0
  }
  return runPnpm(['exec', 'tsc', '--build', '--pretty', 'false', ...selection.typecheckProjects])
}

function main(): number {
  const operation = parseOperation(process.argv.slice(2))
  return runSelection(select(operation, changedPaths()))
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    process.stderr.write(`affected: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}

export { select, type AffectedSelection }
