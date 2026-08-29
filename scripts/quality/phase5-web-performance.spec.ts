import { describe, expect, it } from 'vitest'
import { summarizeWebPerformance, validatePhase5WebPerformanceReport } from './phase5-web-performance.ts'

describe('phase 5 web performance evidence', () => {
  it('calculates stable percentiles and maximum values', () => {
    expect(summarizeWebPerformance([9, 1, 5, 3, 7])).toEqual({ p50: 5, p95: 9, p99: 9, max: 9 })
  })

  it('rejects an empty sample set', () => {
    expect(() => summarizeWebPerformance([])).toThrow('empty sample')
  })

  it('rejects a report whose measured sample count does not match its parameters', () => {
    const report = {
      schemaVersion: 1,
      target: 'linux-x64-tsdown-watch',
      status: 'PARTIAL',
      commit: 'a'.repeat(40),
      worktreeFingerprint: 'b'.repeat(64),
      fingerprintAlgorithm: 'git-head-diff-untracked-sha256-v1',
      startedAt: '2026-08-29T12:00:00.000Z',
      finishedAt: '2026-08-29T12:00:01.000Z',
      durationMs: 1,
      parameters: { iterations: 2, pollIntervalMs: 50, timeoutMs: 1000 },
      startupMs: 1,
      samples: [{ iteration: 1, startedAt: '2026-08-29T12:00:00.000Z', finishedAt: '2026-08-29T12:00:00.500Z', durationMs: 1, rssBytes: 1, heapUsedBytes: 1, externalBytes: 1, activeResources: [] }],
      latencyMs: { p50: 1, p95: 1, p99: 1, max: 1 },
      rssBytes: { p50: 1, p95: 1, p99: 1, max: 1 },
      heapUsedBytes: { p50: 1, p95: 1, p99: 1, max: 1 },
      slopes: { latencyMsPerIteration: 0, rssBytesPerIteration: 0, heapBytesPerIteration: 0 },
      resourceUsage: { fsReadBefore: 0, fsReadAfter: 0, fsWriteBefore: 0, fsWriteAfter: 0, userCpuMicros: 0, systemCpuMicros: 0 },
      eventLoopP95Ms: 1,
      host: { os: 'linux', arch: 'x64', node: 'v22.19.0', cpuCount: 4, memoryBytes: 1 },
      limitations: ['synthetic'],
    } as const
    expect(() =>{  validatePhase5WebPerformanceReport(report) }).toThrow('sample count')
  })
})
