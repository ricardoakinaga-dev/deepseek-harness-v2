import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertDigestPin,
  computeDirectoryDigest,
  formatSha256Digest,
  isAllowedByExtensionPolicy,
  isPathInside,
  packagePinKey,
  parseExtensionSecurity,
  parseExtensionSecurityPolicy,
} from '@deepseek-ai/dsh-extension-security'

const DIGEST = `sha256:${'a'.repeat(64)}`

const manifest = {
  schema: 1,
  integrity: { algorithm: 'sha256', scope: 'package-tree' },
  trust: 'user',
  isolation: 'in-process',
  capabilities: ['tool', 'web'],
  permissions: ['network.connect'],
  conflicts: ['package:other-bundle'],
} as const

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const roots: string[] = []

describe('extension security metadata', () => {
  it('parses manifests and policies with closed values', () => {
    const parsed = parseExtensionSecurity(manifest, 'package-tree')
    expect(parsed).toEqual(manifest)

    const policy = parseExtensionSecurityPolicy({
      schema: 1,
      default: 'deny',
      allow: {
        trust: ['user'],
        isolation: ['in-process'],
        capabilities: ['tool', 'web'],
        permissions: ['network.connect'],
      },
      pins: { 'pkg@1.0.0': DIGEST },
    })
    expect(policy).toEqual({
      schema: 1,
      default: 'deny',
      allow: {
        trust: ['user'],
        isolation: ['in-process'],
        capabilities: ['tool', 'web'],
        permissions: ['network.connect'],
      },
      pins: { 'pkg@1.0.0': DIGEST },
    })
    expect(isAllowedByExtensionPolicy(parsed, policy, 'user')).toBe(true)
    expect(isAllowedByExtensionPolicy(parsed, { ...policy, allow: { ...policy.allow, trust: [] } }, 'user')).toBe(false)
    expect(isAllowedByExtensionPolicy(parsed, { ...policy, allow: { ...policy.allow, isolation: [] } }, 'user')).toBe(false)
    expect(isAllowedByExtensionPolicy(parsed, { ...policy, allow: { ...policy.allow, capabilities: ['tool'] } }, 'user')).toBe(false)
    expect(isAllowedByExtensionPolicy(parsed, { ...policy, allow: { ...policy.allow, permissions: [] } }, 'user')).toBe(false)
    expect(isAllowedByExtensionPolicy({ ...parsed, trust: 'system' }, policy, 'user')).toBe(false)
    expect(isAllowedByExtensionPolicy({ ...parsed, trust: 'system' }, { ...policy, default: 'allow-system' }, 'system')).toBe(true)
    expect(packagePinKey('pkg', '1.0.0')).toBe('pkg@1.0.0')
  })

  it('defaults omitted optional policy collections and rejects unknown fields', () => {
    expect(parseExtensionSecurity({
      ...manifest,
      conflicts: undefined,
    })).toMatchObject({ conflicts: [] })
    expect(parseExtensionSecurityPolicy({ schema: 1, default: 'allow-system' })).toMatchObject({
      allow: { trust: [], isolation: [], capabilities: [], permissions: [] },
      pins: {},
    })
    expect(() => parseExtensionSecurity({ ...manifest, extra: true })).toThrow('unknown field')
    expect(() => parseExtensionSecurity({ ...manifest, integrity: { ...manifest.integrity, extra: true } })).toThrow('unknown field')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', extra: true })).toThrow('unknown field')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', allow: { extra: true } })).toThrow('unknown field')
  })

  it('rejects malformed manifests, policies, lists, scopes, and pins', () => {
    expect(() => parseExtensionSecurity(null)).toThrow('security must be an object')
    expect(() => parseExtensionSecurity({ ...manifest, schema: '1' })).toThrow('must be an integer')
    expect(() => parseExtensionSecurity({ ...manifest, schema: 2 })).toThrow('schema must be 1')
    expect(() => parseExtensionSecurity({ ...manifest, integrity: undefined })).toThrow('integrity must be an object')
    expect(() => parseExtensionSecurity({ ...manifest, integrity: { algorithm: 'sha1', scope: 'package-tree' } })).toThrow('algorithm')
    expect(() => parseExtensionSecurity({ ...manifest, integrity: { algorithm: 'sha256', scope: 'skill-directory' } }, 'package-tree')).toThrow('scope')
    expect(() => parseExtensionSecurity({ ...manifest, trust: 'other' })).toThrow('trust')
    expect(() => parseExtensionSecurity({ ...manifest, isolation: 'thread' })).toThrow('isolation')
    expect(() => parseExtensionSecurity({ ...manifest, trust: 'untrusted' })).toThrow('require process or data-only isolation')
    expect(parseExtensionSecurity({
      ...manifest,
      trust: 'untrusted',
      isolation: 'data-only',
      capabilities: ['instructions'],
      permissions: [],
    })).toMatchObject({ trust: 'untrusted', isolation: 'data-only' })
    expect(() => parseExtensionSecurity({ ...manifest, capabilities: ['tool', 'tool'] })).toThrow('duplicates')
    expect(() => parseExtensionSecurity({ ...manifest, capabilities: ['unknown'] })).toThrow('capabilities')
    expect(() => parseExtensionSecurity({ ...manifest, permissions: 'network.connect' })).toThrow('permissions')
    expect(() => parseExtensionSecurity({ ...manifest, conflicts: [''] })).toThrow('non-empty')
    expect(() => parseExtensionSecurity({ ...manifest, conflicts: ['same', 'same'] })).toThrow('duplicates')
    expect(() => parseExtensionSecurity({ ...manifest, capabilities: undefined })).toThrow('capabilities')

    expect(() => parseExtensionSecurityPolicy({ schema: 2, default: 'deny' })).toThrow('schema')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'other' })).toThrow('default')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', allow: null })).toThrow('allow')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', pins: null })).toThrow('pins')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', pins: { '': DIGEST } })).toThrow('pins')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', pins: { pkg: 42 } })).toThrow('pins')
    expect(() => parseExtensionSecurityPolicy({ schema: 1, default: 'deny', pins: { pkg: 'sha256:bad' } })).toThrow('pins')
  })
})

describe('extension integrity helpers', () => {
  it('formats and verifies digest pins', () => {
    expect(formatSha256Digest(new Uint8Array([0, 255]))).toBe('sha256:00ff')
    assertDigestPin(DIGEST, DIGEST, 'pkg@1.0.0')
    expect(() => { assertDigestPin(undefined, DIGEST, 'pkg@1.0.0') }).toThrow('missing integrity pin')
    expect(() => { assertDigestPin('sha256:bad', DIGEST, 'pkg@1.0.0') }).toThrow('mismatch')
    expect(() => { assertDigestPin(`sha256:${'b'.repeat(64)}`, DIGEST, 'pkg@1.0.0') }).toThrow('mismatch')
  })

  it('hashes regular files deterministically and rejects links', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-extension-security-'))
    roots.push(root)
    await mkdir(join(root, 'nested'))
    await mkdir(join(root, 'node_modules'))
    await writeFile(join(root, 'z.txt'), 'z')
    await writeFile(join(root, 'nested', 'a.txt'), 'a')
    await writeFile(join(root, 'node_modules', 'ignored.txt'), 'ignored')
    const digest = computeDirectoryDigest(root)
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/u)
    expect(computeDirectoryDigest(root)).toBe(digest)
    await writeFile(join(root, 'nested', 'a.txt'), 'changed')
    expect(computeDirectoryDigest(root)).not.toBe(digest)
    expect(isPathInside(root, join(root, 'nested', 'a.txt'))).toBe(true)
    expect(isPathInside(root, root)).toBe(false)
    expect(isPathInside(root, join(root, '..', 'outside'))).toBe(false)
    expect(isPathInside(root, `${root}-sibling`)).toBe(false)

    if (process.platform !== 'win32') {
      const socketPath = join(root, 'socket')
      const server = createServer()
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(socketPath, resolve)
      })
      expect(() => computeDirectoryDigest(root)).toThrow('non-regular file')
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error === undefined) resolve()
          else reject(error)
        })
      })
    }

    const linked = join(root, 'linked')
    await symlink(join(root, 'nested'), linked)
    expect(() => computeDirectoryDigest(root)).toThrow('symbolic link')
  })
})
