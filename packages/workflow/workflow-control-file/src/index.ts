/**
 * Local JSON persistence provider for one durable workflow-control record.
 *
 * Every save takes the cross-process writer lock, re-reads the current JSON,
 * compares the caller's expected record, and commits with an atomic rename.
 * This provider owns local file fencing only; it is not a distributed workflow
 * coordinator and does not integrate session events or live-run recovery.
 * @module @deepseek-ai/dsh-workflow-control-file
 */

import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import {
  decodeWorkflowControlRecord,
  requestWorkflowCancellation,
  WorkflowControlRegistry,
  WorkflowControlError,
  type WorkflowControlId,
  type WorkflowControlPersistence,
  type WorkflowControlPersistenceTransaction,
  type WorkflowControlRecord,
} from '@deepseek-ai/dsh-workflow'

/** Default maximum wait for another writer of the control record. */
export const DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS = 2_000

/** Configuration for the registry-backed local control provider. */
export interface Config {
  /** Root directory containing one private JSON record per workflow control id. */
  root: string
  /** Maximum wait for one record's cross-process writer lock. */
  lockWaitMs?: number
}

/** Declarative schema for {@link FileWorkflowControlRegistry}. */
export const Config: z<Config> = z.object({
  root: z.string().required(),
  lockWaitMs: z.number().step(1).min(1).default(DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS),
})

/** Options for {@link FileWorkflowControlPersistence}. */
export interface FileWorkflowControlPersistenceOptions {
  /** Maximum time to wait for the record's cross-process writer lock. */
  readonly lockWaitMs?: number
}

interface PresentValue {
  readonly present: true
  readonly value: unknown
}

interface AbsentValue {
  readonly present: false
  readonly value: null
}

type StoredValue = PresentValue | AbsentValue

/** Whether a filesystem error means the record has not been created. */
function isENOENT(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

/** Open a record without following its final symlink and verify its ownership. */
async function openUsableFile(filename: string): Promise<FileHandle | undefined> {
  let handle: FileHandle | undefined
  try {
    const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0
    const noBlock = typeof constants.O_NONBLOCK === 'number' ? constants.O_NONBLOCK : 0
    let canonicalPath: string | undefined
    let pathIdentity: { readonly dev: number; readonly ino: number } | undefined
    // Windows does not expose O_NOFOLLOW. The lstat is only a pre-open
    // symlink check there; the identity and post-open checks close the
    // observable swap window before the descriptor is read.
    if (noFollow === 0) {
      /* v8 ignore start -- native Windows-only no-follow fallback. */
      const pathMetadata = await lstat(filename)
      if (pathMetadata.isSymbolicLink()) {
        throw new WorkflowControlError(
          `workflow-control persistence path is a symbolic link: ${filename}`,
          'WORKFLOW_INVALID_RECORD',
        )
      }
      canonicalPath = await realpath(filename)
      const metadata = await stat(filename)
      pathIdentity = { dev: metadata.dev, ino: metadata.ino }
      /* v8 ignore stop */
    }
    handle = await open(filename, constants.O_RDONLY | noFollow | noBlock)
    const metadata = await handle.stat()
    if (noFollow === 0) {
      /* v8 ignore start -- native Windows-only no-follow fallback. */
      const currentPath = await realpath(filename)
      if (currentPath !== canonicalPath
        || pathIdentity === undefined
        || metadata.dev !== pathIdentity.dev
        || metadata.ino !== pathIdentity.ino) {
        throw new WorkflowControlError(
          `workflow-control persistence path changed while opening: ${filename}`,
          'WORKFLOW_INVALID_RECORD',
        )
      }
      const currentPathMetadata = await lstat(filename)
      if (currentPathMetadata.isSymbolicLink()) {
        throw new WorkflowControlError(
          `workflow-control persistence path is a symbolic link: ${filename}`,
          'WORKFLOW_INVALID_RECORD',
        )
      }
      /* v8 ignore stop */
    }
    if (!metadata.isFile()) {
      throw new WorkflowControlError(
        `workflow-control persistence path is not a regular file: ${filename}`,
        'WORKFLOW_INVALID_RECORD',
      )
    }
    /* v8 ignore next -- native Windows does not enforce POSIX mode bits. */
    if (process.platform !== 'win32' && (metadata.mode & 0o077) !== 0) {
      throw new WorkflowControlError(
        `workflow-control persistence file is readable beyond its owner: ${filename}`,
        'WORKFLOW_INVALID_RECORD',
      )
    }
    return handle
  } catch (error: unknown) {
    /* v8 ignore next 3 -- the no-follow flag is unavailable on native Windows. */
    if ((error as NodeJS.ErrnoException | null)?.code === 'ELOOP') {
      throw new WorkflowControlError(
        `workflow-control persistence path is a symbolic link: ${filename}`,
        'WORKFLOW_INVALID_RECORD',
      )
    }
    if (isENOENT(error)) {
      await handle?.close()
      return
    }
    await handle?.close()
    throw error
  }
}

/** Parse one existing JSON record without treating malformed data as absence. */
async function readStored(filename: string): Promise<StoredValue> {
  const handle = await openUsableFile(filename)
  if (handle === undefined) return { present: false, value: null }
  let text: string
  try {
    text = await handle.readFile({ encoding: 'utf8' })
  } finally {
    await handle.close()
  }
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch (error: unknown) {
    throw new WorkflowControlError(
      `malformed workflow-control JSON at ${filename}`,
      'WORKFLOW_INVALID_RECORD',
      { cause: error },
    )
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new WorkflowControlError(
      `workflow-control JSON at ${filename} is not an object`,
      'WORKFLOW_INVALID_RECORD',
    )
  }
  return { present: true, value }
}

/** Serialize JSON-compatible values with object keys in a stable order. */
function stableJson(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new WorkflowControlError('workflow-control value contains a non-finite number', 'WORKFLOW_INVALID_RECORD')
    }
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item)).join(',')}]`
  if (typeof value === 'object') {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}`
  }
  throw new WorkflowControlError('workflow-control value is not JSON-compatible', 'WORKFLOW_INVALID_RECORD')
}

/** Compare the absent sentinel or one parsed record to an expected record. */
function matchesExpected(current: StoredValue, expected: WorkflowControlRecord | null): boolean {
  if (expected === null) return !current.present
  return current.present && stableJson(current.value) === stableJson(expected)
}

/**
 * Local JSON provider for one {@link WorkflowControlPersistence} record. The
 * controller still validates the record schema; this provider owns file
 * absence, JSON parsing, permissions, lock coordination, and conditional
 * replacement.
 */
export class FileWorkflowControlPersistence implements WorkflowControlPersistence {
  /** Absolute path of the durable control record. */
  readonly filename: string

  private readonly lockWaitMs: number

  /**
   * Construct a file-backed workflow-control provider.
   * @param filename - path of the single JSON control record.
   * @param options - lock acquisition options.
   */
  constructor(filename: string, options: FileWorkflowControlPersistenceOptions = {}) {
    if (filename.length === 0) {
      throw new WorkflowControlError(
        'workflow-control persistence filename must not be empty',
        'WORKFLOW_INVALID_ARGUMENT',
      )
    }
    const lockWaitMs = options.lockWaitMs ?? DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS
    if (!Number.isSafeInteger(lockWaitMs) || lockWaitMs < 1 || lockWaitMs > 2_147_483_647) {
      throw new WorkflowControlError(
        'workflow-control persistence lockWaitMs must be an integer between 1 and 2147483647',
        'WORKFLOW_INVALID_ARGUMENT',
      )
    }
    this.filename = resolve(filename)
    this.lockWaitMs = lockWaitMs
  }

  /**
   * Load the parsed JSON record, or `null` when the file is absent.
   * @returns the raw parsed record for controller-side schema validation.
   */
  async load(): Promise<unknown> {
    return this.loadStored()
  }

  /**
   * Replace the file only when its current value equals `expected`.
   * @param record - next validated controller record.
   * @param expected - record observed before the mutation, or `null` for first creation.
   */
  async save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void> {
    await this.withExclusive(transaction => transaction.save(record, expected))
  }

  /**
   * Hold the cross-process record lock for a complete controller operation.
   * The transaction avoids nested lock acquisition while a live run is being
   * started, so a competing owner cannot publish a handoff before the engine
   * receives the request.
   * @param operation - controller operation to run under the record lock.
   * @returns the operation result after the lock is released.
   */
  async withExclusive<T>(
    operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>,
  ): Promise<T> {
    await mkdir(dirname(this.filename), { recursive: true, mode: 0o700 })
    return withFileLock(this.filename, async () => operation({
      load: () => this.loadStored(),
      save: (nextRecord, expected) => this.saveLocked(nextRecord, expected),
    }), { waitMs: this.lockWaitMs })
  }

  /** Read the record without taking a nested provider lock. */
  private async loadStored(): Promise<unknown> {
    const current = await readStored(this.filename)
    return current.present ? current.value : null
  }

  /** Replace the record while {@link withExclusive} owns the file lock. */
  private async saveLocked(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void> {
    const current = await readStored(this.filename)
    if (!matchesExpected(current, expected)) {
      throw new WorkflowControlError(
        `workflow-control persistence compare failed for ${this.filename}`,
        'WORKFLOW_FENCED',
      )
    }
    await writeFileAtomic(
      this.filename,
      `${JSON.stringify(record, undefined, 2)}\n`,
      { mode: 0o600, dirMode: 0o700 },
    )
  }
}

/** Encode one opaque control id as a single safe filename segment. */
function encodeControlId(id: WorkflowControlId): string {
  if (typeof id !== 'string' || id.length === 0) {
    throw new WorkflowControlError('workflow-control id must be a non-empty string', 'WORKFLOW_INVALID_ARGUMENT')
  }
  return encodeURIComponent(id)
}

/** Decode and round-trip-check one registry filename. */
function decodeControlId(segment: string): WorkflowControlId {
  const encoded = segment.endsWith('.json') ? segment.slice(0, -'.json'.length) : ''
  if (encoded.length === 0) {
    throw new WorkflowControlError('workflow-control registry contains an invalid record filename', 'WORKFLOW_INVALID_RECORD')
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(encoded)
  } catch (error: unknown) {
    throw new WorkflowControlError(
      'workflow-control registry contains an invalid encoded record filename',
      'WORKFLOW_INVALID_RECORD',
      { cause: error },
    )
  }
  const id = decoded as WorkflowControlId
  if (encodeControlId(id) !== encoded) {
    throw new WorkflowControlError('workflow-control registry record filename is not canonical', 'WORKFLOW_INVALID_RECORD')
  }
  return id
}

/**
 * Local registry provider for the assembled workflow tool. It owns directory
 * discovery and maps each opaque control id to the existing single-record
 * persistence adapter; the controller remains responsible for record rules.
 */
export class FileWorkflowControlRegistry extends WorkflowControlRegistry {
  static Config = Config

  /** Provider label used in diagnostics and inventory. */
  override readonly name = 'workflow-control-file'

  private readonly root: string
  private readonly lockWaitMs: number

  /**
   * Construct the registry from normalized plugin configuration.
   * @param ctx - owning Cordis context.
   * @param config - private storage root and lock wait.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx)
    this.root = resolve(config.root)
    this.lockWaitMs = config.lockWaitMs ?? DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS
    if (!Number.isSafeInteger(this.lockWaitMs) || this.lockWaitMs < 1 || this.lockWaitMs > 2_147_483_647) {
      throw new WorkflowControlError(
        'workflow-control registry lockWaitMs must be an integer between 1 and 2147483647',
        'WORKFLOW_INVALID_ARGUMENT',
      )
    }
  }

  /**
   * Open one record adapter. The directory is created by the first write.
   * @param id - durable opaque control id.
   * @returns a file-backed per-record persistence adapter.
   */
  open(id: WorkflowControlId): WorkflowControlPersistence {
    return new FileWorkflowControlPersistence(
      resolve(this.root, `${encodeControlId(id)}.json`),
      { lockWaitMs: this.lockWaitMs },
    )
  }

  /**
   * Enumerate canonical JSON records and validate each record before returning.
   * Lock and temporary siblings are ignored; malformed or symlinked `.json`
   * entries fail closed instead of disappearing from operational output.
   * @returns records sorted by control id.
   */
  async list(): Promise<readonly WorkflowControlRecord[]> {
    let entries: Dirent[]
    try {
      entries = await readdir(this.root, { withFileTypes: true })
    } catch (error: unknown) {
      if (isENOENT(error)) return []
      throw error
    }
    const records: WorkflowControlRecord[] = []
    for (const entry of entries) {
      if (!entry.name.endsWith('.json')) continue
      if (!entry.isFile()) {
        throw new WorkflowControlError(
          `workflow-control registry entry is not a regular file: ${entry.name}`,
          'WORKFLOW_INVALID_RECORD',
        )
      }
      const id = decodeControlId(entry.name)
      const loaded = await this.open(id).load()
      if (loaded === null || loaded === undefined) continue
      const record = decodeWorkflowControlRecord(loaded)
      if (record.id !== id) {
        throw new WorkflowControlError(
          `workflow-control record id does not match its filename: ${entry.name}`,
          'WORKFLOW_INVALID_RECORD',
        )
      }
      records.push(record)
    }
    records.sort((left, right) => String(left.id).localeCompare(String(right.id)))
    return records
  }

  /**
   * Request cancellation through the provider's atomic transaction.
   * @param id - durable opaque control id.
   * @param reason - optional operator reason.
   * @returns the resulting durable record.
   */
  requestCancel(id: WorkflowControlId, reason?: string): Promise<WorkflowControlRecord> {
    return requestWorkflowCancellation(this.open(id), reason)
  }
}

export default FileWorkflowControlRegistry
