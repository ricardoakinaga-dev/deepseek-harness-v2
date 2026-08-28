/**
 * Read-only operational inventory for the `dsh` command family.
 *
 * The CLI reads configured plugins, durable sessions/agents, and local skill
 * catalogs through their existing owners. It never starts an agent, executes a
 * workflow, installs code, or writes a profile while producing an inventory.
 * @module @deepseek-ai/dsh/inventory
 */

import { Context } from '@deepseek-ai/cordis'
import JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionStore, { SessionId, type SessionHeader } from '@deepseek-ai/dsh-session'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillFileSystem from '@deepseek-ai/dsh-skill-filesystem'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { redactSensitiveValue } from '@deepseek-ai/dsh-redaction'
import type { SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { readProfileStatus, renderProfileStatus, type ProfileStatus } from './status.ts'

/** Output formats shared by the inventory commands. */
export type InventoryFormat = 'human' | 'json'

/** Read-only inventory target selected by the command parser. */
export type InventoryResource = 'agent' | 'plugin' | 'skill' | 'session' | 'workflow'

/** Read-only operation supported by one inventory target. */
export type InventoryAction = 'list' | 'inspect' | 'export' | 'replay' | 'validate'

/** Parsed inventory command passed from the launcher to this runner. */
export interface InventoryInvocation {
  readonly resource: InventoryResource
  readonly action: InventoryAction
  readonly id?: string
  readonly profile?: string
  readonly cwd?: string
  readonly format: InventoryFormat
}

/** Stable metadata projection shared by session and agent listings. */
interface SessionInventoryEntry {
  readonly id: string
  readonly createdAt: number
  readonly cwd?: string
  readonly parentSession?: string
  readonly origin?: 'subagent'
  readonly delegationDepth?: number
  readonly agentPreset?: string
}

/** Stable session listing payload. */
export interface SessionInventory {
  readonly schemaVersion: 1
  readonly storage: 'jsonl'
  readonly root: string
  readonly sessions: readonly SessionInventoryEntry[]
}

/** Safe event-log projection used by inspect, export, and replay. */
export interface SessionInspectionInventory {
  readonly schemaVersion: 1
  readonly storage: 'jsonl'
  readonly session: unknown
}

/** Stable local skill listing payload. */
interface SkillInventory {
  readonly schemaVersion: 1
  readonly cwd: string
  readonly complete: boolean
  readonly skills: readonly unknown[]
}

/** Stable skill inspection payload; the body is a redacted observation. */
export interface SkillInspectionInventory {
  readonly schemaVersion: 1
  readonly cwd: string
  readonly valid: boolean
  readonly skill: unknown
}

/** Stable workflow capability diagnostic. */
export interface WorkflowInventory {
  readonly schemaVersion: 1
  readonly profile: string
  readonly engineConfigured: boolean
  readonly configuredEntries: readonly ProfileStatus['entries'][number][]
  readonly note: string
}

const SHIPPED_STANDARD_SKILL_DIR = fileURLToPath(new URL('../config/agent-presets/standard/skills/', import.meta.url))
const WORKFLOW_ENGINE_MODULE = '@deepseek-ai/dsh-workflow-worker-thread'

/** Project one durable header without exposing live persistence objects. */
function projectSessionHeader(header: SessionHeader): SessionInventoryEntry {
  return {
    id: String(header.id),
    createdAt: header.createdAt,
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
    ...(header.parentSession === undefined ? {} : { parentSession: String(header.parentSession) }),
    ...(header.origin === undefined ? {} : { origin: header.origin }),
    ...(header.delegationDepth === undefined ? {} : { delegationDepth: header.delegationDepth }),
    ...(header.agentPreset === undefined ? {} : { agentPreset: header.agentPreset }),
  }
}

/** Sort durable rows newest-first with a stable id tiebreak. */
function sortSessionEntries(entries: readonly SessionInventoryEntry[]): SessionInventoryEntry[] {
  return [...entries].sort((left, right) =>
    right.createdAt - left.createdAt || left.id.localeCompare(right.id))
}

/** Whether an error means the JSONL root uses the other supported encoding. */
function isEncodingMismatch(error: unknown): boolean {
  return error instanceof Error
    && error.message.includes('uses .jsonl')
    && error.message.includes('matching compression mode')
}

/**
 * Run one read-only operation against the default JSONL persistence backend.
 * The launcher tries the current compressed format and then the legacy
 * uncompressed format when the root explicitly proves it uses that encoding.
 * @param operation - observation performed against the mounted persistence service.
 * @param home - resolved Harness home.
 * @returns the operation result.
 */
async function withJsonlPersistence<T>(
  operation: (persistence: SessionPersistence) => Promise<T>,
  home: string,
): Promise<T> {
  let mismatch: unknown
  for (const compression of ['zstd', 'none'] as const) {
    const ctx = new Context()
    let sessionFiber: { dispose(): Promise<void> } | undefined
    let persistenceFiber: { dispose(): Promise<void> } | undefined
    try {
      sessionFiber = await ctx.plugin(SessionStore)
      persistenceFiber = await ctx.plugin(JsonlSessionPersistence, {
        root: dshHomePathFrom(home, 'sessions'),
        compression,
      })
      return await operation(ctx.sessionPersistence)
    } catch (error: unknown) {
      if (compression !== 'zstd' || !isEncodingMismatch(error)) throw error
      mismatch = error
    } finally {
      await persistenceFiber?.dispose()
      await sessionFiber?.dispose()
    }
  }
  throw mismatch instanceof Error ? mismatch : new Error('dsh: no readable JSONL session encoding found')
}

/** Join the caller-supplied home without rereading process environment state. */
function dshHomePathFrom(home: string, ...segments: string[]): string {
  return join(home, ...segments)
}

/**
 * Read all durable session headers without loading event bodies.
 * @param home - optional Harness home used for the read.
 * @returns a stable session inventory.
 */
async function readSessionInventory(home: string = resolveDshHome()): Promise<SessionInventory> {
  const sessions = await withJsonlPersistence(async (persistence) => {
    return sortSessionEntries((await persistence.list()).map(projectSessionHeader))
  }, home)
  return { schemaVersion: 1, storage: 'jsonl', root: dshHomePathFrom(home, 'sessions'), sessions }
}

/**
 * Read one durable session and redact the observation projection.
 * @param id - durable session identifier.
 * @param home - optional Harness home used for the read.
 * @returns a safe inspection projection.
 */
async function readSessionInspection(
  id: string,
  home: string = resolveDshHome(),
): Promise<SessionInspectionInventory> {
  const inspection = await withJsonlPersistence(async (persistence) => {
    return await persistence.inspect(SessionId(id))
  }, home)
  return {
    schemaVersion: 1,
    storage: 'jsonl',
    session: redactSensitiveValue(inspection),
  }
}

/**
 * Read the local and shipped skill catalogs without booting a profile.
 * @param cwd - workspace used for project skill discovery.
 * @param home - optional Harness home used for local skill roots.
 * @returns a stable skill inventory.
 */
async function readSkillInventory(
  cwd: string = process.cwd(),
  home: string = resolveDshHome(),
): Promise<SkillInventory> {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(SkillFileSystem, {
      dshHome: home,
      agentsHome: process.env.DSH_AGENTS_HOME ?? join(homedir(), '.agents'),
      bundledSkillDir: SHIPPED_STANDARD_SKILL_DIR,
      watch: false,
    })
    const snapshot = await ctx.skills.snapshot({ cwd: resolve(cwd) })
    return {
      schemaVersion: 1,
      cwd: resolve(cwd),
      complete: snapshot.complete,
      skills: redactSensitiveValue(snapshot.skills) as readonly unknown[],
    }
  } finally {
    await ctx.fiber.dispose()
  }
}

/**
 * Load one local skill through the registry and return a safe inspection.
 * @param name - skill name to resolve.
 * @param cwd - workspace used for project skill discovery.
 * @param home - optional Harness home used for local skill roots.
 * @returns a safe skill inspection projection.
 */
async function readSkillInspection(
  name: string,
  cwd: string = process.cwd(),
  home: string = resolveDshHome(),
): Promise<SkillInspectionInventory> {
  const ctx = new Context()
  try {
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(SkillFileSystem, {
      dshHome: home,
      agentsHome: process.env.DSH_AGENTS_HOME ?? join(homedir(), '.agents'),
      bundledSkillDir: SHIPPED_STANDARD_SKILL_DIR,
      watch: false,
    })
    const skill = await ctx.skills.get(name, { cwd: resolve(cwd) })
    return {
      schemaVersion: 1,
      cwd: resolve(cwd),
      valid: skill !== undefined,
      skill: redactSensitiveValue(skill ?? null),
    }
  } finally {
    await ctx.fiber.dispose()
  }
}

/**
 * Read configured workflow rows while preserving the runtime-owned execution seam.
 * @param profile - profile whose static composition is inspected.
 * @param home - optional Harness home used for the read.
 * @returns a workflow capability diagnostic.
 */
export function readWorkflowInventory(profile: string, home: string = resolveDshHome()): WorkflowInventory {
  const status = readProfileStatus(profile, home)
  const configuredEntries = status.entries.filter(entry =>
    entry.id.toLowerCase().includes('workflow') || entry.module.toLowerCase().includes('workflow'))
  return {
    schemaVersion: 1,
    profile,
    engineConfigured: configuredEntries.some(entry =>
      entry.enabled && (entry.id === 'workflow-worker-thread' || entry.module === WORKFLOW_ENGINE_MODULE)),
    configuredEntries,
    note: 'Workflow definitions are runtime scripts; execution remains owned by the configured workflow engine and is not started by this read-only command.',
  }
}

/** Format a durable header for human inventory output. */
function humanSessionRow(entry: SessionInventoryEntry): string {
  const origin = entry.origin === undefined ? '' : ` origin=${entry.origin}`
  const preset = entry.agentPreset === undefined ? '' : ` preset=${entry.agentPreset}`
  return `  - ${entry.id} (${new Date(entry.createdAt).toISOString()}${origin}${preset})`
}

/**
 * Render any supported inventory payload.
 * @param value - resource projection to render.
 * @param format - human or machine-readable output format.
 * @param resource - inventory resource that owns the projection.
 * @param action - operation represented by the projection.
 * @returns rendered inventory text with a trailing newline.
 */
export function renderInventory(value: unknown, format: InventoryFormat, resource: InventoryResource, action: InventoryAction): string {
  if (format === 'json') return `${JSON.stringify(value, undefined, 2)}\n`
  if (resource === 'session' || resource === 'agent') {
    const inventory = value as SessionInventory | SessionInspectionInventory
    if ('sessions' in inventory) {
      const label = resource === 'agent' ? 'Agents' : 'Sessions'
      return `${label} (${inventory.sessions.length}) [${inventory.storage}]:\n${inventory.sessions.map(humanSessionRow).join('\n')}${inventory.sessions.length === 0 ? '' : '\n'}`
    }
    return `${resource} ${action}:\n${JSON.stringify(inventory.session, undefined, 2)}\n`
  }
  if (resource === 'skill') {
    if ('valid' in (value as object)) {
      const inspection = value as SkillInspectionInventory
      return `Skill ${inspection.valid ? 'valid' : 'not found'}:\n${JSON.stringify(inspection.skill, undefined, 2)}\n`
    }
    const inventory = value as SkillInventory
    return `Skills (${inventory.skills.length})${inventory.complete ? '' : ' [incomplete]'}:\n${inventory.skills.map((skill) => {
      const row = skill as { name?: unknown; source?: unknown; provider?: unknown }
      return `  - ${String(row.name)} [${String(row.source)} via ${String(row.provider)}]`
    }).join('\n')}${inventory.skills.length === 0 ? '' : '\n'}`
  }
  const inventory = value as WorkflowInventory
  return `Workflow engine: ${inventory.engineConfigured ? 'configured' : 'not configured'}\n${inventory.note}\n`
}

/**
 * Execute a read-only inventory invocation and emit safe diagnostics.
 * @param invocation - parsed resource/action and output options.
 * @returns zero on success, one when the requested inspection fails.
 */
export async function runInventory(invocation: InventoryInvocation): Promise<number> {
  try {
    let value: unknown
    switch (invocation.resource) {
      case 'agent':
      case 'session':
        value = invocation.action === 'list'
          ? await readSessionInventory()
          : await readSessionInspection(invocation.id ?? '')
        break
      case 'plugin':
        return runPluginInventory(
          invocation.profile ?? '',
          invocation.action,
          invocation.id,
          invocation.format,
        )
      case 'skill':
        value = invocation.action === 'list'
          ? await readSkillInventory(invocation.cwd)
          : await readSkillInspection(invocation.id ?? '', invocation.cwd)
        break
      case 'workflow':
        value = readWorkflowInventory(invocation.profile ?? 'web')
        break
      default:
        invocation.resource satisfies never
        throw new Error('dsh: unsupported inventory resource')
    }
    process.stdout.write(renderInventory(value, invocation.format, invocation.resource, invocation.action))
    return 0
  } catch {
    const noun = invocation.resource === 'agent' ? 'agent/session' : invocation.resource
    const message = `dsh ${invocation.resource}: unable to ${invocation.action} the requested ${noun} safely.`
    if (invocation.format === 'json') {
      process.stderr.write(`${JSON.stringify({
        schemaVersion: 1,
        error: { code: 'DSH_INVENTORY_FAILED', message },
      })}\n`)
    } else {
      process.stderr.write(`${message}\n`)
    }
    return 1
  }
}

/**
 * Render a configured plugin inspection using the existing profile projection.
 * @param status - validated profile status projection.
 * @param action - list, inspect, or validate operation.
 * @param id - optional configured entry identifier.
 * @param format - human or machine-readable output format.
 * @returns rendered plugin inventory text with a trailing newline.
 */
function renderPluginInventory(status: ProfileStatus, action: InventoryAction, id: string | undefined, format: InventoryFormat): string {
  if (action === 'list') return renderProfileStatus(status, format)
  const entry = id === undefined ? undefined : status.entries.find(candidate => candidate.id === id)
  const payload = {
    schemaVersion: 1,
    profile: status.profile,
    action,
    plugin: entry ?? null,
    valid: entry !== undefined,
  }
  if (format === 'json') return `${JSON.stringify(payload, undefined, 2)}\n`
  return entry === undefined
    ? `Plugin ${JSON.stringify(id)} was not found in profile ${JSON.stringify(status.profile)}.\n`
    : `Plugin ${entry.id}: ${entry.module} [${entry.enabled ? 'enabled' : 'disabled'}]\n`
}

/**
 * Execute a semantic read-only plugin inventory command.
 * @param profile - profile whose static composition is inspected.
 * @param action - list, inspect, or validate operation.
 * @param id - optional configured entry identifier.
 * @param format - human or machine-readable output format.
 * @returns zero on success, one when an entry is missing or inspection fails.
 */
export function runPluginInventory(
  profile: string,
  action: InventoryAction,
  id: string | undefined,
  format: InventoryFormat,
): number {
  try {
    const status = readProfileStatus(profile)
    const output = renderPluginInventory(status, action, id, format)
    process.stdout.write(output)
    return action !== 'list' && !status.entries.some(entry => entry.id === id) ? 1 : 0
  } catch {
    const message = 'dsh plugin: unable to inspect the requested profile safely.'
    if (format === 'json') {
      process.stderr.write(`${JSON.stringify({ schemaVersion: 1, error: { code: 'DSH_PLUGIN_INSPECTION_FAILED', message } })}\n`)
    } else {
      process.stderr.write(`${message}\n`)
    }
    return 1
  }
}
