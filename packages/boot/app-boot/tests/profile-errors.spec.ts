import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const securityControl = vi.hoisted(() => ({ throwNonError: false }))

vi.mock('@deepseek-ai/dsh-extension-security', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-extension-security')>()
  return {
    ...actual,
    parseExtensionSecurityPolicy(value: unknown) {
      // Dependency failures are normalized even when a dependency throws a
      // non-Error value; this test exercises that defensive adapter path.
      if (securityControl.throwNonError) throw { reason: 'synthetic' }
      return actual.parseExtensionSecurityPolicy(value)
    },
  }
})

import { initProfile, loadProfile, resolveProfileDir, writeProfileManifest } from '../src/index.ts'

const security = {
  schema: 1,
  integrity: { algorithm: 'sha256', scope: 'package-tree' },
  trust: 'system',
  isolation: 'in-process',
  capabilities: ['tool'],
  permissions: [],
  conflicts: [],
}

describe('profile parser diagnostics', () => {
  it('normalizes a non-Error policy parser failure', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-profile-errors-'))
    const anchor = join(root, 'app', 'package.json')
    const bundle = join(root, 'app', 'node_modules', 'bundle')
    mkdirSync(bundle, { recursive: true })
    writeFileSync(join(bundle, 'cordis.patch.yml'), '[]\n')
    writeFileSync(join(bundle, 'package.json'), JSON.stringify({
      name: 'bundle',
      version: '0.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml', security } },
    }))
    mkdirSync(join(root, 'app'), { recursive: true })
    writeFileSync(anchor, JSON.stringify({ name: 'dsh-app', dependencies: { bundle: '0.0.0' } }))

    const home = join(root, 'home')
    const profile = resolveProfileDir('demo', home)
    initProfile(profile, ['bundle'])
    writeProfileManifest(profile, {
      dsh: {
        profile: {
          bundles: ['bundle'],
          security: { schema: 1, default: 'allow-system' },
        },
      },
    })
    securityControl.throwNonError = true
    try {
      expect(() => loadProfile('test', 'demo', anchor, home)).toThrow('invalid profile security policy: [object Object]')
    } finally {
      securityControl.throwNonError = false
    }
  })
})
