import { mkdtemp, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { inspectLinuxExtensionIsolationCapabilities } from '../src/process/extension-isolation.ts'
import type { ExtensionSecurityManifest } from '../src/process/extension-manifest.ts'
import { AGENT_A, setup } from './helpers.ts'

const fixture = fileURLToPath(new URL('./process/extension-child-fixture.mjs', import.meta.url))
const fixtureRoot = dirname(fixture)
const runtimeRoot = dirname(process.execPath)
const capabilities = inspectLinuxExtensionIsolationCapabilities({ timeoutMs: 5_000 })

const manifest = {
  schema: 1,
  integrity: { algorithm: 'sha256', scope: 'package-tree' },
  trust: 'untrusted',
  isolation: 'process',
  capabilities: ['tool'],
  permissions: ['fs.read'],
  conflicts: [],
} as const satisfies ExtensionSecurityManifest

describe.skipIf(process.platform !== 'linux' || !capabilities.bwrap)('assembled hostile extension path', () => {
  it('connects admission, bwrap policy, JSONL IPC, result delivery, and cleanup', async () => {
    const { runner } = await setup()
    const root = await mkdtemp(join(tmpdir(), 'dsh-assembled-extension-'))
    try {
      const result = await runner.executeUntrustedExtension({
        manifest,
        executable: process.execPath,
        args: [fixture, 'echo'],
        cwd: root,
        readOnlyRoots: [runtimeRoot, '/usr', '/lib', '/lib64', fixtureRoot, root],
        writableRoots: [],
        env: { EXTENSION_FIXTURE_PUBLIC: 'assembled-value' },
        maxFrameBytes: 16 * 1024,
        maxMessageBytes: 8 * 1024,
        maxPendingRequests: 2,
        timeoutMs: 2_000,
        graceMs: 100,
        maxDiagnosticBytes: 512,
      }, {
        id: 'assembled-echo-1',
        method: 'echo',
        payload: { source: 'assembled-host-runner', agent: AGENT_A.id },
      })

      expect(result.result).toEqual({ source: 'assembled-host-runner', agent: AGENT_A.id })
      expect(result.isolation).toMatchObject({
        accepted: true,
        mode: 'process',
        runner: 'bwrap',
        fallback: 'forbidden',
        capabilities: { bwrap: true, networkDenied: true, processNamespace: true },
      })
      expect(result.diagnostic.cleanupComplete).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
