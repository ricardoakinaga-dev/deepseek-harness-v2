import { describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { WorkflowEngine } from '../src/index.ts'
import {
  WorkflowControlError,
  WorkflowControlId,
  WorkflowController,
  WorkflowIdempotencyKey,
  WorkflowLeaseId,
  WorkflowOperationId,
  WorkflowOwnerId,
  WorkflowStepId,
  isWorkflowControlError,
} from '../src/index.ts'
import type {
  WorkflowControlPersistence,
  WorkflowControlRecord,
  WorkflowControlPersistenceTransaction,
  WorkflowRun,
  WorkflowStartRequest,
} from '../src/index.ts'

class MemoryPersistence implements WorkflowControlPersistence {
  record: unknown = null
  readonly saves: WorkflowControlRecord[] = []
  exclusiveDepth = 0

  async load(): Promise<unknown> {
    return this.record === null ? null : structuredClone(this.record)
  }

  async save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void> {
    expect(this.record === null ? null : JSON.stringify(this.record)).toBe(expected === null ? null : JSON.stringify(expected))
    const detached = structuredClone(record)
    this.saves.push(detached)
    this.record = detached
  }

  async withExclusive<T>(operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>): Promise<T> {
    this.exclusiveDepth += 1
    try {
      return await operation(this)
    } finally {
      this.exclusiveDepth -= 1
    }
  }
}

class RawPersistence implements WorkflowControlPersistence {
  record: unknown = null

  async load(): Promise<unknown> {
    return this.record
  }

  async save(record: WorkflowControlRecord, expected: WorkflowControlRecord | null): Promise<void> {
    expect(this.record === null ? null : JSON.stringify(this.record)).toBe(expected === null ? null : JSON.stringify(expected))
    this.record = record
  }

  async withExclusive<T>(operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>): Promise<T> {
    return operation(this)
  }
}

class SequencedPersistence extends MemoryPersistence {
  loads = 0
  readonly failures = new Set<number>()

  override async load(): Promise<unknown> {
    this.loads += 1
    if (this.failures.has(this.loads)) throw new Error(`load-${this.loads}-failed`)
    return super.load()
  }
}

const REQUEST: WorkflowStartRequest = {
  script: 'return null',
  meta: { name: 'controlled', description: 'controlled workflow' },
  parent: {} as Agent,
}

interface TestEngine {
  readonly engine: WorkflowEngine
  readonly run: WorkflowRun
  readonly start: ReturnType<typeof vi.fn>
  readonly cancel: ReturnType<typeof vi.fn>
  readonly dispose: ReturnType<typeof vi.fn>
}

function testEngine(): TestEngine {
  const cancel = vi.fn()
  const dispose = vi.fn(async () => {})
  const run: WorkflowRun = {
    id: 'engine-run' as WorkflowRun['id'],
    meta: REQUEST.meta,
    result: Promise.resolve({ value: null, stopReason: 'completed', agentsStarted: 0 }),
    cancel,
    dispose,
  }
  const start = vi.fn(() => run)
  return { engine: { start } as unknown as WorkflowEngine, run, start, cancel, dispose }
}

function controller(
  persistence: WorkflowControlPersistence,
  now: () => number,
  leaseNumber: () => number,
  engine = testEngine(),
  maxAttempts = 2,
): { controller: WorkflowController; engine: TestEngine } {
  return {
    controller: new WorkflowController(engine.engine, persistence, REQUEST, {
      id: WorkflowControlId('control-1'),
      leaseDurationMs: 10,
      maxAttempts,
      now,
      createLeaseId: () => WorkflowLeaseId(`lease-${leaseNumber()}`),
    }),
    engine,
  }
}

async function expectCode(action: () => Promise<unknown>, code: string): Promise<void> {
  const error = await action().then(() => undefined, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(WorkflowControlError)
  expect((error as WorkflowControlError).code).toBe(code)
}

describe('workflow control', () => {
  it('exposes branded ids and typed error narrowing', () => {
    const error = new WorkflowControlError('failure', 'WORKFLOW_INVALID_ARGUMENT')
    expect(WorkflowStepId('step-1')).toBe('step-1')
    expect(isWorkflowControlError(error)).toBe(true)
    expect(isWorkflowControlError(new Error('other'))).toBe(false)
    expect(isWorkflowControlError('other')).toBe(false)
  })

  it('persists a JSON record and admits only one owner at a time', async () => {
    const persistence = new MemoryPersistence()
    let leaseNumber = 0
    const clock = () => 100
    const first = controller(persistence, clock, () => ++leaseNumber).controller
    const second = controller(persistence, clock, () => ++leaseNumber).controller

    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    expect(await first.acquire(WorkflowOwnerId('owner-a'))).toEqual(token)
    await expectCode(() => second.acquire(WorkflowOwnerId('owner-b')), 'WORKFLOW_OWNER_LOST')

    const record = await first.snapshot()
    expect(record).toMatchObject({
      kind: 'workflow-control',
      version: 2,
      state: 'admitted',
      ownerId: 'owner-a',
      leaseId: 'lease-1',
      generation: 1,
      acquiredAt: 100,
      expiresAt: 110,
      heartbeatAt: 100,
      attempts: 0,
      maxAttempts: 2,
      checkpoint: null,
      sideEffect: null,
    })
    expect(JSON.parse(JSON.stringify(record))).toEqual(record)
  })

  it('does not publish an admission until the adapter save resolves', async () => {
    const persistence = new MemoryPersistence()
    let releaseSave!: () => void
    let enteredSave!: () => void
    const saveEntered = new Promise<void>((resolve) => { enteredSave = resolve })
    const saveReleased = new Promise<void>((resolve) => { releaseSave = resolve })
    const save = persistence.save.bind(persistence)
    let block = true
    persistence.save = async (record, expected) => {
      if (block) {
        block = false
        enteredSave()
        await saveReleased
      }
      await save(record, expected)
    }
    let leaseNumber = 0
    const current = controller(persistence, () => 0, () => ++leaseNumber).controller

    let completed = false
    const acquiring = current.acquire(WorkflowOwnerId('owner-a')).then(() => { completed = true })
    await saveEntered
    expect(completed).toBe(false)
    expect(await persistence.load()).toBeNull()
    releaseSave()
    await acquiring
    expect(completed).toBe(true)
  })

  it('awaits saves and fences an old controller after a safe lease handoff', async () => {
    const persistence = new MemoryPersistence()
    let now = 0
    let leaseNumber = 0
    const first = controller(persistence, () => now, () => ++leaseNumber).controller
    const second = controller(persistence, () => now, () => ++leaseNumber).controller
    const token = await first.acquire(WorkflowOwnerId('owner-a'))

    await first.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      idempotent: true,
    })
    await first.settleSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      value: { remote: 'done' },
    })
    await first.checkpoint(token, { nextStep: { step: 'second' } })

    now = 11
    const resumed = await second.resume(WorkflowOwnerId('owner-b'))
    expect(resumed.generation).toBe(2)
    expect((await second.snapshot()).checkpoint?.nextStep).toEqual({ step: 'second' })
    await expectCode(() => first.heartbeat(token), 'WORKFLOW_FENCED')
  })

  it('binds a persisted record to the executable workflow request', async () => {
    const persistence = new MemoryPersistence()
    const first = controller(persistence, () => 0, () => 1).controller
    await first.acquire(WorkflowOwnerId('owner-a'))
    const differentRequest = { ...REQUEST, script: 'return { changed: true }' }
    await expectCode(
      () => WorkflowController.open(testEngine().engine, persistence, differentRequest),
      'WORKFLOW_REQUEST_MISMATCH',
    )
  })

  it('moves an expired lease to interrupted and refuses a run with no checkpoint', async () => {
    const persistence = new MemoryPersistence()
    let now = 0
    let leaseNumber = 0
    const firstEngine = testEngine()
    firstEngine.dispose.mockImplementation(async () => {
      expect(((await persistence.load()) as WorkflowControlRecord).state).toBe('running')
    })
    const first = controller(persistence, () => now, () => ++leaseNumber, firstEngine).controller
    const second = controller(persistence, () => now, () => ++leaseNumber).controller
    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    await first.start(token)

    now = 10
    await expectCode(() => first.heartbeat(token), 'WORKFLOW_OWNER_LOST')
    expect(firstEngine.dispose).toHaveBeenCalledOnce()
    expect((await first.snapshot()).state).toBe('interrupted')
    await expectCode(() => second.resume(WorkflowOwnerId('owner-b')), 'WORKFLOW_UNSAFE_RESUME')
    expect((await second.snapshot()).state).toBe('unsafe-resume')
  })

  it('fences an expired run when its live cleanup fails', async () => {
    const persistence = new MemoryPersistence()
    let now = 0
    const engine = testEngine()
    engine.dispose.mockRejectedValueOnce(new Error('dispose-failed'))
    const current = controller(persistence, () => now, () => 1, engine).controller
    const next = controller(persistence, () => now, () => 2).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.start(token)

    now = 10
    await expect(current.heartbeat(token)).rejects.toThrow('dispose-failed')
    expect(engine.cancel).toHaveBeenCalledWith('workflow lease expired')
    expect((await current.snapshot()).state).toBe('unsafe-resume')
    await expectCode(() => next.resume(WorkflowOwnerId('owner-b')), 'WORKFLOW_UNSAFE_RESUME')
  })

  it('cancels idempotently and settles idempotently while preserving the first outcome', async () => {
    const persistence = new MemoryPersistence()
    let leaseNumber = 0
    const { controller: current, engine } = controller(persistence, () => 50, () => ++leaseNumber)
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.start(token)

    const cancelling = await current.requestCancel(token, 'operator-stop')
    expect(cancelling).toMatchObject({ state: 'cancelling', cancellationReason: 'operator-stop' })
    expect(engine.cancel).toHaveBeenCalledWith('operator-stop')
    expect(await current.requestCancel(token, 'different-reason')).toEqual(cancelling)

    await expectCode(() => current.settle(token, { ok: true }), 'WORKFLOW_INVALID_TRANSITION')
    const settled = await current.settle(token)
    expect(engine.dispose).toHaveBeenCalledOnce()
    expect(await current.settle(token)).toEqual(settled)
    await expectCode(() => current.settle(token, { ok: false }), 'WORKFLOW_ALREADY_SETTLED')
  })

  it('does not publish settlement until live-run cleanup succeeds', async () => {
    const persistence = new MemoryPersistence()
    const engine = testEngine()
    engine.dispose.mockRejectedValueOnce(new Error('dispose-failed'))
    const current = controller(persistence, () => 0, () => 1, engine).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.start(token)

    await expect(current.settle(token, { ok: true })).rejects.toThrow('dispose-failed')
    expect((await current.snapshot()).state).toBe('running')
    expect(engine.dispose).toHaveBeenCalledOnce()

    await expect(current.settle(token, { ok: true })).resolves.toMatchObject({
      state: 'settled',
      result: { ok: true },
    })
    expect(engine.dispose).toHaveBeenCalledTimes(2)
  })

  it('requires retry identity, honors retryable, and stops at maxAttempts', async () => {
    const persistence = new MemoryPersistence()
    let leaseNumber = 0
    const current = controller(persistence, () => 50, () => ++leaseNumber, testEngine(), 2).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.start(token)

    await expectCode(
      () => current.retry(token, { retryable: true }),
      'WORKFLOW_RETRY_IDENTITY_REQUIRED',
    )
    await expect(current.retry(token, { retryable: false })).resolves.toMatchObject({
      retry: false,
      reason: 'not-retryable',
      attempts: 1,
    })
    await expect(current.retry(token, { retryable: true, idempotencyKey: WorkflowIdempotencyKey('key-1') }))
      .resolves.toMatchObject({ retry: true, attempts: 2, maxAttempts: 2 })
    await expect(current.retry(token, { retryable: true, operationId: WorkflowOperationId('operation-1') }))
      .resolves.toMatchObject({ retry: false, reason: 'max-attempts', attempts: 2 })
    await expect(current.retry(token, {
      retryable: true,
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
    })).resolves.toMatchObject({ retry: false, reason: 'max-attempts', attempts: 2, idempotencyKey: 'key-1' })
  })

  it('marks an expired run unsafe when a non-idempotent side effect is unresolved', async () => {
    const persistence = new MemoryPersistence()
    let now = 0
    let leaseNumber = 0
    const first = controller(persistence, () => now, () => ++leaseNumber).controller
    const second = controller(persistence, () => now, () => ++leaseNumber).controller
    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    await first.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      idempotent: true,
    })
    await first.settleSideEffect(token, { operationId: WorkflowOperationId('operation-1'), value: 'done' })
    await first.checkpoint(token, { nextStep: 'second' })

    const saved = await first.snapshot()
    persistence.record = {
      ...saved,
      sideEffect: {
        operationId: WorkflowOperationId('operation-2'),
        idempotencyKey: null,
        idempotent: false,
        settled: false,
        value: null,
      },
    }
    now = 10
    await expectCode(() => second.resume(WorkflowOwnerId('owner-b')), 'WORKFLOW_UNSAFE_RESUME')
    expect((await second.snapshot()).state).toBe('unsafe-resume')
    await expectCode(() => second.resume(WorkflowOwnerId('owner-c')), 'WORKFLOW_UNSAFE_RESUME')
  })

  it('rejects malformed persisted records before any mutation', async () => {
    const persistence = new MemoryPersistence()
    persistence.record = { kind: 'workflow-control', version: 99 }
    const current = controller(persistence, () => 0, () => 1).controller

    await expectCode(() => current.snapshot(), 'WORKFLOW_INVALID_RECORD')
    expect(persistence.saves).toHaveLength(0)
  })

  it('rejects malformed JSON fields and hostile object descriptors', async () => {
    const persistence = new RawPersistence()
    const current = controller(persistence, () => 0, () => 1).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    const base = await current.snapshot()
    const invalid = async (record: unknown): Promise<void> => {
      persistence.record = record
      await expectCode(() => current.snapshot(), 'WORKFLOW_INVALID_RECORD')
    }

    await invalid({ ...base, kind: 'wrong' })
    await invalid({ ...base, version: 1 })
    await invalid({ ...base, id: '' })
    await invalid({ ...base, requestFingerprint: 'not-a-digest' })
    await invalid({ ...base, state: 'unknown' })
    await invalid({ ...base, ownerId: undefined })
    await invalid({ ...base, generation: -1 })
    await invalid({ ...base, acquiredAt: Number.NaN })
    await invalid({ ...base, attempts: -1 })
    await invalid({ ...base, maxAttempts: 0 })
    await invalid({ ...base, nextStep: undefined })
    await invalid({ ...base, checkpoint: [] })
    await invalid({ ...base, sideEffect: [] })
    await invalid({ ...base, result: undefined })
    await invalid({ ...base, extra: true })
    const missing = { ...base }
    delete (missing as { id?: unknown }).id
    await invalid(missing)

    await invalid([])
    await invalid(Object.create({ inherited: true }))
    const nullPrototype = Object.assign(Object.create(null) as object, base)
    persistence.record = nullPrototype
    await expect(current.snapshot()).resolves.toEqual(base)
    await invalid({ ...nullPrototype, state: 'unknown' })
    const symbolRecord = { ...base, [Symbol('unexpected')]: true }
    await invalid(symbolRecord)
    const hiddenRecord = { ...base }
    Object.defineProperty(hiddenRecord, 'hidden', { value: true, enumerable: false })
    await invalid(hiddenRecord)
    const accessorRecord = { ...base }
    Object.defineProperty(accessorRecord, 'state', { get: () => 'admitted', enumerable: true })
    await invalid(accessorRecord)
    const throwingRecord = new Proxy({ ...base }, {
      getPrototypeOf: () => { throw new Error('prototype unavailable') },
    })
    await invalid(throwingRecord)

    await invalid({ ...base, nextStep: Number.POSITIVE_INFINITY })
    await invalid({ ...base, nextStep: undefined })
    await invalid({ ...base, nextStep: Symbol('invalid') })
    await invalid({ ...base, nextStep: 1n })
    const cyclic: { self?: unknown } = {}
    cyclic.self = cyclic
    await invalid({ ...base, nextStep: cyclic })
    const sparse: unknown[] = []
    sparse.length = 1
    await invalid({ ...base, nextStep: sparse })
    const extraArrayProperty: unknown[] = [true]
    ;(extraArrayProperty as unknown as { extra: boolean }).extra = true
    await invalid({ ...base, nextStep: extraArrayProperty })
    const symbolArrayProperty: unknown[] = [true]
    Object.defineProperty(symbolArrayProperty, Symbol('unexpected'), { value: true, enumerable: true })
    await invalid({ ...base, nextStep: symbolArrayProperty })
    const accessorArray: unknown[] = []
    Object.defineProperty(accessorArray, '0', { get: () => true, enumerable: true })
    await invalid({ ...base, nextStep: accessorArray })
    const customPrototype = Object.create({ inherited: true }) as { value: number }
    customPrototype.value = 1
    await invalid({ ...base, nextStep: customPrototype })
    const hiddenStep = {}
    Object.defineProperty(hiddenStep, 'hidden', { value: true, enumerable: false })
    await invalid({ ...base, nextStep: hiddenStep })
    const symbolStep = { [Symbol('unexpected')]: true }
    await invalid({ ...base, nextStep: symbolStep })
    const accessorStep = {}
    Object.defineProperty(accessorStep, 'value', { get: () => true, enumerable: true })
    await invalid({ ...base, nextStep: accessorStep })
    const throwingStep = new Proxy({}, {
      ownKeys: () => { throw new Error('keys unavailable') },
    })
    await invalid({ ...base, nextStep: throwingStep })

    expect(token.generation).toBe(1)
  })

  it('enforces record relationships, nested schemas, and JSON detachment', async () => {
    const persistence = new RawPersistence()
    const current = controller(persistence, () => 0, () => 1).controller
    await current.acquire(WorkflowOwnerId('owner-a'))
    const base = await current.snapshot()
    const invalid = async (record: unknown): Promise<void> => {
      persistence.record = record
      await expectCode(() => current.snapshot(), 'WORKFLOW_INVALID_RECORD')
    }

    await invalid({ ...base, ownerId: 'owner-a', leaseId: null })
    await invalid({ ...base, ownerId: null, leaseId: 'lease-1' })
    await invalid({ ...base, attempts: base.maxAttempts + 1 })
    await invalid({ ...base, ownerId: null, leaseId: null })
    await invalid({ ...base, acquiredAt: null })
    await invalid({ ...base, expiresAt: null })
    await invalid({ ...base, heartbeatAt: null })
    await invalid({ ...base, generation: 0 })
    await invalid({ ...base, expiresAt: base.heartbeatAt })

    const queued: WorkflowControlRecord = {
      ...base,
      state: 'queued',
      ownerId: null,
      leaseId: null,
      generation: 0,
      acquiredAt: null,
      expiresAt: null,
      heartbeatAt: null,
      attempts: 0,
      checkpoint: null,
      sideEffect: null,
    }
    await invalid({ ...queued, generation: 1 })
    await invalid({ ...queued, attempts: 1 })
    await invalid({ ...queued, checkpoint: { nextStep: null, operationId: 'op', idempotencyKey: null, value: null } })
    await invalid({ ...queued, sideEffect: { operationId: 'op', idempotencyKey: null, idempotent: true, settled: false, value: null } })
    await invalid({ ...queued, ownerId: 'owner-a', leaseId: 'lease-1' })

    const settled: WorkflowControlRecord = {
      ...base,
      state: 'settled',
      ownerId: null,
      leaseId: null,
      acquiredAt: null,
      expiresAt: null,
      heartbeatAt: null,
      generation: 1,
      result: null,
      sideEffect: null,
    }
    await invalid({ ...settled, generation: 0 })
    await invalid({ ...settled, expiresAt: 1 })
    await invalid({ ...settled, sideEffect: { operationId: 'op', idempotencyKey: null, idempotent: true, settled: false, value: null } })
    await invalid({ ...settled, ownerId: 'owner-a', leaseId: 'lease-1', acquiredAt: null, heartbeatAt: null })
    await invalid({ ...settled, ownerId: 'owner-a', leaseId: 'lease-1', acquiredAt: 0, heartbeatAt: null })
    await invalid({ ...base, cancellationReason: 'cancelled' })
    await invalid({ ...base, state: 'cancelling', cancellationReason: null })
    await invalid({ ...base, result: true })

    const checkpoint = {
      nextStep: { step: 'next' },
      operationId: 'operation-1',
      idempotencyKey: null,
      value: { result: true },
    }
    await invalid({ ...base, nextStep: { step: 'changed' }, checkpoint })
    await invalid({
      ...base,
      nextStep: checkpoint.nextStep,
      checkpoint,
      sideEffect: { operationId: 'operation-1', idempotencyKey: null, idempotent: true, settled: true, value: checkpoint.value },
    })

    const sideEffect = {
      operationId: 'operation-1',
      idempotencyKey: null,
      idempotent: true,
      settled: false,
      value: null,
    }
    await invalid({ ...base, sideEffect: 1 })
    await invalid({ ...base, sideEffect: { ...sideEffect, operationId: '' } })
    await invalid({ ...base, sideEffect: { ...sideEffect, idempotencyKey: '' } })
    await invalid({ ...base, sideEffect: { ...sideEffect, idempotent: 'yes' } })
    await invalid({ ...base, sideEffect: { ...sideEffect, settled: 'yes' } })
    await invalid({ ...base, sideEffect: { ...sideEffect, value: undefined } })
    await invalid({ ...base, sideEffect: { ...sideEffect, extra: true } })
    const missingSideEffect = { ...sideEffect }
    delete (missingSideEffect as { operationId?: string }).operationId
    await invalid({ ...base, sideEffect: missingSideEffect })

    const validCheckpoint = { nextStep: null, operationId: 'operation-1', idempotencyKey: null, value: null }
    await invalid({ ...base, checkpoint: 1 })
    await invalid({ ...base, checkpoint: { ...validCheckpoint, operationId: '' } })
    await invalid({ ...base, checkpoint: { ...validCheckpoint, idempotencyKey: '' } })
    await invalid({ ...base, checkpoint: { ...validCheckpoint, nextStep: undefined } })
    await invalid({ ...base, checkpoint: { ...validCheckpoint, value: undefined } })
    await invalid({ ...base, checkpoint: { ...validCheckpoint, extra: true } })
    const missingCheckpoint = { ...validCheckpoint }
    delete (missingCheckpoint as { operationId?: string }).operationId
    await invalid({ ...base, checkpoint: missingCheckpoint })
  })

  it('opens both configuration forms and fingerprints every executable input', async () => {
    const persistence = new RawPersistence()
    const engine = testEngine()
    const request: WorkflowStartRequest = {
      ...REQUEST,
      args: [{ nested: { enabled: true } }, 3],
      parent: { id: 'parent-1' } as Agent,
      subagentProvider: 'provider-1',
      maxTotalAgents: 4,
    }
    const configController = await WorkflowController.open(engine.engine, {
      persistence,
      request,
      workflowId: WorkflowControlId('workflow-config'),
      initialStep: { phase: 'initial' },
      leaseDurationMs: 20,
      maxAttempts: 4,
      now: () => 10,
      createLeaseId: () => WorkflowLeaseId('config-lease'),
    })
    expect(await configController.snapshot()).toMatchObject({
      id: 'workflow-config',
      state: 'queued',
      nextStep: { phase: 'initial' },
      maxAttempts: 4,
    })
    const token = await configController.acquire(WorkflowOwnerId('owner-config'))
    expect(token.leaseId).toBe('config-lease')

    const existing = await WorkflowController.open(engine.engine, persistence, request, {
      id: WorkflowControlId('workflow-config'),
      now: () => 10,
    })
    expect(await existing.record()).toEqual(await configController.snapshot())
    await expectCode(() => WorkflowController.open(engine.engine, persistence, request, {
      id: WorkflowControlId('different-workflow'),
    }), 'WORKFLOW_INVALID_RECORD')

    const defaultPersistence = new RawPersistence()
    const defaultController = new WorkflowController(engine.engine, defaultPersistence, REQUEST)
    expect((await defaultController.acquire(WorkflowOwnerId('owner-default'))).generation).toBe(1)

    expect(() => new WorkflowController(engine.engine, persistence, REQUEST, {
      id: WorkflowControlId('one'),
      workflowId: WorkflowControlId('two'),
    })).toThrow(WorkflowControlError)
    for (const leaseDurationMs of [0, Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(() => new WorkflowController(engine.engine, persistence, REQUEST, { leaseDurationMs }))
        .toThrow(WorkflowControlError)
    }
    for (const maxAttempts of [0, 1.5, Number.POSITIVE_INFINITY]) {
      expect(() => new WorkflowController(engine.engine, persistence, REQUEST, { maxAttempts }))
        .toThrow(WorkflowControlError)
    }
    expect(() => new WorkflowController(engine.engine, persistence, REQUEST, {
      resumePolicy: 'invalid' as never,
    })).toThrow(WorkflowControlError)
  })

  it('continues the persistence queue after a rejected operation and validates tokens', async () => {
    const persistence = new RawPersistence()
    let fail = true
    persistence.save = async (record, _expected) => {
      if (fail) {
        fail = false
        throw new Error('save failed')
      }
      persistence.record = record
    }
    const current = controller(persistence, () => 0, () => 1).controller
    await expect(current.acquire(WorkflowOwnerId('owner-a'))).rejects.toThrow('save failed')
    await expect(current.snapshot()).resolves.toMatchObject({ state: 'queued', generation: 0 })

    const persistenceWithUndefined = new RawPersistence()
    persistenceWithUndefined.load = async () => persistenceWithUndefined.record === null
      ? undefined
      : persistenceWithUndefined.record
    const opened = await WorkflowController.open(testEngine().engine, persistenceWithUndefined, REQUEST)
    expect((await opened.snapshot()).state).toBe('queued')

    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    for (const malformed of [null, [], {}, { ownerId: '', leaseId: 'lease-1', generation: 1 },
      { ownerId: 'owner-a', leaseId: '', generation: 1 }, { ownerId: 'owner-a', leaseId: 'lease-1', generation: 0 },
      { ownerId: 'owner-a', leaseId: 'lease-1', generation: 1, extra: true }]) {
      await expectCode(() => current.heartbeat(malformed as never), 'WORKFLOW_INVALID_RECORD')
    }
    await expectCode(() => current.heartbeat({ ...token, ownerId: WorkflowOwnerId('owner-b') }), 'WORKFLOW_OWNER_LOST')
    await expectCode(() => current.heartbeat({ ...token, leaseId: WorkflowLeaseId('other-lease') }), 'WORKFLOW_OWNER_LOST')
    expect((await current.heartbeat(token)).heartbeatAt).toBe(0)
  })

  it('rejects invalid caller values and side-effect identities at the API edge', async () => {
    const persistence = new MemoryPersistence()
    const current = controller(persistence, () => 0, () => 1).controller
    await expectCode(() => current.acquire('' as never), 'WORKFLOW_INVALID_ARGUMENT')
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => current.requestCancel(token, ''), 'WORKFLOW_INVALID_ARGUMENT')
    await current.requestCancel(token)
    await expectCode(() => current.start(token), 'WORKFLOW_INVALID_TRANSITION')

    const secondPersistence = new MemoryPersistence()
    const second = controller(secondPersistence, () => 0, () => 1).controller
    const secondToken = await second.acquire(WorkflowOwnerId('owner-a'))
    const invalidIdentityRequests: Array<{ request: unknown; code: string }> = [
      { request: null, code: 'WORKFLOW_INVALID_ARGUMENT' },
      { request: [], code: 'WORKFLOW_INVALID_ARGUMENT' },
      { request: Object.create({ operationId: 'inherited' }), code: 'WORKFLOW_INVALID_ARGUMENT' },
      { request: { operationId: '' }, code: 'WORKFLOW_INVALID_ARGUMENT' },
      { request: { idempotencyKey: '' }, code: 'WORKFLOW_INVALID_ARGUMENT' },
      { request: {}, code: 'WORKFLOW_RETRY_IDENTITY_REQUIRED' },
    ]
    for (const { request, code } of invalidIdentityRequests) {
      await expectCode(() => second.beginSideEffect(secondToken, request as never), code)
    }
    await expectCode(() => second.beginSideEffect(secondToken, {
      operationId: WorkflowOperationId('operation-1'),
      idempotent: undefined,
    } as never), 'WORKFLOW_INVALID_ARGUMENT')
    await expectCode(() => second.beginSideEffect(secondToken, {
      operationId: WorkflowOperationId('operation-1'),
      idempotent: true,
      idempotencyKey: '',
    } as never), 'WORKFLOW_INVALID_ARGUMENT')
    await expectCode(() => second.beginSideEffect(secondToken, {
      operationId: WorkflowOperationId('operation-1'),
      idempotent: 'yes',
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
    } as never), 'WORKFLOW_INVALID_ARGUMENT')

    await second.beginSideEffect(secondToken, {
      idempotencyKey: WorkflowIdempotencyKey('key-only'),
      idempotent: true,
    })
    await expectCode(() => second.settleSideEffect(secondToken, {
      operationId: WorkflowOperationId('operation-1'),
      value: Symbol('invalid') as never,
    }), 'WORKFLOW_INVALID_ARGUMENT')
  })

  it('extends leases, reuses a live run, and settles records without a live run', async () => {
    const persistence = new MemoryPersistence()
    const engine = testEngine()
    const current = controller(persistence, () => 5, () => 1, engine).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    expect((await current.heartbeat(token)).expiresAt).toBe(15)
    await current.retry(token, { retryable: true, idempotencyKey: WorkflowIdempotencyKey('retry-key') })
    const firstRun = await current.start(token)
    expect(await current.start(token)).toBe(firstRun)
    expect(await current.run(token)).toBe(firstRun)
    expect(engine.start).toHaveBeenCalledOnce()

    const noRunPersistence = new MemoryPersistence()
    const noRun = controller(noRunPersistence, () => 0, () => 1).controller
    const noRunToken = await noRun.acquire(WorkflowOwnerId('owner-a'))
    const settled = await noRun.settle(noRunToken)
    expect(settled).toMatchObject({ state: 'settled', result: null })
    expect(await noRun.settle(noRunToken, null)).toEqual(settled)
    expect(await noRun.settle(noRunToken)).toEqual(settled)
    expect(await noRun.requestCancel(noRunToken)).toEqual(settled)
    await expectCode(() => noRun.acquire(WorkflowOwnerId('owner-b')), 'WORKFLOW_INVALID_TRANSITION')
    await expectCode(() => noRun.heartbeat(noRunToken), 'WORKFLOW_INVALID_TRANSITION')
  })

  it('starts the engine while the persistence transaction remains exclusive', async () => {
    const persistence = new MemoryPersistence()
    const engine = testEngine()
    engine.start.mockImplementation(() => {
      expect(persistence.exclusiveDepth).toBe(1)
      return engine.run
    })
    const current = controller(persistence, () => 0, () => 1, engine).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))

    await current.start(token)
    expect(persistence.exclusiveDepth).toBe(0)
  })

  it('recovers engine-start failures and cleans up runs when post-start observation fails', async () => {
    const failedEngine = testEngine()
    failedEngine.start.mockImplementation(() => { throw new Error('engine-start-failed') })
    const failedPersistence = new MemoryPersistence()
    const failed = controller(failedPersistence, () => 0, () => 1, failedEngine).controller
    const failedToken = await failed.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => failed.start(failedToken), 'WORKFLOW_ENGINE_START')
    expect((await failed.snapshot()).state).toBe('interrupted')

    const racePersistence = new MemoryPersistence()
    const raceEngine = testEngine()
    raceEngine.start.mockImplementation(() => {
      const current = racePersistence.record as WorkflowControlRecord
      racePersistence.record = { ...current, state: 'cancelling', cancellationReason: 'start-failed' }
      throw new Error('engine-start-race-failed')
    })
    const race = controller(racePersistence, () => 0, () => 1, raceEngine).controller
    const raceToken = await race.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => race.start(raceToken), 'WORKFLOW_ENGINE_START')

    const postStartPersistence = new SequencedPersistence()
    const postStartEngine = testEngine()
    postStartPersistence.failures.add(3)
    const postStart = controller(postStartPersistence, () => 0, () => 1, postStartEngine).controller
    const postStartToken = await postStart.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => postStart.start(postStartToken), 'WORKFLOW_ENGINE_START')
    expect(postStartEngine.dispose).toHaveBeenCalledOnce()
    expect((await postStart.snapshot()).state).toBe('interrupted')

    const cleanupPersistence = new SequencedPersistence()
    cleanupPersistence.failures.add(3)
    const cleanupEngine = testEngine()
    cleanupEngine.dispose.mockRejectedValueOnce(new Error('cleanup-failed'))
    const cleanup = controller(cleanupPersistence, () => 0, () => 1, cleanupEngine).controller
    const cleanupToken = await cleanup.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => cleanup.start(cleanupToken), 'WORKFLOW_ENGINE_START')
    expect((await cleanup.snapshot()).state).toBe('unsafe-resume')

    const aggregatePersistence = new SequencedPersistence()
    aggregatePersistence.failures.add(3)
    aggregatePersistence.failures.add(4)
    const aggregateEngine = testEngine()
    aggregateEngine.dispose.mockRejectedValueOnce(new Error('dispose-failed'))
    const aggregate = controller(aggregatePersistence, () => 0, () => 1, aggregateEngine).controller
    const aggregateToken = await aggregate.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => aggregate.start(aggregateToken), 'WORKFLOW_ENGINE_START')

    const transitionPersistence = new SequencedPersistence()
    transitionPersistence.failures.add(3)
    transitionPersistence.failures.add(4)
    const transition = controller(transitionPersistence, () => 0, () => 1).controller
    const transitionToken = await transition.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => transition.start(transitionToken), 'WORKFLOW_ENGINE_START')
  })

  it('cancels a run when cancellation wins the start observation race', async () => {
    const persistence = new MemoryPersistence()
    const engine = testEngine()
    engine.start.mockImplementation(() => {
      const current = persistence.record as WorkflowControlRecord
      persistence.record = { ...current, state: 'cancelling', cancellationReason: 'race-stop' }
      return engine.run
    })
    const current = controller(persistence, () => 0, () => 1, engine).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.start(token)
    expect(engine.cancel).toHaveBeenCalledWith('race-stop')
  })

  it('covers lease-clock, duplicate-operation, and checkpoint guard paths', async () => {
    const invalidClock = controller(new MemoryPersistence(), () => Number.NaN, () => 1).controller
    await expectCode(() => invalidClock.acquire(WorkflowOwnerId('owner-a')), 'WORKFLOW_INVALID_ARGUMENT')
    const overflowingClock = new WorkflowController(testEngine().engine, new MemoryPersistence(), REQUEST, {
      now: () => Number.MAX_VALUE,
      leaseDurationMs: Number.MAX_VALUE,
    })
    await expectCode(() => overflowingClock.acquire(WorkflowOwnerId('owner-a')), 'WORKFLOW_INVALID_ARGUMENT')

    const invalidLeasePersistence = new MemoryPersistence()
    const invalidLease = controller(invalidLeasePersistence, () => 0, () => 1).controller
    ;(invalidLease as unknown as { createLeaseId: () => string }).createLeaseId = () => ''
    await expectCode(() => invalidLease.acquire(WorkflowOwnerId('owner-a')), 'WORKFLOW_INVALID_ARGUMENT')

    const persistence = new MemoryPersistence()
    const current = controller(persistence, () => 0, () => 1).controller
    const token = await current.acquire(WorkflowOwnerId('owner-a'))
    await current.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      idempotent: true,
    })
    await expect(current.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      idempotent: true,
    })).resolves.toEqual(await current.snapshot())
    await expectCode(() => current.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-2'),
      idempotent: true,
    }), 'WORKFLOW_SIDE_EFFECT_PENDING')
    await expectCode(() => current.settle(token, { blocked: true }), 'WORKFLOW_OPERATION_INVALID')
    await expectCode(() => current.settleSideEffect(token, {
      operationId: WorkflowOperationId('other-operation'),
      value: null,
    }), 'WORKFLOW_OPERATION_INVALID')
    await current.settleSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      value: { done: true },
    })
    await expect(current.settleSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      value: { done: true },
    })).resolves.toEqual(await current.snapshot())
    await expectCode(() => current.settleSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      value: { done: false },
    }), 'WORKFLOW_SIDE_EFFECT_SETTLED')
    await expectCode(() => current.checkpoint(token, { nextStep: 'next', value: { done: false } }),
      'WORKFLOW_INVALID_ARGUMENT')
    const checkpointed = await current.checkpoint(token, { nextStep: 'next' })
    await expect(current.checkpoint(token, { nextStep: 'next' })).resolves.toEqual(checkpointed)

    const noSideEffect = controller(new MemoryPersistence(), () => 0, () => 1).controller
    const noSideEffectToken = await noSideEffect.acquire(WorkflowOwnerId('owner-a'))
    await expectCode(() => noSideEffect.settleSideEffect(noSideEffectToken, {
      operationId: WorkflowOperationId('operation-1'),
    }), 'WORKFLOW_OPERATION_INVALID')

    const retryPersistence = new MemoryPersistence()
    const retryController = controller(retryPersistence, () => 0, () => 1).controller
    const retryToken = await retryController.acquire(WorkflowOwnerId('owner-a'))
    await retryController.beginSideEffect(retryToken, {
      operationId: WorkflowOperationId('operation-1'),
      idempotent: false,
    })
    await expectCode(() => retryController.retry(retryToken, {
      retryable: undefined,
    } as never), 'WORKFLOW_INVALID_ARGUMENT')
    await expectCode(() => retryController.retry(retryToken, {
      retryable: true,
      operationId: WorkflowOperationId('other-operation'),
    }), 'WORKFLOW_OPERATION_INVALID')
    await expectCode(() => retryController.retry(retryToken, {
      retryable: true,
      idempotencyKey: WorkflowIdempotencyKey('other-key'),
    }), 'WORKFLOW_OPERATION_INVALID')
    await expectCode(() => retryController.retry(retryToken, {
      retryable: true,
      operationId: WorkflowOperationId('operation-1'),
    }), 'WORKFLOW_RETRY_IDENTITY_REQUIRED')
    await retryController.settleSideEffect(retryToken, {
      operationId: WorkflowOperationId('operation-1'),
    })
    await expectCode(() => retryController.retry(retryToken, {
      retryable: true,
      operationId: WorkflowOperationId('operation-1'),
    }), 'WORKFLOW_INVALID_TRANSITION')

    const safeRetry = controller(new MemoryPersistence(), () => 0, () => 1).controller
    const safeRetryToken = await safeRetry.acquire(WorkflowOwnerId('owner-a'))
    await safeRetry.beginSideEffect(safeRetryToken, {
      operationId: WorkflowOperationId('operation-1'),
      idempotent: true,
    })
    await expect(safeRetry.retry(safeRetryToken, {
      retryable: true,
      operationId: WorkflowOperationId('operation-1'),
    })).resolves.toMatchObject({ retry: true, operationId: 'operation-1' })
  })

  it('rejects checkpointing before side-effect settlement and resumes a valid checkpoint', async () => {
    const persistence = new MemoryPersistence()
    let now = 0
    let leaseNumber = 0
    const firstEngine = testEngine()
    const first = controller(persistence, () => now, () => ++leaseNumber, firstEngine).controller
    const secondEngine = testEngine()
    const second = controller(persistence, () => now, () => ++leaseNumber, secondEngine).controller
    const token = await first.acquire(WorkflowOwnerId('owner-a'))

    await first.beginSideEffect(token, {
      operationId: WorkflowOperationId('operation-1'),
      idempotencyKey: WorkflowIdempotencyKey('key-1'),
      idempotent: true,
    })
    await expectCode(() => first.checkpoint(token, { nextStep: 'second' }), 'WORKFLOW_CHECKPOINT_UNSETTLED')
    await first.settleSideEffect(token, { operationId: WorkflowOperationId('operation-1'), value: { n: 1 } })
    const checkpoint = await first.checkpoint(token, { nextStep: { step: 'second' } })
    expect(checkpoint.sideEffect).toBeNull()
    expect(checkpoint.checkpoint).toMatchObject({ operationId: 'operation-1', value: { n: 1 } })

    now = 10
    const resumed = await second.resume(WorkflowOwnerId('owner-b'))
    expect(await second.start(resumed)).toBe(secondEngine.run)
    expect(secondEngine.start).toHaveBeenCalledOnce()
    expect(await second.snapshot()).toMatchObject({
      state: 'running',
      generation: 2,
      nextStep: { step: 'second' },
      checkpoint: { operationId: 'operation-1', value: { n: 1 } },
      sideEffect: null,
    })
  })
})
