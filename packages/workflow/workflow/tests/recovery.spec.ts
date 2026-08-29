import type { Agent } from '@deepseek-ai/dsh-agent'
import { describe, expect, it, vi } from 'vitest'
import type { WorkflowEngine } from '../src/index.ts'
import {
  createWorkflowRecoveryCheckpoint,
  createWorkflowRecoveryEnvelope,
  decodeWorkflowRecoveryEnvelope,
  WorkflowControlError,
  WorkflowControlId,
  WorkflowCapabilityRef,
  WorkflowController,
  WorkflowIdempotencyKey,
  WorkflowLeaseId,
  WorkflowOperationId,
  WorkflowOwnerId,
  WorkflowParentRef,
  WorkflowProviderRef,
  WorkflowRecovery,
  WorkflowRecoveryError,
  WorkflowRecoveryStepRegistry,
  WorkflowRunId,
  WorkflowStepId,
  WorkflowSessionRef,
  serializeWorkflowRecoveryEnvelope,
} from '../src/index.ts'
import type {
  WorkflowControlPersistence,
  WorkflowControlPersistenceTransaction,
  WorkflowControlRecord,
  WorkflowControlToken,
  WorkflowJsonValue,
  WorkflowRecoveryEnvelope,
  WorkflowRecoveryIdentity,
  WorkflowRecoveryOperationInput,
  WorkflowRun,
  WorkflowStartRequest,
} from '../src/index.ts'

class MemoryPersistence implements WorkflowControlPersistence {
  record: unknown = null

  async load(): Promise<unknown> {
    return this.record === null ? null : structuredClone(this.record)
  }

  async save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void> {
    const current = this.record === null ? null : JSON.stringify(this.record)
    const expectedText = expected === null ? null : JSON.stringify(expected)
    if (current !== expectedText) throw new WorkflowControlError('stale test record', 'WORKFLOW_FENCED')
    this.record = structuredClone(record)
  }

  async withExclusive<T>(operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>): Promise<T> {
    return operation(this)
  }
}

const CONTROL_ID = WorkflowControlId('recovery-control')
const WORKFLOW_ID = WorkflowRunId('recovery-workflow')
const REQUEST: WorkflowStartRequest = {
  script: 'return null',
  meta: { name: 'recovery-fixture', description: 'cold recovery fixture' },
  parent: { id: 'recovery-parent' } as Agent,
  runId: WORKFLOW_ID,
}
const IDENTITY: WorkflowRecoveryIdentity = {
  controlId: CONTROL_ID,
  workflowId: WORKFLOW_ID,
  sessionRef: WorkflowSessionRef('session-recovery-1'),
  parentRef: WorkflowParentRef('parent-recovery-1'),
  capabilityRef: WorkflowCapabilityRef('workflow-recovery-capability'),
  providerRef: WorkflowProviderRef('workflow-recovery-provider'),
}
const OPERATION_ID = WorkflowOperationId('recovery-operation-1')
const IDEMPOTENCY_KEY = WorkflowIdempotencyKey('recovery-idempotency-1')
const NEXT_OPERATION_ID = WorkflowOperationId('recovery-operation-2')
const NEXT_IDEMPOTENCY_KEY = WorkflowIdempotencyKey('recovery-idempotency-2')

function operation(overrides: Partial<WorkflowRecoveryOperationInput> = {}): WorkflowRecoveryOperationInput {
  return {
    kind: 'registered',
    operationId: OPERATION_ID,
    idempotencyKey: IDEMPOTENCY_KEY,
    idempotent: true,
    settlement: 'pending',
    value: null,
    ...overrides,
  }
}

function envelope(
  generation = 0,
  operationInput: WorkflowRecoveryOperationInput = operation(),
  stepId: WorkflowStepId = WorkflowStepId('recovery.step'),
  input: WorkflowJsonValue = { marker: 'before-death' },
): WorkflowRecoveryEnvelope {
  const checkpoint = createWorkflowRecoveryCheckpoint({
    generation,
    stepId,
    stepVersion: 1,
    input,
    operation: operationInput,
  })
  return createWorkflowRecoveryEnvelope({
    ...IDENTITY,
    checkpoint,
    settlement: {
      state: 'pending',
      operationId: operationInput.operationId,
      ...(operationInput.idempotencyKey === undefined ? {} : { idempotencyKey: operationInput.idempotencyKey }),
    },
  })
}

function testEngine(): WorkflowEngine {
  const run: WorkflowRun = {
    id: WorkflowRunId('test-run'),
    meta: REQUEST.meta,
    result: Promise.resolve({ value: null, stopReason: 'completed', agentsStarted: 0 }),
    cancel: vi.fn(),
    dispose: vi.fn(async () => {}),
  }
  return { start: () => run } as unknown as WorkflowEngine
}

async function openController(
  persistence: WorkflowControlPersistence,
  now: () => number,
  initial = envelope(),
  leaseNumber = { value: 0 },
): Promise<WorkflowController> {
  return WorkflowController.open(testEngine(), persistence, REQUEST, {
    id: CONTROL_ID,
    initialStep: serializeWorkflowRecoveryEnvelope(initial),
    leaseDurationMs: 10,
    maxAttempts: 2,
    now,
    createLeaseId: () => WorkflowLeaseId(`recovery-lease-${String(++leaseNumber.value)}`),
  })
}

function recovery(
  controller: WorkflowController,
  now: () => number,
  registry = new WorkflowRecoveryStepRegistry(),
  references: {
    readonly capability?: () => boolean
    readonly provider?: () => boolean
    readonly session?: () => boolean
    readonly parent?: () => boolean
  } = {
    capability: () => true,
    provider: () => true,
    session: () => true,
    parent: () => true,
  },
): WorkflowRecovery {
  return new WorkflowRecovery(controller, { identity: IDENTITY, registry, now, references })
}

async function publishCheckpoint(
  controller: WorkflowController,
  token: WorkflowControlToken,
  value: WorkflowJsonValue = { settled: true },
): Promise<void> {
  await controller.beginSideEffect(token, {
    operationId: OPERATION_ID,
    idempotencyKey: IDEMPOTENCY_KEY,
    idempotent: true,
  })
  await controller.settleSideEffect(token, { operationId: OPERATION_ID, idempotencyKey: IDEMPOTENCY_KEY, value })
  const next = envelope(1, operation({ settlement: 'settled', value }))
  await controller.checkpoint(token, { nextStep: serializeWorkflowRecoveryEnvelope(next) })
}

function interrupt(persistence: MemoryPersistence, next: WorkflowRecoveryEnvelope, generation = 1): void {
  const current = persistence.record as WorkflowControlRecord
  const encoded = serializeWorkflowRecoveryEnvelope(next)
  persistence.record = {
    ...current,
    state: 'interrupted',
    ownerId: null,
    leaseId: null,
    acquiredAt: null,
    expiresAt: null,
    heartbeatAt: null,
    generation,
    nextStep: encoded,
    checkpoint: current.checkpoint === null ? null : { ...current.checkpoint, nextStep: encoded },
    sideEffect: null,
  }
}

async function expectRefused(action: () => Promise<{ status: string; refusal?: { code: string } }>, code: string): Promise<void> {
  const result = await action()
  expect(result.status).toBe('refused')
  expect(result.refusal?.code).toBe(code)
}

describe('workflow cold recovery', () => {
  it('serializes a checkpoint, reattaches after lease expiry, and executes a registered step', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const first = await openController(persistence, () => now)
    const firstToken = await first.acquire(WorkflowOwnerId('owner-before-death'))
    await publishCheckpoint(first, firstToken)

    now = 10
    const registry = new WorkflowRecoveryStepRegistry()
    const execute = vi.fn((input: WorkflowJsonValue) => ({ kind: 'completed', value: { recovered: input } }))
    registry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: input => execute(input) })
    const second = await openController(persistence, () => now)
    const cold = recovery(second, () => now, registry)

    await expect(cold.inspect()).resolves.toMatchObject({ state: 'interrupted-safe', record: { generation: 1 } })
    const attached = await cold.reattach(WorkflowOwnerId('owner-after-death'))
    expect(attached).toMatchObject({ status: 'reattached', state: 'owner-active', token: { generation: 2 } })
    if (attached.token === undefined) throw new Error('reattach should return a token')

    const settled = await cold.execute(attached.token)
    expect(settled).toMatchObject({ status: 'settled', state: 'completed', record: { generation: 2, settlement: { state: 'completed', value: { recovered: { marker: 'before-death' } } } } })
    expect(execute).toHaveBeenCalledOnce()
    expect(JSON.parse(JSON.stringify(await cold.inspect().then(value => value.record)))).toMatchObject({ state: 'completed' })
  })

  it('reconciles a known idempotent operation that was begun before process death', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const first = await openController(persistence, () => now)
    const token = await first.acquire(WorkflowOwnerId('owner-before-death'))
    await publishCheckpoint(first, token)
    await first.beginSideEffect(token, {
      operationId: NEXT_OPERATION_ID,
      idempotencyKey: NEXT_IDEMPOTENCY_KEY,
      idempotent: true,
    })
    now = 10
    const registry = new WorkflowRecoveryStepRegistry()
    const execute = vi.fn((_input: WorkflowJsonValue, context: {
      readonly operation: { readonly operationId: WorkflowOperationId; readonly settlement: string }
    }) => {
      expect(context.operation).toMatchObject({ operationId: NEXT_OPERATION_ID, settlement: 'pending' })
      return {
        kind: 'continue',
        checkpoint: {
          generation: 2,
          stepId: WorkflowStepId('recovery.next'),
          stepVersion: 1,
          input: { reconciled: true },
          operation: operation({
            operationId: NEXT_OPERATION_ID,
            idempotencyKey: NEXT_IDEMPOTENCY_KEY,
            settlement: 'settled',
            value: { remote: 'reconciled' },
          }),
        },
      }
    })
    registry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: (input, context) => execute(input, context) })
    const second = await openController(persistence, () => now)
    const cold = recovery(second, () => now, registry)

    await expect(cold.inspect()).resolves.toMatchObject({ state: 'interrupted-safe' })
    const attached = await cold.reattach(WorkflowOwnerId('owner-after-death'))
    if (attached.token === undefined) throw new Error('reattach should return a token')
    await expect(cold.execute(attached.token)).resolves.toMatchObject({
      status: 'continued',
      state: 'owner-active',
      record: { checkpoint: { operation: { operationId: NEXT_OPERATION_ID, settlement: 'settled', value: { remote: 'reconciled' } } } },
    })
    expect(execute).toHaveBeenCalledOnce()
  })

  it('returns corrupt for malformed envelopes and rejects closures at the serialization boundary', async () => {
    const persistence = new MemoryPersistence()
    const controller = await openController(persistence, () => 0)
    const current = persistence.record as WorkflowControlRecord
    persistence.record = { ...current, nextStep: { kind: WORKFLOW_KIND_MISSING } }
    const cold = recovery(controller, () => 0)

    await expect(cold.inspect()).resolves.toMatchObject({ state: 'corrupt', refusal: { code: 'WORKFLOW_RECOVERY_CORRUPT' } })
    expect(() => createWorkflowRecoveryCheckpoint({
      generation: 0,
      stepId: WorkflowStepId('closure'),
      stepVersion: 1,
      input: (() => 'not-json') as unknown as WorkflowJsonValue,
      operation: operation(),
    })).toThrow(WorkflowRecoveryError)
    expect(() => decodeWorkflowRecoveryEnvelope({ kind: 'workflow-recovery', version: 99 })).toThrow(WorkflowRecoveryError)
  })

  it('rejects a durable identity mismatch before inspecting or reattaching work', async () => {
    const persistence = new MemoryPersistence()
    const controller = await openController(persistence, () => 0)
    const registry = new WorkflowRecoveryStepRegistry()
    const cold = new WorkflowRecovery(controller, {
      identity: { ...IDENTITY, workflowId: WorkflowRunId('different-workflow') },
      registry,
      references: {
        capability: () => true,
        provider: () => true,
        session: () => true,
        parent: () => true,
      },
    })

    await expect(cold.inspect()).resolves.toMatchObject({ state: 'unsafe', refusal: { code: 'WORKFLOW_RECOVERY_IDENTITY_MISMATCH' } })
  })

  it('reports owner-active, then safely reattaches only after the lease expires', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const controller = await openController(persistence, () => now)
    const token = await controller.acquire(WorkflowOwnerId('owner-a'))
    await publishCheckpoint(controller, token)
    const registry = new WorkflowRecoveryStepRegistry()
    registry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: () => ({ kind: 'completed' }) })
    const cold = recovery(controller, () => now, registry)

    await expect(cold.inspect()).resolves.toMatchObject({ state: 'owner-active' })
    await expectRefused(() => cold.reattach(WorkflowOwnerId('owner-b')), 'WORKFLOW_RECOVERY_OWNER_ACTIVE')
    now = 10
    await expect(cold.inspect()).resolves.toMatchObject({ state: 'interrupted-safe' })
  })

  it('refuses an obsolete checkpoint generation before any replay', async () => {
    const persistence = new MemoryPersistence()
    const controller = await openController(persistence, () => 0)
    const token = await controller.acquire(WorkflowOwnerId('owner-a'))
    await publishCheckpoint(controller, token)
    const stale = envelope(1, operation({ settlement: 'settled', value: { settled: true } }))
    interrupt(persistence, stale, 2)
    const cold = recovery(controller, () => 0)

    const inspection = await cold.inspect()
    expect(inspection.state).toBe('unsafe')
    expect(inspection.refusal).toMatchObject({ code: 'WORKFLOW_RECOVERY_FENCED' })
    await expectRefused(() => cold.reattach(WorkflowOwnerId('owner-b')), 'WORKFLOW_RECOVERY_FENCED')
  })

  it('refuses unknown effects, unknown steps, and unavailable references fail-closed', async () => {
    const unknownEffect = envelope(1, operation({ kind: 'unknown', settlement: 'unknown', idempotent: false, idempotencyKey: null }))
    const effectPersistence = new MemoryPersistence()
    const effectController = await openController(effectPersistence, () => 0)
    await effectController.acquire(WorkflowOwnerId('owner-a'))
    interrupt(effectPersistence, unknownEffect)
    const effectRegistry = new WorkflowRecoveryStepRegistry()
    effectRegistry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: () => ({ kind: 'completed' }) })
    const effectCold = recovery(effectController, () => 0, effectRegistry)
    await expect(effectCold.inspect()).resolves.toMatchObject({ state: 'unsafe', refusal: { code: 'WORKFLOW_RECOVERY_OPERATION_UNKNOWN' } })

    const missingStepPersistence = new MemoryPersistence()
    const missingStepController = await openController(missingStepPersistence, () => 0)
    await missingStepController.acquire(WorkflowOwnerId('owner-a'))
    interrupt(missingStepPersistence, envelope(1, operation({ settlement: 'settled', value: null }), WorkflowStepId('missing.step')))
    await expect(recovery(missingStepController, () => 0).inspect()).resolves.toMatchObject({ state: 'unsafe', refusal: { code: 'WORKFLOW_RECOVERY_STEP_UNKNOWN' } })

    const referencePersistence = new MemoryPersistence()
    const referenceController = await openController(referencePersistence, () => 0)
    await referenceController.acquire(WorkflowOwnerId('owner-a'))
    interrupt(referencePersistence, envelope(1, operation({ settlement: 'settled', value: null })))
    const refs = new WorkflowRecoveryStepRegistry()
    refs.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: () => ({ kind: 'completed' }) })
    await expect(recovery(referenceController, () => 0, refs, { provider: () => false }).inspect()).resolves.toMatchObject({ state: 'unsafe', refusal: { code: 'WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE' } })
    await expect(new WorkflowRecovery(referenceController, { identity: IDENTITY, registry: refs }).inspect()).resolves.toMatchObject({ state: 'unsafe', refusal: { code: 'WORKFLOW_RECOVERY_REFERENCE_UNAVAILABLE' } })
  })

  it('suppresses a duplicate settled operation by idempotency key', async () => {
    const persistence = new MemoryPersistence()
    const controller = await openController(persistence, () => 0)
    const token = await controller.acquire(WorkflowOwnerId('owner-a'))
    await publishCheckpoint(controller, token, { remote: 'already-settled' })
    const cold = recovery(controller, () => 0)

    await expect(cold.suppressDuplicate(token, { idempotencyKey: IDEMPOTENCY_KEY })).resolves.toEqual({
      suppressed: true,
      operationId: OPERATION_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      value: { remote: 'already-settled' },
    })
    await expect(cold.suppressDuplicate(token, { idempotencyKey: WorkflowIdempotencyKey('other-key') })).resolves.toEqual({ suppressed: false })
  })

  it('finalizes cancellation observed before death and never invokes the registered step', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const first = await openController(persistence, () => now)
    const token = await first.acquire(WorkflowOwnerId('owner-before-death'))
    await publishCheckpoint(first, token)
    const firstCold = recovery(first, () => now)
    await expect(firstCold.observeCancellation(token, 'operator-stop')).resolves.toMatchObject({ state: 'owner-active' })

    now = 10
    const execute = vi.fn(() => ({ kind: 'completed', value: 'must-not-run' }))
    const registry = new WorkflowRecoveryStepRegistry()
    registry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute })
    const second = await openController(persistence, () => now)
    const secondCold = recovery(second, () => now, registry)
    const result = await secondCold.reattach(WorkflowOwnerId('owner-after-death'))

    expect(result).toMatchObject({ status: 'settled', state: 'cancelled', record: { settlement: { state: 'cancelled', reason: 'operator-stop' } } })
    expect(execute).not.toHaveBeenCalled()
    expect(await second.snapshot()).toMatchObject({ state: 'settled', cancellationReason: 'operator-stop' })
  })

  it('persists a failed registered step as a terminal failed recovery state', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const first = await openController(persistence, () => now)
    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    await publishCheckpoint(first, token)
    now = 10
    const registry = new WorkflowRecoveryStepRegistry()
    registry.register({ id: WorkflowStepId('recovery.step'), version: 1, execute: () => ({ kind: 'failed', reason: 'synthetic failure' }) })
    const second = await openController(persistence, () => now)
    const cold = recovery(second, () => now, registry)
    const attached = await cold.reattach(WorkflowOwnerId('owner-b'))
    if (attached.token === undefined) throw new Error('reattach should return a token')

    await expect(cold.execute(attached.token)).resolves.toMatchObject({ status: 'settled', state: 'failed', record: { settlement: { state: 'failed', reason: 'synthetic failure' } } })
  })

  it('commits a continuation with the prior settled idempotency value', async () => {
    let now = 0
    const persistence = new MemoryPersistence()
    const first = await openController(persistence, () => now)
    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    await publishCheckpoint(first, token, { remote: 'one-result' })
    now = 10
    const registry = new WorkflowRecoveryStepRegistry()
    registry.register({
      id: WorkflowStepId('recovery.step'),
      version: 1,
      execute: () => ({
        kind: 'continue',
        checkpoint: {
          generation: 2,
          stepId: WorkflowStepId('recovery.next'),
          stepVersion: 1,
          input: { next: true },
          operation: operation({ operationId: WorkflowOperationId('duplicate-operation'), settlement: 'settled', value: { should: 'be-suppressed' } }),
        },
      }),
    })
    const second = await openController(persistence, () => now)
    const cold = recovery(second, () => now, registry)
    const attached = await cold.reattach(WorkflowOwnerId('owner-b'))
    if (attached.token === undefined) throw new Error('reattach should return a token')

    const result = await cold.execute(attached.token)
    expect(result).toMatchObject({ status: 'continued', state: 'owner-active', record: { checkpoint: { stepId: 'recovery.next', operation: { operationId: 'duplicate-operation', value: { remote: 'one-result' } } } } })
  })
})

const WORKFLOW_KIND_MISSING = 'not-a-recovery-envelope'
