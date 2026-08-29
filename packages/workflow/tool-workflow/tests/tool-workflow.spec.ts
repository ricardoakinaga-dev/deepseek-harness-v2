import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { TOOL_ABORTED_BEFORE_DISPATCH } from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult, ToolExecutionToken } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { WorkflowEngine, WorkflowLeaseId, WorkflowOwnerId, WorkflowRunId } from '@deepseek-ai/dsh-workflow'
import type {
  WorkflowAgentEndInfo, WorkflowAgentInfo, WorkflowControlPersistence,
  WorkflowControlPersistenceTransaction, WorkflowResult, WorkflowRun,
  WorkflowRunId as WorkflowRunIdType, WorkflowStartRequest,
} from '@deepseek-ai/dsh-workflow'
import { decodeWorkflowControlRecord } from '@deepseek-ai/dsh-workflow'
import { CallId } from '@deepseek-ai/dsh-llm'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import WorkerThreadWorkflowEngine from '@deepseek-ai/dsh-workflow-worker-thread'
import { FileWorkflowControlRegistry } from '@deepseek-ai/dsh-workflow-control-file'
import * as toolWorkflow from '../src/index.ts'
import { Session, SessionId } from '@deepseek-ai/dsh-session'

const testToolSignal = new AbortController().signal

/** A controllable engine standing in behind ctx.workflowEngine (the tool's only seam). */
class StubEngine extends WorkflowEngine {
  requests: WorkflowStartRequest[] = []
  cancels: string[] = []
  disposed = 0
  disposeErrors: Error[] = []
  disposeBarrier: Promise<void> | undefined
  settle!: (result: WorkflowResult) => void
  readonly settlements = new Map<WorkflowRunIdType, (result: WorkflowResult) => void>()
  startError: Error | undefined

  start(request: WorkflowStartRequest): WorkflowRun {
    if (this.startError) throw this.startError
    this.requests.push(request)
    const id = request.runId ?? WorkflowRunId(`run-${this.requests.length}`)
    const result = new Promise<WorkflowResult>((resolve) => { this.settle = resolve })
    this.settlements.set(id, this.settle)
    request.signal?.addEventListener('abort', () => {
      this.settle({ value: null, stopReason: 'cancelled', error: 'signal', agentsStarted: 0 })
    }, { once: true })
    return {
      id,
      meta: request.meta,
      result,
      cancel: (reason?: string) => {
        this.cancels.push(reason ?? 'cancelled')
        this.settle({ value: null, stopReason: 'cancelled', ...reason !== undefined ? { error: reason } : {}, agentsStarted: 0 })
      },
      dispose: async () => {
        this.disposed += 1
        const disposeError = this.disposeErrors.shift()
        if (disposeError !== undefined) throw disposeError
        await this.disposeBarrier
        this.settlements.delete(id)
      },
    }
  }

  settleRun(id: WorkflowRunIdType, result: WorkflowResult): void {
    const settle = this.settlements.get(id)
    if (settle === undefined) throw new Error(`unknown stub workflow ${id}`)
    settle(result)
  }

  agentStart(id: WorkflowRunIdType, agent: WorkflowAgentInfo): void {
    this.emitWorkflowEvent('workflow/agent-start', {
      id,
      meta: this.requests[Number(String(id).slice(4)) - 1]!.meta,
    }, agent)
  }

  agentEnd(id: WorkflowRunIdType, agent: WorkflowAgentEndInfo): void {
    this.emitWorkflowEvent('workflow/agent-end', {
      id,
      meta: this.requests[Number(String(id).slice(4)) - 1]!.meta,
    }, agent)
  }
}

async function setup(config?: { toolName?: string; maxResultChars?: number }) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(StubEngine)
  await ctx.plugin(toolWorkflow, config ?? {})
  const engine = ctx.workflowEngine as StubEngine
  const session = Session.create(SessionId('caller'))
  const parent = { id: session.id, options: {}, session } as unknown as Agent
  return { ctx, engine, parent, session }
}

const SCRIPT = 'return 1'
const META = { name: 'audit', description: 'd' }

function execute(ctx: Context, args: unknown, extra?: {
  callId?: string
  agent?: Agent
  signal?: AbortSignal
  parent?: ToolExecutionToken
}): Promise<ToolExecutionResult> {
  return ctx.tools.execute({
    signal: testToolSignal,
    callId: CallId(extra?.callId ?? 'call-1'),
    name: 'workflow',
    arguments: args,
    ...extra?.agent ? { agent: extra.agent } : {},
    ...extra?.signal ? { signal: extra.signal } : {},
    ...extra?.parent ? { parent: extra.parent } : {},
  })
}

const controlledRoots: string[] = []

/** Test provider hooks for lifecycle races that are otherwise timing-sensitive. */
class LifecycleProbeRegistry extends FileWorkflowControlRegistry {
  static override Config = FileWorkflowControlRegistry.Config

  failNextTransaction = false
  cancelBeforeNextTransaction = false

  override open(id: import('@deepseek-ai/dsh-workflow').WorkflowControlId): WorkflowControlPersistence {
    const persistence = super.open(id)
    return {
      load: () => persistence.load(),
      save: (record, expected) => persistence.save(record, expected),
      withExclusive: async <T>(operation: (transaction: WorkflowControlPersistenceTransaction) => Promise<T>) => {
        if (this.failNextTransaction) {
          this.failNextTransaction = false
          throw new Error('injected workflow-control transaction failure')
        }
        return persistence.withExclusive(async (transaction) => {
          if (this.cancelBeforeNextTransaction) {
            const loaded = await transaction.load()
            if (loaded !== null && loaded !== undefined) {
              const current = decodeWorkflowControlRecord(loaded)
              if (current.state === 'running') {
                this.cancelBeforeNextTransaction = false
                await transaction.save({
                  ...current,
                  state: 'cancelling',
                  cancellationReason: 'operator stop',
                }, current)
              }
            }
          }
          return operation(transaction)
        })
      },
    }
  }
}

afterEach(async () => {
  await Promise.all(controlledRoots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setupControlled(
  config?: { leaseDurationMs?: number; heartbeatIntervalMs?: number; maxAttempts?: number },
  Registry: typeof FileWorkflowControlRegistry = FileWorkflowControlRegistry,
) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-workflow-control-'))
  controlledRoots.push(root)
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(StubEngine)
  await ctx.plugin(Registry, { root })
  await ctx.plugin(toolWorkflow, config ?? {})
  const engine = ctx.workflowEngine as StubEngine
  const registry = ctx.get('workflowControlRegistry') as InstanceType<typeof Registry>
  const session = Session.create(SessionId('controlled-caller'))
  const parent = { id: session.id, options: {}, session } as unknown as Agent
  return { ctx, engine, parent, session, registry, root }
}

describe('dsh-tool-workflow', () => {
  it('starts a run with the script/args/parent/signal and renders the completed value', async () => {
    const { ctx, engine, parent } = await setup()
    const controller = new AbortController()
    const pending = execute(ctx, { script: SCRIPT, meta: META, args: { files: ['a.ts'] } }, { agent: parent, signal: controller.signal })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    expect(engine.requests[0]).toMatchObject({ script: SCRIPT, meta: META, args: { files: ['a.ts'] }, parent })
    expect(engine.requests[0]!.signal).toBe(controller.signal)
    engine.settle({ value: { findings: [1, 2] }, stopReason: 'completed', agentsStarted: 7 })
    const result = await pending
    expect(result.isError).toBe(false)
    if (result.isError) throw new Error('expected workflow success')
    expect(result.value).toEqual({ runId: 'run-1', agentsStarted: 7, result: { findings: [1, 2] } })
    const rendered = (result.content[0] as { text: string }).text
    expect(rendered).toContain('workflow "audit" completed (7 agents)')
    expect(rendered).toContain('"findings"')
    expect(engine.disposed).toBe(1)
  })

  it('records one top-level run and its members in the calling Session after cleanup', async () => {
    const { ctx, engine, parent, session } = await setup()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = WorkflowRunId('run-1')
    engine.agentStart(runId, {
      seq: 1,
      label: '',
      phase: '',
      childId: SessionId('child-1'),
    })
    engine.agentEnd(runId, {
      seq: 1,
      label: '',
      phase: '',
      childId: SessionId('child-1'),
      outcome: 'completed',
    })
    engine.settleRun(runId, { value: 1, stopReason: 'completed', agentsStarted: 1 })
    expect((await pending).isError).toBe(false)
    expect(engine.disposed).toBe(1)
    expect(session.events.map(event => [event.type, event.data])).toEqual([
      ['tool-workflow/run-start', { runId: 'run-1', name: 'audit' }],
      ['tool-workflow/agent-start', {
        runId: 'run-1', seq: 1, label: '', phase: '', childId: 'child-1',
      }],
      ['tool-workflow/agent-end', { runId: 'run-1', seq: 1, outcome: 'completed' }],
      ['tool-workflow/run-end', { runId: 'run-1', stopReason: 'completed' }],
    ])
  })

  it('writes run-end only after run disposal reaches quiescence', async () => {
    const { ctx, engine, parent, session } = await setup()
    const barrier = Promise.withResolvers<undefined>()
    engine.disposeBarrier = barrier.promise
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    engine.settleRun(WorkflowRunId('run-1'), {
      value: null, stopReason: 'completed', agentsStarted: 0,
    })
    await vi.waitFor(() => { expect(engine.disposed).toBe(1) })
    expect(session.events.map(event => event.type)).toEqual(['tool-workflow/run-start'])
    barrier.resolve(undefined)
    expect((await pending).isError).toBe(false)
    expect(session.events.map(event => event.type)).toEqual([
      'tool-workflow/run-start', 'tool-workflow/run-end',
    ])
  })

  it('records zero-member and concurrent runs independently', async () => {
    const { ctx, engine, parent, session } = await setup()
    const first = execute(ctx, { script: SCRIPT, meta: { ...META, name: 'first' } }, { agent: parent })
    const second = execute(ctx, { script: SCRIPT, meta: { ...META, name: 'second' } }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(2) })
    const secondId = WorkflowRunId('run-2')
    engine.agentStart(secondId, {
      seq: 1, label: 'member', childId: SessionId('child-2'),
    })
    engine.agentEnd(secondId, {
      seq: 1, label: 'member', childId: SessionId('child-2'), outcome: 'failed',
    })
    engine.settleRun(WorkflowRunId('run-1'), { value: null, stopReason: 'completed', agentsStarted: 0 })
    engine.settleRun(secondId, { value: null, stopReason: 'error', error: 'child failed', agentsStarted: 1 })
    expect((await first).isError).toBe(false)
    expect((await second).isError).toBe(true)
    expect(session.events.filter(event => event.type === 'tool-workflow/agent-start'))
      .toHaveLength(1)
    expect(session.events.filter(event => event.type === 'tool-workflow/run-end').map(event => event.data))
      .toEqual([
        { runId: 'run-1', stopReason: 'completed' },
        { runId: 'run-2', stopReason: 'error' },
      ])
  })

  it('does not record nested transport executions', async () => {
    const { ctx, engine, parent, session } = await setup()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, {
      agent: parent,
      parent: Symbol('outer') as ToolExecutionToken,
    })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    engine.settleRun(WorkflowRunId('run-1'), { value: null, stopReason: 'completed', agentsStarted: 0 })
    expect((await pending).isError).toBe(false)
    expect(session.events).toEqual([])
  })

  it.each([
    'tool-workflow/run-start',
    'tool-workflow/agent-start',
    'tool-workflow/agent-end',
    'tool-workflow/run-end',
  ] as const)('isolates a first append failure at %s and preserves a valid prefix', async (failedType) => {
    const { ctx, engine, parent, session } = await setup()
    const warnings: string[] = []
    ctx.logger.warn = ((message: unknown) => { warnings.push(String(message)) }) as typeof ctx.logger.warn
    const append = session.append.bind(session)
    session.append = ((type: Parameters<Session['append']>[0], data: never) => {
      if (type === failedType) throw new Error(`injected ${failedType} failure`)
      return append(type, data)
    }) as Session['append']

    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = WorkflowRunId('run-1')
    engine.agentStart(runId, {
      seq: 1, label: 'member', childId: SessionId('child-1'),
    })
    engine.agentEnd(runId, {
      seq: 1, label: 'member', childId: SessionId('child-1'), outcome: 'completed',
    })
    engine.settleRun(runId, { value: null, stopReason: 'completed', agentsStarted: 1 })
    expect((await pending).isError).toBe(false)
    expect(engine.disposed).toBe(1)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(failedType)
    const types = session.events.map(event => event.type)
    const expectedPrefixes = {
      'tool-workflow/run-start': [],
      'tool-workflow/agent-start': ['tool-workflow/run-start'],
      'tool-workflow/agent-end': ['tool-workflow/run-start', 'tool-workflow/agent-start'],
      'tool-workflow/run-end': [
        'tool-workflow/run-start', 'tool-workflow/agent-start', 'tool-workflow/agent-end',
      ],
    } as const
    expect(types).toEqual(expectedPrefixes[failedType])
  })

  it('contains an append failure whose thrown value cannot be rendered', async () => {
    const { ctx, engine, parent, session } = await setup()
    const warnings: string[] = []
    ctx.logger.warn = ((message: unknown) => { warnings.push(String(message)) }) as typeof ctx.logger.warn
    session.append = () => {
      throw { toString: () => { throw new Error('coercion trap') } }
    }
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    engine.settleRun(WorkflowRunId('run-1'), {
      value: null, stopReason: 'completed', agentsStarted: 0,
    })
    expect((await pending).isError).toBe(false)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('[unrenderable thrown value]')
  })

  it('maps a non-completed stop reason to an isError result (and still disposes)', async () => {
    const { ctx, engine, parent } = await setup()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    engine.settle({ value: null, stopReason: 'error', error: 'script threw: boom', agentsStarted: 2 })
    const result = await pending
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('workflow run failed: script threw: boom')
    expect(engine.disposed).toBe(1)
  })

  it('reports a cancelled run distinctly (with and without a reason)', async () => {
    const { ctx, engine, parent } = await setup()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    engine.settle({ value: null, stopReason: 'cancelled', error: 'user', agentsStarted: 0 })
    const result = await pending
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('workflow run was cancelled (user)')

    const bare = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(2) })
    engine.settle({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
    expect(((await bare).content[0] as { text: string }).text.trim().endsWith('cancelled')).toBe(true)
  })

  it('an error result without a message renders the unknown-error fallback', async () => {
    const { ctx, engine, parent } = await setup()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    engine.settle({ value: null, stopReason: 'error', agentsStarted: 0 })
    expect(((await pending).content[0] as { text: string }).text).toContain('unknown error')
  })

  it('cancels the run when exec.signal aborts MID-FLIGHT (the abort bridge)', async () => {
    const { ctx, engine, parent } = await setup()
    const controller = new AbortController()
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, signal: controller.signal })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(engine.cancels).toContain('parent step aborted')
    expect(engine.disposed).toBe(1)
  })

  it('a synchronous engine start throw (meta/parse failure) becomes an isError result', async () => {
    const { ctx, engine, parent } = await setup()
    engine.startError = new Error('invalid meta: meta.name must be a non-empty string')
    const result = await execute(ctx, { script: 'nope', meta: { name: '', description: 'd' } }, { agent: parent })
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('meta.name must be a non-empty string')
  })

  it('requires a calling agent (fails loud without exec.agent)', async () => {
    const { ctx, engine } = await setup()
    const result = await execute(ctx, { script: SCRIPT, meta: META })
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('requires a calling agent')
    expect(engine.requests.length).toBe(0)
  })

  it('validates its own arguments via the schema DSL (missing script)', async () => {
    const { ctx, parent } = await setup()
    const result = await execute(ctx, {}, { agent: parent })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('INVALID_ARGS')
  })

  it('skips workflow startup when exec.signal is already aborted', async () => {
    const { ctx, engine, parent } = await setup()
    const controller = new AbortController()
    controller.abort()
    const result = await execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, signal: controller.signal })
    expect(result.isError).toBe(true)
    expect(result.error).toEqual({
      message: 'tool call aborted before dispatch',
      info: { name: 'AbortError', code: TOOL_ABORTED_BEFORE_DISPATCH },
    })
    expect(engine.requests).toHaveLength(0)
    expect(engine.cancels).toHaveLength(0)
    expect(engine.disposed).toBe(0)
  })

  it('truncates an oversized rendered value with a notice (maxResultChars)', async () => {
    const { ctx, engine, parent } = await setup({ maxResultChars: 40 })
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests.length).toBe(1) })
    engine.settle({ value: { blob: 'x'.repeat(500) }, stopReason: 'completed', agentsStarted: 1 })
    const result = await pending
    if (result.isError) throw new Error('expected workflow success')
    expect(result.value).toEqual({ runId: 'run-1', agentsStarted: 1, result: { blob: 'x'.repeat(500) } })
    const rendered = (result.content[0] as { text: string }).text
    expect(rendered).toContain('[truncated:')
    expect(rendered.length).toBeLessThan(400)
  })

  it('uses the durable controller when a registry provider is composed', async () => {
    const { ctx, engine, parent, session, registry, root } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 20,
    })
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'durable-run' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })

    const running = await vi.waitFor(async () => {
      const records = await registry.list()
      expect(records).toHaveLength(1)
      return records[0]!
    })
    expect(running.state).toBe('running')
    const runId = engine.requests[0]!.runId
    expect(runId).toBeTypeOf('string')
    expect(session.events[0]?.data).toMatchObject({
      runId,
      name: 'audit',
      controlId: running.id,
    })

    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: { durable: true }, stopReason: 'completed', agentsStarted: 0 })
    expect((await pending).isError).toBe(false)
    const settled = (await registry.list())[0]
    expect(settled?.state).toBe('settled')
    expect(settled?.result).toEqual({ durable: true })
    expect((await readdir(root)).filter(name => name.endsWith('.json'))).toHaveLength(1)
  })

  it('observes an operator cancellation from the durable record heartbeat', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 10,
    })
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'cancelled-run' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const running = await vi.waitFor(async () => {
      const records = await registry.list()
      expect(records).toHaveLength(1)
      expect(records[0]?.state).toBe('running')
      return records[0]!
    })

    await registry.requestCancel(running.id, 'operator stop')
    await vi.waitFor(() => { expect(engine.cancels).toContain('operator stop') })
    const result = await pending
    expect(result.isError).toBe(true)
    expect((await registry.list())[0]?.state).toBe('settled')
  })

  it('settles cancellation when it wins the result-save race', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 2_000,
      heartbeatIntervalMs: 1_000,
    }, LifecycleProbeRegistry)
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'late-cancel' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const probe = registry as LifecycleProbeRegistry
    const running = (await probe.list())[0]
    if (running === undefined) throw new Error('expected the controlled record to be persisted')
    probe.cancelBeforeNextTransaction = true
    const runId = engine.requests[0]!.runId
    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: { late: true }, stopReason: 'completed', agentsStarted: 0 })

    expect((await pending).isError).toBe(false)
    expect((await probe.list())[0]).toMatchObject({ state: 'settled', result: null })
  })

  it('settles cancellation after a durable heartbeat failure disposes the live run', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 10,
    }, LifecycleProbeRegistry)
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'heartbeat-failure' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const probe = registry as LifecycleProbeRegistry
    probe.failNextTransaction = true

    const result = await pending
    expect(result.isError).toBe(true)
    expect((await probe.list())[0]).toMatchObject({ state: 'settled', result: null })
    expect(engine.disposed).toBe(1)
  })

  it('retries durable cancellation after a transient controlled cleanup failure', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 20,
    })
    engine.disposeErrors.push(new Error('transient cleanup failure'))
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'cleanup-retry' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = engine.requests[0]!.runId
    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: { late: true }, stopReason: 'completed', agentsStarted: 0 })

    const result = await pending
    expect(result.isError).toBe(true)
    expect((await registry.list())[0]).toMatchObject({ state: 'settled', result: null })
    expect(engine.disposed).toBe(2)
  })

  it('does not publish run-end when an uncontrolled run cannot be disposed', async () => {
    const { ctx, engine, parent, session } = await setup()
    engine.disposeErrors.push(new Error('uncontrolled cleanup failure'))
    const pending = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    engine.settleRun(WorkflowRunId('run-1'), { value: 1, stopReason: 'completed', agentsStarted: 0 })

    const result = await pending
    expect(result.isError).toBe(true)
    expect(session.events.map(event => event.type)).toEqual(['tool-workflow/run-start'])
  })

  it('does not execute a repeated durable tool call after settlement', async () => {
    const { ctx, engine, parent } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 20,
    })
    const first = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'same-call' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = engine.requests[0]!.runId
    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: 1, stopReason: 'completed', agentsStarted: 0 })
    expect((await first).isError).toBe(false)

    const repeated = await execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'same-call' })
    expect(repeated.isError).toBe(true)
    expect((repeated.content[0] as { text: string }).text).toContain('settled workflow cannot be acquired')
    expect(engine.requests).toHaveLength(1)
  })

  it('refuses to replay an interrupted durable call without cold recovery', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 20,
    })
    const first = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'interrupted-call' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = engine.requests[0]!.runId
    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: 1, stopReason: 'completed', agentsStarted: 0 })
    expect((await first).isError).toBe(false)

    const settled = (await registry.list())[0]
    if (settled === undefined) throw new Error('expected the controlled record to be persisted')
    const interrupted = {
      ...settled,
      state: 'interrupted' as const,
      ownerId: null,
      leaseId: null,
      acquiredAt: null,
      expiresAt: null,
      heartbeatAt: null,
      result: null,
    }
    await registry.open(settled.id).save(interrupted, settled)

    const repeated = await execute(ctx, { script: SCRIPT, meta: META }, {
      agent: parent,
      callId: 'interrupted-call',
    })
    expect(repeated.isError).toBe(true)
    expect((repeated.content[0] as { text: string }).text).toContain('cold recovery provider')
    expect(engine.requests).toHaveLength(1)
  })

  it('refuses to replay an expired active durable call without cold recovery', async () => {
    const { ctx, engine, parent, registry } = await setupControlled({
      leaseDurationMs: 200,
      heartbeatIntervalMs: 20,
    })
    const first = execute(ctx, { script: SCRIPT, meta: META }, { agent: parent, callId: 'expired-call' })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const runId = engine.requests[0]!.runId
    if (runId === undefined) throw new Error('controlled tool call must pass a run id')
    engine.settleRun(runId, { value: 1, stopReason: 'completed', agentsStarted: 0 })
    expect((await first).isError).toBe(false)

    const settled = (await registry.list())[0]
    if (settled === undefined) throw new Error('expected the controlled record to be persisted')
    const expired = {
      ...settled,
      state: 'running' as const,
      ownerId: WorkflowOwnerId('expired-owner'),
      leaseId: WorkflowLeaseId('expired-lease'),
      generation: settled.generation + 1,
      acquiredAt: 0,
      expiresAt: 1,
      heartbeatAt: 0,
      result: null,
    }
    await registry.open(settled.id).save(expired, settled)

    const repeated = await execute(ctx, { script: SCRIPT, meta: META }, {
      agent: parent,
      callId: 'expired-call',
    })
    expect(repeated.isError).toBe(true)
    expect((repeated.content[0] as { text: string }).text).toContain('cold recovery provider')
    expect((await registry.list())[0]?.state).toBe('interrupted')
    expect(engine.requests).toHaveLength(1)
  })

  it('registers under a configured toolName and unregisters on fiber dispose (HMR safety)', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(StubEngine)
    const fiber = await ctx.plugin(toolWorkflow, { toolName: 'orchestrate' })
    expect(ctx.tools.get('orchestrate')).toBeDefined()
    expect(ctx.tools.get('workflow')).toBeUndefined()
    // The usage-policy prompt section rides the same registration: present
    // under the CONFIGURED name (its guidance names the tool it describes)…
    const sections = (await ctx.systemPrompt.assemble()).sections
    const section = sections.find(s => s.name === 'tool:orchestrate')
    expect(section?.text).toContain('orchestrate')
    expect(sections.some(s => s.name === 'tool:workflow')).toBe(false)
    await fiber.dispose()
    expect(ctx.tools.get('orchestrate')).toBeUndefined()
    // …and gone with the fiber — a reload must not leak a stale section.
    expect((await ctx.systemPrompt.assemble()).sections.some(s => s.name === 'tool:orchestrate')).toBe(false)
  })

  it('presents a generic pending card titled by the meta name, with the script as rawInput', async () => {
    const { ctx } = await setup()
    const tool = ctx.tools.get('workflow')!
    const view = tool.presentCall!({ script: SCRIPT, meta: META })
    expect(view).toMatchObject({ card: 'generic', title: 'workflow: audit', rawInput: SCRIPT })
  })

  it('presentResult keeps the generic card; presentation is pure and replay-safe on malformed args', async () => {
    const { ctx } = await setup()
    const tool = ctx.tools.get('workflow')!
    expect(tool.presentResult!({ script: SCRIPT, meta: META }, { content: [], isError: false })).toEqual({ card: 'generic' })
    // defineTool soft-validates presentation args: a malformed logged shape
    // (wrong fields entirely, or a call missing its meta) falls back to
    // undefined instead of throwing mid-replay.
    expect(tool.presentCall!({ not: 'the schema' })).toBeUndefined()
    expect(tool.presentCall!({ script: SCRIPT })).toBeUndefined()
  })

  it('has the namespace-plugin export shape (no stray default)', () => {
    expect('default' in toolWorkflow).toBe(false)
    expect(toolWorkflow.name).toBe('tool-workflow')
    expect(toolWorkflow.inject).toEqual(['tools', 'workflowEngine', 'systemPrompt'])
    const loader = Object.create(Loader.prototype) as Loader
    const unwrapped = loader.unwrapExports(toolWorkflow) as Record<string, unknown>
    expect(unwrapped).toBe(toolWorkflow)
    expect(typeof unwrapped.apply).toBe('function')
  })

  describe('composition with the REAL worker-thread engine (the mock above must stay honest)', () => {
    it('an abort releases the tool even when the script parks on a promise no hook owns', async () => {
      // The tool and loop await run.result before cleanup, so cancellation must settle a script
      // parked on an unowned promise. Exercise that guarantee through the real registry and worker.
      const ctx = new Context()
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      await ctx.plugin(SubagentRuntime)
      ctx.subagents.registerProvider({
        name: 'spawn',
        capabilities: { outputSchema: true, depthLimit: true, toolFilter: true, persona: true },
        inheritsParentContext: false,
        start: () => Promise.reject(new Error('the parked-script fixture must not start a child')),
      })
      await ctx.plugin(WorkerThreadWorkflowEngine, { disposeGraceMs: 30 })
      await ctx.plugin(toolWorkflow, {})
      const session = Session.create(SessionId('caller'))
      const parent = { id: session.id, options: {}, session } as unknown as Agent
      const controller = new AbortController()
      const pending = execute(ctx, {
        script: 'await new Promise(() => {})\nreturn 1',
        meta: { name: 'stuck', description: 'parks forever' },
      }, { agent: parent, signal: controller.signal })
      // Give the run a beat to start (past its synchronous slice), then abort.
      await new Promise(resolve => setTimeout(resolve, 20))
      controller.abort('user abort')
      const result = await pending
      expect(result.isError).toBe(true)
      expect((result.content[0] as { text: string }).text).toContain('cancelled')
    })
  })
})
