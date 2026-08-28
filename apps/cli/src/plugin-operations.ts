/** Boot-free plugin inventory and fail-closed lifecycle diagnostics. */

import { createRequire } from 'node:module'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { loadOverlayPatches, readProfileManifest, resolveBundleDir, resolveProfileDir } from '@deepseek-ai/dsh-app-boot'
import type { DshInvocation } from './args.ts'
import { cliErrorMessage, classifyCliError, CLI_EXIT_CODES } from './exit-codes.ts'
import { INSTALL_ANCHOR } from './profile-boot.ts'

const NAME = 'dsh'
const REPORT_VERSION = 1 as const
const PACKAGE_NAME = /^(?:@[^/\\]+\/)?[^/\\.][^/\\]*$/

/** Health of one profile-declared package. */
type PluginStatus = 'ready' | 'plain' | 'missing' | 'invalid'

/** Stable summary of one package dependency or bundle layer. */
interface PluginSummary {
  /** Package name as declared by the profile. */
  name: string
  /** Dependency range when the profile manifest declares the package. */
  requested?: string
  /** Whether the package is listed in dsh.profile.bundles. */
  declaredLayer: boolean
  /** Whether Node resolution found an installed package directory. */
  installed: boolean
  /** Package health derived without importing package code. */
  status: PluginStatus
  /** Installed package directory when resolution succeeded. */
  path?: string
  /** Installed package version when its manifest is valid. */
  version?: string
  /** Installed package description when its manifest is valid. */
  description?: string
  /** Bundle patch evidence when the package declares one. */
  bundle?: { patch: string; valid: boolean }
  /** Actionable reason for a missing or invalid package. */
  detail?: string
}

/** Stable machine-readable plugin inventory. */
interface PluginListReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'list'
  /** Profile whose manifest was inspected. */
  profile: string
  /** Ordered layer ids read from dsh.profile.bundles. */
  layers: readonly string[]
  /** All dependency and layer packages in deterministic order. */
  plugins: readonly PluginSummary[]
}

/** Stable machine-readable inspection of one plugin. */
interface PluginInspectReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'inspect'
  /** Profile whose manifest was inspected. */
  profile: string
  /** One declared package summary. */
  plugin: PluginSummary
}

/** Stable machine-readable validation of plugin declarations and bundle patches. */
interface PluginValidateReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'validate'
  /** Profile whose manifest was inspected. */
  profile: string
  /** Whether every selected package passed the manifest and patch checks. */
  valid: boolean
  /** Validation scope; no package code is imported. */
  validation: 'manifest-and-bundle-patches'
  /** Selected package summaries. */
  plugins: readonly PluginSummary[]
}

/** Stable machine-readable refusal for an unsupported plugin lifecycle action. */
interface PluginUnsupportedReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'install' | 'enable' | 'disable'
  /** Profile named by the caller; it was not initialized or booted. */
  profile: string
  /** Arguments supplied after the unsupported verb. */
  args: readonly string[]
  /** No safe signed/allowlisted lifecycle service exists. */
  supported: false
  /** Why the action was rejected. */
  reason: string
  /** Existing safe alternative. */
  next: string
}

/** Stable JSON error result for a CLI-owned plugin operation. */
interface PluginErrorReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation that failed. */
  operation: string
  /** Profile named by the caller. */
  profile: string
  /** The operation did not produce a valid result. */
  valid: false
  /** Stable process category and diagnostic. */
  error: { category: string; code: number; message: string }
}

interface PluginManifest {
  name?: unknown
  version?: unknown
  description?: unknown
  dsh?: { bundle?: { patch?: unknown } }
}

interface ProfileState {
  dir: string
  layers: string[]
  dependencies: Record<string, string>
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && Object.values(value).every(item => typeof item === 'string')
}

function profileState(profile: string): ProfileState {
  const dir = resolveProfileDir(profile)
  let stat
  try {
    stat = lstatSync(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`${NAME}: profile ${JSON.stringify(profile)} does not exist; plugin inventory never initializes profiles`)
    }
    throw error
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${NAME}: profile ${JSON.stringify(profile)} must be an existing real directory for plugin inspection`)
  }
  const manifest = readProfileManifest(NAME, dir)
  const rawLayers = manifest.dsh?.profile?.bundles
  if (rawLayers !== undefined && (!Array.isArray(rawLayers) || rawLayers.some(layer => typeof layer !== 'string' || layer.length === 0))) {
    throw new Error(`${NAME}: profile ${JSON.stringify(profile)} has an invalid dsh.profile.bundles string list`)
  }
  const dependencies: unknown = manifest.dependencies ?? {}
  if (!isStringRecord(dependencies)) {
    throw new Error(`${NAME}: profile ${JSON.stringify(profile)} has an invalid dependencies map`)
  }
  return {
    dir,
    layers: [...rawLayers ?? []],
    dependencies,
  }
}

function resolvePackageDir(packageName: string, profileDir: string): string | undefined {
  if (!PACKAGE_NAME.test(packageName)) return undefined
  for (const anchor of [join(profileDir, 'package.json'), INSTALL_ANCHOR]) {
    try {
      const packageManifest = createRequire(anchor).resolve(`${packageName}/package.json`)
      return dirname(packageManifest)
    } catch {
      // Some installed packages do not export package.json; the bundle resolver
      // still locates their directory without importing their entry point.
    }
  }
  try {
    const directory = resolveBundleDir(NAME, packageName, INSTALL_ANCHOR, profileDir)
    return existsSync(join(directory, 'package.json')) ? directory : undefined
  } catch {
    return undefined
  }
}

function packageSummary(
  packageName: string,
  requested: unknown,
  declaredLayer: boolean,
  profileDir: string,
): PluginSummary {
  const base = {
    name: packageName,
    ...(typeof requested === 'string' ? { requested } : {}),
    declaredLayer,
  }
  if (typeof requested !== 'string' && requested !== undefined) {
    return { ...base, installed: false, status: 'invalid', detail: 'the dependency range must be a string' }
  }
  const packageDir = resolvePackageDir(packageName, profileDir)
  if (packageDir === undefined) {
    return { ...base, installed: false, status: 'missing', detail: 'the package is not resolvable from the profile or dsh installation' }
  }
  let manifest: PluginManifest
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('package.json must contain an object')
    manifest = parsed
  } catch (error) {
    return { ...base, installed: true, status: 'invalid', path: packageDir, detail: `package.json cannot be read: ${errorMessage(error)}` }
  }
  if (manifest.name !== packageName) {
    return {
      ...base,
      installed: true,
      status: 'invalid',
      path: packageDir,
      detail: `package.json name must be ${JSON.stringify(packageName)}`,
    }
  }
  if (typeof manifest.version !== 'string' || manifest.version.length === 0) {
    return { ...base, installed: true, status: 'invalid', path: packageDir, detail: 'package.json version must be a non-empty string' }
  }
  const patch = manifest.dsh?.bundle?.patch
  const common = {
    ...base,
    installed: true,
    path: packageDir,
    ...(typeof manifest.version === 'string' ? { version: manifest.version } : {}),
    ...(typeof manifest.description === 'string' ? { description: manifest.description } : {}),
  }
  if (patch === undefined) {
    return declaredLayer
      ? { ...common, status: 'invalid', detail: 'the declared layer package has no dsh.bundle.patch' }
      : { ...common, status: 'plain' }
  }
  if (typeof patch !== 'string' || patch.length === 0) {
    return { ...common, status: 'invalid', detail: 'dsh.bundle.patch must be a non-empty string' }
  }
  if (patch.includes('\0')) {
    return { ...common, status: 'invalid', detail: 'dsh.bundle.patch contains a NUL byte' }
  }
  const patchPath = resolve(packageDir, patch)
  const pathFromPackage = relative(packageDir, patchPath)
  if (pathFromPackage === '..' || pathFromPackage.startsWith('../') || pathFromPackage.startsWith('..\\') || pathFromPackage.includes('\0')) {
    return { ...common, status: 'invalid', bundle: { patch, valid: false }, detail: 'dsh.bundle.patch must remain inside the package directory' }
  }
  if (!existsSync(patchPath)) {
    return { ...common, status: 'invalid', bundle: { patch, valid: false }, detail: `bundle patch ${patch} does not exist` }
  }
  try {
    loadOverlayPatches(NAME, patchPath)
  } catch (error) {
    return { ...common, status: 'invalid', bundle: { patch, valid: false }, detail: errorMessage(error) }
  }
  return { ...common, status: 'ready', bundle: { patch, valid: true } }
}

function collectSummaries(state: ProfileState, selected?: string): PluginSummary[] {
  const names = selected === undefined
    ? [...new Set([...state.layers, ...Object.keys(state.dependencies)])].sort((a, b) => a.localeCompare(b))
    : [selected]
  if (selected !== undefined && !state.layers.includes(selected) && !Object.hasOwn(state.dependencies, selected)) {
    throw new Error(`${NAME}: plugin ${JSON.stringify(selected)} was not found in profile ${JSON.stringify(state.dir)} (it is not declared)`)
  }
  return names.map(name => packageSummary(name, state.dependencies[name], state.layers.includes(name), state.dir))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function categoryForCode(code: number): string {
  for (const [category, value] of Object.entries(CLI_EXIT_CODES)) {
    if (value === code) return category
  }
  return 'runtime'
}

function reportFailure(operation: string, profile: string, error: unknown, json: boolean, fallback: 'configuration' | 'validation' | 'provider' | 'runtime' = 'runtime'): number {
  const code = classifyCliError(error, fallback)
  if (json) {
    const report: PluginErrorReport = {
      schemaVersion: REPORT_VERSION,
      operation,
      profile,
      valid: false,
      error: { category: categoryForCode(code), code, message: cliErrorMessage(error) },
    }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    process.stderr.write(`${NAME} plugin ${operation}: ${errorMessage(error)}\n`)
  }
  return code
}

/**
 * List the packages and declared bundle layers in an existing profile.
 * @param invocation - parsed plugin-list invocation.
 * @returns the stable CLI exit code.
 */
export function runPluginList(invocation: Extract<DshInvocation, { mode: 'plugin-list' }>): number {
  try {
    const state = profileState(invocation.profile)
    const report: PluginListReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'list',
      profile: invocation.profile,
      layers: state.layers,
      plugins: collectSummaries(state),
    }
    if (invocation.json) process.stdout.write(`${JSON.stringify(report)}\n`)
    else {
      process.stdout.write(`dsh plugin list — profile ${invocation.profile}\n`)
      for (const plugin of report.plugins) {
        process.stdout.write(`${plugin.status.padEnd(7)} ${plugin.name}${plugin.declaredLayer ? ' [layer]' : ''}\n`)
        if (plugin.detail !== undefined) process.stdout.write(`        ${plugin.detail}\n`)
      }
      process.stdout.write(`summary: ${report.plugins.length} package(s); ${report.layers.length} layer(s)\n`)
    }
    return CLI_EXIT_CODES.success
  } catch (error) {
    return reportFailure('list', invocation.profile, error, invocation.json, 'configuration')
  }
}

/**
 * Inspect one package declared by an existing profile.
 * @param invocation - parsed plugin-inspect invocation.
 * @returns the stable CLI exit code.
 */
export function runPluginInspect(invocation: Extract<DshInvocation, { mode: 'plugin-inspect' }>): number {
  try {
    const state = profileState(invocation.profile)
    const plugin = collectSummaries(state, invocation.plugin)[0]
    if (plugin === undefined) throw new Error(`${NAME}: plugin ${JSON.stringify(invocation.plugin)} was not found`)
    const report: PluginInspectReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'inspect',
      profile: invocation.profile,
      plugin,
    }
    if (invocation.json) process.stdout.write(`${JSON.stringify(report)}\n`)
    else {
      process.stdout.write(`dsh plugin inspect ${JSON.stringify(invocation.plugin)} — profile ${invocation.profile}\n`)
      process.stdout.write(`status: ${plugin.status}\n`)
      if (plugin.path !== undefined) process.stdout.write(`path: ${plugin.path}\n`)
      if (plugin.bundle !== undefined) process.stdout.write(`bundle patch: ${plugin.bundle.patch} (${plugin.bundle.valid ? 'valid' : 'invalid'})\n`)
      if (plugin.detail !== undefined) process.stdout.write(`detail: ${plugin.detail}\n`)
    }
    return plugin.status === 'missing' ? CLI_EXIT_CODES.notFound : plugin.status === 'invalid' ? CLI_EXIT_CODES.validation : CLI_EXIT_CODES.success
  } catch (error) {
    return reportFailure('inspect', invocation.profile, error, invocation.json, 'validation')
  }
}

/**
 * Validate one or all profile plugin declarations without importing package code.
 * @param invocation - parsed plugin-validate invocation.
 * @returns the stable CLI exit code.
 */
export function runPluginValidate(invocation: Extract<DshInvocation, { mode: 'plugin-validate' }>): number {
  try {
    const state = profileState(invocation.profile)
    const plugins = collectSummaries(state, invocation.plugin)
    const valid = plugins.every(plugin => plugin.status === 'ready' || plugin.status === 'plain')
    const report: PluginValidateReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'validate',
      profile: invocation.profile,
      valid,
      validation: 'manifest-and-bundle-patches',
      plugins,
    }
    if (invocation.json) process.stdout.write(`${JSON.stringify(report)}\n`)
    else {
      process.stdout.write(`dsh plugin validate — profile ${invocation.profile}: ${valid ? 'valid' : 'invalid'}\n`)
      process.stdout.write('validation: manifest and dsh.bundle.patch files only; package code was not imported\n')
      for (const plugin of plugins) {
        if (plugin.status === 'ready' || plugin.status === 'plain') continue
        process.stdout.write(`invalid: ${plugin.name} — ${plugin.detail ?? 'unknown error'}\n`)
      }
    }
    return valid ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return reportFailure('validate', invocation.profile, error, invocation.json, 'configuration')
  }
}

/**
 * Reject plugin installation and lifecycle toggles until a signed, allowlisted
 * provider exists. The request is never forwarded to npm or pnpm.
 * @param invocation - parsed unsupported plugin operation.
 * @returns the security-policy exit code.
 */
export function runPluginUnsupported(invocation: Extract<DshInvocation, { mode: 'plugin-unsupported' }>): number {
  const report: PluginUnsupportedReport = {
    schemaVersion: REPORT_VERSION,
    operation: invocation.action,
    profile: invocation.profile,
    args: invocation.args,
    supported: false,
    reason: `plugin ${invocation.action} has no signed and allowlisted lifecycle service; executing it would turn a CLI action into unchecked package-manager code`,
    next: invocation.action === 'install'
      ? 'use the existing explicit profile package-manager command after reviewing its package and build policy'
      : 'change the profile manifest or patch layer explicitly, then run dsh plugin validate --profile <name>',
  }
  if (invocation.json) process.stdout.write(`${JSON.stringify(report)}\n`)
  else {
    process.stderr.write(`${NAME} plugin ${invocation.action}: unsupported or refused — ${report.reason}\n`)
    process.stderr.write(`next: ${report.next}\n`)
  }
  return CLI_EXIT_CODES.security
}
