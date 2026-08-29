import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import {
  AGENT_BENCHMARK_CLI_LAUNCHER,
  AGENT_BENCHMARK_SCHEMA_VERSION,
  compareBenchmarkBaseline,
  compareBenchmarkReports,
  deriveBenchmarkEnvironment,
  percentile,
  summarize,
  validateAgentBenchmarkReport,
  type AgentBenchmarkReport,
} from './agent-benchmark.ts'
import {
  CONFIGURATION_FINGERPRINT_ALGORITHM,
} from '../engineering/phase4-production-candidate-check.ts'
import { FINGERPRINT_ALGORITHM } from '../engineering/state-of-the-art-check.ts'

describe('agent benchmark statistics', () => {
  it('uses nearest-rank percentiles and reports the full distribution', () => {
    expect(percentile([5, 1, 4, 2, 3], 0.5)).toBe(3)
    expect(percentile([5, 1, 4, 2, 3], 0.95)).toBe(5)
    expect(summarize([5, 1, 4, 2, 3])).toEqual({
      count: 5,
      minMs: 1,
      meanMs: 3,
      p50Ms: 3,
      p95Ms: 5,
      p99Ms: 5,
      maxMs: 5,
    })
  })

  it('rejects empty and invalid percentile inputs', () => {
    expect(() => percentile([], 0.5)).toThrow('at least one sample')
    expect(() => percentile([1], 0)).toThrow('in (0, 1]')
    expect(() => percentile([1], 1.1)).toThrow('in (0, 1]')
    expect(() => summarize([])).toThrow('at least one sample')
  })
})

describe('agent benchmark report validation', () => {
  it('rejects an empty or partial baseline file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-agent-benchmark-spec-'))
    const path = join(root, 'baseline.json')
    try {
      await writeFile(path, '')
      await expect(compareBenchmarkBaseline(reportFixture(), path, 0)).rejects.toThrow(/baseline .* is empty/)
      await writeFile(path, '{"schemaVersion":4}\n')
      await expect(compareBenchmarkBaseline(reportFixture(), path, 0)).rejects.toThrow(/benchmark baseline has invalid fields/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects an old schema and a missing or zero duration metric', () => {
    const report = reportFixture()
    expect(() => validateAgentBenchmarkReport({ ...report, schemaVersion: 3 })).toThrow(/schemaVersion must be 4/)
    const firstCase = report.cli[0]
    if (firstCase === undefined) throw new Error('fixture must contain a CLI case')
    const missingMetric = Object.fromEntries(
      Object.entries(firstCase.startup).filter(([key]) => key !== 'p95Ms'),
    )
    expect(() => validateAgentBenchmarkReport({
      ...report,
      cli: [{ ...firstCase, startup: missingMetric }],
    })).toThrow(/startup has invalid fields: missing p95Ms/)
    expect(() => validateAgentBenchmarkReport({
      ...report,
      cli: [{ ...firstCase, startup: { ...firstCase.startup, p95Ms: 0 } }],
    })).toThrow(/p95Ms must be positive/)
    const missingIo = Object.fromEntries(
      Object.entries(report.runtime).filter(([key]) => key !== 'fsRead'),
    )
    expect(() => validateAgentBenchmarkReport({
      ...report,
      runtime: missingIo,
    })).toThrow(/runtime has invalid fields: missing fsRead/)
  })

  it('rejects duplicate workloads and malformed distribution ordering', () => {
    const report = reportFixture()
    const firstCase = report.cli[0]
    if (firstCase === undefined) throw new Error('fixture must contain a CLI case')
    expect(() => validateAgentBenchmarkReport({
      ...report,
      cli: [firstCase, firstCase],
    })).toThrow(/cli contains duplicate values/)
    expect(() => validateAgentBenchmarkReport({
      ...report,
      cli: [{
        ...firstCase,
        startup: { ...firstCase.startup, p50Ms: firstCase.startup.maxMs + 1 },
      }],
    })).toThrow(/percentile values must be non-decreasing/)
  })
})

describe('agent benchmark historical comparison', () => {
  it('requires matching workload arguments and host inputs', () => {
    const report = reportFixture()
    const firstCase = report.cli[0]
    if (firstCase === undefined) throw new Error('fixture must contain a CLI case')
    expect(() => compareBenchmarkReports(report, {
      ...report,
      cli: [{ ...firstCase, args: ['--version'] }],
    }, 0)).toThrow(/cli.help.args mismatch/)
    expect(() => compareBenchmarkReports(report, {
      ...report,
      host: { ...report.host, memoryBytes: report.host.memoryBytes + 1 },
    }, 0)).toThrow(/host.memoryBytes mismatch/)
  })

  it('accepts a valid historical report and returns timing and resource regressions', () => {
    const baseline = reportFixture()
    const historical = { ...baseline, commit: 'b'.repeat(40), worktreeFingerprint: 'c'.repeat(64) }
    expect(compareBenchmarkReports(baseline, historical, 0)).toEqual([])
    const firstCase = baseline.cli[0]
    if (firstCase === undefined) throw new Error('fixture must contain a CLI case')
    const current = {
      ...baseline,
      commit: 'd'.repeat(40),
      worktreeFingerprint: 'e'.repeat(64),
      cliArtifact: { sha256: 'f'.repeat(64), bytes: baseline.cliArtifact.bytes + 1 },
      cli: [{
        ...firstCase,
        startup: {
          ...firstCase.startup,
          minMs: 2,
          meanMs: 3,
          p50Ms: 3,
          p95Ms: 4,
          p99Ms: 4,
          maxMs: 4,
        },
      }],
      durationMs: baseline.durationMs + 1,
      runtime: { ...baseline.runtime, cpuTotalMs: baseline.runtime.cpuTotalMs + 1 },
    }
    const regressions = compareBenchmarkReports(current, baseline, 0)
    expect(regressions).toContain('cli.help.startup.p95Ms regressed from 2 to 4 (0% allowance)')
    expect(regressions).toContain('durationMs regressed from 1 to 2 (0% allowance)')
    expect(regressions).toContain('runtime.cpuTotalMs regressed from 2 to 3 (0% allowance)')
    expect(regressions.some(item => item.includes('host.') || item.includes('parameters.') || item.includes('cliArtifact'))).toBe(false)
  })
})

describe('agent benchmark child environment', () => {
  it('removes DSH controls and credential-shaped variables before adding DSH_HOME', () => {
    expect(deriveBenchmarkEnvironment('/tmp/benchmark-home', {
      PATH: '/bin',
      NODE_ENV: 'test',
      NODE_OPTIONS: '--import=untrusted-loader.mjs',
      DSH_HOME: '/untrusted-home',
      DSH_API_KEY: 'fixture-value',
      DEEPSEEK_API_KEY: 'fixture-value',
      GITHUB_TOKEN: 'fixture-value',
    })).toEqual({
      PATH: '/bin',
      NODE_ENV: 'test',
      DSH_HOME: '/tmp/benchmark-home',
    })
  })
})

function reportFixture(): AgentBenchmarkReport {
  return validateAgentBenchmarkReport({
    schemaVersion: AGENT_BENCHMARK_SCHEMA_VERSION,
    capturedAt: '2026-08-29T00:00:00.000Z',
    durationMs: 1,
    commit: 'a'.repeat(40),
    worktreeFingerprint: 'b'.repeat(64),
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    configurationFingerprint: 'c'.repeat(64),
    configurationFingerprintAlgorithm: CONFIGURATION_FINGERPRINT_ALGORITHM,
    cliLauncher: AGENT_BENCHMARK_CLI_LAUNCHER,
    cliArtifact: { sha256: 'd'.repeat(64), bytes: 100 },
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      pnpm: '10.0.0',
      cpuCount: 2,
      memoryBytes: 1024,
    },
    parameters: { iterations: 1, warmups: 0, sizes: [2] },
    cli: [{
      command: 'help',
      args: ['--help'],
      startup: {
        count: 1,
        minMs: 1,
        meanMs: 2,
        p50Ms: 2,
        p95Ms: 2,
        p99Ms: 2,
        maxMs: 3,
      },
      childRuntime: {
        cpuUserMs: 1,
        cpuSystemMs: 1,
        cpuTotalMs: 2,
        maxRssBytes: 11,
        fsRead: 1,
        fsWrite: 1,
      },
    }],
    persistence: [],
    runtime: {
      memoryBefore: { rss: 10, heapTotal: 20, heapUsed: 10, external: 1, arrayBuffers: 0 },
      memoryAfter: { rss: 11, heapTotal: 21, heapUsed: 11, external: 1, arrayBuffers: 0 },
      rssDeltaMb: 1,
      maxRssBytes: 11,
      heapUsedDeltaMb: 1,
      cpuUserMs: 1,
      cpuSystemMs: 1,
      cpuTotalMs: 2,
      fsRead: 1,
      fsWrite: 1,
      eventLoopDelayP95Ms: 1,
      activeResourcesBefore: [],
      activeResourcesAfter: [],
    },
    regressions: [],
  })
}
