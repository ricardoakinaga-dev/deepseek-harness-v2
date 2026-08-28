import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectDoctorReport, runStatus } from '../src/doctor.ts'
import { CLI_EXIT_CODES } from '../src/exit-codes.ts'

const originalHome = process.env.DSH_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  vi.restoreAllMocks()
})

describe('collectDoctorReport', () => {
  it('reports an absent home without creating it or reading provider credentials', () => {
    const home = join(mkdtempSync(join(tmpdir(), 'dsh-doctor-')), 'missing')
    process.env.DSH_HOME = home
    const report = collectDoctorReport()
    expect(report.home).toBe('$DSH_HOME')
    expect(report.checks.find(check => check.id === 'home.directory')).toMatchObject({ severity: 'warn' })
    expect(report.checks.find(check => check.id === 'provider.live')).toMatchObject({ severity: 'warn' })
  })

  it('validates an existing profile without initializing or healing it', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-doctor-'))
    const profile = join(home, 'profiles', 'custom')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['example'] } } }))
    process.env.DSH_HOME = home
    const report = collectDoctorReport('custom')
    expect(report.profile).toEqual({ name: 'custom', path: profile, exists: true })
    expect(report.checks.find(check => check.id === 'profile.manifest')).toMatchObject({ severity: 'ok' })
    expect(report.checks.find(check => check.id === 'profile.cordis.patch.yml')).toMatchObject({ severity: 'warn' })
    expect(report.checks.find(check => check.id === 'profile.pnpm-workspace.yaml')).toMatchObject({ severity: 'warn' })
  })

  it('rejects malformed profile names and manifests', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-doctor-'))
    const profile = join(home, 'profiles', 'broken')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'package.json'), '{')
    process.env.DSH_HOME = home
    expect(collectDoctorReport('../escape').summary.error).toBeGreaterThan(0)
    expect(collectDoctorReport('broken').checks.find(check => check.id === 'profile.manifest'))
      .toMatchObject({ severity: 'error' })
  })
})

describe('status and health commands', () => {
  it('reuse the boot-free doctor report and expose the operation in JSON', () => {
    const home = join(mkdtempSync(join(tmpdir(), 'dsh-status-')), 'missing')
    process.env.DSH_HOME = home
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runStatus({ mode: 'status', operation: 'health', json: true, strict: false })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'health', schemaVersion: 1, home: '$DSH_HOME' })
  })

  it('lets strict status turn the deliberate provider-probe warning into failure', () => {
    process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-status-'))
    expect(runStatus({ mode: 'status', operation: 'status', json: true, strict: true })).toBe(CLI_EXIT_CODES.validation)
  })
})
