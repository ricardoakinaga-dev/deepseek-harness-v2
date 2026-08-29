import { describe, expect, it } from 'vitest'
import {
  ENDURANCE_TARGET_DURATIONS_MS,
  PHASE5_ENDURANCE_SCHEMA_VERSION,
  deriveSlope,
  parsePhase5EnduranceOptions,
  percentile,
  runPhase5Endurance,
  samplingFailures,
  summarizeLatencies,
  validatePhase5EnduranceOptions,
  validatePhase5EnduranceReport,
  type MonotonicClock,
  type EnduranceSample,
} from './phase5-endurance.ts'

const identity = { commit: 'a'.repeat(40), worktreeFingerprint: 'b'.repeat(64) }

describe('Phase 5 endurance statistics and options', () => {
  it('keeps long targets explicit and gives the CLI a short non-qualification default', () => {
    expect(parsePhase5EnduranceOptions([])).toEqual({ target: 'test', faultInjection: {} })
    expect(parsePhase5EnduranceOptions(['--target=4h'])).toEqual({ target: '4h', faultInjection: {} })
    expect(parsePhase5EnduranceOptions(['--profile=medium'])).toMatchObject({ target: 'test', profile: 'MEDIUM' })
    expect(parsePhase5EnduranceOptions(['--concurrency=3'])).toMatchObject({ target: 'test', concurrency: 3 })
    expect(parsePhase5EnduranceOptions(['--', '--concurrency=3'])).toMatchObject({ target: 'test', concurrency: 3 })
    expect(ENDURANCE_TARGET_DURATIONS_MS['1h']).toBe(3_600_000)
    expect(() => { parsePhase5EnduranceOptions(['--profile=small', '--concurrency=2']) }).toThrow(/mutually exclusive/)
    expect(() => { validatePhase5EnduranceOptions({ target: '1h', durationMs: 100 }) }).toThrow(/only allowed for the short test target/)
    expect(() => { validatePhase5EnduranceOptions({ target: '1h', clock: fakeClock() }) }).toThrow(/injected clock/)
    expect(() => { validatePhase5EnduranceOptions({ target: 'test', runKind: 'qualification' }) }).toThrow(/cannot be promoted/)
  })

  it('uses nearest-rank latency percentiles and monotonic endpoint slopes', () => {
    expect(percentile([5, 1, 4, 2, 3], 0.95)).toBe(5)
    expect(summarizeLatencies([5, 1, 4, 2, 3])).toMatchObject({
      count: 5,
      minMs: 1,
      meanMs: 3,
      p50Ms: 3,
      p95Ms: 5,
      p99Ms: 5,
      maxMs: 5,
    })
    const samples = [
      { elapsedMs: 0, rssBytes: 100, heapUsedBytes: 50 },
      { elapsedMs: 500, rssBytes: 300, heapUsedBytes: 150 },
      { elapsedMs: 1_000, rssBytes: 600, heapUsedBytes: 250 },
    ]
    expect(deriveSlope(samples, 'rssBytes')).toBe(500)
    expect(deriveSlope(samples, 'heapUsedBytes')).toBe(200)
    expect(deriveSlope([{ elapsedMs: 0, rssBytes: 1 }], 'rssBytes')).toBeNull()
  })

  it('rejects missing coverage and gaps instead of smoothing them away', () => {
    expect(samplingFailures([], 100, 10)).toEqual(['endurance sampling produced no samples'])
    const first = samplingSample(0)
    const late = samplingSample(25)
    expect(samplingFailures([first, late], 25, 10)).toContain('sample gap 25 ms exceeds 20 ms')
  })
})

describe('Phase 5 endurance local execution', () => {
  it('runs the deterministic workload with fake time, faults, replay, and cleanup', async () => {
    const report = await runPhase5Endurance({
      durationMs: 40,
      sampleIntervalMs: 10,
      tickIntervalMs: 5,
      restartEveryMs: null,
      faultInjection: { failEvery: 3, cancelEvery: 4 },
      useProcessFixture: false,
      clock: fakeClock(),
      identity,
      command: 'test-fixture',
    })

    expect(report.status).toBe('PROVEN')
    expect(report.runKind).toBe('test')
    expect(report.target).toBe('test')
    expect(report.durationMs).toBeGreaterThanOrEqual(40)
    expect(report.runtime.samples.length).toBeGreaterThanOrEqual(5)
    expect(report.runtime.samples.at(-1)?.elapsedMs).toBeGreaterThanOrEqual(report.durationMs - 10)
    expect(report.execution.uninterrupted.durationMs).toBeGreaterThan(0)
    expect(report.execution.afterRestart).toHaveLength(0)
    expect(report.execution.restartCount).toBe(0)
    const restart = report.dimensions.find(item => item.dimension === 'restart')
    expect(restart?.status).toBe('NOT_RUN')
    const extension = report.dimensions.find(item => item.dimension === 'process-extension')
    const provider = report.dimensions.find(item => item.dimension === 'provider')
    expect(extension?.status).toBe('UNAVAILABLE')
    expect(typeof extension?.reason).toBe('string')
    expect(provider?.status).toBe('NOT_RUN')
    expect(typeof provider?.reason).toBe('string')
    expect(report.replay.status).toBe('PROVEN')
    expect(report.orphanCheck).toMatchObject({ status: 'PROVEN', sessions: [], workflows: [], children: 0, files: [] })
    expect(report.cleanup).toMatchObject({ status: 'PROVEN', rootRemoved: true, children: 0 })
    expect(report.latency?.p50Ms).toEqual(expect.any(Number))
    expect(report.latency?.p95Ms).toEqual(expect.any(Number))
    expect(report.latency?.p99Ms).toEqual(expect.any(Number))
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
  })

  it('exercises the sibling process fixture without waiting for a qualification window', async () => {
    const report = await runPhase5Endurance({
      durationMs: 20,
      sampleIntervalMs: 10,
      tickIntervalMs: 5,
      restartEveryMs: 10,
      clock: fakeClock(),
      identity,
      command: 'process-fixture-test',
    })

    const extension = report.dimensions.find(item => item.dimension === 'process-extension')
    expect(extension?.status).toBe('PROVEN')
    expect(typeof extension?.completed).toBe('number')
    expect(report.execution.afterRestart.length).toBeGreaterThan(0)
    expect(report.cleanup.status).toBe('PROVEN')
  })

  it('records deterministic session and turn counts for concurrent local batches', async () => {
    const report = await runPhase5Endurance({
      durationMs: 30,
      sampleIntervalMs: 10,
      tickIntervalMs: 5,
      restartEveryMs: null,
      concurrency: 3,
      useProcessFixture: false,
      clock: fakeClock(),
      identity,
      command: 'concurrent-fixture-test',
    })

    expect(report.status).toBe('PROVEN')
    expect(report.workload).toMatchObject({ profile: 'CUSTOM', concurrency: 3, sessions: 3 })
    expect(report.workload.operationRecords).toBe(report.workload.turns * report.workload.concurrency)
    expect(report.replay.status).toBe('PROVEN')
  })

  it('reports missing fixture seams as deferred or unavailable instead of zero-valued proof', async () => {
    const report = await runPhase5Endurance({
      durationMs: 20,
      sampleIntervalMs: 10,
      tickIntervalMs: 5,
      restartEveryMs: null,
      useProcessFixture: false,
      fixture: {
        name: 'minimal-local-fixture',
        step: async () => ({ operations: [{ dimension: 'turn', status: 'completed' as const }] }),
      },
      clock: fakeClock(),
      identity,
      command: 'minimal-fixture-test',
    })

    expect(report.runtime.resourceAvailability.children).toMatchObject({ status: 'UNAVAILABLE' })
    expect(report.cleanup).toMatchObject({ status: 'DEFERRED', children: null })
    expect(report.dimensions.find(item => item.dimension === 'cleanup')).toMatchObject({ status: 'DEFERRED', attempts: 0 })
    expect(report.replay.status).toBe('DEFERRED')
    expect(report.orphanCheck.status).toBe('DEFERRED')
  })
})

describe('Phase 5 endurance report validation', () => {
  it('rejects old schemas, short durations, gaps, stale identity, and promotion attempts', async () => {
    const report = await runPhase5Endurance({
      durationMs: 40,
      sampleIntervalMs: 10,
      tickIntervalMs: 5,
      restartEveryMs: null,
      useProcessFixture: false,
      clock: fakeClock(),
      identity,
      command: 'validator-fixture',
    })

    expect(() => validatePhase5EnduranceReport({ ...report, schemaVersion: PHASE5_ENDURANCE_SCHEMA_VERSION - 1 })).toThrow(/schemaVersion/)
    expect(() => validatePhase5EnduranceReport({ ...report, durationMs: report.targetDurationMs - 1 })).toThrow(/below target/)
    const second = report.runtime.samples[1]
    if (second === undefined) throw new Error('fixture must produce a second sample')
    expect(() => validatePhase5EnduranceReport({
      ...report,
      runtime: {
        ...report.runtime,
        samples: report.runtime.samples.map((sample, index) => index === 1 ? { ...sample, elapsedMs: 30 } : sample),
      },
    })).toThrow(/sample gap/)
    expect(() => validatePhase5EnduranceReport({ ...report, commit: 'c'.repeat(40) }, { identity })).toThrow(/stale: commit/)
    expect(() => validatePhase5EnduranceReport({ ...report, worktreeFingerprint: 'd'.repeat(64) }, { identity })).toThrow(/stale: worktree fingerprint/)
    expect(() => validatePhase5EnduranceReport({
      ...report,
      target: '1h',
      runKind: 'qualification',
      targetDurationMs: ENDURANCE_TARGET_DURATIONS_MS['1h'],
    })).toThrow(/below target/)
  })
})

function fakeClock(): MonotonicClock {
  let current = 0
  return {
    now: () => current,
    sleep: async (milliseconds) => { current += milliseconds },
    nowNs: () => BigInt(Math.round(current * 1_000_000)),
  }
}

function samplingSample(elapsedMs: number): EnduranceSample {
  return {
    timestampUtc: `2026-08-29T00:00:00.${String(elapsedMs).padStart(3, '0')}Z`,
    elapsedMs,
    monotonicNs: String(elapsedMs * 1_000_000),
    segment: 'uninterrupted',
    segmentIndex: 0,
    sequence: 0,
    rssBytes: 1,
    heapUsedBytes: 1,
    externalBytes: 1,
    arrayBuffersBytes: 1,
    handles: null,
    threads: null,
    workers: null,
    children: 0,
    fds: null,
    activeResources: [],
    cpuUserMs: null,
    cpuSystemMs: null,
    fsRead: null,
    fsWrite: null,
    eventLoopDelayP95Ms: null,
  }
}
