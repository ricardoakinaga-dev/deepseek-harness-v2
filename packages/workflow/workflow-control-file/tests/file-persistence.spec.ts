import { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS,
  FileWorkflowControlRegistry,
  FileWorkflowControlPersistence,
} from '../src/index.ts'
import {
  WorkflowController,
  WORKFLOW_CONTROL_VERSION,
  WorkflowControlError,
  WorkflowControlId,
  WorkflowLeaseId,
  WorkflowOperationId,
  WorkflowOwnerId,
} from '@deepseek-ai/dsh-workflow'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { WorkflowControlRecord, WorkflowEngine, WorkflowJsonValue, WorkflowRun, WorkflowStartRequest } from '@deepseek-ai/dsh-workflow'

const scratchDirectories: string[] = []

const REQUEST: WorkflowStartRequest = {
  script: 'return null',
  meta: { name: 'controlled', description: 'controlled workflow' },
  parent: {} as Agent,
}

afterEach(async () => {
  await Promise.all(scratchDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function scratch(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-workflow-control-'))
  scratchDirectories.push(directory)
  return directory
}

function record(nextStep: WorkflowJsonValue = null): WorkflowControlRecord {
  return {
    kind: 'workflow-control',
    version: WORKFLOW_CONTROL_VERSION,
    id: WorkflowControlId('control-file'),
    requestFingerprint: 'a'.repeat(64),
    state: 'queued',
    ownerId: null,
    leaseId: null,
    generation: 0,
    acquiredAt: null,
    expiresAt: null,
    heartbeatAt: null,
    nextStep,
    checkpoint: null,
    attempts: 0,
    maxAttempts: 3,
    cancellationReason: null,
    sideEffect: null,
    result: null,
  }
}

describe('FileWorkflowControlPersistence', () => {
  it('creates a private JSON record and loads it after reopening', async () => {
    const directory = await scratch()
    const filename = join(directory, 'nested', 'control.json')
    const persistence = new FileWorkflowControlPersistence(filename)
    const expected = record({ step: 'initial' })

    await expect(persistence.load()).resolves.toBeNull()
    await persistence.save(expected, null)

    expect(await persistence.load()).toEqual(expected)
    expect(await readFile(filename, 'utf8')).toContain('"kind": "workflow-control"')
    if (process.platform !== 'win32') expect((await stat(filename)).mode & 0o777).toBe(0o600)
  })

  it('rejects a stale conditional replacement and preserves the newer record', async () => {
    const directory = await scratch()
    const filename = join(directory, 'control.json')
    const first = new FileWorkflowControlPersistence(filename)
    const second = new FileWorkflowControlPersistence(filename)
    const initial = record()
    const newer = record({ step: 'newer' })

    await first.save(initial, null)
    await first.save(newer, initial)
    await expect(second.save(record({ step: 'stale' }), initial))
      .rejects.toMatchObject({ code: 'WORKFLOW_FENCED' })

    expect(await first.load()).toEqual(newer)
  })

  it('serializes two first-writer races so one writer is fenced', async () => {
    const directory = await scratch()
    const filename = join(directory, 'control.json')
    const first = new FileWorkflowControlPersistence(filename)
    const second = new FileWorkflowControlPersistence(filename)
    const results = await Promise.allSettled([
      first.save(record({ writer: 'first' }), null),
      second.save(record({ writer: 'second' }), null),
    ])

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find(result => result.status === 'rejected')
    if (rejected?.status !== 'rejected') throw new Error('one concurrent writer should be fenced')
    expect(rejected.reason).toBeInstanceOf(WorkflowControlError)
    if (!(rejected.reason instanceof WorkflowControlError)) throw new Error('expected a typed fencing error')
    expect(rejected.reason.code).toBe('WORKFLOW_FENCED')
    expect(await first.load()).toMatchObject({ state: 'queued' })
  })

  it('holds the provider lock through engine start before a lease handoff', async () => {
    const directory = await scratch()
    const filename = join(directory, 'control.json')
    const firstPersistence = new FileWorkflowControlPersistence(filename)
    const secondPersistence = new FileWorkflowControlPersistence(filename)
    let now = 0
    let leaseNumber = 0
    const order: string[] = []
    let handoff!: Promise<unknown>
    const run: WorkflowRun = {
      id: 'engine-run' as WorkflowRun['id'],
      meta: REQUEST.meta,
      result: Promise.resolve({ value: null, stopReason: 'completed', agentsStarted: 0 }),
      cancel: () => {},
      dispose: async () => {},
    }
    const second = new WorkflowController({ start: () => run } as unknown as WorkflowEngine, secondPersistence, REQUEST, {
      id: WorkflowControlId('control-file'),
      leaseDurationMs: 10,
      now: () => now,
      createLeaseId: () => WorkflowLeaseId(`lease-${String(++leaseNumber)}`),
    })
    const first = new WorkflowController({
      start: () => {
        order.push('engine-start')
        now = 10
        handoff = second.resume(WorkflowOwnerId('owner-b')).then(() => { order.push('lease-handoff') })
        return run
      },
    } as unknown as WorkflowEngine, firstPersistence, REQUEST, {
      id: WorkflowControlId('control-file'),
      leaseDurationMs: 10,
      now: () => now,
      createLeaseId: () => WorkflowLeaseId(`lease-${String(++leaseNumber)}`),
    })
    const token = await first.acquire(WorkflowOwnerId('owner-a'))
    await first.beginSideEffect(token, { operationId: WorkflowOperationId('operation-1'), idempotent: true })
    await first.settleSideEffect(token, { operationId: WorkflowOperationId('operation-1') })
    await first.checkpoint(token, { nextStep: 'after-first-run' })

    await first.start(token)
    expect(order).toEqual(['engine-start'])
    await handoff
    expect(order).toEqual(['engine-start', 'lease-handoff'])
    expect((await second.snapshot()).generation).toBe(2)
  })

  it('does not treat malformed JSON as an absent record', async () => {
    const directory = await scratch()
    const filename = join(directory, 'control.json')
    await writeFile(filename, '{', { mode: 0o600 })

    await expect(new FileWorkflowControlPersistence(filename).load())
      .rejects.toMatchObject({ code: 'WORKFLOW_INVALID_RECORD' })
  })

  it('rejects a symlink and a group-readable record', async () => {
    const directory = await scratch()
    const filename = join(directory, 'control.json')
    const target = join(directory, 'target.json')
    await writeFile(target, '{}', { mode: 0o600 })
    await symlink(target, filename)
    await expect(new FileWorkflowControlPersistence(filename).load())
      .rejects.toThrow(/symbolic link/i)

    if (process.platform === 'win32') return
    await rm(filename)
    await writeFile(filename, '{}', { mode: 0o600 })
    await chmod(filename, 0o644)
    await expect(new FileWorkflowControlPersistence(filename).load())
      .rejects.toMatchObject({ code: 'WORKFLOW_INVALID_RECORD' })
  })

  it('validates constructor lock waits', () => {
    expect(DEFAULT_WORKFLOW_CONTROL_LOCK_WAIT_MS).toBe(2_000)
    expect(() => new FileWorkflowControlPersistence('', { lockWaitMs: 1 }))
      .toThrow(/filename must not be empty/)
    expect(() => new FileWorkflowControlPersistence('control.json', { lockWaitMs: 0 }))
      .toThrow(/lockWaitMs/)
  })

  it('enumerates canonical records through the Cordis provider', async () => {
    const directory = await scratch()
    const ctx = new Context()
    await ctx.plugin(FileWorkflowControlRegistry, { root: directory })
    const registry = ctx.get('workflowControlRegistry') as FileWorkflowControlRegistry
    const first = { ...record({ order: 1 }), id: WorkflowControlId('first') }
    const second = { ...record({ order: 2 }), id: WorkflowControlId('second') }
    await registry.open(first.id).save(first, null)
    await registry.open(second.id).save(second, null)

    await expect(registry.list()).resolves.toEqual([first, second])
  })

  it('routes an external cancellation request through the atomic provider transaction', async () => {
    const directory = await scratch()
    const ctx = new Context()
    await ctx.plugin(FileWorkflowControlRegistry, { root: directory })
    const registry = ctx.get('workflowControlRegistry') as FileWorkflowControlRegistry
    const persistence = registry.open(WorkflowControlId('running'))
    const now = Date.now()
    const running = {
      ...record(),
      id: WorkflowControlId('running'),
      state: 'running' as const,
      ownerId: WorkflowOwnerId('owner'),
      leaseId: WorkflowLeaseId('lease'),
      generation: 1,
      acquiredAt: now,
      expiresAt: now + 10_000,
      heartbeatAt: now,
    }
    await persistence.save(running, null)

    const cancelling = await registry.requestCancel(running.id, 'operator stop')
    expect(cancelling).toMatchObject({ state: 'cancelling', cancellationReason: 'operator stop' })
    expect(await persistence.load()).toMatchObject({ state: 'cancelling', cancellationReason: 'operator stop' })
  })
})
