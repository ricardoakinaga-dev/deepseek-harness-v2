import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildLinuxExtensionArgv,
  decideExtensionIsolation,
  ExtensionIsolationError,
  inspectLinuxExtensionIsolationCapabilities,
} from '../../src/process/extension-isolation.ts'
import type { LinuxExtensionIsolationCapabilities } from '../../src/process/extension-isolation.ts'
import {
  ExtensionManifestError,
  parseExtensionSecurityManifest,
} from '../../src/process/extension-manifest.ts'
import { createUntrustedExtensionProcess } from '../../src/process/extension-runner.ts'
import {
  ProcessAbortedError,
  ProcessCrashError,
  ProcessRequestCancelledError,
  ProcessTimeoutError,
} from '../../src/process/errors.ts'
import type { ProcessSupervisorOptions } from '../../src/process/supervisor.ts'
import type { ExtensionSecurityManifest } from '../../src/process/extension-manifest.ts'
import type { UntrustedExtensionProcess, UntrustedExtensionProcessOptions } from '../../src/process/extension-runner.ts'

const fixture = fileURLToPath(new URL('./extension-child-fixture.mjs', import.meta.url))
const fixtureRoot = dirname(fixture)
const runtimeRoot = dirname(process.execPath)
const bwrapCapabilities = inspectLinuxExtensionIsolationCapabilities({ timeoutMs: 5_000 })
const realLinuxIsolation = process.platform === 'linux' && bwrapCapabilities.bwrap
const activeProcesses: UntrustedExtensionProcess[] = []
const temporaryRoots: string[] = []

const manifest = {
  schema: 1,
  integrity: { algorithm: 'sha256', scope: 'package-tree' },
  trust: 'untrusted',
  isolation: 'process',
  capabilities: ['tool'],
  permissions: ['fs.read', 'fs.write'],
  conflicts: [],
} as const satisfies ExtensionSecurityManifest

const supervisorDefaults = {
  maxFrameBytes: 16 * 1024,
  maxMessageBytes: 8 * 1024,
  maxPendingRequests: 4,
  timeoutMs: 2_000,
  graceMs: 100,
  maxDiagnosticBytes: 512,
} satisfies Omit<ProcessSupervisorOptions, 'argv' | 'cwd' | 'env' | 'signal'>

async function makeRoot(prefix = 'dsh-extension-runner-'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  temporaryRoots.push(root)
  return root
}

function readOnlyRoots(): string[] {
  return [runtimeRoot, '/usr', '/lib', '/lib64', fixtureRoot]
}

async function start(
  mode: string,
  args: readonly string[] = [],
  overrides: Partial<Omit<UntrustedExtensionProcessOptions, 'manifest' | 'executable' | 'args' | 'cwd' | 'readOnlyRoots' | 'writableRoots'>> = {},
): Promise<{ process: UntrustedExtensionProcess; root: string }> {
  const root = await makeRoot()
  const extension = createUntrustedExtensionProcess({
    ...supervisorDefaults,
    manifest,
    executable: process.execPath,
    args: [fixture, mode, ...args],
    cwd: root,
    readOnlyRoots: readOnlyRoots(),
    writableRoots: [root],
    env: { EXTENSION_FIXTURE_PUBLIC: 'explicit-value' },
    ...overrides,
  })
  activeProcesses.push(extension)
  return { process: extension, root }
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
  throw new Error('extension fixture did not publish its marker within the test bound')
}

afterEach(async () => {
  const processes = activeProcesses.splice(0)
  await Promise.all(processes.map(async (extension) => {
    try {
      await extension.close('test cleanup')
    } catch {
      // The focused test may already have observed a terminal failure; cleanup remains best effort.
    }
  }))
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('untrusted extension manifest and isolation decision', () => {
  it('strictly validates the existing security envelope and rejects in-process execution', () => {
    const parsed = parseExtensionSecurityManifest(manifest, 'package-tree')
    expect(parsed).toEqual(manifest)
    expect(Object.isFrozen(parsed)).toBe(true)
    expect(() => parseExtensionSecurityManifest({ ...manifest, unknown: true })).toThrow(ExtensionManifestError)
    expect(() => parseExtensionSecurityManifest({ ...manifest, isolation: 'in-process' })).toThrow(/require process or data-only/)
    expect(() => parseExtensionSecurityManifest({ ...manifest, permissions: ['fs.read', 'fs.read'] })).toThrow(/duplicates/)
  })

  it('reports absent CPU and memory enforcement and refuses requests that require either', () => {
    const capabilities: LinuxExtensionIsolationCapabilities = {
      bwrap: true,
      filesystemRoots: true,
      networkDenied: true,
      processNamespace: true,
      processTreeCleanup: true,
      jsonlIpc: true,
      cpuLimit: false,
      memoryLimit: false,
    }
    const decision = decideExtensionIsolation(parseExtensionSecurityManifest(manifest), {
      capabilities,
      readOnlyRoots: ['/work'],
      writableRoots: ['/work'],
      resourceLimits: { memoryBytes: 1024 },
    })
    expect(decision.accepted).toBe(false)
    expect(decision.capabilities.cpuLimit).toBe(false)
    expect(decision.capabilities.memoryLimit).toBe(false)
    expect(decision.missingCapabilities).toContain('memory-limit')
    expect(decision.fallback).toBe('forbidden')

    const withoutPidNamespace = decideExtensionIsolation(parseExtensionSecurityManifest(manifest), {
      capabilities: { ...capabilities, processNamespace: false },
      readOnlyRoots: ['/work'],
      writableRoots: ['/work'],
    })
    expect(withoutPidNamespace.accepted).toBe(false)
    expect(withoutPidNamespace.missingCapabilities).toContain('process-namespace')

    const sessionWrite = decideExtensionIsolation(parseExtensionSecurityManifest({
      ...manifest,
      permissions: ['session.write'],
    }), {
      capabilities,
      readOnlyRoots: ['/work'],
      writableRoots: ['/work'],
    })
    expect(sessionWrite.accepted).toBe(false)
    expect(sessionWrite.unsupportedPermissions).toContain('session.write')
  })

  it('builds only explicit roots with network and PID namespaces', async () => {
    if (process.platform !== 'linux') return
    const root = await makeRoot('dsh-extension-argv-')
    const argv = buildLinuxExtensionArgv([process.execPath, fixture], {
      cwd: root,
      readOnlyRoots: readOnlyRoots(),
      writableRoots: [root],
    })
    expect(argv[0]).toBe('bwrap')
    expect(argv).toContain('--unshare-net')
    expect(argv).toContain('--unshare-pid')
    expect(argv).toContain('--ro-bind')
    expect(argv).toContain('--bind')
    expect(argv).toContain('--')
    expect(argv).not.toContain('node:vm')
    expect(argv).not.toContain('worker_threads')
    expect(() => buildLinuxExtensionArgv([process.execPath], {
      cwd: root,
      readOnlyRoots: ['/'],
      writableRoots: [],
    })).toThrow(ExtensionIsolationError)
    expect(() => buildLinuxExtensionArgv([process.execPath], {
      cwd: root,
      readOnlyRoots: ['/proc'],
      writableRoots: [],
    })).toThrow(ExtensionIsolationError)
  })
})

describe.skipIf(!realLinuxIsolation)('real untrusted extension process', () => {
  it('runs a real extension child through the existing JSONL supervisor', async () => {
    const { process: extension } = await start('echo')
    await expect(extension.ready).resolves.toBeUndefined()
    await expect(extension.request({ id: 'echo-1', method: 'echo', payload: { value: 'real-process' } }))
      .resolves.toEqual({ value: 'real-process' })
    expect(extension.manifest.trust).toBe('untrusted')
    expect(extension.isolation.runner).toBe('bwrap')
    await expect(extension.close()).resolves.toMatchObject({ kind: 'closed', diagnostic: { cleanupComplete: true } })
  })

  it('denies access to a file outside the explicit extension roots', async () => {
    const { process: extension } = await start('read-file')
    const outside = await makeRoot('dsh-extension-outside-')
    const secret = join(outside, 'not-visible.txt')
    await writeFile(secret, 'outside-secret')
    await extension.ready
    try {
      await extension.request({
        id: 'fs-1',
        method: 'read-file',
        payload: { path: secret },
      })
      throw new Error('the extension unexpectedly read a file outside its explicit roots')
    } catch (error) {
      expect(error).toMatchObject({ name: 'ProcessRemoteError' })
      const remoteCode = (error as { remoteCode?: unknown }).remoteCode
      expect(remoteCode).toMatch(/ENOENT|EACCES|EPERM/)
    }
    await expect(extension.close()).resolves.toMatchObject({ kind: 'closed' })
  })

  it('denies a connection to a host-local listener in the private network namespace', async () => {
    let connections = 0
    const server = createServer(() => { connections++ })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    try {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('test listener did not receive a TCP port')
      const { process: extension } = await start('network-probe')
      await extension.ready
      const result = await extension.request<{ connected: boolean; code: string }>({
        id: 'network-1',
        method: 'network-probe',
        payload: { port: address.port },
      })
      expect(result.connected).toBe(false)
      expect(connections).toBe(0)
      await expect(extension.close()).resolves.toMatchObject({ kind: 'closed' })
    } finally {
      await new Promise<void>(resolve => server.close(() => { resolve() }))
    }
  })

  it('scrubs sensitive ambient variables while retaining explicit safe variables', async () => {
    const ambientToken = process.env.EXTENSION_FIXTURE_SECRET_TOKEN
    const ambientHarness = process.env.DSH_EXTENSION_FIXTURE_LEAK
    const ambientExtension = process.env.EXTENSION_FIXTURE_AMBIENT
    process.env.EXTENSION_FIXTURE_SECRET_TOKEN = 'synthetic-secret-value'
    process.env.DSH_EXTENSION_FIXTURE_LEAK = 'synthetic-harness-value'
    process.env.EXTENSION_FIXTURE_AMBIENT = 'synthetic-ambient-value'
    try {
      const { process: extension } = await start('env')
      await extension.ready
      await expect(extension.request({ id: 'env-1', method: 'env', payload: null })).resolves.toEqual({
        ambientToken: null,
        harnessVariable: null,
        ambientExtensionValue: null,
        explicitValue: 'explicit-value',
      })
      await expect(extension.close()).resolves.toMatchObject({ kind: 'closed' })
    } finally {
      if (ambientToken === undefined) delete process.env.EXTENSION_FIXTURE_SECRET_TOKEN
      else process.env.EXTENSION_FIXTURE_SECRET_TOKEN = ambientToken
      if (ambientHarness === undefined) delete process.env.DSH_EXTENSION_FIXTURE_LEAK
      else process.env.DSH_EXTENSION_FIXTURE_LEAK = ambientHarness
      if (ambientExtension === undefined) delete process.env.EXTENSION_FIXTURE_AMBIENT
      else process.env.EXTENSION_FIXTURE_AMBIENT = ambientExtension
    }
  })

  it('cleans a real descendant together with the extension process tree', async () => {
    const { process: extension, root } = await start('descendant')
    const marker = join(root, 'heartbeat')
    await extension.ready
    const result = await extension.request<{ pid: number }>({
      id: 'descendant-1',
      method: 'descendant',
      payload: { marker },
    })
    expect(Number.isSafeInteger(result.pid)).toBe(true)
    await waitForFile(marker)
    const outcome = await extension.close()
    expect(outcome).toMatchObject({ kind: 'closed', diagnostic: { cleanupComplete: true } })
    const afterClose = await readFile(marker, 'utf8')
    await new Promise(resolve => setTimeout(resolve, 100))
    await expect(readFile(marker, 'utf8')).resolves.toBe(afterClose)
  })

  it('propagates request cancellation without confusing it with process abort', async () => {
    const { process: extension } = await start('hang')
    await extension.ready
    const request = extension.request({ id: 'cancel-1', method: 'hang', payload: null })
    extension.cancel('cancel-1', 'test cancellation')
    await expect(request).rejects.toBeInstanceOf(ProcessRequestCancelledError)
    await expect(extension.close()).resolves.toMatchObject({ kind: 'closed' })
  })

  it('terminates a hanging extension at the wall-clock deadline', async () => {
    const { process: extension } = await start('hang', [], { timeoutMs: 250, graceMs: 50 })
    await extension.ready
    const request = extension.request({ id: 'timeout-1', method: 'hang', payload: null })
    await expect(request).rejects.toBeInstanceOf(ProcessTimeoutError)
    await expect(extension.done).resolves.toMatchObject({ kind: 'timed-out', diagnostic: { cleanupComplete: true } })
  })

  it('propagates caller abort and cleans the process tree', async () => {
    const controller = new AbortController()
    const { process: extension } = await start('hang', [], { signal: controller.signal })
    await extension.ready
    const request = extension.request({ id: 'abort-1', method: 'hang', payload: null })
    controller.abort()
    await expect(request).rejects.toBeInstanceOf(ProcessAbortedError)
    await expect(extension.done).resolves.toMatchObject({ kind: 'aborted', diagnostic: { cleanupComplete: true } })
  })

  it('turns an invalid child frame into a terminal protocol diagnostic', async () => {
    const { process: extension } = await start('invalid-frame')
    await expect(extension.ready).rejects.toMatchObject({
      name: 'ProcessProtocolError',
      code: 'malformed-frame',
    })
    await expect(extension.done).resolves.toMatchObject({ kind: 'protocol-error' })
  })

  it('reports a crash with redacted stderr from the real child', async () => {
    const { process: extension } = await start('crash')
    await extension.ready
    const outcome = await extension.done
    expect(outcome.kind).toBe('crashed')
    if (outcome.kind !== 'crashed') throw new Error('expected a crashed extension process')
    expect(outcome.error).toBeInstanceOf(ProcessCrashError)
    expect(outcome.diagnostic.stderr).toContain('[REDACTED]')
    expect(outcome.diagnostic.stderr).not.toContain('fixture-secret-value')
  })
})
