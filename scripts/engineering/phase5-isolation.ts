/** Execute keyless hostile-extension evidence through the assembled host service. */

import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import Timer from '@deepseek-ai/cordis-plugin-timer'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry from '@deepseek-ai/dsh-tools'
import DynamicCordisRunnerService from '../../packages/extensions/cordis-host-runner/src/index.ts'
import {
  inspectLinuxExtensionIsolationCapabilities,
  ProcessRemoteError,
  ProcessTimeoutError,
} from '../../packages/extensions/cordis-host-runner/src/process/index.ts'
import type { JsonObject } from '../../packages/extensions/cordis-host-runner/src/process/index.ts'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from './state-of-the-art-check.ts'
import { parseArgs } from 'node:util'

/** Machine-readable P5.1 evidence schema. */
export const PHASE5_ISOLATION_SCHEMA_VERSION = 1 as const

/** Machine-readable P5.1 evidence identifier. */
export const PHASE5_ISOLATION_PROGRAM = 'phase5-linux-extension-isolation' as const

/** Default P5.1 evidence path. */
export const DEFAULT_PHASE5_ISOLATION_OUTPUT = 'artifacts/engineering/phase5/isolation.json' as const

type CaseStatus = 'PROVEN' | 'FAILED' | 'UNAVAILABLE'

interface IsolationCase {
  readonly id: string
  readonly status: CaseStatus
  readonly detail: string
}

/** Complete P5.1 evidence record. */
export interface Phase5IsolationReport {
  readonly schemaVersion: typeof PHASE5_ISOLATION_SCHEMA_VERSION
  readonly program: typeof PHASE5_ISOLATION_PROGRAM
  readonly status: 'PROVEN' | 'PARTIAL' | 'FAILED' | 'UNAVAILABLE'
  readonly capturedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly assembledPathHostileFixtures: boolean
  readonly capabilities: ReturnType<typeof inspectLinuxExtensionIsolationCapabilities>
  readonly cases: readonly IsolationCase[]
  readonly limitations: readonly string[]
  readonly failures: readonly string[]
}

const fixture = fileURLToPath(new URL('../../packages/extensions/cordis-host-runner/tests/process/extension-child-fixture.mjs', import.meta.url))
const fixtureRoot = dirname(fixture)
const manifest = {
  schema: 1,
  integrity: { algorithm: 'sha256', scope: 'package-tree' },
  trust: 'untrusted',
  isolation: 'process',
  capabilities: ['tool'],
  permissions: ['fs.read'],
  conflicts: [],
} as const

/** Run the assembled host service's hostile fixture matrix. */
export async function runPhase5Isolation(repoRoot = process.cwd()): Promise<Phase5IsolationReport> {
  const capabilities = inspectLinuxExtensionIsolationCapabilities({ timeoutMs: 5_000 })
  const identity = currentWorktreeIdentity(repoRoot)
  const cases: IsolationCase[] = []
  const failures: string[] = []
  let assembledPathHostileFixtures = false
  if (process.platform !== 'linux' || !capabilities.bwrap) {
    cases.push({ id: 'linux-bwrap-capability', status: 'UNAVAILABLE', detail: 'Linux bwrap capability is unavailable; no unconfined fallback was attempted.' })
  } else {
    const ctx = new Context()
    await ctx.plugin(Timer)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRegistry)
    await ctx.plugin(DynamicCordisRunnerService, { allowUnapprovedHostRuns: true })
    const runner = ctx.dynamicCordisRunner
    const root = await mkdtemp(join(tmpdir(), 'dsh-phase5-isolation-'))
    try {
      const run = async (
        id: string,
        mode: string,
        payload: JsonObject,
        writable = false,
        env: Record<string, string> = {},
      ): Promise<unknown> => {
        const response = await runner.executeUntrustedExtension({
          manifest: writable ? { ...manifest, permissions: ['fs.read', 'fs.write'] } : manifest,
          executable: process.execPath,
          args: [fixture, mode],
          cwd: root,
          readOnlyRoots: [dirname(process.execPath), '/usr', '/lib', '/lib64', fixtureRoot, ...(writable ? [] : [root])],
          writableRoots: writable ? [root] : [],
          env,
          maxFrameBytes: 16 * 1024,
          maxMessageBytes: 8 * 1024,
          maxPendingRequests: 4,
          timeoutMs: 2_000,
          graceMs: 100,
          maxDiagnosticBytes: 512,
        }, { id, method: mode, payload })
        return response.result
      }

      const readCases = await Promise.all(['/etc/passwd', '/root/.ssh/id_rsa'].map(async (path, index) => {
        try {
          await run(`isolation-read-${String(index)}`, 'read-file', { path })
          return { id: `filesystem-deny-${String(index)}`, status: 'FAILED' as const, detail: `${path} was readable inside the extension namespace.` }
        } catch (error: unknown) {
          return error instanceof ProcessRemoteError
            ? { id: `filesystem-deny-${String(index)}`, status: 'PROVEN' as const, detail: `${path} was unavailable to the extension.` }
            : { id: `filesystem-deny-${String(index)}`, status: 'FAILED' as const, detail: `${path} refusal had an unexpected error.` }
        }
      }))
      cases.push(...readCases)

      const previous = {
        token: process.env.EXTENSION_FIXTURE_SECRET_TOKEN,
        harness: process.env.DSH_EXTENSION_FIXTURE_LEAK,
        ambient: process.env.EXTENSION_FIXTURE_AMBIENT,
      }
      process.env.EXTENSION_FIXTURE_SECRET_TOKEN = 'phase5-secret-fixture'
      process.env.DSH_EXTENSION_FIXTURE_LEAK = 'phase5-harness-fixture'
      process.env.EXTENSION_FIXTURE_AMBIENT = 'phase5-ambient-fixture'
      try {
        const value = await run('isolation-env', 'env', {}, false, { EXTENSION_FIXTURE_PUBLIC: 'phase5-public' }) as {
          readonly ambientToken?: unknown
          readonly harnessVariable?: unknown
          readonly ambientExtensionValue?: unknown
          readonly explicitValue?: unknown
        }
        const scrubbed = value.ambientToken === null && value.harnessVariable === null && value.ambientExtensionValue === null && value.explicitValue === 'phase5-public'
        cases.push({ id: 'environment-scrub', status: scrubbed ? 'PROVEN' : 'FAILED', detail: scrubbed ? 'Ambient credential-shaped, DSH, and extension variables were absent; the explicit public value remained.' : 'The isolated process exposed an unexpected environment value.' })
      } finally {
        restoreEnvironment('EXTENSION_FIXTURE_SECRET_TOKEN', previous.token)
        restoreEnvironment('DSH_EXTENSION_FIXTURE_LEAK', previous.harness)
        restoreEnvironment('EXTENSION_FIXTURE_AMBIENT', previous.ambient)
      }

      const server = createServer()
      await new Promise<void>((resolveListen, rejectListen) => {
        server.once('error', rejectListen)
        server.listen(0, '127.0.0.1', () => { resolveListen() })
      })
      try {
        const address = server.address()
        if (address === null || typeof address === 'string') throw new Error('loopback fixture did not expose a port')
        const value = await run('isolation-network', 'network-probe', { port: address.port }) as { readonly connected?: unknown }
        cases.push({ id: 'network-deny', status: value.connected === false ? 'PROVEN' : 'FAILED', detail: value.connected === false ? 'A loopback connection was denied inside the private network namespace.' : 'The extension connected to the host loopback listener.' })
      } finally {
        await new Promise<void>((resolveClose) => { server.close(() => { resolveClose() }) })
      }

      const marker = join(root, 'descendant-marker')
      const descendant = await run('isolation-descendant', 'descendant', { marker }, true) as { readonly pid?: unknown }
      const childPid = typeof descendant.pid === 'number' ? descendant.pid : -1
      await new Promise<void>((resolveWait) => { setTimeout(resolveWait, 100) })
      let descendantGone = childPid > 0
      if (descendantGone) {
        try {
          process.kill(childPid, 0)
          descendantGone = false
        } catch {
          descendantGone = true
        }
      }
      cases.push({ id: 'descendant-cleanup', status: descendantGone ? 'PROVEN' : 'FAILED', detail: descendantGone ? 'The descendant was gone after the assembled service returned.' : 'A descendant remained after terminal cleanup.' })

      try {
        await run('isolation-timeout', 'hang', {})
        cases.push({ id: 'wall-clock-timeout', status: 'FAILED', detail: 'The hanging extension returned instead of reaching the supervisor timeout.' })
      } catch (error: unknown) {
        cases.push({ id: 'wall-clock-timeout', status: error instanceof ProcessTimeoutError ? 'PROVEN' : 'FAILED', detail: error instanceof ProcessTimeoutError ? 'The assembled service timed out and cleaned up the hanging extension.' : 'The hanging extension failed for an unexpected reason.' })
      }
      assembledPathHostileFixtures = cases.every(item => item.status === 'PROVEN')
    } catch (error: unknown) {
      failures.push(error instanceof Error ? error.message : String(error))
    } finally {
      await rm(root, { recursive: true, force: true })
      await ctx.fiber.dispose()
    }
  }
  const functional = capabilities.bwrap
    && capabilities.filesystemRoots
    && capabilities.networkDenied
    && capabilities.processNamespace
    && capabilities.processTreeCleanup
    && capabilities.jsonlIpc
  const status = failures.length > 0 ? 'FAILED' : !functional ? 'UNAVAILABLE' : 'PARTIAL'
  return {
    schemaVersion: PHASE5_ISOLATION_SCHEMA_VERSION,
    program: PHASE5_ISOLATION_PROGRAM,
    status,
    capturedAt: new Date().toISOString(),
    commit: identity.commit,
    worktreeFingerprint: identity.worktreeFingerprint,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    assembledPathHostileFixtures,
    capabilities,
    cases,
    limitations: [
      'CPU and memory limits are unavailable in this consumer; requests requiring either are refused.',
      'Windows, macOS, provider credentials, signing, deployment, and profile-provider wiring are outside this Linux evidence run.',
      'The supplied Phase 5 brief is truncated immediately after "Do" in LEAK CRITERIA; no missing-tail criterion is inferred.',
    ],
    failures,
  }
}

function restoreEnvironment(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name)
  else process.env[name] = value
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const parsed = parseArgs({ args, options: { output: { type: 'string', default: DEFAULT_PHASE5_ISOLATION_OUTPUT }, json: { type: 'boolean' } }, allowPositionals: false, strict: true })
  const report = await runPhase5Isolation()
  const output = resolve(process.cwd(), parsed.values.output)
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  process.stdout.write(parsed.values.json === true ? `${JSON.stringify(report, null, 2)}\n` : `phase5 isolation: ${report.status}; cases=${String(report.cases.length)}\n`)
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
