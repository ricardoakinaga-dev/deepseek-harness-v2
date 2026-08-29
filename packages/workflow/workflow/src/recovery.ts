/**
 * Cold recovery for a workflow-control record.
 *
 * Recovery is an additive projection over {@link WorkflowController}. The
 * controller remains the owner of the durable lease, generation fence,
 * conditional persistence, and side-effect ledger. This module stores only a
 * versioned JSON envelope in the controller's existing `nextStep` value and
 * reattaches a newly registered step; it never serializes a closure, replays a
 * script, rehydrates a VM, or schedules independent work.
 *
 * @module @deepseek-ai/dsh-workflow/recovery
 */

import { HarnessError } from '@deepseek-ai/dsh-llm'
import type { Branded } from '@deepseek-ai/dsh-brand'
import { WorkflowOperationId } from './control.ts'
import type {
  WorkflowCheckpoint,
  WorkflowControlRecord,
  WorkflowControlToken,
  WorkflowController,
  WorkflowIdempotencyKey,
  WorkflowJsonValue,
  WorkflowOwnerId,
  WorkflowSideEffectRecord,
  WorkflowStepId,
} from './control.ts'
import type { WorkflowRunId } from './types.ts'

/** Current version of the JSON recovery envelope. */
export const WORKFLOW_RECOVERY_VERSION = 1 as const

/** Identifies the durable session required by a recovery host. */
export type WorkflowSessionRef = Branded<'WorkflowSessionRef'>

/**
 * Brand a raw session reference at a host-owned identity boundary.
 * @param value - raw durable session reference.
 * @returns the same reference with its recovery-specific brand.
 */
export function WorkflowSessionRef(value: string): WorkflowSessionRef {
  return value as WorkflowSessionRef
}

/** Identifies the durable parent agent required by a recovery host. */
export type WorkflowParentRef = Branded<'WorkflowParentRef'>

/**
 * Brand a raw parent reference at a host-owned identity boundary.
 * @param value - raw durable parent reference.
 * @returns the same reference with its recovery-specific brand.
 */
export function WorkflowParentRef(value: string): WorkflowParentRef {
  return value as WorkflowParentRef
}

/** Identifies the capability allowed to execute a recovery step. */
export type WorkflowCapabilityRef = Branded<'WorkflowCapabilityRef'>

/**
 * Brand a raw capability reference at a host-owned identity boundary.
 * @param value - raw capability reference.
 * @returns the same reference with its recovery-specific brand.
 */
export function WorkflowCapabilityRef(value: string): WorkflowCapabilityRef {
  return value as WorkflowCapabilityRef
}

/** Identifies the provider selected to execute a recovery step. */
export type WorkflowProviderRef = Branded<'WorkflowProviderRef'>

/**
 * Brand a raw provider reference at a host-owned identity boundary.
 * @param value - raw provider reference.
 * @returns the same reference with its recovery-specific brand.
 */
export function WorkflowProviderRef(value: string): WorkflowProviderRef {
  return value as WorkflowProviderRef
}

/** Current version of a serialized recovery checkpoint. */
export const WORKFLOW_RECOVERY_CHECKPOINT_VERSION = 1 as const

/** Current version of a terminal result written by the recovery seam. */
export const WORKFLOW_RECOVERY_SETTLEMENT_VERSION = 1 as const

/** The durable envelope kind stored in a controller's JSON step. */
export const WORKFLOW_RECOVERY_KIND = 'workflow-recovery' as const

/** The terminal and refusal states exposed by cold recovery. */
export type WorkflowRecoveryState =
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'interrupted-safe'
  | 'unsafe'
  | 'corrupt'
  | 'owner-active'

/** The state of the workflow settlement, independent of the owner lease. */
export type WorkflowRecoverySettlementState = 'pending' | 'completed' | 'cancelled' | 'failed'

/** The state of the operation represented by a recovery checkpoint. */
export type WorkflowRecoveryOperationSettlement =
  | 'pending'
  | 'settled'
  | 'failed'
  | 'cancelled'
  | 'unknown'

/** Stable machine-readable recovery failures. */
export type WorkflowRecoveryErrorCode =
  | 'WORKFLOW_RECOVERY_INVALID_ARGUMENT'
  | 'WORKFLOW_RECOVERY_CORRUPT'
  | 'WORKFLOW_RECOVERY_IDENTITY_MISMATCH'
  | 'WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE'
  | 'WORKFLOW_RECOVERY_STEP_UNKNOWN'
  | 'WORKFLOW_RECOVERY_OPERATION_UNKNOWN'
  | 'WORKFLOW_RECOVERY_UNSAFE_RESUME'
  | 'WORKFLOW_RECOVERY_OWNER_ACTIVE'
  | 'WORKFLOW_RECOVERY_FENCED'
  | 'WORKFLOW_RECOVERY_SETTLED'
  | 'WORKFLOW_RECOVERY_OPERATION_INVALID'

/** Typed failure raised while validating or using the cold-recovery seam. */
export class WorkflowRecoveryError extends HarnessError {
  override readonly code: WorkflowRecoveryErrorCode

  /** Construct a recovery failure with a stable machine code. */
  constructor(message: string, code: WorkflowRecoveryErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.code = code
    this.name = 'WorkflowRecoveryError'
  }
}

/**
 * Check whether a thrown value is a recovery failure.
 * @param value - value to classify.
 * @returns true when the value is a {@link WorkflowRecoveryError}.
 */
export function isWorkflowRecoveryError(value: unknown): value is WorkflowRecoveryError {
  return value instanceof WorkflowRecoveryError
}

/** Stable identity shared by a controller and its cold-recovery envelope. */
export interface WorkflowRecoveryIdentity {
  /** Existing workflow-control record id. */
  readonly controlId: WorkflowControlRecord['id']
  /** Host-assigned workflow run id. */
  readonly workflowId: WorkflowRunId
  /** Durable session reference used to rebuild the parent context. */
  readonly sessionRef: WorkflowSessionRef
  /** Durable parent-agent reference. */
  readonly parentRef: WorkflowParentRef
  /** Capability reference whose provider is allowed to execute the step. */
  readonly capabilityRef: WorkflowCapabilityRef
  /** Provider reference selected for the recovery step. */
  readonly providerRef: WorkflowProviderRef
}

/** A known or explicitly unknown external operation in a checkpoint. */
export interface WorkflowRecoveryOperation {
  /** `registered` is replayable through the caller's explicit registry; `unknown` is never replayable. */
  readonly kind: 'registered' | 'unknown'
  /** Durable operation identity. */
  readonly operationId: WorkflowOperationId
  /** Provider idempotency key, when the provider supports one. */
  readonly idempotencyKey: WorkflowIdempotencyKey | null
  /** Whether repeating an unresolved operation is safe. */
  readonly idempotent: boolean
  /** Durable operation outcome. */
  readonly settlement: WorkflowRecoveryOperationSettlement
  /** Provider result, when a settlement has a known value. */
  readonly value: WorkflowJsonValue | null
}

/** Versioned, serializable workflow checkpoint. */
export interface WorkflowRecoveryCheckpoint {
  /** Checkpoint format version. */
  readonly version: typeof WORKFLOW_RECOVERY_CHECKPOINT_VERSION
  /** Controller generation that wrote this checkpoint. */
  readonly generation: number
  /** Explicitly registered step id. */
  readonly stepId: WorkflowStepId
  /** Version of the registered step implementation. */
  readonly stepVersion: number
  /** Plain JSON input passed to the registered step. */
  readonly input: WorkflowJsonValue
  /** Operation which must be understood before the step can be resumed. */
  readonly operation: WorkflowRecoveryOperation
}

/** Durable settlement facts carried by a recovery envelope and its projection. */
export interface WorkflowRecoverySettlement {
  /** Workflow-level settlement state. */
  readonly state: WorkflowRecoverySettlementState
  /** True when cancellation was durably observed before the owner died. */
  readonly observedBeforeDeath: boolean
  /** Operation identity associated with the settlement. */
  readonly operationId: WorkflowOperationId
  /** Idempotency identity associated with the settlement. */
  readonly idempotencyKey: WorkflowIdempotencyKey | null
  /** Completed value, or `null` for pending/cancelled/failed settlement. */
  readonly value: WorkflowJsonValue | null
  /** Durable cancellation or failure reason. */
  readonly reason: string | null
}

/** JSON envelope stored in the existing controller `nextStep` field. */
export interface WorkflowRecoveryEnvelope extends WorkflowRecoveryIdentity {
  /** Envelope kind. */
  readonly kind: typeof WORKFLOW_RECOVERY_KIND
  /** Envelope format version. */
  readonly version: typeof WORKFLOW_RECOVERY_VERSION
  /** The only checkpoint that may be cold-replayed. */
  readonly checkpoint: WorkflowRecoveryCheckpoint
  /** Durable workflow settlement facts. */
  readonly settlement: WorkflowRecoverySettlement
}

/** Full recovery projection combining the envelope with controller lease state. */
export interface WorkflowRecoveryRecord extends WorkflowRecoveryIdentity {
  /** Projection kind. */
  readonly kind: typeof WORKFLOW_RECOVERY_KIND
  /** Projection format version. */
  readonly version: typeof WORKFLOW_RECOVERY_VERSION
  /** Controller generation currently observed. */
  readonly generation: number
  /** Current lease owner, if any. */
  readonly ownerId: WorkflowOwnerId | null
  /** Current lease id, if any. */
  readonly leaseId: WorkflowControlRecord['leaseId']
  /** Current lease expiry, if any. */
  readonly expiresAt: number | null
  /** Recovery state derived from controller and envelope facts. */
  readonly state: WorkflowRecoveryState
  /** Versioned checkpoint, when one is present. */
  readonly checkpoint: WorkflowRecoveryCheckpoint
  /** Settlement facts, including observed cancellation. */
  readonly settlement: WorkflowRecoverySettlement
  /** Sanitized refusal/corruption reason, when the state is not replayable. */
  readonly reason: string | null
}

/** Input accepted by the operation constructor. */
export interface WorkflowRecoveryOperationInput {
  readonly kind: WorkflowRecoveryOperation['kind']
  readonly operationId: WorkflowOperationId
  readonly idempotencyKey?: WorkflowIdempotencyKey | null
  readonly idempotent: boolean
  readonly settlement: WorkflowRecoveryOperationSettlement
  readonly value?: WorkflowJsonValue | null
}

/** Input accepted by the checkpoint constructor. */
export interface WorkflowRecoveryCheckpointInput {
  readonly version?: typeof WORKFLOW_RECOVERY_CHECKPOINT_VERSION
  readonly generation: number
  readonly stepId: WorkflowStepId
  readonly stepVersion: number
  readonly input: WorkflowJsonValue
  readonly operation: WorkflowRecoveryOperationInput
}

/** Input accepted by the settlement constructor. */
export interface WorkflowRecoverySettlementInput {
  readonly state: WorkflowRecoverySettlementState
  readonly observedBeforeDeath?: boolean
  readonly operationId: WorkflowOperationId
  readonly idempotencyKey?: WorkflowIdempotencyKey | null
  readonly value?: WorkflowJsonValue | null
  readonly reason?: string | null
}

/** Input accepted by the envelope constructor. */
export interface WorkflowRecoveryEnvelopeInput extends WorkflowRecoveryIdentity {
  readonly kind?: typeof WORKFLOW_RECOVERY_KIND
  readonly version?: typeof WORKFLOW_RECOVERY_VERSION
  readonly checkpoint: WorkflowRecoveryCheckpointInput
  readonly settlement: WorkflowRecoverySettlementInput
}

/** A registered step's execution context. */
export interface WorkflowRecoveryStepContext {
  /** Current recovery identity. */
  readonly identity: WorkflowRecoveryIdentity
  /** Current versioned checkpoint. */
  readonly checkpoint: WorkflowRecoveryCheckpoint
  /** Current operation facts. */
  readonly operation: WorkflowRecoveryOperation
  /** Signal supplied by the recovery caller, or a never-aborted signal. */
  readonly signal: AbortSignal
  /** Look up a settled operation by idempotency key without invoking it again. */
  readonly suppressDuplicate: (identity: {
    readonly operationId?: WorkflowOperationId
    readonly idempotencyKey?: WorkflowIdempotencyKey
  }) => WorkflowRecoveryDuplicate
}

/** A registered step implementation. The function is process-local and is never persisted. */
export interface WorkflowRecoveryStepDefinition {
  /** Stable step id persisted in the checkpoint. */
  readonly id: WorkflowStepId
  /** Version of the process-local implementation. */
  readonly version: number
  /** Explicit process-local implementation; never placed in a recovery record. */
  readonly execute: (input: WorkflowJsonValue, context: WorkflowRecoveryStepContext) => unknown
}

/** One result of an explicitly registered step. */
export type WorkflowRecoveryStepOutcome =
  | { readonly kind: 'continue'; readonly checkpoint: WorkflowRecoveryCheckpointInput }
  | { readonly kind: 'completed'; readonly value?: WorkflowJsonValue | null }
  | { readonly kind: 'cancelled'; readonly reason?: string }
  | { readonly kind: 'failed'; readonly reason: string }

/** Result of checking whether an operation can be suppressed by its idempotency key. */
export interface WorkflowRecoveryDuplicate {
  /** True when a prior settled operation supplied the value. */
  readonly suppressed: boolean
  /** Prior settled operation identity, when suppression occurred. */
  readonly operationId?: WorkflowOperationId
  /** Prior settled idempotency key, when suppression occurred. */
  readonly idempotencyKey?: WorkflowIdempotencyKey
  /** Prior settled provider value, when suppression occurred. */
  readonly value?: WorkflowJsonValue | null
}

/** A reference lookup supplied by the host that is rebuilding a cold run. */
export interface WorkflowRecoveryReferenceResolver {
  /** Validate a capability reference. */
  readonly capability?: (reference: string) => boolean | Promise<boolean>
  /** Validate a provider reference. */
  readonly provider?: (reference: string) => boolean | Promise<boolean>
  /** Validate a durable session reference. */
  readonly session?: (reference: string) => boolean | Promise<boolean>
  /** Validate a durable parent-agent reference. */
  readonly parent?: (reference: string) => boolean | Promise<boolean>
}

/** Options for {@link WorkflowRecovery}. */
export interface WorkflowRecoveryOptions {
  /** Identity that must match both the envelope and controller record. */
  readonly identity: WorkflowRecoveryIdentity
  /** Process-local registry of explicitly registered recovery steps. */
  readonly registry: WorkflowRecoveryStepRegistry
  /** Live-reference checks; an omitted check refuses recovery instead of authorizing a structural-only reference. */
  readonly references?: WorkflowRecoveryReferenceResolver
  /** Clock used to classify lease expiry. */
  readonly now?: () => number
  /** Optional caller signal for the registered step. */
  readonly signal?: AbortSignal
}

/** A refusal that is safe to show to an operator without raw record data. */
export interface WorkflowRecoveryRefusal {
  /** Stable refusal code. */
  readonly code: WorkflowRecoveryErrorCode
  /** Sanitized explanation. */
  readonly message: string
}

/** Read-only result of validating one controller record. */
export interface WorkflowRecoveryInspection {
  /** Derived recovery state. */
  readonly state: WorkflowRecoveryState
  /** Validated recovery projection, or `null` for corrupt controller data. */
  readonly record: WorkflowRecoveryRecord | null
  /** Validated controller record, when the controller could load it. */
  readonly controlRecord: WorkflowControlRecord | null
  /** Safe refusal for unsafe, corrupt, or owner-active states. */
  readonly refusal?: WorkflowRecoveryRefusal
}

/** Result of attempting to claim a cold recovery lease. */
export interface WorkflowRecoveryReattachResult {
  /** `reattached` means the caller may invoke the registered step. */
  readonly status: 'reattached' | 'settled' | 'refused'
  /** State observed after the attempt. */
  readonly state: WorkflowRecoveryState
  /** Validated projection after the attempt, when available. */
  readonly record: WorkflowRecoveryRecord | null
  /** New controller token only for `reattached`. */
  readonly token?: WorkflowControlToken
  /** Safe refusal for a non-reattachable result. */
  readonly refusal?: WorkflowRecoveryRefusal
}

/** Result of executing or committing one recovery step. */
export interface WorkflowRecoveryExecutionResult {
  /** `continued` leaves an owner-active checkpoint; `settled` closes it. */
  readonly status: 'continued' | 'settled' | 'refused'
  /** State observed after the operation. */
  readonly state: WorkflowRecoveryState
  /** Validated projection after the operation, when available. */
  readonly record: WorkflowRecoveryRecord | null
  /** Safe refusal when the operation was rejected. */
  readonly refusal?: WorkflowRecoveryRefusal
}

type PlainRecord = Record<string, unknown>

const ENVELOPE_KEYS = new Set(['kind', 'version', 'controlId', 'workflowId', 'sessionRef', 'parentRef', 'capabilityRef', 'providerRef', 'checkpoint', 'settlement'])
const CHECKPOINT_KEYS = new Set(['version', 'generation', 'stepId', 'stepVersion', 'input', 'operation'])
const OPERATION_KEYS = new Set(['kind', 'operationId', 'idempotencyKey', 'idempotent', 'settlement', 'value'])
const SETTLEMENT_KEYS = new Set(['state', 'observedBeforeDeath', 'operationId', 'idempotencyKey', 'value', 'reason'])
const RECORD_KEYS = new Set(['kind', 'version', 'controlId', 'workflowId', 'sessionRef', 'parentRef', 'capabilityRef', 'providerRef', 'generation', 'ownerId', 'leaseId', 'expiresAt', 'state', 'checkpoint', 'settlement', 'reason'])
const SETTLEMENT_RESULT_KEYS = new Set(['kind', 'version', 'state', 'operationId', 'idempotencyKey', 'value', 'reason'])
const SETTLEMENT_RESULT_KIND = 'workflow-recovery-settlement'
const ACTIVE_CONTROL_STATES: readonly WorkflowControlRecord['state'][] = ['admitted', 'running', 'cancelling']
const NEVER_ABORTED = new AbortController().signal

function failure(code: WorkflowRecoveryErrorCode, message: string, cause?: unknown): WorkflowRecoveryError {
  return new WorkflowRecoveryError(message, code, cause === undefined ? undefined : { cause })
}

function plainObject(value: unknown, path: string, code: WorkflowRecoveryErrorCode): PlainRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw failure(code, `workflow recovery ${path} must be an object`)
  let prototype: object | null
  let keys: readonly (string | symbol)[]
  try {
    prototype = Reflect.getPrototypeOf(value)
    keys = Reflect.ownKeys(value)
  } catch (error: unknown) {
    throw failure(code, `workflow recovery ${path} cannot be inspected`, error)
  }
  if (prototype !== Object.prototype && prototype !== null) throw failure(code, `workflow recovery ${path} must be a plain object`)
  for (const key of keys) {
    if (typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(value, key)) {
      throw failure(code, `workflow recovery ${path} contains an unsupported property`)
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !('value' in descriptor)) throw failure(code, `workflow recovery ${path} contains an accessor`)
  }
  return value as PlainRecord
}

function exactKeys(value: PlainRecord, allowed: ReadonlySet<string>, path: string, code: WorkflowRecoveryErrorCode): void {
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw failure(code, `workflow recovery ${path} contains an unsupported field`)
  for (const key of allowed) if (!Object.prototype.hasOwnProperty.call(value, key)) throw failure(code, `workflow recovery ${path} is missing a field`)
}

function cloneJson(value: unknown, path: string, code: WorkflowRecoveryErrorCode, seen = new Set<object>()): WorkflowJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw failure(code, `workflow recovery ${path} contains a non-finite number`)
    return value
  }
  if (typeof value !== 'object') throw failure(code, `workflow recovery ${path} is not plain JSON`)
  if (seen.has(value)) throw failure(code, `workflow recovery ${path} is cyclic`)
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      if (Object.keys(value).length !== value.length) throw failure(code, `workflow recovery ${path} is a sparse array`)
      for (const key of Reflect.ownKeys(value)) {
        if (key === 'length') continue
        if (typeof key !== 'string' || !/^(?:0|[1-9]\d*)$/u.test(key) || Number(key) >= value.length) {
          throw failure(code, `workflow recovery ${path} contains an unsupported array property`)
        }
      }
      const result: WorkflowJsonValue[] = []
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
        if (descriptor === undefined || !('value' in descriptor)) throw failure(code, `workflow recovery ${path}[${index}] is an accessor`)
        result.push(cloneJson(descriptor.value, `${path}[${index}]`, code, seen))
      }
      return result
    }
    const object = plainObject(value, path, code)
    const result: Record<string, WorkflowJsonValue> = {}
    for (const key of Object.keys(object)) {
      Object.defineProperty(result, key, {
        configurable: true,
        enumerable: true,
        value: cloneJson(object[key], `${path}.${key}`, code, seen),
        writable: true,
      })
    }
    return result
  } finally {
    seen.delete(value)
  }
}

function stringValue(value: unknown, path: string, code: WorkflowRecoveryErrorCode): string {
  if (typeof value !== 'string' || value.length === 0 || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw failure(code, `workflow recovery ${path} must be a non-empty safe string`)
  }
  return value
}

function referenceValue(value: unknown, path: string, code: WorkflowRecoveryErrorCode): string {
  const result = stringValue(value, path, code)
  if (result.trim() !== result) throw failure(code, `workflow recovery ${path} must be normalized`)
  return result
}

function integerValue(value: unknown, path: string, minimum: number, code: WorkflowRecoveryErrorCode): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) {
    throw failure(code, `workflow recovery ${path} must be a safe integer`)
  }
  return value
}

function finiteValue(value: unknown, path: string, code: WorkflowRecoveryErrorCode): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw failure(code, `workflow recovery ${path} must be finite`)
  return value
}

function nullableString(value: unknown, path: string, code: WorkflowRecoveryErrorCode): string | null {
  return value === null ? null : stringValue(value, path, code)
}

function jsonEqual(left: WorkflowJsonValue, right: WorkflowJsonValue): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

function canonicalJson(value: WorkflowJsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    const array = value as readonly WorkflowJsonValue[]
    return `[${array.map(item => canonicalJson(item)).join(',')}]`
  }
  const object = value as { readonly [key: string]: WorkflowJsonValue }
  const entries = Object.entries(object).sort(([left], [right]) => left.localeCompare(right))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
}

function operation(value: unknown, code: WorkflowRecoveryErrorCode): WorkflowRecoveryOperation {
  const object = plainObject(value, 'checkpoint.operation', code)
  exactKeys(object, OPERATION_KEYS, 'checkpoint.operation', code)
  const kind = object.kind
  if (kind !== 'registered' && kind !== 'unknown') throw failure(code, 'workflow recovery operation kind is invalid')
  const settlement = object.settlement
  if (settlement !== 'pending' && settlement !== 'settled' && settlement !== 'failed'
    && settlement !== 'cancelled' && settlement !== 'unknown') {
    throw failure(code, 'workflow recovery operation settlement is invalid')
  }
  const idempotent = object.idempotent
  if (typeof idempotent !== 'boolean') throw failure(code, 'workflow recovery operation idempotent flag is invalid')
  const operationValue = cloneJson(object.value, 'checkpoint.operation.value', code)
  if (settlement !== 'settled' && operationValue !== null) {
    throw failure(code, 'workflow recovery unsettled operation cannot carry a value')
  }
  return Object.freeze({
    kind,
    operationId: stringValue(object.operationId, 'checkpoint.operationId', code) as WorkflowOperationId,
    idempotencyKey: nullableString(object.idempotencyKey, 'checkpoint.idempotencyKey', code) as WorkflowIdempotencyKey | null,
    idempotent,
    settlement,
    value: operationValue,
  })
}

function checkpoint(value: unknown, code: WorkflowRecoveryErrorCode): WorkflowRecoveryCheckpoint {
  const object = plainObject(value, 'checkpoint', code)
  exactKeys(object, CHECKPOINT_KEYS, 'checkpoint', code)
  const version = integerValue(object.version, 'checkpoint.version', 1, code)
  if (version !== WORKFLOW_RECOVERY_CHECKPOINT_VERSION) throw failure(code, 'workflow recovery checkpoint version is unsupported')
  return Object.freeze({
    version: WORKFLOW_RECOVERY_CHECKPOINT_VERSION,
    generation: integerValue(object.generation, 'checkpoint.generation', 0, code),
    stepId: stringValue(object.stepId, 'checkpoint.stepId', code) as WorkflowStepId,
    stepVersion: integerValue(object.stepVersion, 'checkpoint.stepVersion', 1, code),
    input: cloneJson(object.input, 'checkpoint.input', code),
    operation: operation(object.operation, code),
  })
}

function settlement(value: unknown, code: WorkflowRecoveryErrorCode): WorkflowRecoverySettlement {
  const object = plainObject(value, 'settlement', code)
  exactKeys(object, SETTLEMENT_KEYS, 'settlement', code)
  const state = object.state
  if (state !== 'pending' && state !== 'completed' && state !== 'cancelled' && state !== 'failed') {
    throw failure(code, 'workflow recovery settlement state is invalid')
  }
  if (typeof object.observedBeforeDeath !== 'boolean') throw failure(code, 'workflow recovery cancellation observation is invalid')
  const reason = nullableString(object.reason, 'settlement.reason', code)
  if ((state === 'cancelled' || state === 'failed') && reason === null) {
    throw failure(code, 'workflow recovery terminal refusal needs a reason')
  }
  if ((state === 'pending' || state === 'completed') && reason !== null) {
    throw failure(code, 'workflow recovery settlement has an unsupported reason')
  }
  if (state !== 'completed' && object.value !== null) {
    throw failure(code, 'workflow recovery non-completed settlement cannot carry a value')
  }
  if (object.observedBeforeDeath && state !== 'cancelled') {
    throw failure(code, 'workflow recovery death observation only applies to cancellation')
  }
  const result: WorkflowRecoverySettlement = Object.freeze({
    state,
    observedBeforeDeath: object.observedBeforeDeath,
    operationId: stringValue(object.operationId, 'settlement.operationId', code) as WorkflowOperationId,
    idempotencyKey: nullableString(object.idempotencyKey, 'settlement.idempotencyKey', code) as WorkflowIdempotencyKey | null,
    value: cloneJson(object.value, 'settlement.value', code),
    reason,
  })
  return result
}

function identity(value: PlainRecord, code: WorkflowRecoveryErrorCode): WorkflowRecoveryIdentity {
  return Object.freeze({
    controlId: referenceValue(value.controlId, 'controlId', code) as WorkflowRecoveryIdentity['controlId'],
    workflowId: referenceValue(value.workflowId, 'workflowId', code) as WorkflowRunId,
    sessionRef: referenceValue(value.sessionRef, 'sessionRef', code) as WorkflowSessionRef,
    parentRef: referenceValue(value.parentRef, 'parentRef', code) as WorkflowParentRef,
    capabilityRef: referenceValue(value.capabilityRef, 'capabilityRef', code) as WorkflowCapabilityRef,
    providerRef: referenceValue(value.providerRef, 'providerRef', code) as WorkflowProviderRef,
  })
}

function assertSettlementIdentity(
  checkpointValue: WorkflowRecoveryCheckpoint,
  settlementValue: WorkflowRecoverySettlement,
  code: WorkflowRecoveryErrorCode,
): void {
  if (checkpointValue.operation.operationId !== settlementValue.operationId
    || checkpointValue.operation.idempotencyKey !== settlementValue.idempotencyKey) {
    throw failure(code, 'workflow recovery settlement identity does not match the checkpoint operation')
  }
  if (settlementValue.state === 'completed' && checkpointValue.operation.settlement !== 'settled') {
    throw failure(code, 'workflow recovery completed settlement has an unresolved operation')
  }
}

function envelopeFromObject(value: unknown, code: WorkflowRecoveryErrorCode): WorkflowRecoveryEnvelope {
  const object = plainObject(value, 'envelope', code)
  exactKeys(object, ENVELOPE_KEYS, 'envelope', code)
  if (object.kind !== WORKFLOW_RECOVERY_KIND) throw failure(code, 'workflow recovery envelope kind is invalid')
  if (object.version !== WORKFLOW_RECOVERY_VERSION) throw failure(code, 'workflow recovery envelope version is unsupported')
  const result = {
    kind: WORKFLOW_RECOVERY_KIND,
    version: WORKFLOW_RECOVERY_VERSION,
    ...identity(object, code),
    checkpoint: checkpoint(object.checkpoint, code),
    settlement: settlement(object.settlement, code),
  }
  assertSettlementIdentity(result.checkpoint, result.settlement, code)
  return Object.freeze(result)
}

function callerError(error: unknown, message: string): WorkflowRecoveryError {
  return error instanceof WorkflowRecoveryError
    ? error
    : failure('WORKFLOW_RECOVERY_INVALID_ARGUMENT', message, error)
}

function cloneEnvelope(envelope: WorkflowRecoveryEnvelope): WorkflowJsonValue {
  return cloneJson(envelope, 'envelope', 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
}

/**
 * Validate and detach a recovery operation from caller-owned data.
 * @param input - operation identity and settlement facts.
 * @returns a frozen JSON-safe operation.
 */
export function createWorkflowRecoveryOperation(input: WorkflowRecoveryOperationInput): WorkflowRecoveryOperation {
  try {
    return operation({
      kind: input.kind,
      operationId: input.operationId,
      idempotencyKey: input.idempotencyKey === undefined ? null : input.idempotencyKey,
      idempotent: input.idempotent,
      settlement: input.settlement,
      value: input.value === undefined ? null : input.value,
    }, 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
  } catch (error: unknown) {
    throw callerError(error, 'workflow recovery operation is invalid')
  }
}

/**
 * Validate and detach a versioned recovery checkpoint from caller-owned data.
 * @param input - checkpoint version, step identity, input, and operation.
 * @returns a frozen JSON-safe checkpoint.
 */
export function createWorkflowRecoveryCheckpoint(input: WorkflowRecoveryCheckpointInput): WorkflowRecoveryCheckpoint {
  try {
    return checkpoint({
      version: input.version ?? WORKFLOW_RECOVERY_CHECKPOINT_VERSION,
      generation: input.generation,
      stepId: input.stepId,
      stepVersion: input.stepVersion,
      input: input.input,
      operation: createWorkflowRecoveryOperation(input.operation),
    }, 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
  } catch (error: unknown) {
    throw callerError(error, 'workflow recovery checkpoint is invalid')
  }
}

/**
 * Validate and detach a workflow settlement from caller-owned data.
 * @param input - workflow settlement and operation identity.
 * @returns a frozen JSON-safe settlement.
 */
export function createWorkflowRecoverySettlement(input: WorkflowRecoverySettlementInput): WorkflowRecoverySettlement {
  try {
    return settlement({
      state: input.state,
      observedBeforeDeath: input.observedBeforeDeath ?? false,
      operationId: input.operationId,
      idempotencyKey: input.idempotencyKey === undefined ? null : input.idempotencyKey,
      value: input.value === undefined ? null : input.value,
      reason: input.reason === undefined ? null : input.reason,
    }, 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
  } catch (error: unknown) {
    throw callerError(error, 'workflow recovery settlement is invalid')
  }
}

/**
 * Create a JSON-safe recovery envelope for a controller's `initialStep` or `nextStep`.
 * @param input - durable workflow identity, checkpoint, and settlement.
 * @returns a frozen versioned recovery envelope.
 */
export function createWorkflowRecoveryEnvelope(input: WorkflowRecoveryEnvelopeInput): WorkflowRecoveryEnvelope {
  try {
    return envelopeFromObject({
      kind: input.kind ?? WORKFLOW_RECOVERY_KIND,
      version: input.version ?? WORKFLOW_RECOVERY_VERSION,
      controlId: input.controlId,
      workflowId: input.workflowId,
      sessionRef: input.sessionRef,
      parentRef: input.parentRef,
      capabilityRef: input.capabilityRef,
      providerRef: input.providerRef,
      checkpoint: createWorkflowRecoveryCheckpoint(input.checkpoint),
      settlement: createWorkflowRecoverySettlement(input.settlement),
    }, 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
  } catch (error: unknown) {
    throw callerError(error, 'workflow recovery envelope is invalid')
  }
}

/**
 * Serialize a validated envelope for the existing controller `nextStep` field.
 * @param envelope - validated recovery envelope.
 * @returns a detached JSON value suitable for controller persistence.
 */
export function serializeWorkflowRecoveryEnvelope(envelope: WorkflowRecoveryEnvelope): WorkflowJsonValue {
  return cloneEnvelope(envelope)
}

/**
 * Decode a persisted recovery envelope and reject corruption or unsupported versions.
 * @param value - parsed persisted value.
 * @returns a validated frozen recovery envelope.
 */
export function decodeWorkflowRecoveryEnvelope(value: unknown): WorkflowRecoveryEnvelope {
  return envelopeFromObject(value, 'WORKFLOW_RECOVERY_CORRUPT')
}

function decodeState(value: unknown, code: WorkflowRecoveryErrorCode): WorkflowRecoveryState {
  if (value === 'completed' || value === 'cancelled' || value === 'failed' || value === 'interrupted-safe'
    || value === 'unsafe' || value === 'corrupt' || value === 'owner-active') return value
  throw failure(code, 'workflow recovery state is invalid')
}

/**
 * Decode a full projected recovery record for artifact or process boundaries.
 * @param value - parsed projected record.
 * @returns a validated frozen recovery projection.
 */
export function decodeWorkflowRecoveryRecord(value: unknown): WorkflowRecoveryRecord {
  const object = plainObject(value, 'record', 'WORKFLOW_RECOVERY_CORRUPT')
  exactKeys(object, RECORD_KEYS, 'record', 'WORKFLOW_RECOVERY_CORRUPT')
  const recordIdentity = identity(object, 'WORKFLOW_RECOVERY_CORRUPT')
  const state = decodeState(object.state, 'WORKFLOW_RECOVERY_CORRUPT')
  const checkpointValue = checkpoint(object.checkpoint, 'WORKFLOW_RECOVERY_CORRUPT')
  const settlementValue = settlement(object.settlement, 'WORKFLOW_RECOVERY_CORRUPT')
  assertSettlementIdentity(checkpointValue, settlementValue, 'WORKFLOW_RECOVERY_CORRUPT')
  const ownerId = nullableString(object.ownerId, 'ownerId', 'WORKFLOW_RECOVERY_CORRUPT') as WorkflowOwnerId | null
  const leaseId = nullableString(object.leaseId, 'leaseId', 'WORKFLOW_RECOVERY_CORRUPT') as WorkflowControlRecord['leaseId']
  const expiresAt = object.expiresAt === null ? null : finiteValue(object.expiresAt, 'expiresAt', 'WORKFLOW_RECOVERY_CORRUPT')
  const generation = integerValue(object.generation, 'generation', 0, 'WORKFLOW_RECOVERY_CORRUPT')
  const reason = nullableString(object.reason, 'reason', 'WORKFLOW_RECOVERY_CORRUPT')
  const hasOwner = ownerId !== null || leaseId !== null || expiresAt !== null
  if ((state === 'owner-active') !== hasOwner) throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery lease fields do not match state')
  if (state === 'owner-active' && (ownerId === null || leaseId === null || expiresAt === null)) {
    throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery owner-active state has no complete lease')
  }
  if (state === 'owner-active' && settlementValue.state !== 'pending') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'owner-active recovery cannot be settled')
  if (state === 'interrupted-safe' && settlementValue.state !== 'pending') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'interrupted-safe recovery cannot be settled')
  if (state === 'unsafe' && (reason === null || settlementValue.state !== 'pending')) throw failure('WORKFLOW_RECOVERY_CORRUPT', 'unsafe recovery record is incomplete')
  if (state === 'corrupt' && reason === null) throw failure('WORKFLOW_RECOVERY_CORRUPT', 'corrupt recovery record needs a reason')
  if (state === 'completed' && settlementValue.state !== 'completed') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'completed recovery has no completed settlement')
  if (state === 'cancelled' && settlementValue.state !== 'cancelled') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'cancelled recovery has no cancelled settlement')
  if (state === 'failed' && settlementValue.state !== 'failed') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'failed recovery has no failed settlement')
  return Object.freeze({
    kind: WORKFLOW_RECOVERY_KIND,
    version: WORKFLOW_RECOVERY_VERSION,
    ...recordIdentity,
    generation,
    ownerId,
    leaseId,
    expiresAt,
    state,
    checkpoint: checkpointValue,
    settlement: settlementValue,
    reason,
  })
}

/** Registry for process-local step implementations referenced by durable ids. */
export class WorkflowRecoveryStepRegistry {
  private readonly steps = new Map<string, WorkflowRecoveryStepDefinition>()

  /**
   * Register one explicit step and return its disposer.
   * @param definition - stable step identity and process-local implementation.
   * @returns a disposer that removes this exact registration.
   */
  register(definition: WorkflowRecoveryStepDefinition): () => void {
    const candidate = definition as unknown
    if (typeof candidate !== 'object' || candidate === null
      || typeof (candidate as { readonly execute?: unknown }).execute !== 'function'
      || typeof (candidate as { readonly id?: unknown }).id !== 'string'
      || (candidate as { readonly id: string }).id.length === 0
      || !Number.isSafeInteger((candidate as { readonly version?: unknown }).version)
      || (candidate as { readonly version: number }).version < 1) {
      throw failure('WORKFLOW_RECOVERY_INVALID_ARGUMENT', 'workflow recovery step registration is invalid')
    }
    const key = `${definition.id}\u0000${String(definition.version)}`
    if (this.steps.has(key)) throw failure('WORKFLOW_RECOVERY_INVALID_ARGUMENT', 'workflow recovery step is already registered')
    const stored = Object.freeze({ ...definition })
    this.steps.set(key, stored)
    return () => {
      if (this.steps.get(key) === stored) this.steps.delete(key)
    }
  }

  /**
   * Find a registered step by its durable id and version.
   * @param id - durable step id.
   * @param version - durable implementation version.
   * @returns the process-local implementation, or undefined when absent.
   */
  resolve(id: WorkflowStepId, version: number): WorkflowRecoveryStepDefinition | undefined {
    return this.steps.get(`${id}\u0000${String(version)}`)
  }
}

function refusal(error: WorkflowRecoveryError): WorkflowRecoveryRefusal {
  return { code: error.code, message: error.message }
}

function errorFromUnknown(error: unknown, fallback: WorkflowRecoveryErrorCode, message: string): WorkflowRecoveryError {
  if (error instanceof WorkflowRecoveryError) return error
  return failure(fallback, message, error)
}

function activeControl(record: WorkflowControlRecord): boolean {
  return ACTIVE_CONTROL_STATES.includes(record.state)
}

function expired(record: WorkflowControlRecord, now: number): boolean {
  return activeControl(record) && record.expiresAt !== null && now >= record.expiresAt
}

function terminalSettlement(value: unknown): WorkflowRecoverySettlement | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  let object: PlainRecord
  try {
    object = plainObject(value, 'result', 'WORKFLOW_RECOVERY_CORRUPT')
    exactKeys(object, SETTLEMENT_RESULT_KEYS, 'result', 'WORKFLOW_RECOVERY_CORRUPT')
  } catch {
    return undefined
  }
  if (object.kind !== SETTLEMENT_RESULT_KIND || object.version !== WORKFLOW_RECOVERY_SETTLEMENT_VERSION) return undefined
  const state = object.state
  if (state !== 'completed' && state !== 'failed') return undefined
  try {
    return createWorkflowRecoverySettlement({
      state,
      operationId: object.operationId as WorkflowOperationId,
      idempotencyKey: object.idempotencyKey as WorkflowIdempotencyKey | null,
      value: object.value as WorkflowJsonValue,
      reason: object.reason as string | null,
    })
  } catch {
    return undefined
  }
}

function terminalResult(settlementValue: WorkflowRecoverySettlement): WorkflowJsonValue {
  return {
    kind: SETTLEMENT_RESULT_KIND,
    version: WORKFLOW_RECOVERY_SETTLEMENT_VERSION,
    state: settlementValue.state === 'completed' ? 'completed' : 'failed',
    operationId: settlementValue.operationId,
    idempotencyKey: settlementValue.idempotencyKey,
    value: settlementValue.value,
    reason: settlementValue.reason,
  }
}

function identityMatches(left: WorkflowRecoveryIdentity, right: WorkflowRecoveryIdentity): boolean {
  return left.controlId === right.controlId
    && left.workflowId === right.workflowId
    && left.sessionRef === right.sessionRef
    && left.parentRef === right.parentRef
    && left.capabilityRef === right.capabilityRef
    && left.providerRef === right.providerRef
}

function controllerEnvelopeValue(record: WorkflowControlRecord): unknown {
  return record.checkpoint?.nextStep ?? record.nextStep
}

function operationMatches(
  left: WorkflowRecoveryOperation,
  right: WorkflowSideEffectRecord | WorkflowCheckpoint | WorkflowRecoveryCheckpoint,
): boolean {
  const other = 'operation' in right ? right.operation : right
  return left.operationId === other.operationId && left.idempotencyKey === other.idempotencyKey
}

function projected(
  identityValue: WorkflowRecoveryIdentity,
  control: WorkflowControlRecord,
  envelope: WorkflowRecoveryEnvelope,
  state: WorkflowRecoveryState,
  settlementValue: WorkflowRecoverySettlement,
  reason: string | null,
): WorkflowRecoveryRecord {
  return decodeWorkflowRecoveryRecord({
    kind: WORKFLOW_RECOVERY_KIND,
    version: WORKFLOW_RECOVERY_VERSION,
    ...identityValue,
    generation: control.generation,
    ownerId: state === 'owner-active' ? control.ownerId : null,
    leaseId: state === 'owner-active' ? control.leaseId : null,
    expiresAt: state === 'owner-active' ? control.expiresAt : null,
    state,
    checkpoint: envelope.checkpoint,
    settlement: settlementValue,
    reason,
  })
}

function safeFailureState(error: WorkflowRecoveryError): WorkflowRecoveryState {
  switch (error.code) {
    case 'WORKFLOW_RECOVERY_CORRUPT':
    case 'WORKFLOW_RECOVERY_INVALID_ARGUMENT':
      return 'corrupt'
    case 'WORKFLOW_RECOVERY_IDENTITY_MISMATCH':
    case 'WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE':
    case 'WORKFLOW_RECOVERY_STEP_UNKNOWN':
    case 'WORKFLOW_RECOVERY_OPERATION_UNKNOWN':
    case 'WORKFLOW_RECOVERY_UNSAFE_RESUME':
    case 'WORKFLOW_RECOVERY_FENCED':
    case 'WORKFLOW_RECOVERY_OWNER_ACTIVE':
    case 'WORKFLOW_RECOVERY_SETTLED':
    case 'WORKFLOW_RECOVERY_OPERATION_INVALID':
      return 'unsafe'
    default:
      error.code satisfies WorkflowRecoveryErrorCode
      return 'unsafe'
  }
}

/**
 * Host-side cold-recovery coordinator over an existing workflow controller.
 * It claims one fenced lease, validates one registered step, and commits only
 * through the controller's existing side-effect/checkpoint/settlement methods.
 */
export class WorkflowRecovery {
  private readonly controller: WorkflowController
  private readonly identity: WorkflowRecoveryIdentity
  private readonly registry: WorkflowRecoveryStepRegistry
  private readonly references: WorkflowRecoveryReferenceResolver
  private readonly now: () => number
  private readonly signal: AbortSignal
  private handoffGeneration: number | undefined

  /** Construct a recovery coordinator for one existing controller. */
  constructor(controller: WorkflowController, options: WorkflowRecoveryOptions) {
    this.controller = controller
    this.identity = identity(options.identity as unknown as PlainRecord, 'WORKFLOW_RECOVERY_INVALID_ARGUMENT')
    this.registry = options.registry
    this.references = options.references === undefined ? {} : { ...options.references }
    this.now = options.now ?? Date.now
    this.signal = options.signal ?? NEVER_ABORTED
    const now = this.now()
    if (!Number.isFinite(now)) throw failure('WORKFLOW_RECOVERY_INVALID_ARGUMENT', 'workflow recovery clock must be finite')
  }

  /**
   * Validate the controller record and derive its cold-recovery state.
   * @returns the current recovery inspection and safe refusal, when applicable.
   */
  async inspect(): Promise<WorkflowRecoveryInspection> {
    let control: WorkflowControlRecord
    try {
      control = await this.controller.snapshot()
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery could not load the controller record')
      return { state: 'corrupt', record: null, controlRecord: null, refusal: refusal(typed) }
    }

    let envelope: WorkflowRecoveryEnvelope
    try {
      envelope = decodeWorkflowRecoveryEnvelope(controllerEnvelopeValue(control))
      if (envelope.controlId !== control.id || !identityMatches(envelope, this.identity)) {
        throw failure('WORKFLOW_RECOVERY_IDENTITY_MISMATCH', 'workflow recovery identity does not match the controller')
      }
      if (control.checkpoint !== null && !jsonEqual(control.checkpoint.nextStep, cloneEnvelope(envelope))) {
        throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery checkpoint does not match controller nextStep')
      }
      if (control.checkpoint !== null && !operationMatches(envelope.checkpoint.operation, control.checkpoint)) {
        throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery operation does not match controller checkpoint')
      }
      if (control.checkpoint !== null && envelope.checkpoint.operation.settlement !== 'settled') {
        throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery checkpoint does not contain a settled operation')
      }
      if (control.sideEffect !== null && operationMatches(envelope.checkpoint.operation, control.sideEffect)
        && control.sideEffect.settled && envelope.checkpoint.operation.settlement === 'settled'
        && !jsonEqual(envelope.checkpoint.operation.value, control.sideEffect.value)) {
        throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery operation value disagrees with the controller')
      }
      await this.validateReferences(envelope)
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery envelope is corrupt')
      return {
        state: safeFailureState(typed),
        record: null,
        controlRecord: control,
        refusal: refusal(typed),
      }
    }

    const now = this.readNow()
    try {
      const result = this.classify(control, envelope, now)
      const record = projected(this.identity, control, envelope, result.state, result.settlement, result.reason)
      return {
        state: result.state,
        record,
        controlRecord: control,
        ...result.refusal === undefined ? {} : { refusal: result.refusal },
      }
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery record is not safe to use')
      return {
        state: safeFailureState(typed),
        record: null,
        controlRecord: control,
        refusal: refusal(typed),
      }
    }
  }

  /**
   * Claim an expired interrupted checkpoint without replaying unknown data.
   * @param ownerValue - new process owner identity.
   * @returns a reattach token, terminal result, or safe refusal.
   */
  async reattach(ownerValue: WorkflowOwnerId): Promise<WorkflowRecoveryReattachResult> {
    const before = await this.inspect()
    if (before.state === 'completed' || before.state === 'failed') {
      return { status: 'settled', state: before.state, record: before.record }
    }
    if (before.state === 'cancelled') {
      if (before.controlRecord?.state === 'settled') return { status: 'settled', state: 'cancelled', record: before.record }
      const controlRecord = before.controlRecord
      if (controlRecord !== null && controlRecord.sideEffect !== null && !controlRecord.sideEffect.settled) {
        return this.refused(before, 'WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow cancellation observed with an unresolved operation')
      }
      try {
        const token = await this.controller.acquire(ownerValue)
        this.handoffGeneration = token.generation
        await this.prepareSettlement(token, await this.controller.snapshot())
        await this.controller.requestCancel(token, before.record?.settlement.reason ?? 'workflow cancelled before process death')
        await this.controller.settle(token)
        const after = await this.inspect()
        this.handoffGeneration = undefined
        return { status: 'settled', state: after.state, record: after.record, ...after.refusal === undefined ? {} : { refusal: after.refusal } }
      } catch (error: unknown) {
        this.handoffGeneration = undefined
        return this.refused(before, 'WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow cancellation could not be finalized safely', error)
      }
    }
    if (before.state !== 'interrupted-safe') {
      if (before.state === 'owner-active') {
        return this.refused(before, 'WORKFLOW_RECOVERY_OWNER_ACTIVE', 'workflow still has an active owner lease')
      }
      return {
        status: 'refused',
        state: before.state,
        record: before.record,
        refusal: before.refusal ?? { code: 'WORKFLOW_RECOVERY_UNSAFE_RESUME', message: 'workflow recovery is not safe to reattach' },
      }
    }
    try {
      const token = await this.controller.acquire(ownerValue)
      const control = await this.controller.snapshot()
      if (control.state !== 'admitted' || control.generation !== token.generation) {
        throw failure('WORKFLOW_RECOVERY_FENCED', 'workflow recovery lease changed during reattach')
      }
      this.handoffGeneration = token.generation
      const after = await this.inspect()
      if (after.record === null) throw failure('WORKFLOW_RECOVERY_CORRUPT', 'workflow recovery disappeared after reattach')
      return { status: 'reattached', state: after.state, record: after.record, token }
    } catch (error: unknown) {
      this.handoffGeneration = undefined
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_FENCED', 'workflow recovery lease was fenced during reattach')
      const after = await this.inspect()
      return this.refused(after, typed.code, typed.message, typed)
    }
  }

  /**
   * Execute the explicitly registered step and commit its serializable outcome.
   * @param token - current controller lease token.
   * @returns a committed continuation, terminal result, or safe refusal.
   */
  async execute(token: WorkflowControlToken): Promise<WorkflowRecoveryExecutionResult> {
    let inspection: WorkflowRecoveryInspection
    try {
      await this.controller.heartbeat(token)
      inspection = await this.inspect()
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_FENCED', 'workflow recovery token was fenced')
      return { status: 'refused', state: 'unsafe', record: null, refusal: refusal(typed) }
    }
    if (inspection.record === null) return { status: 'refused', state: inspection.state, record: null, ...inspection.refusal === undefined ? {} : { refusal: inspection.refusal } }
    if (inspection.controlRecord?.cancellationReason !== null && inspection.controlRecord?.cancellationReason !== undefined) {
      return this.cancelWithToken(token, inspection.controlRecord.cancellationReason)
    }
    if (inspection.state !== 'owner-active') {
      return { status: 'refused', state: inspection.state, record: inspection.record, ...inspection.refusal === undefined ? {} : { refusal: inspection.refusal } }
    }
    let envelope = await this.readEnvelope()
    if (envelope.checkpoint.operation.kind === 'unknown' || envelope.checkpoint.operation.settlement === 'unknown') {
      return this.refused(inspection, 'WORKFLOW_RECOVERY_OPERATION_UNKNOWN', 'workflow recovery contains an unknown operation')
    }
    if (envelope.checkpoint.operation.settlement === 'failed' || envelope.checkpoint.operation.settlement === 'cancelled') {
      return this.refused(inspection, 'WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery operation has no replayable settlement')
    }
    let control = inspection.controlRecord
    if (control === null) return this.refused(inspection, 'WORKFLOW_RECOVERY_CORRUPT', 'workflow controller record disappeared')
    if (control.sideEffect?.settled === true) {
      await this.reconcileSettledSideEffect(token, control, envelope)
      envelope = await this.readEnvelope()
      control = await this.controller.snapshot()
    }
    const operationFacts = this.effectiveOperation(envelope, control)
    const definition = this.registry.resolve(envelope.checkpoint.stepId, envelope.checkpoint.stepVersion)
    if (definition === undefined) {
      return this.refused(inspection, 'WORKFLOW_RECOVERY_STEP_UNKNOWN', 'workflow recovery step is not registered')
    }
    if (this.signal.aborted) return this.cancelWithToken(token, 'workflow recovery signal aborted')
    const context: WorkflowRecoveryStepContext = {
      identity: this.identity,
      checkpoint: createWorkflowRecoveryCheckpoint({ ...envelope.checkpoint, operation: operationFacts }),
      operation: operationFacts,
      signal: this.signal,
      suppressDuplicate: value => this.suppressDuplicateFrom(operationFacts, value),
    }
    let rawOutcome: unknown
    try {
      rawOutcome = await definition.execute(envelope.checkpoint.input, context)
    } catch {
      const current = await this.controller.snapshot()
      if (current.cancellationReason !== null) return this.cancelWithToken(token, current.cancellationReason)
      return this.commit(token, { kind: 'failed', reason: 'registered recovery step failed' })
    }
    return this.commit(token, rawOutcome)
  }

  /**
   * Commit a serializable step outcome through the existing controller.
   * @param token - current controller lease token.
   * @param rawOutcome - JSON outcome returned by the registered step.
   * @returns a committed continuation, terminal result, or safe refusal.
   */
  async commit(token: WorkflowControlToken, rawOutcome: unknown): Promise<WorkflowRecoveryExecutionResult> {
    let outcome: WorkflowRecoveryStepOutcome
    try {
      outcome = this.decodeOutcome(rawOutcome)
      await this.controller.heartbeat(token)
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery outcome or token is invalid')
      return { status: 'refused', state: 'unsafe', record: null, refusal: refusal(typed) }
    }
    const current = await this.inspect()
    if (current.controlRecord?.cancellationReason !== null && current.controlRecord?.cancellationReason !== undefined) {
      return this.cancelWithToken(token, current.controlRecord.cancellationReason)
    }
    if (current.record === null || current.state !== 'owner-active') {
      return { status: 'refused', state: current.state, record: current.record, ...current.refusal === undefined ? {} : { refusal: current.refusal } }
    }
    const currentControl = current.controlRecord
    if (currentControl === null) {
      return { status: 'refused', state: 'corrupt', record: current.record, refusal: { code: 'WORKFLOW_RECOVERY_CORRUPT', message: 'workflow controller record disappeared' } }
    }
    try {
      switch (outcome.kind) {
        case 'completed': {
          const operationEnvelope = await this.prepareSettlement(token, currentControl)
          const operationFacts = operationEnvelope.checkpoint.operation
          const completed = createWorkflowRecoverySettlement({
            state: 'completed',
            operationId: operationFacts.operationId,
            idempotencyKey: operationFacts.idempotencyKey,
            value: outcome.value === undefined ? null : outcome.value,
          })
          await this.controller.settle(token, terminalResult(completed))
          break
        }
        case 'failed': {
          const operationEnvelope = await this.prepareSettlement(token, currentControl)
          const operationFacts = operationEnvelope.checkpoint.operation
          const failed = createWorkflowRecoverySettlement({
            state: 'failed',
            operationId: operationFacts.operationId,
            idempotencyKey: operationFacts.idempotencyKey,
            reason: outcome.reason,
          })
          await this.controller.settle(token, terminalResult(failed))
          break
        }
        case 'cancelled':
          await this.prepareSettlement(token, currentControl)
          await this.controller.requestCancel(token, outcome.reason)
          await this.controller.settle(token)
          break
        case 'continue':
          await this.commitCheckpoint(token, outcome.checkpoint)
          break
        default:
          outcome satisfies never
          throw failure('WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery outcome kind is invalid')
      }
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery outcome could not be committed')
      const after = await this.inspect()
      return this.refused(after, typed.code, typed.message, typed)
    }
    const after = await this.inspect()
    if (outcome.kind !== 'continue') this.handoffGeneration = undefined
    return {
      status: outcome.kind === 'continue' ? 'continued' : 'settled',
      state: after.state,
      record: after.record,
      ...after.refusal === undefined ? {} : { refusal: after.refusal },
    }
  }

  /**
   * Record owner cancellation; a later cold start will finalize, never replay, it.
   * @param token - current controller lease token.
   * @param reason - durable cancellation reason.
   * @returns the inspection after recording cancellation.
   */
  async observeCancellation(token: WorkflowControlToken, reason?: string): Promise<WorkflowRecoveryInspection> {
    await this.controller.requestCancel(token, reason)
    return this.inspect()
  }

  /**
   * Return a settled prior operation when its idempotency identity matches.
   * @param token - current controller lease token.
   * @param value - operation id and/or provider idempotency key to compare.
   * @returns duplicate-suppression facts and the prior provider value.
   */
  async suppressDuplicate(
    token: WorkflowControlToken,
    value: { readonly operationId?: WorkflowOperationId; readonly idempotencyKey?: WorkflowIdempotencyKey },
  ): Promise<WorkflowRecoveryDuplicate> {
    await this.controller.heartbeat(token)
    const control = await this.controller.snapshot()
    const envelope = await this.readEnvelope()
    return this.suppressDuplicateFrom(this.effectiveOperation(envelope, control), value)
  }

  private async commitCheckpoint(token: WorkflowControlToken, input: WorkflowRecoveryCheckpointInput): Promise<void> {
    let next = createWorkflowRecoveryCheckpoint(input)
    if (next.operation.kind === 'unknown' || next.operation.settlement !== 'settled') {
      throw failure('WORKFLOW_RECOVERY_OPERATION_UNKNOWN', 'workflow recovery requires a known settled operation before checkpointing')
    }
    if (next.generation !== token.generation) throw failure('WORKFLOW_RECOVERY_FENCED', 'workflow recovery checkpoint generation is obsolete')
    const currentControl = await this.controller.snapshot()
    let currentEnvelope = await this.readEnvelope()
    if (currentEnvelope.checkpoint.operation.kind === 'unknown' || currentEnvelope.checkpoint.operation.settlement === 'unknown') {
      throw failure('WORKFLOW_RECOVERY_OPERATION_UNKNOWN', 'workflow recovery contains an unknown operation')
    }
    if (currentEnvelope.checkpoint.operation.settlement === 'failed' || currentEnvelope.checkpoint.operation.settlement === 'cancelled') {
      throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery operation has no replayable settlement')
    }
    let reconciledPending = false
    if (currentControl.sideEffect !== null) {
      if (currentControl.sideEffect.settled) {
        await this.reconcileSettledSideEffect(token, currentControl, currentEnvelope)
        currentEnvelope = await this.readEnvelope()
      } else {
        const sideEffect = currentControl.sideEffect
        const sameOperation = next.operation.operationId === sideEffect.operationId
          && next.operation.idempotencyKey === sideEffect.idempotencyKey
        const sameIdempotency = next.operation.idempotencyKey !== null
          && next.operation.idempotencyKey === sideEffect.idempotencyKey
        if ((!sameOperation && !sameIdempotency) || next.operation.idempotent !== sideEffect.idempotent) {
          throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery cannot replace an unresolved operation')
        }
        const duplicate = this.suppressDuplicateFrom(
          currentEnvelope.checkpoint.operation,
          next.operation.idempotencyKey === null
            ? { operationId: next.operation.operationId }
            : { operationId: next.operation.operationId, idempotencyKey: next.operation.idempotencyKey },
        )
        const value = duplicate.suppressed && duplicate.value !== undefined ? duplicate.value : next.operation.value
        const reconciledOperation = createWorkflowRecoveryOperation({
          kind: next.operation.kind,
          operationId: sideEffect.operationId,
          idempotencyKey: sideEffect.idempotencyKey,
          idempotent: sideEffect.idempotent,
          settlement: 'settled',
          value,
        })
        await this.controller.settleSideEffect(token, {
          operationId: sideEffect.operationId,
          ...(sideEffect.idempotencyKey === null ? {} : { idempotencyKey: sideEffect.idempotencyKey }),
          value,
        })
        next = createWorkflowRecoveryCheckpoint({ ...next, operation: reconciledOperation })
        reconciledPending = true
      }
    }
    const duplicate = this.suppressDuplicateFrom(
      currentEnvelope.checkpoint.operation,
      next.operation.idempotencyKey === null
        ? { operationId: next.operation.operationId }
        : { operationId: next.operation.operationId, idempotencyKey: next.operation.idempotencyKey },
    )
    const operationFacts = duplicate.suppressed
      ? {
        ...next.operation,
        settlement: 'settled' as const,
        value: duplicate.value === undefined ? null : duplicate.value,
      }
      : next.operation
    const persistedOperation = !reconciledPending && operationFacts.operationId === currentEnvelope.checkpoint.operation.operationId
      ? {
        ...operationFacts,
        operationId: WorkflowOperationId(`recovery-generation-${String(token.generation)}-${operationFacts.operationId}`),
      }
      : operationFacts
    const checkpointValue = { ...next, operation: operationFacts }
    const envelope = createWorkflowRecoveryEnvelope({
      ...this.identity,
      checkpoint: { ...checkpointValue, operation: persistedOperation },
      settlement: {
        state: 'pending',
        operationId: persistedOperation.operationId,
        idempotencyKey: persistedOperation.idempotencyKey,
      },
    })
    if (reconciledPending) {
      await this.controller.checkpoint(token, { nextStep: cloneEnvelope(envelope) })
      this.handoffGeneration = undefined
      return
    }
    await this.controller.beginSideEffect(token, {
      operationId: persistedOperation.operationId,
      ...(persistedOperation.idempotencyKey === null ? {} : { idempotencyKey: persistedOperation.idempotencyKey }),
      idempotent: persistedOperation.idempotent,
    })
    await this.controller.settleSideEffect(token, {
      operationId: persistedOperation.operationId,
      ...(persistedOperation.idempotencyKey === null ? {} : { idempotencyKey: persistedOperation.idempotencyKey }),
      value: persistedOperation.value,
    })
    await this.controller.checkpoint(token, { nextStep: cloneEnvelope(envelope) })
    this.handoffGeneration = undefined
  }

  private async cancelWithToken(token: WorkflowControlToken, reasonValue: string): Promise<WorkflowRecoveryExecutionResult> {
    try {
      const current = await this.controller.snapshot()
      if (current.sideEffect !== null) {
        if (!current.sideEffect.settled) return this.refused(await this.inspect(), 'WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow cancellation has an unresolved operation')
        await this.prepareSettlement(token, current)
      }
      await this.controller.requestCancel(token, reasonValue)
      await this.controller.settle(token)
      const after = await this.inspect()
      this.handoffGeneration = undefined
      return { status: 'settled', state: after.state, record: after.record, ...after.refusal === undefined ? {} : { refusal: after.refusal } }
    } catch (error: unknown) {
      const typed = errorFromUnknown(error, 'WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow cancellation could not settle safely')
      return this.refused(await this.inspect(), typed.code, typed.message, typed)
    }
  }

  private async readEnvelope(): Promise<WorkflowRecoveryEnvelope> {
    const control = await this.controller.snapshot()
    const envelope = decodeWorkflowRecoveryEnvelope(controllerEnvelopeValue(control))
    if (!identityMatches(envelope, this.identity)) throw failure('WORKFLOW_RECOVERY_IDENTITY_MISMATCH', 'workflow recovery identity changed')
    return envelope
  }

  private async validateReferences(envelope: WorkflowRecoveryEnvelope): Promise<void> {
    const checks: readonly [string, string, ((reference: string) => boolean | Promise<boolean>) | undefined][] = [
      ['capability', envelope.capabilityRef, this.references.capability],
      ['provider', envelope.providerRef, this.references.provider],
      ['session', envelope.sessionRef, this.references.session],
      ['parent', envelope.parentRef, this.references.parent],
    ]
    for (const [name, reference, resolve] of checks) {
      if (resolve === undefined) throw failure('WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE', `workflow recovery ${name} reference has no resolver`)
      let known: boolean
      try {
        known = await resolve(reference)
      } catch (error: unknown) {
        throw failure('WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE', `workflow recovery ${name} reference could not be validated`, error)
      }
      if (!known) throw failure('WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE', `workflow recovery ${name} reference is unavailable`)
    }
  }

  private async prepareSettlement(
    token: WorkflowControlToken,
    control: WorkflowControlRecord,
  ): Promise<WorkflowRecoveryEnvelope> {
    const envelope = await this.readEnvelope()
    if (control.sideEffect === null) return envelope
    if (!control.sideEffect.settled) {
      throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery cannot settle with an unresolved operation')
    }
    await this.reconcileSettledSideEffect(token, control, envelope)
    return this.readEnvelope()
  }

  private async reconcileSettledSideEffect(
    token: WorkflowControlToken,
    control: WorkflowControlRecord,
    envelope: WorkflowRecoveryEnvelope,
  ): Promise<void> {
    const sideEffect = control.sideEffect
    if (sideEffect === null || !sideEffect.settled) return
    const stored = envelope.checkpoint.operation
    if (stored.kind === 'unknown' || stored.settlement === 'unknown') {
      throw failure('WORKFLOW_RECOVERY_OPERATION_UNKNOWN', 'workflow recovery contains an unknown operation')
    }
    if (stored.settlement === 'failed' || stored.settlement === 'cancelled') {
      throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery operation has no replayable settlement')
    }
    const settledOperation = createWorkflowRecoveryOperation({
      kind: stored.kind,
      operationId: sideEffect.operationId,
      idempotencyKey: sideEffect.idempotencyKey,
      idempotent: sideEffect.idempotent,
      settlement: 'settled',
      value: sideEffect.value,
    })
    const reconciled = createWorkflowRecoveryEnvelope({
      ...this.identity,
      checkpoint: {
        ...envelope.checkpoint,
        generation: token.generation,
        operation: settledOperation,
      },
      settlement: {
        state: 'pending',
        observedBeforeDeath: false,
        operationId: settledOperation.operationId,
        idempotencyKey: settledOperation.idempotencyKey,
      },
    })
    await this.controller.checkpoint(token, { nextStep: cloneEnvelope(reconciled) })
  }

  private effectiveOperation(
    envelope: WorkflowRecoveryEnvelope,
    control: WorkflowControlRecord,
  ): WorkflowRecoveryOperation {
    const stored = envelope.checkpoint.operation
    const sideEffect = control.sideEffect
    if (sideEffect === null || stored.kind === 'unknown' || stored.settlement === 'unknown'
      || stored.settlement === 'failed' || stored.settlement === 'cancelled') return stored
    return createWorkflowRecoveryOperation({
      kind: stored.kind,
      operationId: sideEffect.operationId,
      idempotencyKey: sideEffect.idempotencyKey,
      idempotent: sideEffect.idempotent,
      settlement: sideEffect.settled ? 'settled' : 'pending',
      value: sideEffect.settled ? sideEffect.value : null,
    })
  }

  private classify(
    control: WorkflowControlRecord,
    envelope: WorkflowRecoveryEnvelope,
    now: number,
  ): {
    readonly state: WorkflowRecoveryState
    readonly settlement: WorkflowRecoverySettlement
    readonly reason: string | null
    readonly refusal?: WorkflowRecoveryRefusal
  } {
    const generationHandoff = this.handoffGeneration === control.generation
      && envelope.checkpoint.generation === control.generation - 1
    if (control.state === 'settled' && envelope.checkpoint.generation > control.generation) {
      throw failure('WORKFLOW_RECOVERY_FENCED', 'workflow recovery checkpoint generation is from the future')
    }
    if (control.state !== 'queued' && control.state !== 'settled'
      && envelope.checkpoint.generation !== control.generation && !generationHandoff) {
      throw failure('WORKFLOW_RECOVERY_FENCED', 'workflow recovery checkpoint generation is obsolete')
    }
    const terminal = terminalSettlement(control.result)
    const settlementValue = control.cancellationReason === null
      ? terminal ?? envelope.settlement
      : createWorkflowRecoverySettlement({
        state: 'cancelled',
        observedBeforeDeath: true,
        operationId: envelope.checkpoint.operation.operationId,
        idempotencyKey: envelope.checkpoint.operation.idempotencyKey,
        reason: control.cancellationReason,
      })
    if (control.state === 'settled') {
      if (settlementValue.state === 'pending') throw failure('WORKFLOW_RECOVERY_CORRUPT', 'settled controller has no recovery settlement')
      return { state: settlementValue.state, settlement: settlementValue, reason: settlementValue.reason }
    }
    if (control.state === 'unsafe-resume') {
      return {
        state: 'unsafe',
        settlement: envelope.settlement,
        reason: 'workflow controller marked this recovery unsafe',
        refusal: { code: 'WORKFLOW_RECOVERY_UNSAFE_RESUME', message: 'workflow controller marked this recovery unsafe' },
      }
    }
    if (control.state === 'queued') {
      if (envelope.checkpoint.generation !== 0) throw failure('WORKFLOW_RECOVERY_FENCED', 'queued recovery checkpoint has an obsolete generation')
      return {
        state: 'unsafe',
        settlement: envelope.settlement,
        reason: 'workflow has not published an interrupted checkpoint',
        refusal: { code: 'WORKFLOW_RECOVERY_UNSAFE_RESUME', message: 'workflow has not published an interrupted checkpoint' },
      }
    }
    if (activeControl(control) && !expired(control, now)) {
      return { state: 'owner-active', settlement: settlementValue.state === 'pending' ? settlementValue : envelope.settlement, reason: null }
    }
    if (control.cancellationReason !== null) {
      return { state: 'cancelled', settlement: settlementValue, reason: settlementValue.reason }
    }
    const operationFacts = this.effectiveOperation(envelope, control)
    if (operationFacts.kind === 'unknown' || operationFacts.settlement === 'unknown') {
      throw failure('WORKFLOW_RECOVERY_OPERATION_UNKNOWN', 'workflow recovery contains an unknown operation')
    }
    if (operationFacts.settlement === 'failed' || operationFacts.settlement === 'cancelled') {
      throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery operation has no replayable settlement')
    }
    if (operationFacts.settlement === 'pending' && !operationFacts.idempotent && operationFacts.idempotencyKey === null) {
      throw failure('WORKFLOW_RECOVERY_UNSAFE_RESUME', 'workflow recovery contains an unresolved non-idempotent operation')
    }
    if (this.registry.resolve(envelope.checkpoint.stepId, envelope.checkpoint.stepVersion) === undefined) {
      throw failure('WORKFLOW_RECOVERY_STEP_UNKNOWN', 'workflow recovery step is not registered')
    }
    return { state: 'interrupted-safe', settlement: envelope.settlement, reason: null }
  }

  private decodeOutcome(value: unknown): WorkflowRecoveryStepOutcome {
    const object = plainObject(value, 'step outcome', 'WORKFLOW_RECOVERY_OPERATION_INVALID')
    const kind = object.kind
    switch (kind) {
      case 'continue':
        exactKeys(object, new Set(['kind', 'checkpoint']), 'step outcome', 'WORKFLOW_RECOVERY_OPERATION_INVALID')
        return { kind, checkpoint: createWorkflowRecoveryCheckpoint(object.checkpoint as WorkflowRecoveryCheckpointInput) }
      case 'completed':
        for (const key of Object.keys(object)) if (key !== 'kind' && key !== 'value') throw failure('WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery completed outcome has an unsupported field')
        return { kind, value: object.value === undefined ? null : cloneJson(object.value, 'step outcome.value', 'WORKFLOW_RECOVERY_OPERATION_INVALID') }
      case 'cancelled':
        for (const key of Object.keys(object)) if (key !== 'kind' && key !== 'reason') throw failure('WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery cancelled outcome has an unsupported field')
        return { kind, ...(object.reason === undefined ? {} : { reason: stringValue(object.reason, 'step outcome.reason', 'WORKFLOW_RECOVERY_OPERATION_INVALID') }) }
      case 'failed':
        exactKeys(object, new Set(['kind', 'reason']), 'step outcome', 'WORKFLOW_RECOVERY_OPERATION_INVALID')
        return { kind, reason: stringValue(object.reason, 'step outcome.reason', 'WORKFLOW_RECOVERY_OPERATION_INVALID') }
      default:
        throw failure('WORKFLOW_RECOVERY_OPERATION_INVALID', 'workflow recovery step outcome kind is invalid')
    }
  }

  private suppressDuplicateFrom(
    current: WorkflowRecoveryOperation,
    value: { readonly operationId?: WorkflowOperationId; readonly idempotencyKey?: WorkflowIdempotencyKey },
  ): WorkflowRecoveryDuplicate {
    if (current.settlement !== 'settled') return { suppressed: false }
    const keyMatches = value.idempotencyKey !== undefined
      && current.idempotencyKey !== null
      && value.idempotencyKey === current.idempotencyKey
    const operationMatchesValue = value.operationId !== undefined && value.operationId === current.operationId
    if (!keyMatches && !operationMatchesValue) return { suppressed: false }
    return {
      suppressed: true,
      operationId: current.operationId,
      ...(current.idempotencyKey === null ? {} : { idempotencyKey: current.idempotencyKey }),
      value: current.value,
    }
  }

  private refused(
    inspection: WorkflowRecoveryInspection,
    code: WorkflowRecoveryErrorCode,
    message: string,
    cause?: unknown,
  ): WorkflowRecoveryReattachResult & WorkflowRecoveryExecutionResult {
    const error = failure(code, message, cause)
    return {
      status: 'refused',
      state: inspection.state === 'owner-active' ? 'unsafe' : inspection.state,
      record: inspection.record,
      refusal: refusal(error),
    }
  }

  private readNow(): number {
    const value = this.now()
    if (!Number.isFinite(value)) throw failure('WORKFLOW_RECOVERY_INVALID_ARGUMENT', 'workflow recovery clock must be finite')
    return value
  }
}

/** Alias for callers that name the coordinator a recovery session. */
export { WorkflowRecovery as WorkflowRecoverySession }
