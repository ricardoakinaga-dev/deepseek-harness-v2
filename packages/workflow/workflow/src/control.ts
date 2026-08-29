/**
 * Durable host-side workflow control. The controller owns only serializable
 * progress and lease state; the live engine run remains behind the existing
 * {@link WorkflowEngine} seam.
 *
 * @module @deepseek-ai/dsh-workflow/control
 */

import { createHash, randomUUID } from 'node:crypto'
import { Service } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import type { WorkflowEngine } from './index.ts'
import type { WorkflowRun, WorkflowStartRequest } from './runtime-types.ts'

/** Current serialized workflow-control record version. */
export const WORKFLOW_CONTROL_VERSION = 2

/** JSON values accepted by the durable workflow-control record. */
export type WorkflowJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly WorkflowJsonValue[]
  | { readonly [key: string]: WorkflowJsonValue }

/** Identifies one durable workflow-control record. */
export type WorkflowControlId = Branded<'WorkflowControlId'>

/** Identifies the caller holding a workflow lease. */
export type WorkflowOwnerId = Branded<'WorkflowOwnerId'>

/** Identifies one lease incarnation. */
export type WorkflowLeaseId = Branded<'WorkflowLeaseId'>

/** Identifies one externally visible side-effect operation. */
export type WorkflowOperationId = Branded<'WorkflowOperationId'>

/** Identifies a provider-supported idempotency key. */
export type WorkflowIdempotencyKey = Branded<'WorkflowIdempotencyKey'>

/** Identifies a workflow step in the caller's JSON vocabulary. */
export type WorkflowStepId = Branded<'WorkflowStepId'>

/**
 * Brand a raw string as a workflow-control id.
 * @param id - raw opaque identifier.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowControlId(id: string): WorkflowControlId {
  return id as WorkflowControlId
}

/**
 * Brand a raw string as a workflow owner id.
 * @param id - raw opaque identifier.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowOwnerId(id: string): WorkflowOwnerId {
  return id as WorkflowOwnerId
}

/**
 * Brand a raw string as a workflow lease id.
 * @param id - raw opaque identifier.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowLeaseId(id: string): WorkflowLeaseId {
  return id as WorkflowLeaseId
}

/**
 * Brand a raw string as a workflow operation id.
 * @param id - raw opaque identifier.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowOperationId(id: string): WorkflowOperationId {
  return id as WorkflowOperationId
}

/**
 * Brand a raw string as a workflow idempotency key.
 * @param id - raw provider idempotency key.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowIdempotencyKey(id: string): WorkflowIdempotencyKey {
  return id as WorkflowIdempotencyKey
}

/**
 * Brand a raw string as a workflow step id.
 * @param id - raw opaque step identifier.
 * @returns the same string with the compile-time brand.
 */
export function WorkflowStepId(id: string): WorkflowStepId {
  return id as WorkflowStepId
}

/** States of one durable workflow-control record. */
export type WorkflowControlState =
  | 'queued'
  | 'admitted'
  | 'running'
  | 'cancelling'
  | 'settled'
  | 'interrupted'
  | 'unsafe-resume'

/** A lease token required for every mutation of an admitted workflow. */
export interface WorkflowControlToken {
  readonly ownerId: WorkflowOwnerId
  readonly leaseId: WorkflowLeaseId
  readonly generation: number
}

/** Policy for admitting a record whose previous owner has been interrupted. */
export type WorkflowResumePolicy = 'allow' | 'refuse'

/** One side effect tracked before and after its external call settles. */
export interface WorkflowSideEffectRecord {
  readonly operationId: WorkflowOperationId
  readonly idempotencyKey: WorkflowIdempotencyKey | null
  readonly idempotent: boolean
  readonly settled: boolean
  readonly value: WorkflowJsonValue | null
}

/** Durable checkpoint for the last side effect known to have settled. */
export interface WorkflowCheckpoint {
  readonly nextStep: WorkflowJsonValue
  readonly operationId: WorkflowOperationId
  readonly idempotencyKey: WorkflowIdempotencyKey | null
  readonly value: WorkflowJsonValue | null
}

/** The versioned, plain-JSON workflow-control record. */
export interface WorkflowControlRecord {
  readonly kind: 'workflow-control'
  readonly version: typeof WORKFLOW_CONTROL_VERSION
  readonly id: WorkflowControlId
  readonly requestFingerprint: string
  readonly state: WorkflowControlState
  readonly ownerId: WorkflowOwnerId | null
  readonly leaseId: WorkflowLeaseId | null
  readonly generation: number
  readonly acquiredAt: number | null
  readonly expiresAt: number | null
  readonly heartbeatAt: number | null
  readonly nextStep: WorkflowJsonValue | null
  readonly checkpoint: WorkflowCheckpoint | null
  readonly attempts: number
  readonly maxAttempts: number
  readonly cancellationReason: string | null
  readonly sideEffect: WorkflowSideEffectRecord | null
  readonly result: WorkflowJsonValue | null
}

/** The operations available while a persistence provider holds its write lock. */
export interface WorkflowControlPersistenceTransaction {
  /** Load the current record without acquiring a nested provider lock. */
  load(): Promise<unknown>
  /** Replace the record against the expected value while the lock is held. */
  save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void>
}

/** Minimal persistence adapter for one workflow-control record. */
export interface WorkflowControlPersistence {
  /** Load the last saved record, or `null` when this workflow is new. */
  load(): Promise<unknown>
  /**
   * Atomically replace the record only when `expected` is still current.
   * `null` means that the record must still be absent. The adapter must reject
   * a stale expectation instead of overwriting a newer owner or checkpoint.
   */
  save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void>
  /**
   * Run an operation while the provider's conditional-write lock remains held.
   * The transaction methods are valid only for the duration of `operation`.
   * A controller uses this around every durable mutation and live-run startup
   * so another owner cannot interleave lease expiry, fencing, or engine start.
   */
  withExclusive<T>(operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>): Promise<T>
}

/**
 * Host-side registry for durable workflow-control records. Providers expose
 * one per-record persistence adapter and enumerate records for operational
 * readers; the registry never owns a live engine run.
 */
export abstract class WorkflowControlRegistry extends Service {
  constructor(ctx: Context) {
    super(ctx, 'workflowControlRegistry')
  }

  /**
   * Open the provider-owned persistence adapter for one opaque control id.
   * @param id - durable workflow-control identity.
   * @returns a per-record persistence adapter.
   */
  abstract open(id: WorkflowControlId): WorkflowControlPersistence

  /**
   * List validated durable records currently visible to the provider.
   * @returns records in provider-defined deterministic order.
   */
  abstract list(): Promise<readonly WorkflowControlRecord[]>

  /**
   * Request cancellation without claiming the live owner's lease.
   * @param id - durable workflow-control identity.
   * @param reason - optional operator-visible cancellation reason.
   * @returns the resulting durable record.
   */
  abstract requestCancel(id: WorkflowControlId, reason?: string): Promise<WorkflowControlRecord>
}

/** Options that control lease, retry, clock, and identity behavior. */
export interface WorkflowControllerOptions {
  /** Optional stable id for a newly created record. */
  readonly id?: WorkflowControlId
  /** Alias for `id` for callers that name the record a workflow id. */
  readonly workflowId?: WorkflowControlId
  /** JSON step to expose before the first checkpoint. */
  readonly initialStep?: WorkflowJsonValue
  /** Lease duration in milliseconds. */
  readonly leaseDurationMs?: number
  /** Maximum number of admitted attempts for the current step. */
  readonly maxAttempts?: number
  /** Whether acquire may admit an interrupted record after safe-resume checks. */
  readonly resumePolicy?: WorkflowResumePolicy
  /** Clock used for lease timestamps. */
  readonly now?: () => number
  /** Lease-id factory; tests and hosts may provide a durable-id source. */
  readonly createLeaseId?: () => WorkflowLeaseId
}

/** Constructor configuration form for {@link WorkflowController}. */
export interface WorkflowControllerConfig extends WorkflowControllerOptions {
  /** Explicit persistence adapter for this control record. */
  readonly persistence: WorkflowControlPersistence
  /** Host-only request passed to {@link WorkflowEngine.start}. */
  readonly request: WorkflowStartRequest
}

/** Input that records an external side effect before it is invoked. */
export interface WorkflowBeginSideEffect {
  /** Operation identity, or use `idempotencyKey` when it is the provider identity. */
  readonly operationId?: WorkflowOperationId
  /** Provider-supported idempotency key. */
  readonly idempotencyKey?: WorkflowIdempotencyKey
  /** Whether repeating the operation is safe when its outcome is unknown. */
  readonly idempotent: boolean
}

/** Input that marks a previously recorded side effect as settled. */
export interface WorkflowSettleSideEffect {
  /** Operation identity used when the side effect was begun. */
  readonly operationId?: WorkflowOperationId
  /** Idempotency identity used when the side effect was begun. */
  readonly idempotencyKey?: WorkflowIdempotencyKey
  /** Plain-JSON result returned by the external operation. */
  readonly value?: WorkflowJsonValue
}

/** Input for a checkpoint after a tracked side effect has settled. */
export interface WorkflowCheckpointRequest {
  /** Next caller-owned JSON step to execute after this checkpoint. */
  readonly nextStep: WorkflowJsonValue
  /** Optional replacement for the settled side-effect value. */
  readonly value?: WorkflowJsonValue
}

/** Explicit retry facts supplied by the caller after an operation failure. */
export interface WorkflowRetryRequest {
  /** Whether the failure is retryable under the caller's operation policy. */
  readonly retryable: boolean
  /** Operation identity, when available. */
  readonly operationId?: WorkflowOperationId
  /** Provider-supported idempotency key, when available. */
  readonly idempotencyKey?: WorkflowIdempotencyKey
}

/** Reasons a bounded retry decision can refuse another attempt. */
export type WorkflowRetryRefusal = 'not-retryable' | 'max-attempts'

/** Result of one bounded retry decision. */
export interface WorkflowRetryDecision {
  readonly retry: boolean
  readonly attempts: number
  readonly maxAttempts: number
  readonly reason?: WorkflowRetryRefusal
  readonly operationId?: WorkflowOperationId
  readonly idempotencyKey?: WorkflowIdempotencyKey
}

/** Stable machine-routable controller failures. */
export type WorkflowControlErrorCode =
  | 'WORKFLOW_FENCED'
  | 'WORKFLOW_OWNER_LOST'
  | 'WORKFLOW_INVALID_RECORD'
  | 'WORKFLOW_INVALID_ARGUMENT'
  | 'WORKFLOW_INVALID_TRANSITION'
  | 'WORKFLOW_UNSAFE_RESUME'
  | 'WORKFLOW_CHECKPOINT_UNSETTLED'
  | 'WORKFLOW_OPERATION_INVALID'
  | 'WORKFLOW_SIDE_EFFECT_PENDING'
  | 'WORKFLOW_SIDE_EFFECT_SETTLED'
  | 'WORKFLOW_RETRY_IDENTITY_REQUIRED'
  | 'WORKFLOW_ALREADY_SETTLED'
  | 'WORKFLOW_REQUEST_MISMATCH'
  | 'WORKFLOW_ENGINE_START'

/** Typed failure raised by the durable workflow controller. */
export class WorkflowControlError extends HarnessError {
  /** Construct a controller failure with a stable machine code. */
  constructor(message: string, code: WorkflowControlErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'WorkflowControlError'
  }
}

/**
 * Narrow an arbitrary thrown value to a workflow-control failure.
 * @param value - value observed in a catch clause.
 * @returns true only for a WorkflowControlError instance.
 */
export function isWorkflowControlError(value: unknown): value is WorkflowControlError {
  return value instanceof WorkflowControlError
}

/** Default lease duration for hosts that do not provide one. */
export const DEFAULT_WORKFLOW_LEASE_DURATION_MS = 30_000

/** Default per-step attempt bound for hosts that do not provide one. */
export const DEFAULT_WORKFLOW_MAX_ATTEMPTS = 3

const CONTROL_KIND = 'workflow-control'
const ACTIVE_STATES: readonly WorkflowControlState[] = ['admitted', 'running', 'cancelling']
const REQUEST_FINGERPRINT = /^[0-9a-f]{64}$/u
const RECORD_KEYS = new Set([
  'kind', 'version', 'id', 'requestFingerprint', 'state', 'ownerId', 'leaseId', 'generation', 'acquiredAt', 'expiresAt',
  'heartbeatAt', 'nextStep', 'checkpoint', 'attempts', 'maxAttempts', 'cancellationReason', 'sideEffect', 'result',
])
const CHECKPOINT_KEYS = new Set(['nextStep', 'operationId', 'idempotencyKey', 'value'])
const SIDE_EFFECT_KEYS = new Set(['operationId', 'idempotencyKey', 'idempotent', 'settled', 'value'])
const TOKEN_KEYS = new Set(['ownerId', 'leaseId', 'generation'])

type PlainRecord = Record<string, unknown>
type MutationResult<T> = { record: WorkflowControlRecord; value: T }
type Mutation<T> = (
  record: WorkflowControlRecord,
  now: number,
  persistence: WorkflowControlStore,
) => MutationResult<T> | Promise<MutationResult<T>>
type BeforeSave = (record: WorkflowControlRecord) => Promise<void>
type WorkflowControlStore = Pick<WorkflowControlPersistenceTransaction, 'load' | 'save'>

// The lock is deliberately process-local. A multi-process host must make its
// adapter's load/save transaction authoritative; this controller does not claim
// distributed consensus or exactly-once external side effects.
const persistenceQueues = new WeakMap<object, Promise<void>>()

/** Queue operations sharing one adapter so each caller observes whole saves. */
function withPersistenceLock<T>(persistence: WorkflowControlPersistence, operation: () => Promise<T>): Promise<T> {
  const previous = persistenceQueues.get(persistence) ?? Promise.resolve()
  const current = previous.then(() => operation())
  persistenceQueues.set(persistence, current.then(() => undefined, () => undefined))
  return current
}

/** Construct a typed controller error without exposing untrusted values in its message. */
function invalidRecord(path: string, cause?: unknown): WorkflowControlError {
  return new WorkflowControlError(`malformed workflow-control record at ${path}`, 'WORKFLOW_INVALID_RECORD', {
    ...cause === undefined ? {} : { cause },
  })
}

/** Assert that a value is a JSON-compatible finite number. */
function copyJson(value: unknown, path: string, seen = new Set<object>()): WorkflowJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw invalidRecord(path)
    return value
  }
  if (typeof value !== 'object') throw invalidRecord(path)
  if (seen.has(value)) throw invalidRecord(path)
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      if (Object.keys(value).length !== value.length) throw invalidRecord(path)
      for (const key of Reflect.ownKeys(value)) {
        if (key === 'length') continue
        if (typeof key !== 'string' || !/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= value.length) {
          throw invalidRecord(`${path}.${String(key)}`)
        }
      }
      const result: WorkflowJsonValue[] = []
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
        if (descriptor === undefined || !('value' in descriptor)) throw invalidRecord(`${path}[${index}]`)
        result.push(copyJson(descriptor.value, `${path}[${index}]`, seen))
      }
      return result
    }
    const object = plainObject(value, path)
    const result: Record<string, WorkflowJsonValue> = {}
    for (const key of Object.keys(object)) {
      Object.defineProperty(result, key, {
        configurable: true,
        enumerable: true,
        value: copyJson(object[key], `${path}.${key}`, seen),
        writable: true,
      })
    }
    return result
  } finally {
    seen.delete(value)
  }
}

/** Return a data-only object without invoking accessors. */
function plainObject(value: object, path: string): PlainRecord {
  let prototype: object | null
  let keys: readonly (string | symbol)[]
  try {
    prototype = Reflect.getPrototypeOf(value)
    keys = Reflect.ownKeys(value)
  } catch (error: unknown) {
    throw invalidRecord(path, error)
  }
  if (prototype !== Object.prototype && prototype !== null) throw invalidRecord(path)
  for (const key of keys) {
    if (typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(value, key)) {
      throw invalidRecord(`${path}.${String(key)}`)
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !('value' in descriptor)) throw invalidRecord(`${path}.${key}`)
  }
  return value as PlainRecord
}

/** Require exactly the keys owned by one JSON object in the record schema. */
function exactKeys(value: PlainRecord, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw invalidRecord(`${path}.${key}`)
  }
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) throw invalidRecord(`${path}.${key}`)
  }
}

/** Read a data property after the plain-object check. */
function property(value: PlainRecord, key: string): unknown {
  return value[key]
}

/** Require a non-empty string from a persisted or caller-owned object. */
function requiredString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) throw invalidRecord(path)
  return value
}

/** Read the fixed-width digest that binds a persisted record to its request. */
function requiredRequestFingerprint(value: unknown): string {
  const fingerprint = requiredString(value, 'requestFingerprint')
  if (!REQUEST_FINGERPRINT.test(fingerprint)) throw invalidRecord('requestFingerprint')
  return fingerprint
}

/** Read a nullable non-empty string from a persisted record. */
function nullableString(value: unknown, path: string): string | null {
  if (value === null) return null
  return requiredString(value, path)
}

/** Read a nullable finite timestamp from a persisted record. */
function nullableNumber(value: unknown, path: string): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidRecord(path)
  return value
}

/** Read a safe non-negative integer from a persisted record. */
function nonNegativeInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw invalidRecord(path)
  return value
}

/** Read a positive safe integer from a persisted record. */
function positiveInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw invalidRecord(path)
  return value
}

/** Validate one closed controller state. */
function stateValue(value: unknown): WorkflowControlState {
  switch (value) {
    case 'queued':
    case 'admitted':
    case 'running':
    case 'cancelling':
    case 'settled':
    case 'interrupted':
    case 'unsafe-resume':
      return value
    default:
      throw invalidRecord('state')
  }
}

/** Validate and detach one persisted side-effect record. */
function decodeSideEffect(value: unknown): WorkflowSideEffectRecord | null {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidRecord('sideEffect')
  const object = plainObject(value, 'sideEffect')
  exactKeys(object, SIDE_EFFECT_KEYS, 'sideEffect')
  const operationId = requiredString(property(object, 'operationId'), 'sideEffect.operationId') as WorkflowOperationId
  const idempotencyKeyValue = property(object, 'idempotencyKey')
  const idempotencyKey = idempotencyKeyValue === null
    ? null
    : requiredString(idempotencyKeyValue, 'sideEffect.idempotencyKey') as WorkflowIdempotencyKey
  const idempotent = property(object, 'idempotent')
  const settled = property(object, 'settled')
  if (typeof idempotent !== 'boolean') throw invalidRecord('sideEffect.idempotent')
  if (typeof settled !== 'boolean') throw invalidRecord('sideEffect.settled')
  return Object.freeze({
    operationId,
    idempotencyKey,
    idempotent,
    settled,
    value: copyJson(property(object, 'value'), 'sideEffect.value'),
  })
}

/** Validate and detach one persisted checkpoint. */
function decodeCheckpoint(value: unknown): WorkflowCheckpoint | null {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidRecord('checkpoint')
  const object = plainObject(value, 'checkpoint')
  exactKeys(object, CHECKPOINT_KEYS, 'checkpoint')
  return Object.freeze({
    nextStep: copyJson(property(object, 'nextStep'), 'checkpoint.nextStep'),
    operationId: requiredString(property(object, 'operationId'), 'checkpoint.operationId') as WorkflowOperationId,
    idempotencyKey: property(object, 'idempotencyKey') === null
      ? null
      : requiredString(property(object, 'idempotencyKey'), 'checkpoint.idempotencyKey') as WorkflowIdempotencyKey,
    value: copyJson(property(object, 'value'), 'checkpoint.value'),
  })
}

/** Compare two already validated JSON values. */
function jsonEqual(left: WorkflowJsonValue, right: WorkflowJsonValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** Serialize JSON data with sorted object keys for a stable request identity. */
function canonicalJson(value: WorkflowJsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    const array = value as readonly WorkflowJsonValue[]
    return `[${array.map(item => canonicalJson(item)).join(',')}]`
  }
  const object = value as { readonly [key: string]: WorkflowJsonValue }
  const entries = Object.keys(object).sort().map((key) => {
    const child = object[key] as WorkflowJsonValue
    return `${JSON.stringify(key)}:${canonicalJson(child)}`
  })
  return `{${entries.join(',')}}`
}

/** Hash the host request fields that determine the workflow's executable work. */
function workflowRequestFingerprint(request: WorkflowStartRequest): string {
  const parentId = typeof request.parent.id === 'string' ? request.parent.id : null
  const args = request.args === undefined ? null : callerJson(request.args, 'request.args')
  const value: WorkflowJsonValue = {
    script: request.script,
    meta: callerJson(request.meta, 'request.meta'),
    args,
    subagentProvider: request.subagentProvider ?? null,
    maxTotalAgents: request.maxTotalAgents ?? null,
    parentId,
  }
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex')
}

/** Validate the state-specific relationships of one record. */
function validateRecordRelationships(record: WorkflowControlRecord): void {
  const active = ACTIVE_STATES.includes(record.state)
  const hasOwner = record.ownerId !== null
  const hasLease = record.leaseId !== null
  const hasAcquisitionTime = record.acquiredAt !== null
  const hasHeartbeatTime = record.heartbeatAt !== null
  if (hasOwner !== hasLease) throw invalidRecord('lease')
  if (record.attempts > record.maxAttempts) throw invalidRecord('attempts')
  if (active) {
    if (!hasOwner || !hasLease || !hasAcquisitionTime || record.expiresAt === null || !hasHeartbeatTime
      || record.generation < 1) {
      throw invalidRecord('lease')
    }
    if (record.expiresAt <= record.heartbeatAt) throw invalidRecord('expiresAt')
  }
  if (record.state === 'queued' || record.state === 'interrupted' || record.state === 'unsafe-resume') {
    if (hasOwner || hasLease || hasAcquisitionTime || record.expiresAt !== null || hasHeartbeatTime) {
      throw invalidRecord('lease')
    }
  }
  if (record.state === 'queued' && (record.generation !== 0 || record.attempts !== 0
    || record.checkpoint !== null || record.sideEffect !== null)) throw invalidRecord('state')
  if (record.state !== 'queued' && record.generation < 1) throw invalidRecord('generation')
  if (record.state === 'settled') {
    if (record.expiresAt !== null || record.sideEffect !== null) throw invalidRecord('settled')
    if (hasOwner !== hasAcquisitionTime || hasOwner !== hasHeartbeatTime) throw invalidRecord('lease')
  }
  if ((record.state === 'admitted' || record.state === 'running') && record.cancellationReason !== null) {
    throw invalidRecord('cancellationReason')
  }
  if (record.state === 'cancelling' && record.cancellationReason === null) {
    throw invalidRecord('cancellationReason')
  }
  if (record.state !== 'settled' && record.result !== null) throw invalidRecord('result')
  if (record.checkpoint !== null && !jsonEqual(record.checkpoint.nextStep, record.nextStep)) {
    throw invalidRecord('checkpoint.nextStep')
  }
  if (record.sideEffect !== null && record.checkpoint !== null && record.sideEffect.settled
    && record.sideEffect.operationId === record.checkpoint.operationId) {
    throw invalidRecord('sideEffect')
  }
}

/**
 * Validate, clone, and freeze one persisted workflow-control record.
 * @param value - parsed JSON or an in-process candidate record.
 * @returns a detached, frozen record safe to pass to a consumer.
 */
export function decodeWorkflowControlRecord(value: unknown): WorkflowControlRecord {
  const object = plainObject(value as object, 'record')
  exactKeys(object, RECORD_KEYS, 'record')
  const record: WorkflowControlRecord = {
    kind: property(object, 'kind') === CONTROL_KIND ? CONTROL_KIND : (() => { throw invalidRecord('kind') })(),
    version: property(object, 'version') === WORKFLOW_CONTROL_VERSION
      ? WORKFLOW_CONTROL_VERSION
      : (() => { throw invalidRecord('version') })(),
    id: requiredString(property(object, 'id'), 'id') as WorkflowControlId,
    requestFingerprint: requiredRequestFingerprint(property(object, 'requestFingerprint')),
    state: stateValue(property(object, 'state')),
    ownerId: nullableString(property(object, 'ownerId'), 'ownerId') as WorkflowOwnerId | null,
    leaseId: nullableString(property(object, 'leaseId'), 'leaseId') as WorkflowLeaseId | null,
    generation: nonNegativeInteger(property(object, 'generation'), 'generation'),
    acquiredAt: nullableNumber(property(object, 'acquiredAt'), 'acquiredAt'),
    expiresAt: nullableNumber(property(object, 'expiresAt'), 'expiresAt'),
    heartbeatAt: nullableNumber(property(object, 'heartbeatAt'), 'heartbeatAt'),
    nextStep: property(object, 'nextStep') === null ? null : copyJson(property(object, 'nextStep'), 'nextStep'),
    checkpoint: decodeCheckpoint(property(object, 'checkpoint')),
    attempts: nonNegativeInteger(property(object, 'attempts'), 'attempts'),
    maxAttempts: positiveInteger(property(object, 'maxAttempts'), 'maxAttempts'),
    cancellationReason: nullableString(property(object, 'cancellationReason'), 'cancellationReason'),
    sideEffect: decodeSideEffect(property(object, 'sideEffect')),
    result: property(object, 'result') === null ? null : copyJson(property(object, 'result'), 'result'),
  }
  validateRecordRelationships(record)
  return Object.freeze(record)
}

const decodeRecord = decodeWorkflowControlRecord

/** Validate and freeze a freshly constructed token. */
function decodeToken(value: unknown): WorkflowControlToken {
  const object = plainObject(value as object, 'token')
  exactKeys(object, TOKEN_KEYS, 'token')
  const ownerId = requiredString(property(object, 'ownerId'), 'token.ownerId') as WorkflowOwnerId
  const leaseId = requiredString(property(object, 'leaseId'), 'token.leaseId') as WorkflowLeaseId
  const generation = positiveInteger(property(object, 'generation'), 'token.generation')
  return Object.freeze({ ownerId, leaseId, generation })
}

/** Return whether a state currently owns a live lease. */
function isActiveState(state: WorkflowControlState): boolean {
  return ACTIVE_STATES.includes(state)
}

/** Return a copy of a record after an expired active lease is abandoned. */
function expireLease(record: WorkflowControlRecord, now: number): WorkflowControlRecord {
  if (!isActiveState(record.state) || record.expiresAt === null || now < record.expiresAt) return record
  return decodeRecord({
    ...record,
    state: 'interrupted',
    ownerId: null,
    leaseId: null,
    acquiredAt: null,
    expiresAt: null,
    heartbeatAt: null,
  })
}

/** Return a token for an active or historical owner-bearing record. */
function tokenFor(record: WorkflowControlRecord): WorkflowControlToken {
  /* v8 ignore next 2 -- decodeRecord proves every active record has this lease relationship. */
  if (record.ownerId === null || record.leaseId === null || record.generation < 1) {
    throw new WorkflowControlError('workflow does not have an owner lease', 'WORKFLOW_OWNER_LOST')
  }
  return Object.freeze({ ownerId: record.ownerId, leaseId: record.leaseId, generation: record.generation })
}

/** Check token identity and lease freshness before a side-effecting mutation. */
function assertToken(record: WorkflowControlRecord, tokenValue: unknown, now: number): WorkflowControlToken {
  const token = decodeToken(tokenValue)
  if (token.generation !== record.generation) {
    throw new WorkflowControlError('workflow mutation was fenced by a newer lease generation', 'WORKFLOW_FENCED')
  }
  if (record.ownerId === null || record.leaseId === null
    || token.ownerId !== record.ownerId || token.leaseId !== record.leaseId) {
    throw new WorkflowControlError('workflow lease owner is no longer authoritative', 'WORKFLOW_OWNER_LOST')
  }
  /* v8 ignore next 2 -- mutate expires active records before invoking a mutation. */
  if (isActiveState(record.state) && (record.expiresAt === null || now >= record.expiresAt)) {
    throw new WorkflowControlError('workflow lease has expired', 'WORKFLOW_OWNER_LOST')
  }
  return token
}

/** Require a caller-owned value to be a plain JSON value. */
function callerJson(value: unknown, path: string): WorkflowJsonValue {
  try {
    return copyJson(value, path)
  } catch (error: unknown) {
    throw new WorkflowControlError(`workflow ${path} must be plain JSON`, 'WORKFLOW_INVALID_ARGUMENT', { cause: error })
  }
}

/** Normalize an owner id at the acquire boundary. */
function callerOwner(value: unknown): WorkflowOwnerId {
  if (typeof value !== 'string' || value.length === 0) {
    throw new WorkflowControlError('workflow ownerId must be a non-empty string', 'WORKFLOW_INVALID_ARGUMENT')
  }
  return value as WorkflowOwnerId
}

/** Normalize a caller-supplied cancellation reason. */
function callerReason(value: unknown): string {
  if (value === undefined) return 'cancelled'
  if (typeof value !== 'string' || value.length === 0) {
    throw new WorkflowControlError('workflow cancellation reason must be a non-empty string', 'WORKFLOW_INVALID_ARGUMENT')
  }
  return value
}

/** Resolve an operation identity, requiring an operation id or idempotency key. */
function callerOperation(value: unknown): {
  readonly operationId: WorkflowOperationId
  readonly idempotencyKey: WorkflowIdempotencyKey | null
  readonly operationIdProvided: boolean
} {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkflowControlError('workflow side-effect identity must be an object', 'WORKFLOW_INVALID_ARGUMENT')
  }
  let object: PlainRecord
  try {
    object = plainObject(value, 'side-effect identity')
  } catch (error: unknown) {
    throw new WorkflowControlError('workflow side-effect identity must be a plain object', 'WORKFLOW_INVALID_ARGUMENT', {
      cause: error,
    })
  }
  const operationIdProvided = Object.prototype.hasOwnProperty.call(object, 'operationId')
  const keyProvided = Object.prototype.hasOwnProperty.call(object, 'idempotencyKey')
  const operationIdValue = operationIdProvided ? property(object, 'operationId') : undefined
  const keyValue = keyProvided ? property(object, 'idempotencyKey') : undefined
  if (operationIdValue !== undefined && (typeof operationIdValue !== 'string' || operationIdValue.length === 0)) {
    throw new WorkflowControlError('workflow operationId must be a non-empty string', 'WORKFLOW_INVALID_ARGUMENT')
  }
  if (keyValue !== undefined && (typeof keyValue !== 'string' || keyValue.length === 0)) {
    throw new WorkflowControlError('workflow idempotencyKey must be a non-empty string', 'WORKFLOW_INVALID_ARGUMENT')
  }
  if (operationIdValue === undefined && keyValue === undefined) {
    throw new WorkflowControlError(
      'workflow side-effect requires an operationId or idempotencyKey',
      'WORKFLOW_RETRY_IDENTITY_REQUIRED',
    )
  }
  return {
    operationId: (operationIdValue ?? keyValue) as WorkflowOperationId,
    idempotencyKey: keyValue === undefined ? null : keyValue as WorkflowIdempotencyKey,
    operationIdProvided,
  }
}

/** Validate the controller's configurable clock and positive limits. */
function positiveFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new WorkflowControlError(`workflow ${name} must be positive and finite`, 'WORKFLOW_INVALID_ARGUMENT')
  }
  return value
}

/** Validate a positive safe-integer attempt limit. */
function attemptLimit(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new WorkflowControlError('workflow maxAttempts must be a positive safe integer', 'WORKFLOW_INVALID_ARGUMENT')
  }
  return value
}

/** Return an error when a transition does not accept the current state. */
function requireState(record: WorkflowControlRecord, allowed: readonly WorkflowControlState[]): void {
  if (!allowed.includes(record.state)) {
    throw new WorkflowControlError(
      `workflow operation is not valid in state ${record.state}`,
      'WORKFLOW_INVALID_TRANSITION',
    )
  }
}

/** Return a new admitted lease for an owner after safe-resume checks pass. */
function admitRecord(
  record: WorkflowControlRecord,
  ownerId: WorkflowOwnerId,
  leaseId: WorkflowLeaseId,
  now: number,
  leaseDurationMs: number,
): WorkflowControlRecord {
  const expiresAt = now + leaseDurationMs
  if (!Number.isFinite(expiresAt)) {
    throw new WorkflowControlError('workflow lease expiry is not finite', 'WORKFLOW_INVALID_ARGUMENT')
  }
  return decodeRecord({
    ...record,
    state: 'admitted',
    ownerId,
    leaseId,
    generation: record.generation + 1,
    acquiredAt: now,
    expiresAt,
    heartbeatAt: now,
    cancellationReason: null,
    result: null,
  })
}

/** Validate the safe-resume preconditions for an interrupted record. */
function assertSafeResume(record: WorkflowControlRecord): void {
  if (record.checkpoint === null) {
    throw new WorkflowControlError(
      'workflow cannot resume without a valid checkpoint',
      'WORKFLOW_UNSAFE_RESUME',
    )
  }
  if (record.sideEffect !== null && !record.sideEffect.settled && !record.sideEffect.idempotent) {
    throw new WorkflowControlError(
      'workflow cannot resume while a non-idempotent side effect is unresolved',
      'WORKFLOW_UNSAFE_RESUME',
    )
  }
}

/** Mark a failed resume attempt as unsafe and remove its expired lease. */
function unsafeRecord(record: WorkflowControlRecord): WorkflowControlRecord {
  return decodeRecord({
    ...record,
    state: 'unsafe-resume',
    ownerId: null,
    leaseId: null,
    acquiredAt: null,
    expiresAt: null,
    heartbeatAt: null,
  })
}

/**
 * Request cancellation from an operator or another host without using the
 * current owner's lease token. The provider transaction re-reads the record,
 * preserves the first cancellation reason, and never turns an ownerless or
 * expired record into `cancelling`; an expired active record is first marked
 * `interrupted` because no live owner can be trusted to receive the request.
 * @param persistence - provider adapter for the selected durable record.
 * @param reasonValue - optional non-empty operator reason.
 * @returns the durable record after the request or its already-terminal state.
 */
export async function requestWorkflowCancellation(
  persistence: WorkflowControlPersistence,
  reasonValue?: string,
): Promise<WorkflowControlRecord> {
  const reason = callerReason(reasonValue)
  return withPersistenceLock(persistence, () => persistence.withExclusive(async (transaction) => {
    const loaded = await transaction.load()
    if (loaded === null || loaded === undefined) {
      throw new WorkflowControlError('workflow control record does not exist', 'WORKFLOW_INVALID_TRANSITION')
    }
    const record = decodeRecord(loaded)
    const expired = expireLease(record, Date.now())
    if (expired !== record) {
      await transaction.save(expired, record)
      return expired
    }
    switch (record.state) {
      case 'settled':
      case 'cancelling':
        return record
      case 'admitted':
      case 'running': {
        const next = decodeRecord({ ...record, state: 'cancelling', cancellationReason: reason })
        await transaction.save(next, record)
        return next
      }
      case 'queued':
      case 'interrupted':
      case 'unsafe-resume':
        throw new WorkflowControlError(
          `workflow cancellation is not valid in state ${record.state}`,
          'WORKFLOW_INVALID_TRANSITION',
        )
      default:
        record.state satisfies never
        throw new WorkflowControlError('workflow cancellation encountered an unknown state', 'WORKFLOW_INVALID_RECORD')
    }
  }))
}

/** A durable controller for one host-owned workflow request. */
export class WorkflowController {
  private readonly engine: WorkflowEngine
  private readonly persistence: WorkflowControlPersistence
  private readonly request: WorkflowStartRequest
  private readonly requestFingerprint: string
  private readonly requestedId: WorkflowControlId | undefined
  private readonly initialRecord: WorkflowControlRecord
  private readonly leaseDurationMs: number
  private readonly resumePolicy: WorkflowResumePolicy
  private readonly now: () => number
  private readonly createLeaseId: () => WorkflowLeaseId
  private liveRun: WorkflowRun | undefined

  /**
   * Construct a controller with separate engine, persistence, and request arguments.
   * The request stays host-only; its fingerprint is stored with the durable record.
   */
  constructor(
    engine: WorkflowEngine,
    persistence: WorkflowControlPersistence,
    request: WorkflowStartRequest,
    options?: WorkflowControllerOptions,
  )
  /** Construct a controller from one explicit configuration object. */
  constructor(engine: WorkflowEngine, config: WorkflowControllerConfig)
  constructor(
    engine: WorkflowEngine,
    persistenceOrConfig: WorkflowControlPersistence | WorkflowControllerConfig,
    request?: WorkflowStartRequest,
    options: WorkflowControllerOptions = {},
  ) {
    const config: WorkflowControllerConfig = request === undefined
      ? persistenceOrConfig as WorkflowControllerConfig
      : { ...options, persistence: persistenceOrConfig as WorkflowControlPersistence, request }
    if (config.id !== undefined && config.workflowId !== undefined && config.id !== config.workflowId) {
      throw new WorkflowControlError('workflow id and workflowId options disagree', 'WORKFLOW_INVALID_ARGUMENT')
    }
    const id = config.id ?? config.workflowId ?? WorkflowControlId(`workflow-${randomUUID()}`)
    const initialStep = config.initialStep === undefined ? null : callerJson(config.initialStep, 'initialStep')
    const leaseDurationMs = positiveFinite(
      config.leaseDurationMs ?? DEFAULT_WORKFLOW_LEASE_DURATION_MS,
      'leaseDurationMs',
    )
    const configuredMaxAttempts = attemptLimit(config.maxAttempts ?? DEFAULT_WORKFLOW_MAX_ATTEMPTS)
    const resumePolicyValue: unknown = config.resumePolicy ?? 'allow'
    if (resumePolicyValue !== 'allow' && resumePolicyValue !== 'refuse') {
      throw new WorkflowControlError('workflow resumePolicy must be allow or refuse', 'WORKFLOW_INVALID_ARGUMENT')
    }
    const resumePolicy = resumePolicyValue
    const now = config.now ?? Date.now
    const createLeaseId = config.createLeaseId ?? (() => WorkflowLeaseId(`lease-${randomUUID()}`))
    this.engine = engine
    this.persistence = config.persistence
    this.request = config.request
    this.requestFingerprint = workflowRequestFingerprint(config.request)
    this.requestedId = config.id ?? config.workflowId
    this.leaseDurationMs = leaseDurationMs
    this.resumePolicy = resumePolicy
    this.now = now
    this.createLeaseId = createLeaseId
    this.initialRecord = decodeRecord({
      kind: CONTROL_KIND,
      version: WORKFLOW_CONTROL_VERSION,
      id,
      requestFingerprint: this.requestFingerprint,
      state: 'queued',
      ownerId: null,
      leaseId: null,
      generation: 0,
      acquiredAt: null,
      expiresAt: null,
      heartbeatAt: null,
      nextStep: initialStep,
      checkpoint: null,
      attempts: 0,
      maxAttempts: configuredMaxAttempts,
      cancellationReason: null,
      sideEffect: null,
      result: null,
    })
  }

  /**
   * Open and initialize a controller record. Existing records are validated and
   * remain authoritative for their retry limit and identity.
   * @param engine - existing workflow engine seam used by {@link start}.
   * @param persistence - adapter holding this controller's record.
   * @param request - host-only workflow request.
   * @param options - lease, retry, clock, and identity options.
   * @returns an initialized controller.
   */
  static async open(
    engine: WorkflowEngine,
    persistence: WorkflowControlPersistence,
    request: WorkflowStartRequest,
    options?: WorkflowControllerOptions,
  ): Promise<WorkflowController>
  /**
   * Open and initialize a controller from one explicit configuration object.
   * @param engine - existing workflow engine seam used by {@link start}.
   * @param config - persistence, request, and controller options.
   * @returns an initialized controller.
   */
  static async open(engine: WorkflowEngine, config: WorkflowControllerConfig): Promise<WorkflowController>
  static async open(
    engine: WorkflowEngine,
    persistenceOrConfig: WorkflowControlPersistence | WorkflowControllerConfig,
    request?: WorkflowStartRequest,
    options?: WorkflowControllerOptions,
  ): Promise<WorkflowController> {
    const controller = request === undefined
      ? new WorkflowController(engine, persistenceOrConfig as WorkflowControllerConfig)
      : new WorkflowController(engine, persistenceOrConfig as WorkflowControlPersistence, request, options)
    await controller.initialize()
    return controller
  }

  /**
   * Return the validated current record without mutating it.
   * @returns the latest validated record, or a new queued record when absent.
   */
  async snapshot(): Promise<WorkflowControlRecord> {
    return withPersistenceLock(this.persistence, async () => {
      const loaded = await this.persistence.load()
      if (loaded === null || loaded === undefined) return this.initialRecord
      return this.acceptLoaded(loaded)
    })
  }

  /**
   * Alias for {@link snapshot} for hosts that use record terminology.
   * @returns the latest validated record.
   */
  async record(): Promise<WorkflowControlRecord> {
    return this.snapshot()
  }

  /**
   * Acquire the single owner lease, or return the current owner's token.
   * An expired active lease becomes interrupted and may be admitted only when
   * its checkpoint and unresolved side effects make resumption safe.
   * @param ownerValue - caller's opaque owner identity.
   * @returns the admitted lease token.
   */
  async acquire(ownerValue: WorkflowOwnerId): Promise<WorkflowControlToken> {
    const ownerId = callerOwner(ownerValue)
    const result = await this.mutate(async (record, now, persistence) => {
      if (record.state === 'settled') {
        throw new WorkflowControlError('settled workflow cannot be acquired', 'WORKFLOW_INVALID_TRANSITION')
      }
      if (record.state === 'unsafe-resume') {
        throw new WorkflowControlError('workflow resume was refused as unsafe', 'WORKFLOW_UNSAFE_RESUME')
      }
      if (isActiveState(record.state)) {
        if (record.ownerId === ownerId) return { record, value: tokenFor(record) }
        throw new WorkflowControlError('workflow is already leased by another owner', 'WORKFLOW_OWNER_LOST')
      }
      if (record.state === 'interrupted') {
        if (this.resumePolicy === 'refuse') {
          throw new WorkflowControlError(
            'workflow resume requires a cold recovery provider',
            'WORKFLOW_UNSAFE_RESUME',
          )
        }
        try {
          assertSafeResume(record)
        } catch (error: unknown) {
          await this.save(persistence, unsafeRecord(record), record)
          throw error
        }
      }
      const leaseId = this.createLeaseId()
      if (typeof leaseId !== 'string' || leaseId.length === 0) {
        throw new WorkflowControlError('workflow lease factory returned an empty id', 'WORKFLOW_INVALID_ARGUMENT')
      }
      const admitted = admitRecord(record, ownerId, leaseId, now, this.leaseDurationMs)
      return { record: admitted, value: tokenFor(admitted) }
    })
    return result
  }

  /**
   * Resume through the same guarded admission path used by {@link acquire}.
   * @param ownerId - caller's opaque owner identity.
   * @returns the newly admitted lease token.
   */
  async resume(ownerId: WorkflowOwnerId): Promise<WorkflowControlToken> {
    return this.acquire(ownerId)
  }

  /**
   * Extend an unexpired owner lease.
   * @param tokenValue - current owner, lease, and generation token.
   * @returns the saved record with the extended lease.
   */
  async heartbeat(tokenValue: WorkflowControlToken): Promise<WorkflowControlRecord> {
    return this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      requireState(record, ['admitted', 'running', 'cancelling'])
      const expiresAt = now + this.leaseDurationMs
      /* v8 ignore next 2 -- an active record would be expired before this mutation when now is too large. */
      if (!Number.isFinite(expiresAt)) {
        throw new WorkflowControlError('workflow lease expiry is not finite', 'WORKFLOW_INVALID_ARGUMENT')
      }
      const next = decodeRecord({ ...record, expiresAt, heartbeatAt: now })
      return {
        record: next,
        value: next,
      }
    })
  }

  /**
   * Start the host-only request after recording `running`. A caller must still
   * settle or checkpoint the durable side effects; the engine run is not put in
   * the JSON record.
   * @param tokenValue - current owner, lease, and generation token.
   * @returns the live workflow run from the existing engine seam.
   */
  async start(tokenValue: WorkflowControlToken): Promise<WorkflowRun> {
    return withPersistenceLock(this.persistence, () => this.persistence.withExclusive(transaction =>
      this.startWithExclusive(transaction, tokenValue)))
  }

  /** Start while the persistence provider still owns its conditional-write lock. */
  private async startWithExclusive(
    persistence: WorkflowControlStore,
    tokenValue: WorkflowControlToken,
  ): Promise<WorkflowRun> {
    const action = await this.mutateWith(persistence, (record, now) => {
      assertToken(record, tokenValue, now)
      if (record.state === 'running' && this.liveRun !== undefined) return { record, value: this.liveRun }
      requireState(record, ['admitted'])
      const running = decodeRecord({
        ...record,
        state: 'running',
        attempts: record.attempts === 0 ? 1 : record.attempts,
      })
      return { record: running, value: undefined }
    })
    if (action !== undefined) return action
    let startedRun: WorkflowRun | undefined
    try {
      const run = this.engine.start(this.request)
      startedRun = run
      this.liveRun = run
      const loaded = await persistence.load()
      const current = loaded === null || loaded === undefined ? this.initialRecord : this.acceptLoaded(loaded)
      if (current.state === 'cancelling') {
        run.cancel(current.cancellationReason as string)
      }
      return run
    } catch (error: unknown) {
      let cleanupError: unknown
      if (startedRun !== undefined) {
        try {
          await this.disposeLiveRun('workflow start failed')
        } catch (error: unknown) {
          cleanupError = error
        }
      }
      try {
        await this.mutateWith(persistence, (record, now) => {
          assertToken(record, tokenValue, now)
          if (cleanupError !== undefined) {
            if (!isActiveState(record.state)) return { record, value: undefined }
            return { record: unsafeRecord(record), value: undefined }
          }
          if (record.state !== 'running') return { record, value: undefined }
          return {
            record: decodeRecord({
              ...record,
              state: 'interrupted',
              ownerId: null,
              leaseId: null,
              acquiredAt: null,
              expiresAt: null,
              heartbeatAt: null,
            }),
            value: undefined,
          }
        })
      } catch (transitionError: unknown) {
        const causes = cleanupError === undefined ? [error, transitionError] : [error, cleanupError, transitionError]
        throw new WorkflowControlError('workflow engine start and control recovery both failed', 'WORKFLOW_ENGINE_START', {
          cause: new AggregateError(causes),
        })
      }
      if (cleanupError !== undefined) {
        throw new WorkflowControlError('workflow engine start and live-run cleanup both failed', 'WORKFLOW_ENGINE_START', {
          cause: new AggregateError([error, cleanupError]),
        })
      }
      throw new WorkflowControlError('workflow engine start failed', 'WORKFLOW_ENGINE_START', { cause: error })
    }
  }

  /**
   * Alias for {@link start}.
   * @param token - current owner, lease, and generation token.
   * @returns the live workflow run.
   */
  async run(token: WorkflowControlToken): Promise<WorkflowRun> {
    return this.start(token)
  }

  /**
   * Request cancellation; repeated requests preserve the first reason.
   * @param tokenValue - current owner, lease, and generation token.
   * @param reasonValue - optional durable cancellation reason.
   * @returns the saved cancelling or settled record.
   */
  async requestCancel(tokenValue: WorkflowControlToken, reasonValue?: string): Promise<WorkflowControlRecord> {
    const reason = callerReason(reasonValue)
    const result = await this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      if (record.state === 'settled') return { record, value: { record, cancel: false } }
      if (record.state === 'cancelling') return { record, value: { record, cancel: false } }
      requireState(record, ['admitted', 'running'])
      const next = decodeRecord({ ...record, state: 'cancelling', cancellationReason: reason })
      return {
        record: next,
        value: { record: next, cancel: true },
      }
    })
    if (result.cancel && this.liveRun !== undefined) this.liveRun.cancel(reason)
    return result.record
  }

  /**
   * Record an external operation before invoking it.
   * @param tokenValue - current owner, lease, and generation token.
   * @param request - operation identity and repeat-safety declaration.
   * @returns the saved record with the pending side effect.
   */
  async beginSideEffect(
    tokenValue: WorkflowControlToken,
    request: WorkflowBeginSideEffect,
  ): Promise<WorkflowControlRecord> {
    const identity = callerOperation(request)
    if (typeof request.idempotent !== 'boolean') {
      throw new WorkflowControlError('workflow side effect requires an explicit idempotent flag', 'WORKFLOW_INVALID_ARGUMENT')
    }
    const sideEffect: WorkflowSideEffectRecord = Object.freeze({
      operationId: identity.operationId,
      idempotencyKey: identity.idempotencyKey,
      idempotent: request.idempotent,
      settled: false,
      value: null,
    })
    return this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      requireState(record, ['admitted', 'running'])
      if (record.sideEffect !== null) {
        if (record.sideEffect.operationId === sideEffect.operationId
          && record.sideEffect.idempotencyKey === sideEffect.idempotencyKey
          && record.sideEffect.idempotent === sideEffect.idempotent
          && !record.sideEffect.settled) return { record, value: record }
        throw new WorkflowControlError('workflow already has a pending side effect', 'WORKFLOW_SIDE_EFFECT_PENDING')
      }
      const next = decodeRecord({ ...record, sideEffect })
      return { record: next, value: next }
    })
  }

  /**
   * Mark a begun external operation settled, without yet advancing the step.
   * @param tokenValue - current owner, lease, and generation token.
   * @param request - matching operation identity and plain-JSON result.
   * @returns the saved record with the settled side effect.
   */
  async settleSideEffect(
    tokenValue: WorkflowControlToken,
    request: WorkflowSettleSideEffect,
  ): Promise<WorkflowControlRecord> {
    const identity = callerOperation(request)
    const value = request.value === undefined ? null : callerJson(request.value, 'side-effect value')
    return this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      requireState(record, ['admitted', 'running', 'cancelling'])
      const sideEffect = record.sideEffect
      if (sideEffect === null) {
        throw new WorkflowControlError('workflow has no side effect to settle', 'WORKFLOW_OPERATION_INVALID')
      }
      const matches = (!identity.operationIdProvided || sideEffect.operationId === identity.operationId)
        && (identity.idempotencyKey === null || sideEffect.idempotencyKey === identity.idempotencyKey)
      if (!matches) throw new WorkflowControlError('workflow side-effect identity does not match', 'WORKFLOW_OPERATION_INVALID')
      if (sideEffect.settled) {
        if (jsonEqual(sideEffect.value, value)) return { record, value: record }
        throw new WorkflowControlError('workflow side effect was already settled', 'WORKFLOW_SIDE_EFFECT_SETTLED')
      }
      const next = decodeRecord({ ...record, sideEffect: { ...sideEffect, settled: true, value } })
      return { record: next, value: next }
    })
  }

  /**
   * Advance the durable step only after the tracked side effect is settled.
   * The operation record is then moved into `checkpoint` and removed from the
   * unresolved side-effect slot.
   * @param tokenValue - current owner, lease, and generation token.
   * @param request - next JSON step and optional result assertion.
   * @returns the saved record with the new checkpoint.
   */
  async checkpoint(
    tokenValue: WorkflowControlToken,
    request: WorkflowCheckpointRequest,
  ): Promise<WorkflowControlRecord> {
    const nextStep = callerJson(request.nextStep, 'nextStep')
    const requestedValue = request.value === undefined ? undefined : callerJson(request.value, 'checkpoint value')
    return this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      requireState(record, ['admitted', 'running', 'cancelling'])
      const sideEffect = record.sideEffect
      if (sideEffect === null && record.checkpoint !== null && jsonEqual(record.checkpoint.nextStep, nextStep)) {
        return { record, value: record }
      }
      if (sideEffect === null || !sideEffect.settled) {
        throw new WorkflowControlError(
          'workflow checkpoint requires a settled side effect',
          'WORKFLOW_CHECKPOINT_UNSETTLED',
        )
      }
      if (requestedValue !== undefined && !jsonEqual(requestedValue, sideEffect.value)) {
        throw new WorkflowControlError(
          'workflow checkpoint value must match the settled side-effect value',
          'WORKFLOW_INVALID_ARGUMENT',
        )
      }
      const checkpoint: WorkflowCheckpoint = {
        nextStep,
        operationId: sideEffect.operationId,
        idempotencyKey: sideEffect.idempotencyKey,
        value: sideEffect.value,
      }
      const next = decodeRecord({
        ...record,
        nextStep,
        checkpoint,
        sideEffect: null,
        attempts: 0,
      })
      return { record: next, value: next }
    })
  }

  /**
   * Make a bounded retry decision using explicit retryability and identity facts.
   * @param tokenValue - current owner, lease, and generation token.
   * @param request - retryability and operation identity facts.
   * @returns the bounded retry decision.
   */
  async retry(
    tokenValue: WorkflowControlToken,
    request: WorkflowRetryRequest,
  ): Promise<WorkflowRetryDecision> {
    if (typeof request.retryable !== 'boolean') {
      throw new WorkflowControlError('workflow retry requires an explicit retryable flag', 'WORKFLOW_INVALID_ARGUMENT')
    }
    if (!request.retryable) {
      return this.mutate((record, now) => {
        assertToken(record, tokenValue, now)
        return {
          record,
          value: {
            retry: false,
            attempts: record.attempts,
            maxAttempts: record.maxAttempts,
            reason: 'not-retryable' as const,
          },
        }
      })
    }
    const identity = callerOperation(request)
    return this.mutate<WorkflowRetryDecision>((record, now) => {
      assertToken(record, tokenValue, now)
      requireState(record, ['admitted', 'running'])
      if (record.attempts >= record.maxAttempts) {
        return {
          record,
          value: {
            retry: false,
            attempts: record.attempts,
            maxAttempts: record.maxAttempts,
            reason: 'max-attempts' as const,
            operationId: identity.operationId,
            ...identity.idempotencyKey === null ? {} : { idempotencyKey: identity.idempotencyKey },
          },
        }
      }
      const pending = record.sideEffect
      if (pending !== null) {
        if (pending.settled) {
          throw new WorkflowControlError(
            'workflow must checkpoint a settled side effect before retrying',
            'WORKFLOW_INVALID_TRANSITION',
          )
        }
        if ((identity.operationIdProvided && pending.operationId !== identity.operationId)
          || (identity.idempotencyKey !== null && pending.idempotencyKey !== identity.idempotencyKey)) {
          throw new WorkflowControlError('workflow retry identity does not match the pending side effect', 'WORKFLOW_OPERATION_INVALID')
        }
        if (!pending.idempotent && identity.idempotencyKey === null) {
          throw new WorkflowControlError(
            'retrying an unresolved non-idempotent side effect requires an idempotencyKey',
            'WORKFLOW_RETRY_IDENTITY_REQUIRED',
          )
        }
      }
      const next = decodeRecord({ ...record, attempts: record.attempts + 1 })
      return {
        record: next,
        value: {
          retry: true,
          attempts: next.attempts,
          maxAttempts: next.maxAttempts,
          operationId: identity.operationId,
          ...identity.idempotencyKey === null ? {} : { idempotencyKey: identity.idempotencyKey },
        },
      }
    })
  }

  /**
   * Settle the workflow and retain its optional plain-JSON result.
   * A cancelling record may settle only without a result, preserving the
   * durable cancellation intent.
   * @param tokenValue - current owner, lease, and generation token.
   * @param value - optional plain-JSON workflow result.
   * @returns the saved settled record.
   */
  async settle(tokenValue: WorkflowControlToken, value?: WorkflowJsonValue): Promise<WorkflowControlRecord> {
    const resultValue = value === undefined ? null : callerJson(value, 'result')
    const result = await this.mutate((record, now) => {
      assertToken(record, tokenValue, now)
      if (record.state === 'settled') {
        if (value === undefined || jsonEqual(record.result ?? null, resultValue)) return { record, value: record }
        throw new WorkflowControlError('workflow was already settled with another result', 'WORKFLOW_ALREADY_SETTLED')
      }
      if (record.state === 'cancelling' && value !== undefined) {
        throw new WorkflowControlError(
          'workflow cancellation was requested before a successful result was settled',
          'WORKFLOW_INVALID_TRANSITION',
        )
      }
      requireState(record, ['admitted', 'running', 'cancelling'])
      if (record.sideEffect !== null) {
        throw new WorkflowControlError(
          'workflow cannot settle with an unresolved side effect',
          'WORKFLOW_OPERATION_INVALID',
        )
      }
      const next = decodeRecord({
        ...record,
        state: 'settled',
        expiresAt: null,
        result: resultValue,
      })
      return { record: next, value: next }
    }, async () => {
      await this.disposeLiveRun('workflow settled')
    })
    return result
  }

  /** Persist the initial queued record when using the explicit open helper. */
  private async initialize(): Promise<void> {
    await withPersistenceLock(this.persistence, () => this.persistence.withExclusive(async (transaction) => {
      const loaded = await transaction.load()
      if (loaded === null || loaded === undefined) {
        await transaction.save(this.initialRecord, null)
        return
      }
      this.acceptLoaded(loaded)
    }))
  }

  /** Decode one adapter result and enforce an explicitly requested record id. */
  private acceptLoaded(loaded: unknown): WorkflowControlRecord {
    const record = decodeRecord(loaded)
    if (this.requestedId !== undefined && record.id !== this.requestedId) {
      throw new WorkflowControlError('persisted workflow id does not match the controller', 'WORKFLOW_INVALID_RECORD')
    }
    if (record.requestFingerprint !== this.requestFingerprint) {
      throw new WorkflowControlError('persisted workflow request does not match the controller', 'WORKFLOW_REQUEST_MISMATCH')
    }
    return record
  }

  /** Load, expire, mutate, and await one atomic adapter save when needed. */
  private async mutate<T>(operation: Mutation<T>, beforeSave?: BeforeSave): Promise<T> {
    return withPersistenceLock(this.persistence, () => this.persistence.withExclusive(transaction =>
      this.mutateWith(transaction, operation, beforeSave)))
  }

  /** Apply one mutation through an already selected persistence store. */
  private async mutateWith<T>(
    persistence: WorkflowControlStore,
    operation: Mutation<T>,
    beforeSave?: BeforeSave,
  ): Promise<T> {
    let record = await this.loadOrInitial(persistence)
    let expected: WorkflowControlRecord | null = record === this.initialRecord ? null : record
    const now = this.readNow()
    const expired = expireLease(record, now)
    if (expired !== record) {
      try {
        await this.disposeLiveRun('workflow lease expired')
      } catch (error: unknown) {
        try {
          await this.save(persistence, unsafeRecord(expired), expected)
        } catch (fenceError: unknown) {
          throw new WorkflowControlError(
            'workflow lease cleanup failed and the expired run could not be fenced',
            'WORKFLOW_FENCED',
            { cause: new AggregateError([error, fenceError]) },
          )
        }
        throw error
      }
      record = await this.save(persistence, expired, expected)
      expected = record
    }
    const outcome = await operation(record, now, persistence)
    if (outcome.record !== record) {
      if (beforeSave !== undefined) await beforeSave(outcome.record)
      await this.save(persistence, outcome.record, expected)
    }
    return outcome.value
  }

  /** Load a record or return the new queued record without persisting it. */
  private async loadOrInitial(persistence: WorkflowControlStore): Promise<WorkflowControlRecord> {
    const loaded = await persistence.load()
    if (loaded === null || loaded === undefined) return this.initialRecord
    return this.acceptLoaded(loaded)
  }

  /** Read a finite host clock value. */
  private readNow(): number {
    const now = this.now()
    if (!Number.isFinite(now)) {
      throw new WorkflowControlError('workflow clock returned a non-finite value', 'WORKFLOW_INVALID_ARGUMENT')
    }
    return now
  }

  /** Validate and await the adapter's replacement write. */
  private async save(
    persistence: WorkflowControlStore,
    record: WorkflowControlRecord,
    expected: WorkflowControlRecord | null,
  ): Promise<WorkflowControlRecord> {
    const detached = decodeRecord(record)
    const expectedDetached = expected === null ? null : decodeRecord(expected)
    await persistence.save(detached, expectedDetached)
    return detached
  }

  /** Cancel and drain a live engine run before its lease can be reused. */
  private async disposeLiveRun(reason: string): Promise<void> {
    const run = this.liveRun
    if (run === undefined) return
    run.cancel(reason)
    await run.dispose()
    if (this.liveRun === run) this.liveRun = undefined
  }
}

/** Short alias for callers that name the service a workflow control. */
export { WorkflowController as WorkflowControl }
