import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  runPluginInspect,
  runPluginList,
  runPluginUnsupported,
  runPluginValidate,
} from '../src/plugin-operations.ts'
import { CLI_EXIT_CODES } from '../src/exit-codes.ts'

const originalHome = process.env.DSH_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  vi.restoreAllMocks()
})

function home(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-plugin-operations-'))
  process.env.DSH_HOME = value
  return value
}

function capture(): { output: string[]; errors: string[] } {
  const output: string[] = []
  const errors: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    output.push(String(chunk))
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    errors.push(String(chunk))
    return true
  })
  return { output, errors }
}

function profile(homeDir: string, manifest: unknown): string {
  const directory = join(homeDir, 'profiles', 'review')
  mkdirSync(join(directory, 'node_modules'), { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest))
  return directory
}

function packageInProfile(profileDir: string, name: string, manifest: unknown): void {
  const packageDir = name.startsWith('@')
    ? join(profileDir, 'node_modules', ...name.split('/'))
    : join(profileDir, 'node_modules', name)
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify(manifest))
}

describe('plugin operational commands', () => {
  it('lists declared layers and dependencies without initializing the profile', () => {
    const homeDir = home()
    const profileDir = profile(homeDir, {
      name: 'review-profile',
      version: '1.0.0',
      dsh: { profile: { bundles: ['bundle-local'] } },
      dependencies: { 'bundle-local': '1.0.0', plain: '1.0.0', missing: '1.0.0' },
    })
    packageInProfile(profileDir, 'bundle-local', {
      name: 'bundle-local', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    writeFileSync(join(profileDir, 'node_modules', 'bundle-local', 'cordis.patch.yml'), '[]\n')
    packageInProfile(profileDir, 'plain', { name: 'plain', version: '1.0.0', description: 'plain dependency' })
    const { output } = capture()

    expect(runPluginList({ mode: 'plugin-list', profile: 'review', json: true })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({
      schemaVersion: 1,
      operation: 'list',
      profile: 'review',
      layers: ['bundle-local'],
      plugins: [
        { name: 'bundle-local', declaredLayer: true, installed: true, status: 'ready' },
        { name: 'missing', declaredLayer: false, installed: false, status: 'missing' },
        { name: 'plain', declaredLayer: false, installed: true, status: 'plain' },
      ],
    })
    expect(existsSync(join(profileDir, 'cordis.yml'))).toBe(false)
  })

  it('inspects and validates patch declarations without importing plugin code', () => {
    const homeDir = home()
    const profileDir = profile(homeDir, {
      name: 'review-profile',
      dsh: { profile: { bundles: ['broken-bundle'] } },
      dependencies: { 'broken-bundle': '1.0.0' },
    })
    packageInProfile(profileDir, 'broken-bundle', {
      name: 'broken-bundle', version: '1.0.0', dsh: { bundle: { patch: '../outside.yml' } },
    })
    const { output } = capture()

    expect(runPluginInspect({ mode: 'plugin-inspect', profile: 'review', plugin: 'broken-bundle', json: true }))
      .toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'inspect', plugin: { name: 'broken-bundle', status: 'invalid', bundle: { valid: false } },
    })
    output.length = 0
    expect(runPluginValidate({ mode: 'plugin-validate', profile: 'review', json: true })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'validate', valid: false, validation: 'manifest-and-bundle-patches' })
  })

  it('returns not-found and security codes instead of mutating or claiming success', () => {
    home()
    const { output, errors } = capture()
    expect(runPluginInspect({ mode: 'plugin-inspect', profile: 'missing', plugin: 'missing', json: true }))
      .toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toMatchObject({ valid: false, error: { category: 'notFound', code: CLI_EXIT_CODES.notFound } })
    output.length = 0
    expect(runPluginUnsupported({ mode: 'plugin-unsupported', profile: 'missing', action: 'install', args: ['remote-package'], json: true }))
      .toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'install', supported: false, args: ['remote-package'] })
    expect(errors).toEqual([])
  })

  it('keeps a malformed profile as a structured configuration failure', () => {
    const homeDir = home()
    const profileDir = join(homeDir, 'profiles', 'review')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(profileDir, 'package.json'), '{')
    const { output } = capture()
    expect(runPluginList({ mode: 'plugin-list', profile: 'review', json: true })).toBe(CLI_EXIT_CODES.configuration)
    expect(JSON.parse(output.join(''))).toMatchObject({ valid: false, error: { category: 'configuration', code: CLI_EXIT_CODES.configuration } })
  })
})
