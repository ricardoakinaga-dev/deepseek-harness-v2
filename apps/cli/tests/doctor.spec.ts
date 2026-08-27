import { describe, expect, it } from 'vitest'
import { collectDoctorReport, renderDoctorReport } from '../src/doctor.ts'

describe('collectDoctorReport', () => {
  it('reports deterministic launcher checks without probing the host', () => {
    const report = collectDoctorReport(undefined, '/tmp/missing-dsh-home', {
      nodeVersion: '22.19.0',
      pnpmVersion: '11.7.0',
      launcherArtifactPresent: true,
    })

    expect(report).toEqual({
      schemaVersion: 1,
      home: '$DSH_HOME',
      ok: true,
      checks: [
        { id: 'runtime.node', status: 'pass', message: 'Node.js 22.19.0 satisfies the supported runtime range.' },
        { id: 'runtime.pnpm', status: 'pass', message: 'pnpm 11.7.0 is available on PATH.' },
        {
          id: 'home.directory',
          status: 'warn',
          message: 'Harness home $DSH_HOME does not exist yet.',
          remediation: 'Run a profile once to initialize its user-data directory.',
        },
        { id: 'artifact.launcher', status: 'pass', message: 'The built launcher artifact is present.' },
      ],
    })
  })

  it('fails unsupported runtimes and profile composition errors without throwing', () => {
    const report = collectDoctorReport('missing', '/tmp/missing-dsh-home', {
      nodeVersion: '23.0.0',
      pnpmVersion: undefined,
      launcherArtifactPresent: false,
    })

    expect(report.ok).toBe(false)
    expect(report.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'runtime.node', status: 'fail' }),
      expect.objectContaining({ id: 'runtime.pnpm', status: 'warn' }),
      expect.objectContaining({ id: 'artifact.launcher', status: 'warn' }),
      expect.objectContaining({ id: 'profile.composition', status: 'fail' }),
    ]))
  })
})

describe('renderDoctorReport', () => {
  it('renders stable human and JSON forms', () => {
    const report = collectDoctorReport(undefined, '/tmp/missing-dsh-home', {
      nodeVersion: '24.0.0',
      pnpmVersion: '11.7.0',
      launcherArtifactPresent: false,
    })
    const human = renderDoctorReport(report)
    expect(human).toContain('Doctor: PASS\n')
    expect(human).toContain('[WARN] home.directory:')
    expect(JSON.parse(renderDoctorReport(report, 'json'))).toEqual(report)
  })
})
