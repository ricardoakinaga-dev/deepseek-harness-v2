/**
 * Operational commands for profile, preset, workflow, and durable-session discovery.
 *
 * Profile reports inspect the files owned by the profile launcher and never
 * initialize a profile. Session reports use the profile's existing persistence
 * Service Definition through a temporary, storage-only Loader tree; discovery,
 * verification, export, and deletion do not boot the profile's agent, model,
 * Web server, or arbitrary app rows.
 * @module @deepseek-ai/dsh/operational
 */

import { createRequire } from 'node:module'
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import {
  boot,
  composeEntries,
  loadLayeredEnv,
  loadOptionalPatches,
  loadOverlayPatches,
  PROFILE_PATCH_FILENAME,
  PROFILES_DIR,
  readProfileManifest,
  resolveBundleDir,
  resolveProfileDir,
} from '@deepseek-ai/dsh-app-boot'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { FileArtifactVerifier, projectQualitySnapshot } from '@deepseek-ai/dsh-quality'
import { projectQualityEvents } from '@deepseek-ai/dsh-quality-local'
import type { QualityProjectionStatus, QualityRunProjection } from '@deepseek-ai/dsh-quality'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { DshInvocation } from './args.ts'
import { classifyCliError, CLI_EXIT_CODES, type CliExitCategory } from './exit-codes.ts'
import { homePatchPath, INSTALL_ANCHOR, runProfile, SHIPPED_PRESET_ROOT } from './profile-boot.ts'
import { collectDoctorReport } from './doctor.ts'

const NAME = 'dsh'
const REPORT_VERSION = 1 as const
const RESERVED_PROFILE_DIRECTORY = 'node_modules'

/** A profile's discovery status, based only on files that already exist. */
type ProfileStatus = 'ready' | 'incomplete' | 'invalid'

/** One profile directory discovered under the Harness home. */
interface ProfileSummary {
  /** Directory basename used as the profile name. */
  name: string
  /** Absolute profile directory. */
  path: string
  /** Read-only status derived from the manifest and directory kind. */
  status: ProfileStatus
  /** Bundle names from the profile manifest, when that manifest is valid. */
  bundles: readonly string[]
  /** Whether the profile patch file is present. */
  patch: boolean
  /** Whether the profile package-manager settings are present. */
  workspace: boolean
  /** Actionable details for incomplete or invalid entries. */
  detail?: string
}

/** Stable machine-readable profile listing. */
interface ProfileListReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Symbolic Harness home label; absolute home paths stay in profile records. */
  home: string
  /** Whether the profiles directory exists. */
  profilesDirectory: boolean
  /** Profiles in deterministic name order. */
  profiles: readonly ProfileSummary[]
}

/** Stable machine-readable session metadata. */
interface SessionSummary {
  /** Opaque persisted session id. */
  id: string
  /** Session creation time in Unix epoch milliseconds. */
  createdAt: number
  /** Optional absolute workspace recorded in the session header. */
  cwd?: string
  /** Optional parent session id. */
  parentSession?: string
  /** Optional inherited event count. */
  seedLength?: number
  /** Optional product origin. */
  origin?: 'subagent'
  /** Optional delegation depth. */
  delegationDepth?: number
  /** Optional agent preset id. */
  agentPreset?: string
}

/** Stable machine-readable durable-session listing. */
interface SessionListReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Profile whose persistence configuration was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Durable session metadata in deterministic newest-first order. */
  sessions: readonly SessionSummary[]
}

/** Stable machine-readable logical-session inspection. */
interface SessionInspectReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Profile whose persistence configuration was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Session metadata read from the durable header. */
  session: SessionSummary & { version: number }
  /** Number of events in the non-mutating logical inspection. */
  eventCount: number
  /** Highest event sequence, or `null` for an empty log. */
  lastSeq: number | null
  /** Event counts in first-seen log order. */
  eventTypes: readonly { type: string; count: number }[]
}

/** Stable read-only quality projection for one durable session. */
interface SessionQualityReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'quality'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Session metadata read from the existing logical inspection. */
  session: SessionSummary & { version: number }
  /** Aggregate status across all quality runs in the session. */
  status: QualityProjectionStatus
  /** Compact quality projections in durable run order. */
  runs: readonly QualityRunProjection[]
}

/** One agent preset projected for local CLI output. */
interface AgentPresetSummary {
  /** Stable preset id. */
  id: string
  /** Whether the preset ships with this CLI or is user-authored. */
  trust: 'system' | 'user'
  /** Whether new sessions use this preset when no explicit id is given. */
  isDefault: boolean
  /** Absolute composition file path. */
  path: string
  /** Optional display name. */
  name?: string
  /** Optional description. */
  description?: string
  /** Optional declared roster order. */
  order?: number
  /** Discovery reason when the composition cannot be mounted. */
  broken?: string
}

/** Stable machine-readable agent-preset roster. */
interface AgentListReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Profile whose agent-presets service was used. */
  profile: string
  /** Resolved default preset id. */
  defaultId: string
  /** Whether the roster has a user-writable root. */
  authorable: boolean
  /** Presets in the service's root-precedence order. */
  presets: readonly AgentPresetSummary[]
}

/** Stable machine-readable inspection of one agent preset. */
interface AgentInspectReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'inspect'
  /** Profile whose agent-presets service was used. */
  profile: string
  /** Selected preset metadata. */
  preset: AgentPresetSummary
  /** Raw composition text when the preset's composition is readable. */
  composition: string
}

/** Stable machine-readable validation of one agent preset. */
interface AgentValidateReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'validate'
  /** Profile whose agent-presets service was used. */
  profile: string
  /** Selected preset metadata. */
  preset: AgentPresetSummary
  /** Whether the roster's loader-dialect health check passed. */
  valid: boolean
  /** What this command did and did not validate. */
  validation: 'discovery'
  /** Actionable diagnostic when validation failed. */
  detail?: string
}

/** Stable machine-readable result of creating or cloning an agent preset. */
interface AgentCopyReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Authoring operation used to produce the copy. */
  operation: 'create' | 'clone'
  /** Profile whose existing agent-presets service performed the copy. */
  profile: string
  /** Source preset id. */
  source: string
  /** Newly authored preset id. */
  created: string
  /** Optional display name passed to the authoring service. */
  name?: string
  /** Whether the operation only checked what would be copied. */
  dryRun: boolean
  /** Whether the user preset root changed. */
  changed: boolean
}

/** Stable machine-readable unsupported-agent-operation report. */
interface UnsupportedAgentOperationReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation that was rejected. */
  operation: 'resume'
  /** Profile named by the caller; it was not booted. */
  profile: string
  /** Session id named by the caller. */
  session: string
  /** This CLI does not implement the operation. */
  supported: false
  /** Why the operation was rejected. */
  reason: string
  /** Existing surface that can perform the operation, if one exists. */
  next: string
}

/** Stable machine-readable result of removing one agent preset. */
interface AgentRemoveReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'remove'
  /** Profile whose agent-presets service performed the deletion. */
  profile: string
  /** Deleted locally authored preset id. */
  removed: string
  /** Whether this was only a validation preview. */
  dryRun: boolean
  /** Whether the user-owned roster changed. */
  changed: boolean
}

/** Stable machine-readable durable-session deletion result. */
interface SessionDeleteReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'delete'
  /** Profile whose persistence service performed the deletion. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Deleted durable session id. */
  deleted: string
  /** Whether this was only a validation preview. */
  dryRun: boolean
  /** Whether durable state changed. */
  changed: boolean
}

/** Output mode for a durable-session export. */
type SessionExportFormat = 'safe' | 'diagnostic' | 'raw'

/** Stable machine-readable safe or diagnostic durable-session export. */
interface SessionSafeExportReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'export'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Safe output mode. */
  format: 'safe' | 'diagnostic'
  /** Header metadata and format version from the existing artifact. */
  session: SessionSummary & { version: number }
  /** Number of events in the logical log. */
  eventCount: number
  /** Highest event sequence, or `null` for an empty log. */
  lastSeq: number | null
  /** Event counts in first-seen order. */
  eventTypes: readonly { type: string; count: number }[]
  /** Diagnostic mode includes event identity but never event payloads. */
  events?: readonly SessionTimelineEvent[]
  /** Explicit statement that payload fields were omitted. */
  payloads: 'omitted'
}

/** Stable machine-readable raw durable-session export. */
interface SessionRawExportReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'export'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Raw output mode. */
  format: 'raw'
  /** The caller explicitly acknowledged sensitive transcript output. */
  acknowledged: true
  /** Header metadata and format version from the existing artifact. */
  session: SessionSummary & { version: number }
  /** Backend logical filename. */
  filename: string
  /** Verbatim durable artifact text. */
  content: string
}

/** Stable machine-readable non-mutating session verification result. */
interface SessionVerifyReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'verify'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Session id that was inspected. */
  session: string
  /** Whether the persistence service accepted the logical log. */
  valid: boolean
  /** Number of events when inspection completed. */
  eventCount?: number
  /** Highest event sequence when inspection completed. */
  lastSeq?: number | null
  /** Error detail when inspection rejected the session. */
  detail?: string
  /** Stable process category and diagnostic when inspection rejected the session. */
  error?: { category: CliExitCategory; code: number; message: string }
}

/** One event projected by the read-only session timeline command. */
interface SessionTimelineEvent {
  /** Monotonic event sequence. */
  seq: number
  /** Event timestamp in Unix epoch milliseconds. */
  time: number
  /** Event type from the existing session log. */
  type: string
}

/** Stable machine-readable non-mutating session timeline. */
interface SessionTimelineReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'timeline'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Session metadata from the existing logical inspection. */
  session: SessionSummary & { version: number }
  /** Ordered event identity records; event payloads stay out of this compact view. */
  events: readonly SessionTimelineEvent[]
}

/** Stable machine-readable refusal for a lifecycle operation with no safe CLI driver. */
interface OperationalRefusalReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Rejected operation name. */
  operation: string
  /** Profile named by the caller; it was not booted. */
  profile: string
  /** Optional session or workflow identity named by the caller. */
  session?: string
  /** Optional preset or resource identity named by the caller. */
  target?: string
  /** This CLI does not implement the operation. */
  supported: false
  /** Why the operation was rejected. */
  reason: string
  /** Existing surface that can perform the operation, if one exists. */
  next: string
}

/** Stable machine-readable refusal when a supported destructive action lacks confirmation. */
interface ConfirmationRequiredReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Rejected operation name. */
  operation: string
  /** Profile named by the caller; it was not booted. */
  profile: string
  /** Target selected by the caller. */
  target: string
  /** Source selected for a copy operation, when the operation has one. */
  source?: string
  /** The underlying service operation exists. */
  supported: true
  /** Explicit confirmation was not supplied. */
  confirmed: false
  /** Whether the caller explicitly prohibited interactive input. */
  noInput?: boolean
  /** Why the operation was refused for this invocation. */
  reason: string
  /** Actionable rerun instruction. */
  next: string
}

/** Stable machine-readable failure for an operational command that could not produce its result. */
interface OperationalErrorReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation that failed. */
  operation: string
  /** The operation did not produce a valid result. */
  valid: false
  /** Stable process category, exit code, and sanitized diagnostic. */
  error: { category: CliExitCategory; code: number; message: string }
}

/** Status derived from a durable workflow run and its owning session boundaries. */
type WorkflowRunStatus = 'running' | 'interrupted' | 'completed' | 'cancelled' | 'error'

/** One durable workflow run projected from tool-workflow session records. */
interface WorkflowRunSummary {
  /** Durable workflow run id. */
  id: string
  /** Parent durable session id. */
  session: string
  /** Workflow display name from the run-start record. */
  name: string
  /** Host-only durable control id, when the run was started under a registry. */
  controlId?: string
  /** Timestamp of the run-start record. */
  startedAt: number
  /** Whether the run is live, interrupted, or explicitly settled. */
  status: WorkflowRunStatus
  /** Timestamp of the run-end record, when the run settled. */
  endedAt?: number
  /** Terminal stop reason, when the run settled. */
  stopReason?: 'completed' | 'cancelled' | 'error'
  /** Number of recorded child-agent starts. */
  agentsStarted: number
  /** Number of recorded child-agent ends by outcome. */
  agentsCompleted: number
  /** Number of recorded failed child-agent ends. */
  agentsFailed: number
  /** Number of recorded cancelled child-agent ends. */
  agentsCancelled: number
  /** Number of starts without a matching end at the end of the log. */
  agentsOpen: number
}

/** One normalized workflow lifecycle record for `workflow inspect`. */
interface WorkflowTimelineEvent {
  /** Session event sequence. */
  seq: number
  /** Session event timestamp. */
  time: number
  /** Durable workflow record type. */
  type: string
  /** Non-secret normalized event fields. */
  data: Record<string, unknown>
}

/** Stable machine-readable durable workflow listing. */
interface WorkflowListReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'list'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Workflow records found across existing durable sessions. */
  workflows: readonly WorkflowRunSummary[]
  /** Session-level projection issues that could not be attributed to one run. */
  issues?: readonly WorkflowSessionIssue[]
}

/** Stable machine-readable durable workflow inspection. */
interface WorkflowInspectReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'inspect'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Projected workflow summary. */
  workflow: WorkflowRunSummary
  /** Ordered lifecycle records for the selected run. */
  events: readonly WorkflowTimelineEvent[]
  /** Session-level projection issues that could not be attributed to one run. */
  issues?: readonly WorkflowSessionIssue[]
}

/** Stable machine-readable durable workflow validation. */
interface WorkflowValidateReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'validate'
  /** Profile whose persistence service was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Projected workflow summary. */
  workflow: WorkflowRunSummary
  /** Whether the durable workflow event sequence satisfies its record rules. */
  valid: boolean
  /** First actionable violation, when invalid. */
  detail?: string
  /** Session-level projection issues included in the validation decision. */
  issues?: readonly WorkflowSessionIssue[]
}

/** Stable machine-readable durable-control projection for `workflow status`. */
interface WorkflowControlStatus {
  /** Control id from the top-level tool record. */
  id: string
  /** Whether a configured control provider returned a record. */
  available: boolean
  /** Provider state when a record is available. */
  state?: WorkflowControlStateLike
  /** Lease generation, when a record is available. */
  generation?: number
  /** Current bounded attempt count, when a record is available. */
  attempts?: number
  /** Configured attempt ceiling, when a record is available. */
  maxAttempts?: number
  /** Current owner identity, when a record is available. */
  ownerId?: string | null
  /** Last heartbeat timestamp, when a record is available. */
  heartbeatAt?: number | null
  /** Lease expiry timestamp, when a record is available. */
  expiresAt?: number | null
  /** Durable cancellation reason, when one exists. */
  cancellationReason?: string | null
  /** Why the control record is unavailable, for pre-integration history. */
  reason?: string
}

/** Stable machine-readable workflow control status. */
interface WorkflowStatusReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'status'
  /** Profile whose persistence configuration was used. */
  profile: string
  /** Persistence provider used by the storage-only tree. */
  backend: 'jsonl'
  /** Session-log lifecycle projection. */
  workflow: WorkflowRunSummary
  /** Host-only control projection. */
  control?: WorkflowControlStatus
  /** Session-level projection issues, when present. */
  issues?: readonly WorkflowSessionIssue[]
}

/** Stable machine-readable workflow cancellation request. */
interface WorkflowCancelReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Operation name for consumers that combine reports. */
  operation: 'cancel'
  /** Profile whose persistence configuration was used. */
  profile: string
  /** Parent durable session id. */
  session: string
  /** Workflow run id selected by the caller. */
  run: string
  /** Host-only control id selected from the run-start event. */
  controlId: string
  /** Resulting durable control state. */
  state: WorkflowControlStateLike
  /** Whether cancellation is durably pending after this request. */
  requested: boolean
  /** Durable reason stored on the record. */
  reason: string | null
}

/** Stable machine-readable CLI version output. */
interface VersionReport {
  /** Report format version. */
  schemaVersion: typeof REPORT_VERSION
  /** Installed CLI package version. */
  version: string
}

interface SessionHeaderLike {
  version: number
  id: string
  createdAt: number
  cwd?: string
  parentSession?: string
  seedLength?: number
  origin?: 'subagent'
  delegationDepth?: number
  agentPreset?: string
}

interface SessionEventLike {
  seq: number
  time: number
  type: string
  data: unknown
}

interface SessionInspectionLike {
  meta: SessionHeaderLike
  events: readonly SessionEventLike[]
}

interface SessionPersistenceLike {
  list(signal?: AbortSignal): Promise<readonly SessionHeaderLike[]>
  inspect(id: string, signal?: AbortSignal): Promise<SessionInspectionLike>
  readonly supportsRawArtifacts: boolean
  delete(id: string, signal?: AbortSignal): Promise<boolean>
  readRaw(id: string, signal?: AbortSignal): Promise<{
    readonly meta: SessionHeaderLike
    readonly filename: string
    readonly content: string
  } | undefined>
}

/** Durable workflow-control states understood by the storage-only CLI. */
type WorkflowControlStateLike =
  | 'queued'
  | 'admitted'
  | 'running'
  | 'cancelling'
  | 'settled'
  | 'interrupted'
  | 'unsafe-resume'

/** Minimal validated workflow-control record projected by the provider. */
interface WorkflowControlRecordLike {
  id: string
  state: WorkflowControlStateLike
  ownerId: string | null
  leaseId: string | null
  generation: number
  acquiredAt: number | null
  expiresAt: number | null
  heartbeatAt: number | null
  attempts: number
  maxAttempts: number
  cancellationReason: string | null
  result: unknown
}

/** Storage-only registry face used by workflow status and cancellation. */
interface WorkflowControlRegistryLike {
  list(): Promise<readonly WorkflowControlRecordLike[]>
  requestCancel(id: string, reason?: string): Promise<WorkflowControlRecordLike>
}

interface AgentPresetLike {
  id: string
  trust: 'system' | 'user'
  path: string
  name?: string
  description?: string
  order?: number
  broken?: string
}

interface AgentPresetsLike {
  readonly defaultId: string
  readonly authorable: boolean
  list(): Promise<readonly AgentPresetLike[]>
  resolve(id?: string): Promise<AgentPresetLike>
  read(id: string): Promise<string>
  copy(from: string, id: string, name?: string): Promise<void>
  remove(id: string): Promise<void>
}

interface ReadOnlyProfile {
  name: string
  dir: string
  layers: readonly { packageName: string; packageDir: string; patches: readonly PatchOptions[] }[]
  entries: readonly EntryOptions[]
  warnings: readonly string[]
}

interface ProfileManifestSlice {
  dsh?: {
    profile?: { bundles?: unknown }
    bundle?: { patch?: unknown }
  }
}

/** Return the non-sensitive symbolic home label used by other CLI reports. */
function homeLabel(): string {
  return process.env.DSH_HOME === undefined || process.env.DSH_HOME.trim().length === 0
    ? '~/.dsh'
    : '$DSH_HOME'
}

/** Read a manifest's bundle list and fail with a profile-specific diagnostic. */
function readBundleNames(manifest: ProfileManifestSlice, path: string): string[] {
  const value: unknown = manifest.dsh?.profile?.bundles
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new Error(`${NAME}: profile manifest ${path} has an invalid dsh.profile.bundles list`)
  }
  const bundles = value.filter((bundle: unknown): bundle is string => typeof bundle === 'string' && bundle.length > 0)
  if (bundles.length !== value.length) {
    throw new Error(`${NAME}: profile manifest ${path} has an invalid dsh.profile.bundles list`)
  }
  return bundles
}

/** Read one manifest without following a profile symlink or changing files. */
function readProfileSummary(name: string, dir: string): ProfileSummary {
  const base = {
    name,
    path: dir,
    bundles: [] as readonly string[],
    patch: existsSync(join(dir, PROFILE_PATCH_FILENAME)),
    workspace: existsSync(join(dir, 'pnpm-workspace.yaml')),
  }
  let stat
  try {
    stat = lstatSync(dir)
  } catch (error) {
    return { ...base, status: 'invalid', detail: `cannot inspect profile directory: ${String(error)}` }
  }
  if (!stat.isDirectory()) {
    return { ...base, status: 'invalid', detail: 'profile entry is not a directory' }
  }
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    return { ...base, status: 'incomplete', detail: 'package.json is absent' }
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ProfileManifestSlice | null
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
      return { ...base, status: 'invalid', detail: 'package.json does not contain a JSON object' }
    }
    return { ...base, status: 'ready', bundles: readBundleNames(manifest, manifestPath) }
  } catch (error) {
    return { ...base, status: 'invalid', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** Discover profile directories without initialization, healing, or patch parsing. */
export function collectProfileList(): ProfileListReport {
  const profilesDir = join(resolveDshHome(), PROFILES_DIR)
  if (!existsSync(profilesDir)) {
    return { schemaVersion: REPORT_VERSION, home: homeLabel(), profilesDirectory: false, profiles: [] }
  }
  let stat
  try {
    stat = lstatSync(profilesDir)
  } catch (error) {
    throw new Error(`${NAME}: cannot inspect profiles directory ${profilesDir}: ${String(error)}`)
  }
  if (!stat.isDirectory()) throw new Error(`${NAME}: profiles path ${profilesDir} is not a directory`)
  let entries
  try {
    entries = readdirSync(profilesDir, { withFileTypes: true })
  } catch (error) {
    throw new Error(`${NAME}: cannot list profiles directory ${profilesDir}: ${String(error)}`)
  }
  const profiles = entries
    .filter(entry => entry.name !== RESERVED_PROFILE_DIRECTORY)
    .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
    .map(entry => readProfileSummary(entry.name, join(profilesDir, entry.name)))
    .sort((left, right) => left.name.localeCompare(right.name))
  return { schemaVersion: REPORT_VERSION, home: homeLabel(), profilesDirectory: true, profiles }
}

/** Render one profile listing and return an operational exit code. */
export function runProfileList(invocation: Extract<DshInvocation, { mode: 'profile-list' }>): number {
  try {
    const report = collectProfileList()
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh profile list — ${report.home}\n`)
      if (report.profiles.length === 0) {
        process.stdout.write('no profiles found; review a package, then use "dsh plugin --profile <name> add <package> --yes" to create one\n')
      } else {
        for (const profile of report.profiles) {
          const detail = profile.detail === undefined ? '' : ` — ${profile.detail}`
          process.stdout.write(`${profile.status.padEnd(10)} ${profile.name}${detail}\n`)
        }
      }
      process.stdout.write(`summary: ${report.profiles.length} profile(s) discovered\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('profile list', error, 'runtime', invocation.json)
  }
}

/** Render one profile's existing diagnostic report and return its status. */
export function runProfileInspect(invocation: Extract<DshInvocation, { mode: 'profile-inspect' }>): number {
  try {
    const report = collectDoctorReport(invocation.profile)
    const checks = report.checks.filter(check => check.id.startsWith('profile.'))
    const errors = checks.filter(check => check.severity === 'error').length
    const missing = report.profile?.exists === false
    const result = {
      schemaVersion: REPORT_VERSION,
      operation: invocation.operation,
      profile: report.profile,
      valid: errors === 0 && !missing,
      checks,
      summary: checks.reduce((summary, check) => {
        summary[check.severity] += 1
        return summary
      }, { ok: 0, warn: 0, error: 0 }),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(result)}\n`)
    } else {
      process.stdout.write(`dsh profile ${invocation.operation} ${JSON.stringify(invocation.profile)}\n`)
      process.stdout.write(`path: ${report.profile?.path ?? '<invalid>'}\n`)
      process.stdout.write(`status: ${result.valid ? 'valid' : 'invalid'}\n`)
      for (const check of checks) {
        process.stdout.write(`${check.severity.toUpperCase().padEnd(5)} ${check.label}: ${check.detail}\n`)
        if (check.remedy !== undefined) process.stdout.write(`      remedy: ${check.remedy}\n`)
      }
      process.stdout.write(`next: ${result.valid ? 'dsh session list --profile ' + invocation.profile : 'repair the profile, then rerun validation'}\n`)
    }
    return result.valid ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure(`profile ${invocation.operation}`, error, 'runtime', invocation.json)
  }
}

/** Resolve an existing profile's bundle and user layers without initializing it. */
function readOnlyProfile(name: string): ReadOnlyProfile {
  const dir = resolveProfileDir(name)
  if (!existsSync(dir)) {
    throw new Error(`${NAME}: profile ${JSON.stringify(name)} does not exist; operational commands never initialize profiles`)
  }
  const dirStat = lstatSync(dir)
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) {
    throw new Error(`${NAME}: profile ${JSON.stringify(name)} must be an existing real directory for operational inspection`)
  }
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`${NAME}: profile ${JSON.stringify(name)} has no package.json; operational commands never initialize profiles`)
  }
  const manifest = readProfileManifest(NAME, dir) as ProfileManifestSlice
  const bundleNames = readBundleNames(manifest, manifestPath)
  const layers = bundleNames.map((packageName) => {
    const packageDir = resolveBundleDir(NAME, packageName, INSTALL_ANCHOR, dir)
    const bundleManifest = readProfileManifest(NAME, packageDir) as ProfileManifestSlice
    const patch = bundleManifest.dsh?.bundle?.patch
    if (typeof patch !== 'string' || patch.length === 0) {
      throw new Error(`${NAME}: profile bundle ${JSON.stringify(packageName)} declares no dsh.bundle patch`)
    }
    return { packageName, packageDir, patches: loadOverlayPatches(NAME, join(packageDir, patch)) }
  })
  const profilePatch = join(dir, PROFILE_PATCH_FILENAME)
  const homePatch = homePatchPath()
  const warnings: string[] = []
  const entries = composeEntries([
    layers.flatMap(layer => layer.patches),
    loadOptionalPatches(NAME, profilePatch) ?? [],
    loadOptionalPatches(NAME, homePatch) ?? [],
  ], (message) => { warnings.push(message) })
  return { name, dir, layers, entries, warnings }
}

/** Whether a composed entry is the Typert registry required by SessionStore. */
function isTypertEntry(entry: EntryOptions): boolean {
  return entry.disabled !== true
    && (entry.id === 'typert' || entry.name === '@deepseek-ai/dsh-typert-registry')
}

/** Whether a composed entry is the core in-memory session service. */
function isSessionEntry(entry: EntryOptions): boolean {
  return entry.disabled !== true
    && (entry.id === 'session' || entry.name === '@deepseek-ai/dsh-session')
}

/** Whether a composed entry declares a known session-persistence provider. */
function isPersistenceEntry(entry: EntryOptions): boolean {
  return entry.disabled !== true
    && (entry.id === 'persistence'
      || entry.id.startsWith('session-persistence')
      || entry.name.includes('/dsh-session-persistence-'))
}

/** Whether a composed entry exposes the durable workflow-control registry. */
function isWorkflowControlEntry(entry: EntryOptions): boolean {
  return entry.disabled !== true
    && (entry.id === 'workflow-control-file'
      || entry.id === 'workflow-controls'
      || entry.name === '@deepseek-ai/dsh-workflow-control-file')
}

/** Resolve one package or file entry to a file URL for the temporary tree. */
function resolveEntryName(
  name: string,
  profile: ReadOnlyProfile,
): string {
  if (name.startsWith('file://')) return name
  if (isAbsolute(name)) return pathToFileURL(name).href
  if (name.startsWith('.') || name.startsWith('..')) {
    const candidates = [profile.dir, ...profile.layers.map(layer => layer.packageDir)]
      .map(dir => resolve(dir, name))
      .filter(candidate => existsSync(candidate))
    const candidate = candidates[0]
    if (candidate !== undefined) return pathToFileURL(candidate).href
  } else {
    const anchors = [
      join(profile.dir, 'package.json'),
      INSTALL_ANCHOR,
      ...profile.layers.map(layer => join(layer.packageDir, 'package.json')),
    ]
    for (const anchor of anchors) {
      try {
        return pathToFileURL(createRequire(anchor).resolve(name)).href
      } catch {
        // A source checkout can have the tsc artifact but not the tsdown
        // facade. Resolve the package manifest first, then use that existing
        // artifact rather than silently switching to a different provider.
        try {
          const manifest = createRequire(anchor).resolve(`${name}/package.json`)
          const packageDir = dirname(manifest)
          for (const relative of ['lib/index.js', 'lib/types/index.js', 'src/index.ts']) {
            const candidate = join(packageDir, relative)
            if (existsSync(candidate)) return pathToFileURL(candidate).href
          }
        } catch {
          // The next resolution anchor is the profile's existing module graph.
        }
      }
    }
  }
  throw new Error(`${NAME}: cannot resolve storage plugin ${JSON.stringify(name)} from profile ${JSON.stringify(profile.name)}; build or install the declared provider before retrying`)
}

/** Select only the existing storage graph and make its module imports self-contained. */
function storageEntries(profile: ReadOnlyProfile): EntryOptions[] {
  const typert = profile.entries.filter(isTypertEntry)
  const session = profile.entries.filter(isSessionEntry)
  const persistence = profile.entries.filter(isPersistenceEntry)
  if (typert.length !== 1 || session.length !== 1 || persistence.length !== 1) {
    throw new Error(
      `${NAME}: profile ${JSON.stringify(profile.name)} does not expose exactly one enabled typert, session, and session-persistence provider; `
      + 'session commands refuse to guess a storage graph or report an empty result',
    )
  }
  const provider = persistence[0]
  if (provider === undefined) {
    throw new Error(`${NAME}: session persistence provider disappeared while composing the profile`)
  }
  if (provider.name !== '@deepseek-ai/dsh-session-persistence-jsonl') {
    throw new Error(
      `${NAME}: read-only session commands currently support only @deepseek-ai/dsh-session-persistence-jsonl; `
      + `profile ${JSON.stringify(profile.name)} selects ${JSON.stringify(provider.name)}`,
    )
  }
  const workflowControls = profile.entries.filter(isWorkflowControlEntry)
  if (workflowControls.length > 1) {
    throw new Error(
      `${NAME}: profile ${JSON.stringify(profile.name)} exposes more than one enabled workflow-control provider; `
      + 'workflow commands refuse to guess which control records are authoritative',
    )
  }
  const workflowControl = workflowControls[0]
  if (workflowControl !== undefined && workflowControl.name !== '@deepseek-ai/dsh-workflow-control-file') {
    throw new Error(
      `${NAME}: workflow commands currently support only @deepseek-ai/dsh-workflow-control-file; `
      + `profile ${JSON.stringify(profile.name)} selects ${JSON.stringify(workflowControl.name)}`,
    )
  }
  return [...typert, ...session, ...persistence, ...workflowControl === undefined ? [] : [workflowControl]].map(entry => ({
    ...entry,
    name: resolveEntryName(entry.name, profile),
  }))
}

/** Whether a composed row is the existing agent-preset registry. */
function isAgentPresetsEntry(entry: EntryOptions): boolean {
  return entry.disabled !== true
    && (entry.id === 'agent-presets' || entry.name === '@deepseek-ai/dsh-agent-presets')
}

/** Select the existing agent-preset service and add the CLI's shipped root. */
function agentPresetsEntries(profile: ReadOnlyProfile, includeSettings: boolean): EntryOptions[] {
  const rows = profile.entries.filter(isAgentPresetsEntry)
  if (rows.length !== 1) {
    throw new Error(
      `${NAME}: profile ${JSON.stringify(profile.name)} does not expose exactly one enabled agent-presets service; `
      + 'agent commands refuse to invent a roster or inspect a different profile',
    )
  }
  const row = rows[0]
  if (row === undefined) throw new Error(`${NAME}: agent-presets row disappeared while composing the profile`)
  const config: unknown = row.config
  if (config !== undefined && (config === null || typeof config !== 'object' || Array.isArray(config))) {
    throw new Error(`${NAME}: profile ${JSON.stringify(profile.name)} has an invalid agent-presets configuration`)
  }
  const agentEntry: EntryOptions = {
    ...row,
    name: resolveEntryName(row.name, profile),
    config: {
      ...(config as Record<string, unknown> | undefined),
      roots: [{ path: SHIPPED_PRESET_ROOT, trust: 'system' }],
    },
  }
  if (!includeSettings) return [agentEntry]
  const settings = profile.entries.filter(entry => entry.disabled !== true
    && (entry.id === 'settings' || entry.name === '@deepseek-ai/dsh-settings-file'))
  if (settings.length > 1) {
    throw new Error(`${NAME}: profile ${JSON.stringify(profile.name)} exposes more than one enabled settings service; agent removal refuses to guess which default to clear`)
  }
  const settingsEntry = settings[0]
  return settingsEntry === undefined
    ? [agentEntry]
    : [{ ...settingsEntry, name: resolveEntryName(settingsEntry.name, profile) }, agentEntry]
}

/** Create the disposable root file used only to host the selected service graph. */
function createTemporaryRoot(): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-session-cli-'))
  const path = join(dir, 'cordis.yml')
  writeFileSync(path, '[]\n', { mode: 0o600 })
  return { dir, path }
}

/** Dispose a storage-only context and always attempt to remove its private root. */
async function cleanupTemporaryRoot(ctx: Context | undefined, dir: string): Promise<void> {
  let disposeError: unknown
  try {
    if (ctx !== undefined) await ctx.fiber.dispose()
  } catch (error: unknown) {
    disposeError = error
  }
  let removeError: unknown
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch (error: unknown) {
    removeError = error
  }
  if (disposeError !== undefined && removeError !== undefined) {
    throw new AggregateError([disposeError, removeError], 'dsh: temporary operational root cleanup failed')
  }
  if (disposeError !== undefined) throw new Error('dsh: temporary operational context disposal failed', { cause: disposeError })
  if (removeError !== undefined) throw new Error('dsh: temporary operational root removal failed', { cause: removeError })
}

/** Run one operation against the profile's existing JSONL persistence service. */
async function withPersistence<T>(
  profileName: string,
  operation: (persistence: SessionPersistenceLike, controls?: WorkflowControlRegistryLike) => Promise<T>,
): Promise<T> {
  const profile = readOnlyProfile(profileName)
  const root = createTemporaryRoot()
  let ctx: Context | undefined
  try {
    for (const warning of profile.warnings) {
      process.stderr.write(`${NAME} session: warning: ${warning}\n`)
    }
    ctx = await boot(`${NAME} session`, root.path, [{ insert: storageEntries(profile) }])
    const persistence = ctx.get('sessionPersistence') as SessionPersistenceLike | undefined
    if (persistence === undefined) {
      throw new Error(`${NAME}: storage-only boot completed without ctx.sessionPersistence; refusing to report session state`)
    }
    const controls = ctx.get('workflowControlRegistry') as WorkflowControlRegistryLike | undefined
    return await operation(persistence, controls)
  } finally {
    await cleanupTemporaryRoot(ctx, root.dir)
  }
}

/** Run one operation against the existing agent-preset registry only. */
async function withAgentPresets<T>(
  profileName: string,
  operation: (presets: AgentPresetsLike) => Promise<T>,
  includeSettings = false,
): Promise<T> {
  const profile = readOnlyProfile(profileName)
  const root = createTemporaryRoot()
  let ctx: Context | undefined
  try {
    for (const warning of profile.warnings) {
      process.stderr.write(`${NAME} agent: warning: ${warning}\n`)
    }
    ctx = await boot(`${NAME} agent`, root.path, [{ insert: agentPresetsEntries(profile, includeSettings) }])
    const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined
    if (presets === undefined) {
      throw new Error(`${NAME}: agent-only boot completed without ctx.agentPresets; refusing to report agent state`)
    }
    return await operation(presets)
  } finally {
    await cleanupTemporaryRoot(ctx, root.dir)
  }
}

/** Keep only the public session-header fields in a stable report. */
function sessionSummary(header: SessionHeaderLike): SessionSummary {
  return {
    id: header.id,
    createdAt: header.createdAt,
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
    ...(header.parentSession === undefined ? {} : { parentSession: header.parentSession }),
    ...(header.seedLength === undefined ? {} : { seedLength: header.seedLength }),
    ...(header.origin === undefined ? {} : { origin: header.origin }),
    ...(header.delegationDepth === undefined ? {} : { delegationDepth: header.delegationDepth }),
    ...(header.agentPreset === undefined ? {} : { agentPreset: header.agentPreset }),
  }
}

/** Sort persistence output independently of a backend's directory order. */
function sortSessions(headers: readonly SessionHeaderLike[]): SessionSummary[] {
  return headers
    .map(sessionSummary)
    .sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id))
}

/** Render a durable-session listing through the existing persistence service. */
export async function runSessionList(invocation: Extract<DshInvocation, { mode: 'session-list' }>): Promise<number> {
  try {
    const sessions = await withPersistence(invocation.profile, async persistence => sortSessions(await persistence.list()))
    const report: SessionListReport = {
      schemaVersion: REPORT_VERSION,
      profile: invocation.profile,
      backend: 'jsonl',
      sessions,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh session list — profile ${invocation.profile} — JSONL persistence\n`)
      if (sessions.length === 0) {
        process.stdout.write('no durable sessions found\n')
      } else {
        for (const session of sessions) {
          process.stdout.write(`${session.id}  ${new Date(session.createdAt).toISOString()}\n`)
        }
      }
      process.stdout.write(`summary: ${sessions.length} durable session(s)\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('session list', error, 'runtime', invocation.json)
  }
}

/** Render a non-mutating durable-session inspection through the existing service. */
export async function runSessionInspect(invocation: Extract<DshInvocation, { mode: 'session-inspect' }>): Promise<number> {
  try {
    const inspected = await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
    const counts = new Map<string, number>()
    for (const event of inspected.events) counts.set(event.type, (counts.get(event.type) ?? 0) + 1)
    const eventTypes = [...counts].map(([type, count]) => ({ type, count }))
    const report: SessionInspectReport = {
      schemaVersion: REPORT_VERSION,
      profile: invocation.profile,
      backend: 'jsonl',
      session: { ...sessionSummary(inspected.meta), version: inspected.meta.version },
      eventCount: inspected.events.length,
      lastSeq: inspected.events.at(-1)?.seq ?? null,
      eventTypes,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh session inspect ${JSON.stringify(invocation.session)} — profile ${invocation.profile}\n`)
      process.stdout.write(`created: ${new Date(report.session.createdAt).toISOString()}\n`)
      process.stdout.write(`events: ${report.eventCount}; last sequence: ${report.lastSeq ?? 'none'}\n`)
      process.stdout.write(`types: ${eventTypes.map(item => `${item.type}=${item.count}`).join(', ') || 'none'}\n`)
      process.stdout.write('next: use the normal profile resume surface for an agent operation; this command never repairs or resumes a session\n')
    }
    return 0
  } catch (error) {
    return operationalFailure('session inspect', error, 'runtime', invocation.json)
  }
}

/** Project durable quality runs without mutating, repairing, or resuming a session. */
export async function runSessionQuality(invocation: Extract<DshInvocation, { mode: 'session-quality' }>): Promise<number> {
  try {
    const inspected = await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
    const artifactRoot = inspected.meta.cwd ?? process.cwd()
    const verifier = new FileArtifactVerifier(artifactRoot)
    const snapshots = projectQualityEvents(
      inspected.events as unknown as SessionEvent[],
      { artifactRoot },
    )
    const runs = snapshots.map(snapshot => projectQualitySnapshot(snapshot, verifier))
    const status: QualityProjectionStatus = runs.length === 0
      ? 'not-run'
      : runs.some(run => run.status === 'inconclusive')
        ? 'inconclusive'
        : runs.some(run => run.status === 'incomplete') ? 'incomplete' : 'complete'
    const report: SessionQualityReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'quality',
      profile: invocation.profile,
      backend: 'jsonl',
      session: { ...sessionSummary(inspected.meta), version: inspected.meta.version },
      status,
      runs,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh session quality ${JSON.stringify(invocation.session)} — profile ${invocation.profile}\n`)
      process.stdout.write(`status: ${status}\n`)
      if (runs.length === 0) {
        process.stdout.write('no quality runs found\n')
      } else {
        for (const run of runs) {
          const score = run.qualityScore === null ? 'n/a' : String(run.qualityScore)
          process.stdout.write(`${String(run.runId)}  ${run.status}  ${run.verdict ?? 'no verdict'}  score=${score}\n`)
          process.stdout.write(`evidence: ${run.evidenceCoverage === null ? 'n/a' : String(run.evidenceCoverage)}; stale=${run.staleEvidenceCount}; open-conflicts=${run.openConflictCount}; attestation=${run.attestation === null ? 'missing' : 'present'}\n`)
          if (run.blockers.length > 0) process.stdout.write(`blockers: ${run.blockers.join('; ')}\n`)
          process.stdout.write(`next: ${run.nextAction}\n`)
        }
      }
    }
    return CLI_EXIT_CODES.success
  } catch (error) {
    return operationalFailure('session quality', error, 'validation', invocation.json)
  }
}

/** Preview a durable-session deletion and refuse unsafe cross-process JSONL mutation. */
export async function runSessionDelete(invocation: Extract<DshInvocation, { mode: 'session-delete' }>): Promise<number> {
  if (!invocation.yes && invocation.dryRun !== true) {
    return writeRefusal({
      schemaVersion: REPORT_VERSION,
      operation: 'delete',
      profile: invocation.profile,
      target: invocation.session,
      supported: true,
      confirmed: false,
      ...(invocation.noInput === true ? { noInput: true } : {}),
      reason: 'deleting a durable session is destructive and requires explicit --yes',
      next: `rerun with --yes after checking "dsh session inspect ${invocation.session} --profile ${invocation.profile}"; use --dry-run to preview without writing`,
    }, invocation.json, 'session delete')
  }
  if (invocation.dryRun !== true) {
    return writeRefusal({
      schemaVersion: REPORT_VERSION,
      operation: 'delete',
      profile: invocation.profile,
      session: invocation.session,
      supported: false,
      reason: 'the JSONL CLI context cannot prove that another process is not still writing this session; deleting here could recreate or truncate a live artifact',
      next: 'use --dry-run for a non-mutating check; deletion requires an owner-aware persistence service with cross-process writer fencing',
    }, invocation.json, 'session delete')
  }
  try {
    await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
    const preview: SessionDeleteReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'delete',
      profile: invocation.profile,
      backend: 'jsonl',
      deleted: invocation.session,
      dryRun: true,
      changed: false,
    }
    if (invocation.json) process.stdout.write(`${JSON.stringify(preview)}\n`)
    else process.stdout.write(`dsh session delete: would delete durable session ${JSON.stringify(invocation.session)} from profile ${invocation.profile}\n`)
    return CLI_EXIT_CODES.success
  } catch (error) {
    return operationalFailure('session delete', error, 'runtime', invocation.json)
  }
}

/** Export one session in a payload-free safe, diagnostic, or acknowledged raw mode. */
export async function runSessionExport(invocation: Extract<DshInvocation, { mode: 'session-export' }>): Promise<number> {
  const format: SessionExportFormat = invocation.exportFormat ?? 'safe'
  if (format === 'raw' && invocation.acknowledgeRaw !== true) {
    return operationalFailure(
      'session export',
      new Error('raw session export requires explicit --ack-raw acknowledgement'),
      'security',
      invocation.json,
    )
  }
  try {
    if (format !== 'raw') {
      const inspected = await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
      const counts = new Map<string, number>()
      for (const event of inspected.events) counts.set(event.type, (counts.get(event.type) ?? 0) + 1)
      const eventTypes = [...counts].map(([type, count]) => ({ type, count }))
      const report: SessionSafeExportReport = {
        schemaVersion: REPORT_VERSION,
        operation: 'export',
        profile: invocation.profile,
        backend: 'jsonl',
        format,
        session: { ...sessionSummary(inspected.meta), version: inspected.meta.version },
        eventCount: inspected.events.length,
        lastSeq: inspected.events.at(-1)?.seq ?? null,
        eventTypes,
        ...(format === 'diagnostic' ? {
          events: inspected.events.map(event => ({ seq: event.seq, time: event.time, type: event.type })),
        } : {}),
        payloads: 'omitted',
      }
      if (invocation.json) process.stdout.write(`${JSON.stringify(report)}\n`)
      else {
        process.stdout.write(`dsh session export ${JSON.stringify(invocation.session)} — ${format} mode\n`)
        process.stdout.write(`events: ${report.eventCount}; last sequence: ${report.lastSeq ?? 'none'}\n`)
        process.stdout.write(`types: ${eventTypes.map(item => `${item.type}=${item.count}`).join(', ') || 'none'}\n`)
        if (format === 'diagnostic') process.stdout.write(`timeline entries: ${report.events?.length ?? 0}\n`)
        process.stdout.write('payloads: omitted\n')
      }
      return CLI_EXIT_CODES.success
    }
    const artifact = await withPersistence(invocation.profile, async (persistence) => {
      if (!persistence.supportsRawArtifacts) {
        throw new Error('the selected persistence backend does not expose raw artifacts; export refuses to reconstruct one')
      }
      return await persistence.readRaw(invocation.session)
    })
    if (artifact === undefined) throw new Error(`session ${JSON.stringify(invocation.session)} was not found`)
    if (invocation.json) {
      const report: SessionRawExportReport = {
        schemaVersion: REPORT_VERSION,
        operation: 'export',
        profile: invocation.profile,
        backend: 'jsonl',
        format: 'raw',
        acknowledged: true,
        session: { ...sessionSummary(artifact.meta), version: artifact.meta.version },
        filename: artifact.filename,
        content: artifact.content,
      }
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stderr.write('dsh session export: raw transcript acknowledged with --ack-raw; protect the output as sensitive data\n')
      process.stdout.write(artifact.content)
    }
    return 0
  } catch (error) {
    return operationalFailure('session export', error, 'runtime', invocation.json)
  }
}

/** Verify one durable session using the persistence service's non-mutating inspector. */
export async function runSessionVerify(invocation: Extract<DshInvocation, { mode: 'session-verify' }>): Promise<number> {
  try {
    const inspected = await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
    const report: SessionVerifyReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'verify',
      profile: invocation.profile,
      backend: 'jsonl',
      session: invocation.session,
      valid: true,
      eventCount: inspected.events.length,
      lastSeq: inspected.events.at(-1)?.seq ?? null,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh session verify ${JSON.stringify(invocation.session)} — valid logical JSONL session\n`)
      process.stdout.write(`events: ${report.eventCount}; last sequence: ${report.lastSeq ?? 'none'}\n`)
      process.stdout.write('note: verification is read-only and does not repair a torn tail\n')
    }
    return 0
  } catch (error) {
    if (invocation.json) {
      const code = classifyCliError(error, 'validation')
      const report: SessionVerifyReport = {
        schemaVersion: REPORT_VERSION,
        operation: 'verify',
        profile: invocation.profile,
        backend: 'jsonl',
        session: invocation.session,
        valid: false,
        detail: errorDetail(error),
        error: { category: categoryForCode(code), code, message: errorDetail(error) },
      }
      process.stdout.write(`${JSON.stringify(report)}\n`)
      return code
    }
    return operationalFailure('session verify', error, 'validation', invocation.json)
  }
}

/** Project only event identity into a compact, non-mutating session timeline. */
export async function runSessionTimeline(invocation: Extract<DshInvocation, { mode: 'session-timeline' }>): Promise<number> {
  try {
    const inspected = await withPersistence(invocation.profile, persistence => persistence.inspect(invocation.session))
    const events = inspected.events.map(event => ({ seq: event.seq, time: event.time, type: event.type }))
    const report: SessionTimelineReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'timeline',
      profile: invocation.profile,
      backend: 'jsonl',
      session: { ...sessionSummary(inspected.meta), version: inspected.meta.version },
      events,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh session timeline ${JSON.stringify(invocation.session)} — profile ${invocation.profile}\n`)
      if (events.length === 0) {
        process.stdout.write('no events\n')
      } else {
        for (const event of events) {
          process.stdout.write(`${String(event.seq).padStart(6)}  ${new Date(event.time).toISOString()}  ${event.type}\n`)
        }
      }
      process.stdout.write(`summary: ${events.length} event(s); read-only projection\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('session timeline', error, 'runtime', invocation.json)
  }
}

/** Refuse session fork until a generic CLI parent-agent driver exists. */
export function runSessionFork(invocation: Extract<DshInvocation, { mode: 'session-fork' }>): number {
  return writeRefusal({
    schemaVersion: REPORT_VERSION,
    operation: 'fork',
    profile: invocation.profile,
    session: invocation.session,
    supported: false,
    reason: 'the CLI has no generic parent-agent driver for creating a fork; copying event files would bypass session services',
    next: 'use the host/API subagent fork surface or an existing profile-specific agent driver',
  }, invocation.json, 'session fork')
}

/** Refuse session resume until a generic CLI agent driver exists. */
export function runSessionResume(invocation: Extract<DshInvocation, { mode: 'session-resume' }>): number {
  return writeRefusal({
    schemaVersion: REPORT_VERSION,
    operation: 'resume',
    profile: invocation.profile,
    session: invocation.session,
    supported: false,
    reason: 'resuming a session requires a live agent composition, parent owner, and model route that this CLI command does not assemble',
    next: 'use the normal profile resume surface or the host/API session resume operation',
  }, invocation.json, 'session resume')
}

const WORKFLOW_RECORD_TYPES = new Set([
  'tool-workflow/run-start',
  'tool-workflow/agent-start',
  'tool-workflow/agent-end',
  'tool-workflow/run-end',
])

interface WorkflowAgentState {
  seq: number
  label: string
  phase?: string
  childId: string
  startedAt: number
  endedAt?: number
  outcome?: 'completed' | 'failed' | 'cancelled'
}

interface WorkflowRunState {
  id: string
  session: string
  name: string
  controlId?: string
  startedAt: number
  ownerTurnOpen: boolean
  ownerStepOpen: boolean
  interrupted: boolean
  endedAt?: number
  stopReason?: 'completed' | 'cancelled' | 'error'
  ended: boolean
  members: Map<number, WorkflowAgentState>
  events: WorkflowTimelineEvent[]
  violations: string[]
}

interface WorkflowSessionIssue {
  /** Durable session containing the malformed or orphaned record. */
  session: string
  /** Sequence of the offending session event. */
  seq: number
  /** Deterministic diagnostic for the record. */
  detail: string
}

/** Read-only workflow summaries and session-level projection issues. */
export interface WorkflowProjection {
  /** Workflow summaries in durable event order. */
  workflows: readonly WorkflowRunSummary[]
  /** Session-level issues that could not be attributed to one run. */
  issues: readonly WorkflowSessionIssue[]
}

interface WorkflowSessionProjection {
  runs: WorkflowRunState[]
  issues: WorkflowSessionIssue[]
}

/** Check a JSON payload before reading workflow record fields from it. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read a non-empty opaque id from a durable workflow record. */
function workflowString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Read a positive sequence number from a durable workflow record. */
function workflowSeq(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) > 0 ? value as number : undefined
}

/** Fold existing tool-workflow records without starting the workflow engine. */
function foldWorkflowSession(
  session: string,
  events: readonly SessionEventLike[],
  includeTimeline: boolean,
): WorkflowSessionProjection {
  const byId = new Map<string, WorkflowRunState>()
  const issues: WorkflowSessionIssue[] = []
  let turnOpen = false
  let stepOpen = false
  for (const event of events) {
    if (event.type === 'turn/start') {
      turnOpen = true
      stepOpen = false
    } else if (event.type === 'step/start') {
      stepOpen = true
    } else if (event.type === 'step/end') {
      for (const state of byId.values()) {
        if (!state.ended && state.ownerStepOpen) state.interrupted = true
      }
      stepOpen = false
    } else if (event.type === 'turn/end') {
      for (const state of byId.values()) {
        if (!state.ended && state.ownerTurnOpen) state.interrupted = true
      }
      stepOpen = false
      turnOpen = false
    }
    if (!event.type.startsWith('tool-workflow/')) continue
    const data = isRecord(event.data) ? { ...event.data } : {}
    const workflowEvent: WorkflowTimelineEvent | undefined = includeTimeline
      ? { seq: event.seq, time: event.time, type: event.type, data }
      : undefined
    if (!isRecord(event.data)) {
      issues.push({ session, seq: event.seq, detail: `event ${event.seq}: ${event.type} data must be a JSON object` })
      continue
    }
    const runId = workflowString(data.runId)
    if (runId === undefined) {
      issues.push({ session, seq: event.seq, detail: `event ${event.seq}: ${event.type} runId must be a non-empty string` })
      continue
    }
    if (!WORKFLOW_RECORD_TYPES.has(event.type)) {
      const state = byId.get(runId)
      if (workflowEvent !== undefined) state?.events.push(workflowEvent)
      issues.push({ session, seq: event.seq, detail: `event ${event.seq}: unknown tool-workflow event type ${event.type}` })
      continue
    }
    if (event.type === 'tool-workflow/run-start') {
      const existing = byId.get(runId)
      if (existing !== undefined) {
        existing.violations.push(`event ${event.seq}: workflow start repeats run ${JSON.stringify(runId)}`)
        if (workflowEvent !== undefined) existing.events.push(workflowEvent)
        continue
      }
      const name = workflowString(data.name)
      const controlId = data.controlId === undefined ? undefined : workflowString(data.controlId)
      const state: WorkflowRunState = {
        id: runId,
        session,
        name: name ?? '<invalid>',
        ...(controlId === undefined ? {} : { controlId }),
        startedAt: event.time,
        ownerTurnOpen: turnOpen,
        ownerStepOpen: stepOpen,
        interrupted: !turnOpen,
        ended: false,
        members: new Map(),
        events: workflowEvent === undefined ? [] : [workflowEvent],
        violations: [
          ...name === undefined ? [`event ${event.seq}: workflow name must be a non-empty string`] : [],
          ...data.controlId !== undefined && controlId === undefined
            ? [`event ${event.seq}: workflow controlId must be a non-empty string when present`]
            : [],
        ],
      }
      byId.set(runId, state)
      continue
    }

    const state = byId.get(runId)
    if (state === undefined) {
      issues.push({
        session,
        seq: event.seq,
        detail: `event ${event.seq}: ${event.type} references workflow run ${JSON.stringify(runId)} before a matching start`,
      })
      continue
    }
    if (workflowEvent !== undefined) state.events.push(workflowEvent)
    if (state.ended) {
      state.violations.push(`event ${event.seq}: ${event.type} appears after workflow end`)
      continue
    }
    if (event.type === 'tool-workflow/agent-start') {
      const seq = workflowSeq(data.seq)
      if (seq === undefined) {
        state.violations.push(`event ${event.seq}: agent sequence must be a positive safe integer`)
        continue
      }
      if (state.members.has(seq)) {
        state.violations.push(`event ${event.seq}: agent sequence ${seq} repeats`)
        continue
      }
      const label = typeof data.label === 'string' ? data.label : '<invalid>'
      if (typeof data.label !== 'string') state.violations.push(`event ${event.seq}: agent label must be a string`)
      const childId = workflowString(data.childId) ?? '<invalid>'
      if (workflowString(data.childId) === undefined) state.violations.push(`event ${event.seq}: child id must be a non-empty string`)
      const phase = data.phase
      if (phase !== undefined && typeof phase !== 'string') state.violations.push(`event ${event.seq}: agent phase must be a string when present`)
      state.members.set(seq, {
        seq,
        label,
        childId,
        startedAt: event.time,
        ...(typeof phase === 'string' ? { phase } : {}),
      })
      continue
    }
    if (event.type === 'tool-workflow/agent-end') {
      const seq = workflowSeq(data.seq)
      if (seq === undefined) {
        state.violations.push(`event ${event.seq}: agent sequence must be a positive safe integer`)
        continue
      }
      const member = state.members.get(seq)
      if (member === undefined) {
        state.violations.push(`event ${event.seq}: agent end has no matching start for sequence ${seq}`)
        continue
      }
      if (member.outcome !== undefined) {
        state.violations.push(`event ${event.seq}: agent sequence ${seq} ends more than once`)
        continue
      }
      const outcome = data.outcome
      if (outcome !== 'completed' && outcome !== 'failed' && outcome !== 'cancelled') {
        state.violations.push(`event ${event.seq}: agent outcome ${String(outcome)} is invalid`)
        continue
      }
      member.outcome = outcome
      member.endedAt = event.time
      continue
    }
    if (event.type === 'tool-workflow/run-end') {
      const stopReason = data.stopReason
      if (stopReason !== 'completed' && stopReason !== 'cancelled' && stopReason !== 'error') {
        state.violations.push(`event ${event.seq}: workflow stop reason ${String(stopReason)} is invalid`)
      } else {
        state.stopReason = stopReason
      }
      const open = [...state.members.values()].filter(member => member.outcome === undefined).map(member => member.seq)
      if (open.length > 0) state.violations.push(`event ${event.seq}: workflow end leaves agent sequence(s) open: ${open.join(', ')}`)
      state.ended = true
      state.endedAt = event.time
    }
  }
  return { runs: [...byId.values()], issues }
}

/** Project one session's workflow records without starting the workflow engine.
 * @param session - durable session id that owns the records.
 * @param events - session events, either a live prefix or an existing repaired view.
 * @returns workflow summaries and session-level projection issues.
 */
export function projectWorkflowSession(session: string, events: readonly SessionEventLike[]): WorkflowProjection {
  const projection = foldWorkflowSession(session, events, false)
  return {
    workflows: projection.runs.map(workflowSummary),
    issues: projection.issues,
  }
}

/** Return the externally visible status for one projected workflow run. */
function workflowStatus(state: WorkflowRunState): WorkflowRunStatus {
  if (state.stopReason !== undefined) return state.stopReason
  return state.interrupted || state.ended ? 'interrupted' : 'running'
}

/** Convert a mutable workflow projection into the public summary. */
function workflowSummary(state: WorkflowRunState): WorkflowRunSummary {
  let agentsCompleted = 0
  let agentsFailed = 0
  let agentsCancelled = 0
  let agentsOpen = 0
  for (const member of state.members.values()) {
    if (member.outcome === 'completed') agentsCompleted += 1
    else if (member.outcome === 'failed') agentsFailed += 1
    else if (member.outcome === 'cancelled') agentsCancelled += 1
    else agentsOpen += 1
  }
  return {
    id: state.id,
    session: state.session,
    name: state.name,
    ...(state.controlId === undefined ? {} : { controlId: state.controlId }),
    startedAt: state.startedAt,
    status: workflowStatus(state),
    ...(state.endedAt === undefined ? {} : { endedAt: state.endedAt }),
    ...(state.stopReason === undefined ? {} : { stopReason: state.stopReason }),
    agentsStarted: state.members.size,
    agentsCompleted,
    agentsFailed,
    agentsCancelled,
    agentsOpen,
  }
}

interface WorkflowCandidates {
  states: WorkflowRunState[]
  issues: WorkflowSessionIssue[]
}

/** Read workflow candidates and session-level projection issues from durable sessions. */
async function workflowCandidates(
  persistence: SessionPersistenceLike,
  sessionId?: string,
  includeTimeline = false,
): Promise<WorkflowCandidates> {
  const ids = sessionId === undefined
    ? (await persistence.list()).map(header => header.id)
    : [sessionId]
  const states: WorkflowRunState[] = []
  const issues: WorkflowSessionIssue[] = []
  for (const id of ids) {
    const inspected = await persistence.inspect(id)
    const projection = foldWorkflowSession(inspected.meta.id, inspected.events, includeTimeline)
    states.push(...projection.runs)
    issues.push(...projection.issues)
  }
  return { states, issues }
}

/** Render all durable workflow records found through session persistence. */
export async function runWorkflowList(invocation: Extract<DshInvocation, { mode: 'workflow-list' }>): Promise<number> {
  try {
    const workflows = await withPersistence(invocation.profile, async (persistence) => {
      const projection = await workflowCandidates(persistence, undefined, false)
      return {
        workflows: projection.states
          .map(workflowSummary)
          .sort((left, right) => right.startedAt - left.startedAt
            || left.session.localeCompare(right.session)
            || left.id.localeCompare(right.id)),
        issues: projection.issues,
      }
    })
    const report: WorkflowListReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'list',
      profile: invocation.profile,
      backend: 'jsonl',
      workflows: workflows.workflows,
      ...(workflows.issues.length === 0 ? {} : { issues: workflows.issues }),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh workflow list — profile ${invocation.profile}\n`)
      if (workflows.workflows.length === 0) process.stdout.write('no durable workflow records found\n')
      for (const workflow of workflows.workflows) {
        process.stdout.write(`${workflow.status.padEnd(9)} ${workflow.id}  ${workflow.name}  session=${workflow.session}\n`)
      }
      if (workflows.issues.length > 0) {
        for (const issue of workflows.issues) process.stdout.write(`issue: session=${issue.session} seq=${issue.seq} ${issue.detail}\n`)
      }
      process.stdout.write(`summary: ${workflows.workflows.length} workflow record(s); session-log projection only\n`)
    }
    return workflows.issues.length === 0 ? 0 : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure('workflow list', error, 'runtime', invocation.json)
  }
}

/** Resolve one workflow record across existing sessions, rejecting ambiguous ids. */
async function findWorkflow(
  persistence: SessionPersistenceLike,
  runId: string,
  sessionId?: string,
): Promise<{ state: WorkflowRunState; issues: WorkflowSessionIssue[] }> {
  const projection = await workflowCandidates(persistence, sessionId, true)
  const matches = projection.states.filter(candidate => candidate.id === runId)
  if (matches.length === 0) throw new Error(`workflow run ${JSON.stringify(runId)} was not found in the selected durable sessions`)
  if (matches.length > 1) throw new Error(`workflow run ${JSON.stringify(runId)} appears in more than one session; pass --session to select one`)
  const match = matches[0]
  if (match === undefined) throw new Error(`workflow run ${JSON.stringify(runId)} disappeared while reading session persistence`)
  return { state: match, issues: projection.issues.filter(issue => issue.session === match.session) }
}

/** Inspect one durable workflow record and expose its lifecycle records. */
export async function runWorkflowInspect(invocation: Extract<DshInvocation, { mode: 'workflow-inspect' }>): Promise<number> {
  try {
    const match = await withPersistence(invocation.profile, persistence => findWorkflow(persistence, invocation.run, invocation.session))
    const state = match.state
    const report: WorkflowInspectReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'inspect',
      profile: invocation.profile,
      backend: 'jsonl',
      workflow: workflowSummary(state),
      events: state.events,
      ...(match.issues.length === 0 ? {} : { issues: match.issues }),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      const workflow = workflowSummary(state)
      process.stdout.write(`dsh workflow inspect ${JSON.stringify(invocation.run)} — session ${state.session}\n`)
      process.stdout.write(`name: ${state.name}; status: ${workflow.status}\n`)
      for (const event of state.events) process.stdout.write(`${String(event.seq).padStart(6)}  ${new Date(event.time).toISOString()}  ${event.type}\n`)
      process.stdout.write('note: inspection reads durable tool-workflow records and does not resume or run them\n')
    }
    return 0
  } catch (error) {
    return operationalFailure('workflow inspect', error, 'runtime', invocation.json)
  }
}

/** Resolve the host-only control record paired by a tool-workflow start event. */
async function workflowControlStatus(
  state: WorkflowRunState,
  controls: WorkflowControlRegistryLike | undefined,
): Promise<WorkflowControlStatus | undefined> {
  const id = state.controlId
  if (id === undefined) return undefined
  if (controls === undefined) {
    return {
      id,
      available: false,
      reason: 'the selected profile has no durable workflow-control provider',
    }
  }
  const record = (await controls.list()).find(candidate => candidate.id === id)
  if (record === undefined) {
    return {
      id,
      available: false,
      reason: 'the control record is absent; the session event may have been copied without its host record',
    }
  }
  return {
    id,
    available: true,
    state: record.state,
    generation: record.generation,
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    ownerId: record.ownerId,
    heartbeatAt: record.heartbeatAt,
    expiresAt: record.expiresAt,
    cancellationReason: record.cancellationReason,
  }
}

/** Inspect the session projection and durable owner-control state together. */
export async function runWorkflowStatus(invocation: Extract<DshInvocation, { mode: 'workflow-status' }>): Promise<number> {
  try {
    const status = await withPersistence(invocation.profile, async (persistence, controls) => {
      const match = await findWorkflow(persistence, invocation.run, invocation.session)
      return {
        workflow: workflowSummary(match.state),
        control: await workflowControlStatus(match.state, controls),
        issues: match.issues,
      }
    })
    const report: WorkflowStatusReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'status',
      profile: invocation.profile,
      backend: 'jsonl',
      workflow: status.workflow,
      ...(status.control === undefined ? {} : { control: status.control }),
      ...(status.issues.length === 0 ? {} : { issues: status.issues }),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh workflow status ${JSON.stringify(invocation.run)} — session ${status.workflow.session}\n`)
      process.stdout.write(`workflow: ${status.workflow.status}; name: ${status.workflow.name}\n`)
      if (status.control === undefined) {
        process.stdout.write('control: unavailable (history predates durable workflow control)\n')
      } else if (!status.control.available) {
        process.stdout.write(`control: unavailable (${status.control.reason ?? 'record unavailable'})\n`)
      } else {
        process.stdout.write(`control: ${status.control.state}; generation=${status.control.generation}; heartbeat=${status.control.heartbeatAt ?? 'none'}\n`)
      }
    }
    return status.issues.length === 0 ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure('workflow status', error, 'runtime', invocation.json)
  }
}

/** Request durable cancellation without starting a live engine or claiming its lease. */
export async function runWorkflowCancel(invocation: Extract<DshInvocation, { mode: 'workflow-cancel' }>): Promise<number> {
  try {
    const cancellation = await withPersistence(invocation.profile, async (persistence, controls) => {
      const match = await findWorkflow(persistence, invocation.run, invocation.session)
      const controlId = match.state.controlId
      if (controlId === undefined) {
        throw new Error('the selected workflow has no durable control id; it was started before workflow control integration')
      }
      if (controls === undefined) {
        throw new Error('the selected profile has no durable workflow-control provider')
      }
      const after = await controls.requestCancel(controlId, invocation.reason)
      return { state: after, session: match.state.session, issues: match.issues }
    })
    const report: WorkflowCancelReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'cancel',
      profile: invocation.profile,
      session: cancellation.session,
      run: invocation.run,
      controlId: cancellation.state.id,
      state: cancellation.state.state,
      requested: cancellation.state.state === 'cancelling',
      reason: cancellation.state.cancellationReason,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh workflow cancel ${JSON.stringify(invocation.run)} — ${report.state}\n`)
      process.stdout.write(`control: ${report.controlId}; requested=${report.requested ? 'yes' : 'no'}; reason=${report.reason ?? 'none'}\n`)
      if (cancellation.issues.length > 0) {
        for (const issue of cancellation.issues) process.stdout.write(`issue: session=${issue.session} seq=${issue.seq} ${issue.detail}\n`)
      }
    }
    return cancellation.issues.length === 0 ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure('workflow cancel', error, 'runtime', invocation.json)
  }
}

/** Validate one durable workflow lifecycle record without starting its engine. */
export async function runWorkflowValidate(invocation: Extract<DshInvocation, { mode: 'workflow-validate' }>): Promise<number> {
  try {
    const match = await withPersistence(invocation.profile, persistence => findWorkflow(persistence, invocation.run, invocation.session))
    const state = match.state
    const detail = state.violations[0] ?? match.issues[0]?.detail
    const report: WorkflowValidateReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'validate',
      profile: invocation.profile,
      backend: 'jsonl',
      workflow: workflowSummary(state),
      valid: detail === undefined,
      ...(detail === undefined ? {} : { detail }),
      ...(match.issues.length === 0 ? {} : { issues: match.issues }),
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh workflow validate ${JSON.stringify(invocation.run)} — ${report.valid ? 'valid' : 'invalid'}\n`)
      process.stdout.write('validation: durable tool-workflow lifecycle records only; no script or model execution\n')
      if (report.detail !== undefined) process.stdout.write(`detail: ${report.detail}\n`)
    }
    return report.valid ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure('workflow validate', error, 'validation', invocation.json)
  }
}

/** Refuse standalone workflow execution because the existing engine requires a live parent agent. */
export function runWorkflowRun(invocation: Extract<DshInvocation, { mode: 'workflow-run' }>): number {
  void invocation.args
  return writeRefusal({
    schemaVersion: REPORT_VERSION,
    operation: 'run',
    profile: invocation.profile,
    ...(invocation.session === undefined ? {} : { session: invocation.session }),
    supported: false,
    reason: 'the existing workflow engine accepts a script only from a live parent agent; this CLI has no safe standalone parent or model driver',
    next: 'run an agent through its existing profile driver and invoke the model-facing workflow tool there',
  }, invocation.json, 'workflow run')
}

/** Print the installed version without importing a profile or provider. */
export function runVersion(invocation: Extract<DshInvocation, { mode: 'version' }>, version: string): number {
  if (invocation.json) {
    const report: VersionReport = { schemaVersion: REPORT_VERSION, version }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    process.stdout.write(`${version}\n`)
  }
  return 0
}

/** Project one preset's public roster fields into a stable CLI report. */
function agentPresetSummary(preset: AgentPresetLike, defaultId: string): AgentPresetSummary {
  return {
    id: preset.id,
    trust: preset.trust,
    isDefault: preset.id === defaultId,
    path: preset.path,
    ...(preset.name === undefined ? {} : { name: preset.name }),
    ...(preset.description === undefined ? {} : { description: preset.description }),
    ...(preset.order === undefined ? {} : { order: preset.order }),
    ...(preset.broken === undefined ? {} : { broken: preset.broken }),
  }
}

const AGENT_PRESET_ID = /^[a-z0-9][a-z0-9-]*$/

type AgentCopyInvocation = Extract<DshInvocation, { mode: 'agent-create' | 'agent-clone' }>

/** Copy one existing preset through the service's sole safe authoring method. */
async function runAgentCopy(invocation: AgentCopyInvocation, operation: 'create' | 'clone'): Promise<number> {
  const source = invocation.source
  if (!AGENT_PRESET_ID.test(invocation.preset)) {
    return operationalFailure(
      `agent ${operation}`,
      new Error(`preset id ${JSON.stringify(invocation.preset)} must match ${String(AGENT_PRESET_ID)}`),
      'validation',
      invocation.json,
    )
  }
  const displayName = invocation.name?.trim()
  if (invocation.name !== undefined && displayName === '') {
    return operationalFailure(`agent ${operation}`, new Error('--name must not be empty'), 'validation', invocation.json)
  }
  try {
    const result = await withAgentPresets(invocation.profile, async (presets) => {
      if (!presets.authorable) {
        throw new Error('the selected profile has no user-writable agent-preset root')
      }
      const sourcePreset = await presets.resolve(source)
      if ((await presets.list()).some(preset => preset.id === invocation.preset)) {
        throw new Error(`agent preset ${JSON.stringify(invocation.preset)} already exists; copy never overwrites`)
      }
      const base: AgentCopyReport = {
        schemaVersion: REPORT_VERSION,
        operation,
        profile: invocation.profile,
        source: sourcePreset.id,
        created: invocation.preset,
        ...(displayName === undefined ? {} : { name: displayName }),
        dryRun: invocation.dryRun,
        changed: false,
      }
      if (invocation.dryRun) return base
      if (!invocation.yes) {
        return {
          schemaVersion: REPORT_VERSION,
          operation,
          profile: invocation.profile,
          target: invocation.preset,
          source: sourcePreset.id,
          supported: true as const,
          confirmed: false as const,
          ...(invocation.noInput ? { noInput: true } : {}),
          reason: 'creating an agent preset copies a user-owned directory and requires explicit --yes',
          next: `rerun with --yes, or use --dry-run to preview copying ${sourcePreset.id} to ${invocation.preset}`,
        } satisfies ConfirmationRequiredReport
      }
      await presets.copy(sourcePreset.id, invocation.preset, displayName)
      return { ...base, changed: true }
    })
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(result)}\n`)
    } else if ('confirmed' in result) {
      process.stderr.write(`${NAME} agent ${operation}: confirmation required; no files were written\n`)
      process.stderr.write(`next: ${result.next}\n`)
    } else if (result.dryRun) {
      process.stdout.write(`dsh agent ${operation}: would copy ${result.source} to ${result.created}\n`)
    } else {
      process.stdout.write(`created user agent preset ${JSON.stringify(result.created)} from ${JSON.stringify(result.source)}\n`)
    }
    return 'confirmed' in result ? CLI_EXIT_CODES.validation : CLI_EXIT_CODES.success
  } catch (error) {
    return operationalFailure(`agent ${operation}`, error, 'runtime', invocation.json)
  }
}

/** Create a user preset by copying the roster default or an explicit source. */
export async function runAgentCreate(invocation: Extract<DshInvocation, { mode: 'agent-create' }>): Promise<number> {
  const source = invocation.source
  if (source === '') {
    return operationalFailure('agent create', new Error('--from must not be empty'), 'validation', invocation.json)
  }
  return await runAgentCopy(invocation, 'create')
}

/** Clone a named preset through the existing copy-only authoring API. */
export async function runAgentClone(invocation: Extract<DshInvocation, { mode: 'agent-clone' }>): Promise<number> {
  return await runAgentCopy(invocation, 'clone')
}

/** Refuse in-place editing because the existing service exposes no editor API. */
export function runAgentEdit(invocation: Extract<DshInvocation, { mode: 'agent-edit' }>): number {
  return writeRefusal({
    schemaVersion: REPORT_VERSION,
    operation: 'edit',
    profile: invocation.profile,
    target: invocation.preset,
    supported: false,
    reason: 'agent-presets exposes copy, read, and remove, but no in-place editor; the CLI will not invoke an arbitrary editor or accept unchecked composition text',
    next: `inspect with "dsh agent inspect ${invocation.preset} --profile ${invocation.profile} --json", edit the trusted file deliberately, then run validate`,
  }, invocation.json, 'agent edit')
}

/** Render the existing agent-preset registry without mounting any preset composition. */
export async function runAgentList(invocation: Extract<DshInvocation, { mode: 'agent-list' }>): Promise<number> {
  try {
    const result = await withAgentPresets(invocation.profile, async (presets) => {
      const defaultId = presets.defaultId
      return {
        defaultId,
        authorable: presets.authorable,
        presets: (await presets.list()).map(preset => agentPresetSummary(preset, defaultId)),
      }
    })
    const report: AgentListReport = { schemaVersion: REPORT_VERSION, profile: invocation.profile, ...result }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh agent list — profile ${invocation.profile}\n`)
      for (const preset of report.presets) {
        const status = preset.broken === undefined ? 'ready' : 'broken'
        const selected = preset.isDefault ? ' (default)' : ''
        process.stdout.write(`${status.padEnd(7)} ${preset.id}${selected} [${preset.trust}]\n`)
      }
      process.stdout.write(`summary: ${report.presets.length} preset(s); default ${report.defaultId}; user root ${report.authorable ? 'enabled' : 'disabled'}\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('agent list', error, 'runtime', invocation.json)
  }
}

/** Inspect one preset through the existing registry and its own reader. */
export async function runAgentInspect(invocation: Extract<DshInvocation, { mode: 'agent-inspect' }>): Promise<number> {
  try {
    const result = await withAgentPresets(invocation.profile, async (presets) => {
      const preset = await presets.resolve(invocation.preset)
      const composition = await presets.read(invocation.preset)
      return { preset: agentPresetSummary(preset, presets.defaultId), composition }
    })
    const report: AgentInspectReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'inspect',
      profile: invocation.profile,
      ...result,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh agent inspect ${JSON.stringify(invocation.preset)} — profile ${invocation.profile}\n`)
      process.stdout.write(`path: ${report.preset.path}\n`)
      process.stdout.write(`trust: ${report.preset.trust}; default: ${report.preset.isDefault ? 'yes' : 'no'}\n`)
      if (report.preset.broken !== undefined) process.stdout.write(`health: broken — ${report.preset.broken}\n`)
      else process.stdout.write('health: discovery-ready; full mount is not attempted\n')
      process.stdout.write(`composition bytes: ${Buffer.byteLength(report.composition, 'utf8')}\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('agent inspect', error, 'runtime', invocation.json)
  }
}

/** Validate only the existing preset discovery health, without mounting executable rows. */
export async function runAgentValidate(invocation: Extract<DshInvocation, { mode: 'agent-validate' }>): Promise<number> {
  try {
    const result = await withAgentPresets(invocation.profile, async (presets) => {
      const preset = await presets.resolve(invocation.preset)
      return {
        preset: agentPresetSummary(preset, presets.defaultId),
        valid: preset.broken === undefined,
        ...(preset.broken === undefined ? {} : { detail: preset.broken }),
      }
    })
    const report: AgentValidateReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'validate',
      profile: invocation.profile,
      ...result,
      validation: 'discovery',
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`dsh agent validate ${JSON.stringify(invocation.preset)} — ${report.valid ? 'valid' : 'invalid'}\n`)
      process.stdout.write('validation: discovery only; no preset plugins were mounted\n')
      if (report.detail !== undefined) process.stdout.write(`detail: ${report.detail}\n`)
    }
    return report.valid ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.validation
  } catch (error) {
    return operationalFailure('agent validate', error, 'runtime', invocation.json)
  }
}

/** Remove one user preset through the existing agent-preset service. */
export async function runAgentRemove(invocation: Extract<DshInvocation, { mode: 'agent-remove' }>): Promise<number> {
  if (!invocation.yes && invocation.dryRun !== true) {
    return writeRefusal({
      schemaVersion: REPORT_VERSION,
      operation: 'remove',
      profile: invocation.profile,
      target: invocation.preset,
      supported: true,
      confirmed: false,
      ...(invocation.noInput === true ? { noInput: true } : {}),
      reason: 'removing an agent preset is destructive and requires explicit --yes',
      next: `rerun with --yes after checking "dsh agent inspect ${invocation.preset} --profile ${invocation.profile}"; use --dry-run to preview without writing`,
    }, invocation.json, 'agent remove')
  }
  try {
    if (invocation.dryRun === true) {
      const preset = await withAgentPresets(invocation.profile, presets => presets.resolve(invocation.preset))
      if (preset.trust !== 'user') throw new Error(`agent preset ${JSON.stringify(invocation.preset)} is system-owned and cannot be removed`)
      const preview: AgentRemoveReport = {
        schemaVersion: REPORT_VERSION,
        operation: 'remove',
        profile: invocation.profile,
        removed: invocation.preset,
        dryRun: true,
        changed: false,
      }
      if (invocation.json) process.stdout.write(`${JSON.stringify(preview)}\n`)
      else process.stdout.write(`dsh agent remove: would remove user preset ${JSON.stringify(invocation.preset)} from profile ${invocation.profile}\n`)
      return CLI_EXIT_CODES.success
    }
    await withAgentPresets(invocation.profile, presets => presets.remove(invocation.preset), true)
    const report: AgentRemoveReport = {
      schemaVersion: REPORT_VERSION,
      operation: 'remove',
      profile: invocation.profile,
      removed: invocation.preset,
      dryRun: false,
      changed: true,
    }
    if (invocation.json) {
      process.stdout.write(`${JSON.stringify(report)}\n`)
    } else {
      process.stdout.write(`removed user agent preset ${JSON.stringify(invocation.preset)} from profile ${invocation.profile}\n`)
    }
    return 0
  } catch (error) {
    return operationalFailure('agent remove', error, 'runtime', invocation.json)
  }
}

/** Run the already-shipped headless agent driver only after a real profile boot is selected. */
export async function runAgentRun(invocation: Extract<DshInvocation, { mode: 'agent-run' }>): Promise<number> {
  try {
    const profile = readOnlyProfile(invocation.profile)
    const hasHeadlessDriver = profile.entries.some(entry => entry.disabled !== true
      && (entry.id === 'headless-runner' || entry.name === '@deepseek-ai/dsh-headless'))
    if (!hasHeadlessDriver) {
      return writeRefusal({
        schemaVersion: REPORT_VERSION,
        operation: 'run',
        profile: invocation.profile,
        supported: false,
        reason: 'this profile does not expose the shipped headless agent driver',
        next: 'use "dsh --profile headless <task>" for the existing real agent driver, or choose a profile that declares headless-runner',
      }, invocation.json, 'agent run')
    }
    await runProfile({
      environment: loadLayeredEnv('dsh'),
      profile: invocation.profile,
      patchFiles: [],
      args: invocation.args,
    })
    return 0
  } catch (error) {
    return operationalFailure('agent run', error, 'runtime', invocation.json)
  }
}

/** Refuse generic agent resume while preserving a machine-readable reason. */
export function runAgentResume(invocation: Extract<DshInvocation, { mode: 'agent-resume' }>): number {
  const report: UnsupportedAgentOperationReport = {
    schemaVersion: REPORT_VERSION,
    operation: 'resume',
    profile: invocation.profile,
    session: invocation.session,
    supported: false,
    reason: 'the CLI has no generic resume driver that can rebuild the agent composition and model route safely',
    next: 'use the normal profile resume surface or the host/API session resume operation',
  }
  return writeRefusal(report, invocation.json, 'agent resume')
}

/** Report an operational failure as JSON when requested, otherwise on stderr. */
function operationalFailure(
  operation: string,
  error: unknown,
  fallback: CliExitCategory = 'runtime',
  json = false,
): number {
  const code = classifyCliError(error, fallback)
  if (json) {
    const report: OperationalErrorReport = {
      schemaVersion: REPORT_VERSION,
      operation,
      valid: false,
      error: { category: categoryForCode(code), code, message: errorDetail(error) },
    }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    process.stderr.write(`${NAME} ${operation}: ${errorDetail(error)}\n`)
  }
  return code
}

/** Map a stable exit code back to its public category for JSON reports. */
function categoryForCode(code: number): CliExitCategory {
  for (const category of Object.keys(CLI_EXIT_CODES) as CliExitCategory[]) {
    if (CLI_EXIT_CODES[category] === code) return category
  }
  return 'runtime'
}

/** Strip one CLI prefix before embedding an error in a report or diagnostic. */
function errorDetail(error: unknown): string {
  const rawDetail = error instanceof Error ? error.message : String(error)
  return rawDetail.startsWith(`${NAME}: `) ? rawDetail.slice(NAME.length + 2) : rawDetail
}

/** Render one fail-closed lifecycle refusal and return its nonzero exit code. */
function writeRefusal(
  report: OperationalRefusalReport | ConfirmationRequiredReport | UnsupportedAgentOperationReport,
  json: boolean,
  operation: string,
): number {
  if (json) {
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    process.stderr.write(`${NAME} ${operation}: unsupported or refused — ${report.reason}\n`)
    process.stderr.write(`next: ${report.next}\n`)
  }
  return report.supported ? CLI_EXIT_CODES.validation : CLI_EXIT_CODES.security
}
