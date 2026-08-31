/**
 * Structured facts for one tool or process execution. The classifier keeps
 * transport, lifecycle, semantic, and process outcomes independent so a
 * timeout cannot be mistaken for a successful command that happened to emit
 * a reassuring string.
 *
 * @module @deepseek-ai/dsh-execution-result
 */

import { randomUUID } from 'node:crypto'
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity used to correlate one execution across diagnostics. */
export type ExecutionId = Branded<'ExecutionId'>

/**
 * Brand a raw execution identifier.
 * @param id - non-blank correlation identifier.
 * @returns the branded execution identifier.
 */
export function ExecutionId(id: string): ExecutionId {
  assertId(id)
  return id as ExecutionId
}

/** Failure categories shared by tools, subprocesses, tests, and orchestration. */
export type ExecutionFailureCategory =
  | 'TOOL_PROTOCOL_ERROR'
  | 'TOOL_EXECUTION_ERROR'
  | 'COMMAND_FAILURE'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'SIGNAL_TERMINATION'
  | 'DEPENDENCY_FAILURE'
  | 'ENVIRONMENT_FAILURE'
  | 'AUTH_FAILURE'
  | 'NETWORK_FAILURE'
  | 'TEST_FAILURE'
  | 'BUILD_FAILURE'
  | 'LINT_FAILURE'
  | 'TYPECHECK_FAILURE'
  | 'RUNTIME_FAILURE'
  | 'BROWSER_FAILURE'
  | 'MODEL_FAILURE'
  | 'SUBAGENT_FAILURE'
  | 'CONTEXT_FAILURE'
  | 'COMPACTION_FAILURE'
  | 'SANDBOX_FAILURE'
  | 'UNKNOWN_FAILURE'

/** Literal failure categories accepted by the portable value-schema projection. */
const EXECUTION_FAILURE_CATEGORIES = [
  'TOOL_PROTOCOL_ERROR',
  'TOOL_EXECUTION_ERROR',
  'COMMAND_FAILURE',
  'TIMEOUT',
  'CANCELLED',
  'SIGNAL_TERMINATION',
  'DEPENDENCY_FAILURE',
  'ENVIRONMENT_FAILURE',
  'AUTH_FAILURE',
  'NETWORK_FAILURE',
  'TEST_FAILURE',
  'BUILD_FAILURE',
  'LINT_FAILURE',
  'TYPECHECK_FAILURE',
  'RUNTIME_FAILURE',
  'BROWSER_FAILURE',
  'MODEL_FAILURE',
  'SUBAGENT_FAILURE',
  'CONTEXT_FAILURE',
  'COMPACTION_FAILURE',
  'SANDBOX_FAILURE',
  'UNKNOWN_FAILURE',
] as const

/** A schema-DSL-compatible lossless JSON schema for {@link ExecutionResult}. */
export const executionResultValueSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    executionId: { type: 'string', required: true },
    tool: { type: 'string', required: true },
    startedAt: { type: 'integer', required: true },
    finishedAt: { type: 'integer', required: true },
    durationMs: { type: 'integer', required: true },
    exitCode: {
      required: true,
      oneOf: [{ type: 'integer' }, { type: 'null' }],
    },
    signal: {
      required: true,
      oneOf: [{ type: 'string' }, { type: 'null' }],
    },
    timedOut: { type: 'boolean', required: true },
    cancelled: { type: 'boolean', required: true },
    transportStatus: { type: 'string', enum: ['ok', 'failed', 'unknown'], required: true },
    executionStatus: {
      type: 'string',
      enum: ['completed', 'failed', 'timed-out', 'cancelled', 'signaled', 'transport-failed'],
      required: true,
    },
    semanticStatus: { type: 'string', enum: ['success', 'failure', 'partial', 'unknown'], required: true },
    retryable: { type: 'boolean', required: true },
    stdout: {
      type: 'object',
      additionalProperties: false,
      required: true,
      properties: {
        text: { type: 'string', required: true },
        truncated: { type: 'boolean', required: true },
        spillPath: { type: 'string' },
      },
    },
    stderr: {
      type: 'object',
      additionalProperties: false,
      required: true,
      properties: {
        text: { type: 'string', required: true },
        truncated: { type: 'boolean', required: true },
        spillPath: { type: 'string' },
      },
    },
    failureCategory: {
      required: true,
      oneOf: [
        { type: 'string', enum: EXECUTION_FAILURE_CATEGORIES },
        { type: 'null' },
      ],
    },
  },
} as const

/** State of the transport or invocation channel, independent of semantics. */
export type TransportStatus = 'ok' | 'failed' | 'unknown'

/** State of the execution lifecycle after all owned work has settled. */
export type ExecutionStatus =
  | 'completed'
  | 'failed'
  | 'timed-out'
  | 'cancelled'
  | 'signaled'
  | 'transport-failed'

/** Meaning assigned by the capability after transport and lifecycle facts settle. */
export type SemanticStatus = 'success' | 'failure' | 'partial' | 'unknown'

/** Text and loss information retained for one output stream. */
export interface ExecutionOutput {
  /** Retained output text; it may be a bounded tail. */
  readonly text: string
  /** Whether the complete stream contained bytes omitted from `text`. */
  readonly truncated: boolean
  /** Optional path to a complete spill artifact. */
  readonly spillPath?: string
}

/** Identity and start timestamp captured before invoking the capability. */
export interface ExecutionStart {
  readonly executionId: ExecutionId
  readonly tool: string
  readonly startedAt: number
}

/** Facts supplied by a tool, subprocess adapter, or orchestration caller at settlement. */
export interface ExecutionFacts {
  readonly finishedAt?: number
  readonly exitCode?: number | null
  readonly signal?: string | null
  readonly timedOut?: boolean
  readonly cancelled?: boolean
  readonly transportStatus?: TransportStatus
  readonly semanticStatus?: SemanticStatus
  readonly retryable?: boolean
  readonly stdout?: string | ExecutionOutput
  readonly stderr?: string | ExecutionOutput
  /** Explicit category wins over the generic classifier when the producer knows more. */
  readonly failureCategory?: ExecutionFailureCategory
}

/** Complete, immutable diagnostic result for one settled execution. */
export interface ExecutionResult extends ExecutionStart {
  readonly finishedAt: number
  readonly durationMs: number
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly cancelled: boolean
  readonly transportStatus: TransportStatus
  readonly executionStatus: ExecutionStatus
  readonly semanticStatus: SemanticStatus
  readonly retryable: boolean
  readonly stdout: ExecutionOutput
  readonly stderr: ExecutionOutput
  readonly failureCategory: ExecutionFailureCategory | null
}

/** Derived lifecycle and failure fields before the output and timestamps are attached. */
export interface ExecutionClassification {
  readonly executionStatus: ExecutionStatus
  readonly semanticStatus: SemanticStatus
  readonly failureCategory: ExecutionFailureCategory | null
  readonly retryable: boolean
}

const RETRYABLE_CATEGORIES: ReadonlySet<ExecutionFailureCategory> = new Set([
  'TIMEOUT',
  'DEPENDENCY_FAILURE',
  'ENVIRONMENT_FAILURE',
  'NETWORK_FAILURE',
  'MODEL_FAILURE',
  'SUBAGENT_FAILURE',
  'CONTEXT_FAILURE',
  'COMPACTION_FAILURE',
])
const FAILURE_CATEGORIES: ReadonlySet<string> = new Set([
  'TOOL_PROTOCOL_ERROR', 'TOOL_EXECUTION_ERROR', 'COMMAND_FAILURE', 'TIMEOUT', 'CANCELLED',
  'SIGNAL_TERMINATION', 'DEPENDENCY_FAILURE', 'ENVIRONMENT_FAILURE', 'AUTH_FAILURE', 'NETWORK_FAILURE',
  'TEST_FAILURE', 'BUILD_FAILURE', 'LINT_FAILURE', 'TYPECHECK_FAILURE', 'RUNTIME_FAILURE', 'BROWSER_FAILURE',
  'MODEL_FAILURE', 'SUBAGENT_FAILURE', 'CONTEXT_FAILURE', 'COMPACTION_FAILURE', 'SANDBOX_FAILURE', 'UNKNOWN_FAILURE',
])

/**
 * Create an execution identity before invoking a tool or process.
 * @param tool - owning tool or process adapter name.
 * @param startedAt - non-negative start timestamp.
 * @param executionId - optional preselected correlation identity.
 * @returns the immutable execution start facts.
 */
export function startExecution(tool: string, startedAt = new Date().getTime(), executionId = ExecutionId(randomUUID())): ExecutionStart {
  assertTool(tool)
  assertTimestamp(startedAt, 'startedAt')
  assertId(executionId)
  return Object.freeze({ executionId, tool, startedAt })
}

/**
 * Classify lifecycle and semantic facts without reading stdout or stderr.
 * Explicit producer categories and retryability are preserved; generic
 * categories use timeout, cancellation, signal, transport, exit, and semantic
 * facts in that order.
 *
 * @param facts - settled facts from the owning execution adapter.
 * @returns independent status, category, and retryability fields.
 */
export function classifyExecution(facts: ExecutionFacts): ExecutionClassification {
  assertFacts(facts)
  assertTerminalFact(facts)
  const timedOut = facts.timedOut === true
  const cancelled = facts.cancelled === true
  const transportStatus = facts.transportStatus ?? 'ok'
  const signal = facts.signal ?? null
  const exitCode = facts.exitCode ?? null
  const explicitCategory = facts.failureCategory

  let executionStatus: ExecutionStatus
  let semanticStatus: SemanticStatus
  let inferredCategory: ExecutionFailureCategory | null = null

  if (timedOut) {
    executionStatus = 'timed-out'
    semanticStatus = 'failure'
    inferredCategory = 'TIMEOUT'
  } else if (cancelled) {
    executionStatus = 'cancelled'
    semanticStatus = 'failure'
    inferredCategory = 'CANCELLED'
  } else if (signal !== null) {
    executionStatus = 'signaled'
    semanticStatus = 'failure'
    inferredCategory = 'SIGNAL_TERMINATION'
  } else if (transportStatus !== 'ok') {
    executionStatus = 'transport-failed'
    semanticStatus = transportStatus === 'failed' ? 'failure' : 'unknown'
    inferredCategory = 'TOOL_PROTOCOL_ERROR'
  } else if (exitCode !== null && exitCode !== 0) {
    executionStatus = 'failed'
    semanticStatus = 'failure'
    inferredCategory = 'COMMAND_FAILURE'
  } else {
    executionStatus = 'completed'
    semanticStatus = facts.semanticStatus ?? 'success'
    inferredCategory = semanticStatus === 'success' ? null : 'TOOL_EXECUTION_ERROR'
  }

  const failureCategory = explicitCategory ?? inferredCategory
  if (failureCategory !== null && inferredCategory === null && facts.semanticStatus === undefined) semanticStatus = 'failure'
  const retryable = facts.retryable ?? (failureCategory !== null && RETRYABLE_CATEGORIES.has(failureCategory))
  return Object.freeze({ executionStatus, semanticStatus, failureCategory, retryable })
}

/**
 * Materialize and validate one complete execution result.
 *
 * @param start - identity captured before invocation.
 * @param facts - terminal facts supplied by the execution owner.
 * @returns a deeply detached result suitable for an evidence record.
 */
export function finishExecution(start: ExecutionStart, facts: ExecutionFacts = {}): ExecutionResult {
  assertTool(start.tool)
  assertId(start.executionId)
  assertTimestamp(start.startedAt, 'startedAt')
  assertFacts(facts)
  const finishedAt = facts.finishedAt ?? new Date().getTime()
  assertTimestamp(finishedAt, 'finishedAt')
  if (finishedAt < start.startedAt) throw new Error('finishedAt must not precede startedAt')

  const classification = classifyExecution(facts)
  const result: ExecutionResult = {
    ...start,
    finishedAt,
    durationMs: finishedAt - start.startedAt,
    exitCode: facts.exitCode ?? null,
    signal: facts.signal ?? null,
    timedOut: facts.timedOut === true,
    cancelled: facts.cancelled === true,
    transportStatus: facts.transportStatus ?? 'ok',
    ...classification,
    stdout: normalizeOutput(facts.stdout),
    stderr: normalizeOutput(facts.stderr),
  }
  assertExecutionResult(result)
  return deepFreeze(result)
}

/**
 * Validate a complete result at a boundary before publishing it.
 * @param result - complete execution facts to validate.
 */
export function assertExecutionResult(result: ExecutionResult): void {
  assertId(result.executionId)
  assertTool(result.tool)
  assertTimestamp(result.startedAt, 'startedAt')
  assertTimestamp(result.finishedAt, 'finishedAt')
  if (!Number.isSafeInteger(result.durationMs) || result.durationMs < 0) {
    throw new Error('execution durationMs must be a non-negative safe integer')
  }
  if (result.finishedAt - result.startedAt !== result.durationMs) {
    throw new Error('execution durationMs must equal finishedAt - startedAt')
  }
  if (result.exitCode !== null && !Number.isSafeInteger(result.exitCode)) {
    throw new Error('execution exitCode must be a safe integer or null')
  }
  if (result.signal !== null && (typeof result.signal !== 'string' || result.signal.length === 0)) throw new Error('execution signal must be a non-empty string or null')
  const transportStatus: unknown = result.transportStatus
  if (transportStatus !== 'ok' && transportStatus !== 'failed' && transportStatus !== 'unknown') throw new Error('execution transportStatus is invalid')
  if (!['completed', 'failed', 'timed-out', 'cancelled', 'signaled', 'transport-failed'].includes(result.executionStatus)) throw new Error('execution executionStatus is invalid')
  if (!['success', 'failure', 'partial', 'unknown'].includes(result.semanticStatus)) throw new Error('execution semanticStatus is invalid')
  if (result.failureCategory !== null && !FAILURE_CATEGORIES.has(result.failureCategory)) throw new Error('execution failureCategory is invalid')
  if (typeof result.timedOut !== 'boolean' || typeof result.cancelled !== 'boolean' || typeof result.retryable !== 'boolean') throw new Error('execution lifecycle flags must be boolean')
  if (result.executionStatus !== 'completed' && result.semanticStatus === 'success') throw new Error('failed execution cannot have semanticStatus success')
  if (result.transportStatus !== 'ok' && result.semanticStatus === 'success') throw new Error('failed transport cannot have semanticStatus success')
  if (result.timedOut && result.executionStatus !== 'timed-out') throw new Error('timedOut execution must have timed-out status')
  if (result.cancelled && result.executionStatus !== 'cancelled') throw new Error('cancelled execution must have cancelled status')
  if (!result.timedOut && result.executionStatus === 'timed-out') throw new Error('timed-out execution must have timedOut true')
  if (!result.cancelled && result.executionStatus === 'cancelled') throw new Error('cancelled execution must have cancelled true')
  if (result.executionStatus !== 'completed' && result.failureCategory === null) {
    throw new Error('non-completed execution must carry a failure category')
  }
  if (result.executionStatus === 'completed' && result.semanticStatus === 'success' && result.failureCategory !== null) {
    throw new Error('successful completed execution cannot carry a failure category')
  }
  if (result.executionStatus === 'completed'
    && (result.transportStatus !== 'ok' || result.signal !== null
      || result.semanticStatus === 'success' && result.exitCode !== 0
      || result.semanticStatus !== 'success' && result.exitCode !== null && result.exitCode !== 0)) {
    throw new Error('completed execution must carry exitCode 0 or null')
  }
  if (result.executionStatus === 'completed' && result.semanticStatus !== 'success' && result.failureCategory === null) {
    throw new Error('non-success completed execution must carry a failure category')
  }
  if (result.executionStatus === 'signaled' && result.signal === null) {
    throw new Error('signaled execution must carry a signal')
  }
  if (result.signal !== null && !result.cancelled && result.executionStatus !== 'signaled') {
    throw new Error('a non-cancelled signal must have signaled status')
  }
  if (result.executionStatus === 'transport-failed' && result.transportStatus === 'ok') {
    throw new Error('transport-failed execution must carry a failed or unknown transport status')
  }
  if (result.failureCategory === 'TIMEOUT' && (!result.timedOut || result.executionStatus !== 'timed-out')) throw new Error('TIMEOUT category requires timed-out status')
  if (result.failureCategory === 'CANCELLED' && (!result.cancelled || result.executionStatus !== 'cancelled')) throw new Error('CANCELLED category requires cancelled status')
  if (result.failureCategory === 'SIGNAL_TERMINATION' && (result.signal === null || result.executionStatus !== 'signaled')) throw new Error('SIGNAL_TERMINATION category requires signaled status')
  assertOutput(result.stdout, 'stdout')
  assertOutput(result.stderr, 'stderr')
}

/** Convert a producer string or stream projection into the canonical output record. */
function normalizeOutput(output: string | ExecutionOutput | undefined): ExecutionOutput {
  if (output === undefined) return Object.freeze({ text: '', truncated: false })
  if (typeof output === 'string') return Object.freeze({ text: output, truncated: false })
  assertOutput(output, 'output')
  return Object.freeze({
    text: output.text,
    truncated: output.truncated,
    ...output.spillPath === undefined ? {} : { spillPath: output.spillPath },
  })
}

function assertOutput(output: ExecutionOutput, name: string): void {
  if (typeof output.text !== 'string') throw new Error(`execution ${name}.text must be a string`)
  if (typeof output.truncated !== 'boolean') throw new Error(`execution ${name}.truncated must be boolean`)
  if (output.spillPath !== undefined && (typeof output.spillPath !== 'string' || output.spillPath.length === 0)) {
    throw new Error(`execution ${name}.spillPath must be a non-empty string when present`)
  }
}

function assertFacts(facts: ExecutionFacts): void {
  if (facts.finishedAt !== undefined) assertTimestamp(facts.finishedAt, 'finishedAt')
  if (facts.exitCode !== undefined && facts.exitCode !== null
    && (!Number.isSafeInteger(facts.exitCode))) throw new Error('execution exitCode must be a safe integer or null')
  if (facts.signal !== undefined && facts.signal !== null && (typeof facts.signal !== 'string' || facts.signal.length === 0)) throw new Error('execution signal must be a non-empty string or null')
  if (facts.timedOut !== undefined && typeof facts.timedOut !== 'boolean') throw new Error('execution timedOut must be boolean')
  if (facts.cancelled !== undefined && typeof facts.cancelled !== 'boolean') throw new Error('execution cancelled must be boolean')
  if (facts.timedOut === true && facts.cancelled === true) throw new Error('execution cannot be timed-out and cancelled')
  if (facts.transportStatus !== undefined && !['ok', 'failed', 'unknown'].includes(facts.transportStatus)) throw new Error('execution transportStatus is invalid')
  if (facts.semanticStatus !== undefined && !['success', 'failure', 'partial', 'unknown'].includes(facts.semanticStatus)) throw new Error('execution semanticStatus is invalid')
  if (facts.retryable !== undefined && typeof facts.retryable !== 'boolean') throw new Error('execution retryable must be boolean')
  if (facts.failureCategory !== undefined && !FAILURE_CATEGORIES.has(facts.failureCategory)) throw new Error('execution failureCategory is invalid')
  if (facts.stdout !== undefined && typeof facts.stdout !== 'string') assertOutput(facts.stdout, 'stdout')
  if (facts.stderr !== undefined && typeof facts.stderr !== 'string') assertOutput(facts.stderr, 'stderr')
}

/** Reject a settlement that contains only timestamps or output and no terminal fact. */
function assertTerminalFact(facts: ExecutionFacts): void {
  const hasLifecycleFact = facts.timedOut === true || facts.cancelled === true
    || facts.signal !== undefined && facts.signal !== null
  const hasProcessFact = facts.exitCode !== undefined && facts.exitCode !== null
  const hasSemanticFact = facts.semanticStatus !== undefined || facts.failureCategory !== undefined
  const hasTransportFailure = facts.transportStatus !== undefined && facts.transportStatus !== 'ok'
  if (!hasLifecycleFact && !hasProcessFact && !hasSemanticFact && !hasTransportFailure) {
    throw new Error('execution requires an explicit terminal fact')
  }
}

function assertTool(tool: string): void {
  if (typeof tool !== 'string' || tool.trim().length === 0) throw new Error('execution tool must be a non-empty string')
}

function assertId(id: string): void {
  if (typeof id !== 'string' || id.trim().length === 0) throw new Error('execution id must be a non-empty string')
}

function assertTimestamp(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`execution ${name} must be a non-negative safe integer`)
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
  return value
}
