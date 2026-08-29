import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createProcessSupervisor, ProcessAbortedError, ProcessCrashError, ProcessProtocolError, ProcessQueueFullError,
  ProcessRequestCancelledError, ProcessSpawnError, ProcessTimeoutError, renderProcessDiagnostic,
} from '../../src/process/index.ts'
import type { JsonValue, ProcessSupervisor, ProcessSupervisorOptions } from '../../src/process/index.ts'

const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url))
const fixture = fileURLToPath(new URL('./child-fixture.ts', import.meta.url))
const tsxLoader = fileURLToPath(import.meta.resolve('tsx/esm'))
const activeSupervisors: ProcessSupervisor[] = []
const tempRoots: string[] = []

const defaultOptions = {
  cwd: repoRoot,
  maxFrameBytes: 2048,
  maxMessageBytes: 1024,
  maxPendingRequests: 4,
  timeoutMs: 3_000,
  graceMs: 100,
  maxDiagnosticBytes: 2048,
} satisfies Omit<ProcessSupervisorOptions, 'argv'>

type Overrides = Partial<Omit<ProcessSupervisorOptions, 'argv' | 'cwd'>>

function start(mode: string, args: readonly string[] = [], overrides: Overrides = {}): ProcessSupervisor {
  const supervisor = createProcessSupervisor({
    ...defaultOptions,
    argv: [process.execPath, '--import', tsxLoader, fixture, mode, ...args],
    ...overrides,
  })
  activeSupervisors.push(supervisor)
  return supervisor
}

async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cordis-process-'))
  tempRoots.push(root)
  return root
}

async function waitForFile(path: string, timeoutMs = 2_000): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      return await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('fixture did not publish its temp marker before the test bound')
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    if (process.platform === 'linux') {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
        const stateOffset = stat.lastIndexOf(')') + 2
        if (stat[stateOffset] === 'Z') return false
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      }
    }
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'EPERM'
  }
}

async function waitForGone(pid: number, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!processIsAlive(pid)) return
    await new Promise(resolve => setTimeout(resolve, 15))
  }
  throw new Error('fixture descendant remained alive after supervisor cleanup')
}

afterEach(async () => {
  const supervisors = activeSupervisors.splice(0)
  await Promise.all(supervisors.map(async (supervisor) => {
    await supervisor.close().catch(() => {})
  }))
  await Promise.all(tempRoots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('standalone OS-process supervisor', () => {
  it('handshakes before flushing queued JSON requests and settles one close outcome', async () => {
    const supervisor = start('strict-order')
    const response = supervisor.request<{ echoed: string }>({
      id: 'request-1',
      method: 'echo',
      payload: { echoed: 'hello' },
    })

    await expect(supervisor.ready).resolves.toBeUndefined()
    await expect(response).resolves.toEqual({ echoed: 'hello' })
    const first = supervisor.close('test complete')
    const second = supervisor.close('same terminal state')
    const outcome = await first
    expect(await second).toBe(outcome)
    expect(outcome.kind).toBe('closed')
    expect(outcome.diagnostic.cleanupComplete).toBe(true)
  })

  it('rejects non-JSON references and duplicate request ids without sending them', async () => {
    const supervisor = start('hang')
    const ready = supervisor.ready.catch(() => {})
    const invalidPayload = { date: new Date() } as unknown as JsonValue
    expect(() => supervisor.request({ id: 'invalid', method: 'echo', payload: invalidPayload }))
      .toThrow(ProcessProtocolError)

    const first = supervisor.request({ id: 'same-id', method: 'echo', payload: null })
    expect(() => supervisor.request({ id: 'same-id', method: 'echo', payload: null }))
      .toThrow(expect.objectContaining({ code: 'duplicate-id' }))
    supervisor.cancel('same-id')
    await expect(first).rejects.toBeInstanceOf(ProcessRequestCancelledError)
    await expect(supervisor.close()).resolves.toMatchObject({ kind: 'closed' })
    await ready
  })

  it('bounds queued and in-flight requests', async () => {
    const supervisor = start('hang', [], { maxPendingRequests: 1 })
    const ready = supervisor.ready.catch(() => {})
    const first = supervisor.request({ id: 'only-request', method: 'hang', payload: null })
    expect(() => supervisor.request({ id: 'overflow', method: 'hang', payload: null }))
      .toThrow(ProcessQueueFullError)
    supervisor.cancel('only-request')
    await expect(first).rejects.toBeInstanceOf(ProcessRequestCancelledError)
    await expect(supervisor.close()).resolves.toMatchObject({ kind: 'closed' })
    await ready
  })

  it.each([
    ['malformed', 'malformed-frame', {}],
    ['unknown-version', 'unknown-version', {}],
    ['oversized-frame', 'frame-too-large', { maxFrameBytes: 256 }],
  ] as const)('turns %s child output into a terminal protocol error', async (mode, code, overrides) => {
    const supervisor = start(mode, [], overrides)
    await expect(supervisor.ready).rejects.toMatchObject({ name: 'ProcessProtocolError', code })
    const outcome = await supervisor.done
    expect(outcome).toMatchObject({ kind: 'protocol-error', error: { code } })
  })

  it.each([
    ['unknown-id', 'unknown-id'],
    ['duplicate', 'duplicate-id'],
    ['late', 'late-frame'],
  ] as const)('rejects %s response correlation', async (mode, code) => {
    const supervisor = start(mode)
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'echo', payload: { value: 1 } })
    if (mode === 'late' || mode === 'duplicate') await expect(response).resolves.toEqual({ value: 1 })
    else await expect(response).rejects.toMatchObject({ name: 'ProcessProtocolError', code })
    await expect(supervisor.done).resolves.toMatchObject({ kind: 'protocol-error', error: { code } })
  })

  it('rejects an oversized response message even when its enclosing frame is allowed', async () => {
    const supervisor = start('oversized-message', [], { maxFrameBytes: 2048, maxMessageBytes: 64 })
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'echo', payload: null })
    await expect(response).rejects.toMatchObject({ name: 'ProcessProtocolError', code: 'message-too-large' })
    await expect(supervisor.done).resolves.toMatchObject({
      kind: 'protocol-error',
      error: { code: 'message-too-large' },
    })
  })

  it('returns child-owned failures without confusing them with a protocol failure', async () => {
    const supervisor = start('remote-error')
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'echo', payload: null })
    await expect(response).rejects.toMatchObject({ name: 'ProcessRemoteError', remoteCode: 'fixture-failure' })
    await expect(supervisor.close()).resolves.toMatchObject({ kind: 'closed' })
  })

  it('sends a request cancellation and keeps the process available for shutdown', async () => {
    const root = await makeTempRoot()
    const marker = join(root, 'cancelled')
    const supervisor = start('cancel-marker', [marker])
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'hang', payload: null })
    supervisor.cancel('request-1', 'test cancellation')
    await expect(response).rejects.toBeInstanceOf(ProcessRequestCancelledError)
    await expect(waitForFile(marker)).resolves.toBe('cancelled')
    await expect(supervisor.close()).resolves.toMatchObject({ kind: 'closed' })
  })

  it('aborts the process tree and rejects its pending request', async () => {
    const controller = new AbortController()
    const supervisor = start('hang', [], { signal: controller.signal })
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'hang', payload: null })
    controller.abort(new Error('TOKEN=caller-secret'))
    await expect(response).rejects.toBeInstanceOf(ProcessAbortedError)
    await expect(supervisor.done).resolves.toMatchObject({ kind: 'aborted' })
  })

  it('enforces a wall-clock timeout and reports a typed terminal outcome', async () => {
    const supervisor = start('hang', [], { timeoutMs: 2_000, graceMs: 50 })
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'hang', payload: null })
    await expect(response).rejects.toBeInstanceOf(ProcessTimeoutError)
    const outcome = await supervisor.done
    expect(outcome).toMatchObject({ kind: 'timed-out', error: { code: 'timeout', timeoutMs: 2_000 } })
  })

  it('renders crash diagnostics with bounded secret-safe stderr', async () => {
    const supervisor = start('crash', [], { maxDiagnosticBytes: 256 })
    await supervisor.ready
    const outcome = await supervisor.done
    expect(outcome.kind).toBe('crashed')
    if (outcome.kind !== 'crashed') throw new Error('expected crash outcome')
    expect(outcome.error).toBeInstanceOf(ProcessCrashError)
    expect(outcome.diagnostic.stderr).toContain('[REDACTED]')
    expect(outcome.diagnostic.stderr).not.toContain('fixture-secret-value')
    expect(renderProcessDiagnostic(outcome.diagnostic)).not.toContain('fixture-secret-value')
    expect(outcome.diagnostic.exitCode).toBe(23)
  })

  it('omits diagnostics rather than exposing a truncated credential suffix', async () => {
    const supervisor = start('crash', [], { maxDiagnosticBytes: 11 })
    await supervisor.ready
    const outcome = await supervisor.done
    expect(outcome.diagnostic.stderr).toBe('[REDACTED DIAGNOSTICS OMITTED]')
    expect(outcome.diagnostic.stderr).not.toContain('fixture-secret-value')
  })

  it('reports an unexpected clean child exit separately from a crash', async () => {
    const supervisor = start('exit')
    await supervisor.ready
    const outcome = await supervisor.done
    expect(outcome).toMatchObject({
      kind: 'abnormal-exit',
      error: { code: 'abnormal-exit' },
      diagnostic: { exitCode: 0, signal: null },
    })
  })

  it.skipIf(process.platform === 'win32')('kills a spawned descendant with the detached process group', async () => {
    const root = await makeTempRoot()
    const marker = join(root, 'descendant-pid')
    const supervisor = start('descendant', [marker])
    await supervisor.ready
    const response = supervisor.request({ id: 'request-1', method: 'echo', payload: null })
    await expect(response).resolves.toBeNull()
    const descendantPid = Number(await waitForFile(marker))
    expect(Number.isSafeInteger(descendantPid)).toBe(true)
    expect(processIsAlive(descendantPid)).toBe(true)
    const outcome = await supervisor.close()
    await waitForGone(descendantPid)
    expect(outcome.kind).toBe('closed')
    expect(outcome.diagnostic.cleanupComplete).toBe(true)
  })

  it('scrubs ambient credential-shaped and harness environment names while retaining explicit entries', async () => {
    const ambientToken = process.env.PROCESS_IPC_SECRET_TOKEN
    const ambientHarness = process.env.DSH_PROCESS_IPC_LEAK
    process.env.PROCESS_IPC_SECRET_TOKEN = 'ambient-secret'
    process.env.DSH_PROCESS_IPC_LEAK = 'ambient-harness-value'
    try {
      const supervisor = start('env', [], { env: { PROCESS_IPC_EXPLICIT: 'explicit-value' } })
      await supervisor.ready
      const result = await supervisor.request<{
        ambientToken: null
        harnessVariable: null
        explicitValue: string
      }>({ id: 'request-1', method: 'env', payload: null })
      expect(result).toEqual({
        ambientToken: null,
        harnessVariable: null,
        explicitValue: 'explicit-value',
      })
      await expect(supervisor.close()).resolves.toMatchObject({ kind: 'closed' })
    } finally {
      if (ambientToken === undefined) delete process.env.PROCESS_IPC_SECRET_TOKEN
      else process.env.PROCESS_IPC_SECRET_TOKEN = ambientToken
      if (ambientHarness === undefined) delete process.env.DSH_PROCESS_IPC_LEAK
      else process.env.DSH_PROCESS_IPC_LEAK = ambientHarness
    }
  })

  it('rejects sensitive explicit environment overrides', () => {
    expect(() => start('hang', [], { env: { DEEPSEEK_API_KEY: 'secret' } }))
      .toThrow(/explicit environment name/)
  })

  it('fails closed when the executable is missing', async () => {
    const supervisor = createProcessSupervisor({
      ...defaultOptions,
      argv: [join(await makeTempRoot(), 'missing-executable')],
    })
    activeSupervisors.push(supervisor)
    expect(supervisor.pid).toBe(-1)
    await expect(supervisor.ready).rejects.toBeInstanceOf(ProcessSpawnError)
    await expect(supervisor.done).resolves.toMatchObject({
      kind: 'spawn-error',
      error: { code: 'spawn-failed' },
    })
  })
})
