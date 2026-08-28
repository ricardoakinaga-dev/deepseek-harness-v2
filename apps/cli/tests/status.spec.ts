import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'
import { afterEach, describe, expect, it } from 'vitest'
import { INSTALL_ANCHOR } from '../src/profile-boot.ts'
import { readProfileStatus, renderProfileStatus } from '../src/status.ts'

const homes: string[] = []
const sourceBin = fileURLToPath(new URL('../src/bin.ts', import.meta.url))

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'dsh-status-'))
  homes.push(home)
  return home
}

describe('readProfileStatus', () => {
  it('inspects a shipped template without initializing or rewriting it', () => {
    const home = makeHome()
    const profileDirectory = join(home, 'profiles', 'web')

    const status = readProfileStatus('web', home, INSTALL_ANCHOR)

    expect(status).toMatchObject({
      schemaVersion: 1,
      profile: 'web',
      initialized: false,
      source: 'template',
      bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'],
      manifest: { path: join(profileDirectory, 'package.json'), present: false },
    })
    expect(status.entries.length).toBeGreaterThan(0)
    expect(existsSync(profileDirectory)).toBe(false)
  })

  it('projects configured and disabled entries from profile and home patches', () => {
    const home = makeHome()
    const profileDirectory = join(home, 'profiles', 'custom')
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({
      name: 'dsh-profile-custom',
      dsh: { profile: {} },
    }) + '\n')
    writeFileSync(join(profileDirectory, 'cordis.patch.yml'), [
      '- insert:',
      '    - id: enabled-entry',
      '      name: example-enabled',
      '    - id: disabled-entry',
      '      name: example-disabled',
      '      disabled: true',
      '',
    ].join('\n'))
    writeFileSync(join(home, 'cordis.patch.yml'), [
      '- insert:',
      '    - id: home-entry',
      '      name: example-home',
      '',
    ].join('\n'))

    const status = readProfileStatus('custom', home, INSTALL_ANCHOR)

    expect(status.initialized).toBe(true)
    expect(status.source).toBe('profile')
    expect(status.bundles).toEqual([])
    expect(status.entries).toEqual([
      { id: 'enabled-entry', module: 'example-enabled', enabled: true },
      { id: 'disabled-entry', module: 'example-disabled', enabled: false },
      { id: 'home-entry', module: 'example-home', enabled: true },
    ])

    const human = renderProfileStatus(status)
    expect(human).toContain('Configuration: initialized profile\n')
    expect(human).toContain(`Manifest: present (${profileDirectory}/package.json)\n`)
    expect(human).toContain(`  profile: present (${profileDirectory}/cordis.patch.yml)\n`)
    expect(human).toContain(`  home: present (${home}/cordis.patch.yml)\n`)
  })

  it('renders the same payload as JSON and stable labeled human text', () => {
    const home = makeHome()
    const status = readProfileStatus('web', home, INSTALL_ANCHOR)

    expect(JSON.parse(renderProfileStatus(status, 'json'))).toEqual(status)
    const human = renderProfileStatus(status)
    expect(human).toContain('Profile: web\n')
    expect(human).toContain('Configuration: shipped template (not initialized)\n')
    expect(human).toContain('Bundles (2):\n  - @deepseek-ai/dsh-base\n  - @deepseek-ai/dsh-web-app\n')
    expect(human).toContain('Plugin inventory (')
  })

  it('fails without creating a custom profile', () => {
    const home = makeHome()

    expect(() => readProfileStatus('missing', home, INSTALL_ANCHOR)).toThrow(
      "profile \"missing\" does not exist; create it with 'dsh plugin --profile missing add <package>'",
    )
    expect(existsSync(join(home, 'profiles'))).toBe(false)
  })

  it('fails loud when a listed bundle has no patch manifest', () => {
    const home = makeHome()
    const profileDirectory = join(home, 'profiles', 'custom')
    const bundleDirectory = join(profileDirectory, 'node_modules', 'bundle-without-patch')
    mkdirSync(bundleDirectory, { recursive: true })
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({
      name: 'dsh-profile-custom',
      dsh: { profile: { bundles: ['bundle-without-patch'] } },
    }) + '\n')
    writeFileSync(join(bundleDirectory, 'package.json'), JSON.stringify({
      name: 'bundle-without-patch',
    }) + '\n')

    expect(() => readProfileStatus('custom', home, INSTALL_ANCHOR)).toThrow(
      'profile bundle "bundle-without-patch" declares no dsh.bundle in its package.json',
    )
  })

  it('captures the keyless JSON transcript from the runnable source CLI', async () => {
    const home = makeHome()
    const profileDirectory = join(home, 'profiles', 'custom')
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'package.json'), JSON.stringify({
      name: 'dsh-profile-custom',
      dsh: { profile: { bundles: [] } },
    }) + '\n')
    writeFileSync(join(profileDirectory, 'cordis.patch.yml'), [
      '- insert:',
      '    - id: fixture-entry',
      '      name: fixture-plugin',
      '',
    ].join('\n'))

    const result = await execa(process.execPath, ['--import', 'tsx/esm', sourceBin, 'status', '--profile', 'custom', '--format', 'json'], {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)),
      env: { ...process.env, DSH_HOME: home },
      reject: false,
    })
    const status = JSON.parse(result.stdout.replaceAll(home, '{{home}}')) as unknown

    expect({ exitCode: result.exitCode, stderr: result.stderr, status }).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "status": {
          "bundles": [],
          "entries": [
            {
              "enabled": true,
              "id": "fixture-entry",
              "module": "fixture-plugin",
            },
          ],
          "initialized": true,
          "manifest": {
            "path": "{{home}}/profiles/custom/package.json",
            "present": true,
          },
          "patches": {
            "home": {
              "path": "{{home}}/cordis.patch.yml",
              "present": false,
            },
            "profile": {
              "path": "{{home}}/profiles/custom/cordis.patch.yml",
              "present": true,
            },
          },
          "profile": "custom",
          "profileDirectory": "{{home}}/profiles/custom",
          "schemaVersion": 1,
          "source": "profile",
        },
        "stderr": "",
      }
    `)
  })

  it('returns a safe machine-readable error for a missing profile', async () => {
    const home = makeHome()

    const result = await execa(process.execPath, ['--import', 'tsx/esm', sourceBin, 'status', '--profile', 'missing', '--json'], {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)),
      env: { ...process.env, DSH_HOME: home },
      reject: false,
    })

    expect({ exitCode: result.exitCode, stdout: result.stdout, stderr: JSON.parse(result.stderr) as unknown }).toMatchInlineSnapshot(`
      {
        "exitCode": 1,
        "stderr": {
          "error": {
            "code": "DSH_STATUS_FAILED",
            "message": "The requested profile could not be inspected.",
            "remediation": "Run dsh status --profile <name> --format json and verify the profile installation.",
          },
          "schemaVersion": 1,
        },
        "stdout": "",
      }
    `)
  }, 15_000)
})
