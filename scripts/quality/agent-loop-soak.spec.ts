import { existsSync, readdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AGENT_LOOP_SOAK_SCHEMA_VERSION,
  deriveMemorySlopes,
  memorySamplingFailures,
  runAgentLoopSoak,
  validateAgentLoopSoakOptions,
  type AgentLoopSoakOptions,
} from './agent-loop-soak.ts'

const baseOptions: AgentLoopSoakOptions = {
  cycles: 1,
  turnsPerCycle: 1,
  maxRssGrowthMb: Number.MAX_SAFE_INTEGER,
  maxEventLoopP95Ms: Number.MAX_SAFE_INTEGER,
  teardownTimeoutMs: 10_000,
  json: false,
}

describe('real agent-loop soak', () => {
  it('rejects invalid workload and teardown options', () => {
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, cycles: 0 }) }).toThrow('--cycles must be a positive integer')
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, turnsPerCycle: 1.5 }) }).toThrow('--turns-per-cycle must be a positive integer')
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, maxRssGrowthMb: -1 }) }).toThrow('--max-rss-growth-mb must be a non-negative number')
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, maxEventLoopP95Ms: Number.NaN }) }).toThrow('--max-event-loop-p95-ms must be a non-negative number')
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, teardownTimeoutMs: 0 }) }).toThrow('--teardown-timeout-ms must be a positive integer')
  })

  it('defines unavailable slopes for empty, single-sample, and zero-duration series', () => {
    const sample = { timestampMs: 0, rssBytes: 100, heapUsedBytes: 50 }
    const unavailable = { rssBytesPerSecond: null, heapUsedBytesPerSecond: null }

    expect(deriveMemorySlopes([])).toEqual(unavailable)
    expect(deriveMemorySlopes([sample])).toEqual(unavailable)
    expect(deriveMemorySlopes([sample, { ...sample, rssBytes: 200, heapUsedBytes: 100 }])).toEqual(unavailable)
    expect(memorySamplingFailures(
      [sample, { ...sample, rssBytes: 200, heapUsedBytes: 100 }],
      unavailable,
    )).toContain('memory sample series has no positive duration')
  })

  it('derives endpoint growth in bytes per second', () => {
    expect(deriveMemorySlopes([
      { timestampMs: 0, rssBytes: 100, heapUsedBytes: 50 },
      { timestampMs: 500, rssBytes: 300, heapUsedBytes: 150 },
      { timestampMs: 1_000, rssBytes: 600, heapUsedBytes: 250 },
    ])).toEqual({ rssBytesPerSecond: 500, heapUsedBytesPerSecond: 200 })
  })

  it('reports invalid sampled values and slopes', () => {
    const invalidSample = { timestampMs: 0, rssBytes: -1, heapUsedBytes: 50 }
    expect(deriveMemorySlopes([invalidSample, { timestampMs: 1_000, rssBytes: 100, heapUsedBytes: 100 }])).toEqual({
      rssBytesPerSecond: null,
      heapUsedBytesPerSecond: null,
    })
    expect(memorySamplingFailures([invalidSample], { rssBytesPerSecond: null, heapUsedBytesPerSecond: null })).toContain('memory sample 0 contains an invalid value')
    expect(memorySamplingFailures([], { rssBytesPerSecond: Infinity, heapUsedBytesPerSecond: null })).toEqual([
      'memory sampling produced no samples',
      'memory slope contains an invalid value',
    ])
  })

  it('reports a tiny real create/resume lifecycle with durable events', async () => {
    const report = await runAgentLoopSoak(baseOptions)

    expect(report.schemaVersion).toBe(AGENT_LOOP_SOAK_SCHEMA_VERSION)
    expect(report.measurement).toBe('real-agent-loop-lifecycle')
    expect(report.workload.requestedTurns).toBe(2)
    expect(report.workload.completedTurns).toBe(2)
    expect(report.workload.observedTurns).toBe(2)
    expect(report.workload.modelCalls).toBe(2)
    expect(report.workload.eventCounts['turn/end']).toBe(2)
    expect(report.workload.turnEndReasons.completed).toBe(2)
    expect(report.workload.inspectedArtifacts).toBe(2)
    expect(report.workload.inspectedEventRecords).toBeGreaterThan(report.workload.durableEvents)
    expect(report.workload.durableEvents).toBeGreaterThan(0)
    expect(report.runtime.memorySampleIntervalMs).toBe(100)
    expect(report.runtime.memorySamples.length).toBeGreaterThanOrEqual(2)
    expect(report.runtime.memorySamples.every(sample => (
      Number.isFinite(sample.timestampMs)
      && sample.timestampMs >= 0
      && Number.isSafeInteger(sample.rssBytes)
      && sample.rssBytes >= 0
      && Number.isSafeInteger(sample.heapUsedBytes)
      && sample.heapUsedBytes >= 0
    ))).toBe(true)
    expect(
      report.runtime.memorySlope.rssBytesPerSecond === null
      || Number.isFinite(report.runtime.memorySlope.rssBytesPerSecond),
    ).toBe(true)
    expect(
      report.runtime.memorySlope.heapUsedBytesPerSecond === null
      || Number.isFinite(report.runtime.memorySlope.heapUsedBytesPerSecond),
    ).toBe(true)
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
    expect(report.operations).toEqual({
      created: 1,
      resumed: 1,
      disposed: 2,
      deleted: 1,
      remaining: 0,
      completedCycles: 1,
    })
    expect(report.failures).toEqual([])
  })

  it('quarantines a slow teardown before stopping the cycle or removing its artifact root', async () => {
    let teardownSettled = false
    let rootPresentAtSettlement = false
    let artifactPresentAtSettlement = false
    let settleTeardown!: () => void
    const teardownSettledPromise = new Promise<void>((resolve) => { settleTeardown = resolve })
    let storageRoot: string | undefined
    const report = await runAgentLoopSoak({ ...baseOptions, teardownTimeoutMs: 1 }, {
      beforeTeardown: async (label, root) => {
        storageRoot = root
        if (label !== 'created agent agent-loop-soak-0') return
        await new Promise<void>(resolve => setTimeout(resolve, 20))
        teardownSettled = true
        rootPresentAtSettlement = existsSync(root)
        artifactPresentAtSettlement = hasDurableArtifact(root)
        settleTeardown()
      },
    })

    expect(teardownSettled).toBe(false)
    await teardownSettledPromise
    expect(teardownSettled).toBe(true)
    expect(rootPresentAtSettlement).toBe(true)
    expect(artifactPresentAtSettlement).toBe(true)
    expect(report.operations.resumed).toBe(0)
    expect(report.operations.completedCycles).toBe(0)
    expect(report.failures.some(failure => failure.includes('teardown deadline'))).toBe(true)
    expect(storageRoot === undefined || existsSync(storageRoot)).toBe(true)
    if (storageRoot !== undefined) await rm(storageRoot, { recursive: true, force: true })
  })

  it('returns on a never-settling teardown and leaves the owned root quarantined', async () => {
    let storageRoot: string | undefined
    const report = await runAgentLoopSoak({ ...baseOptions, teardownTimeoutMs: 1 }, {
      beforeTeardown: async (_label, root) => {
        storageRoot = root
        await new Promise<void>(() => {})
      },
    })

    expect(report.operations.resumed).toBe(0)
    expect(report.failures.some(failure => failure.includes('teardown deadline'))).toBe(true)
    expect(storageRoot === undefined || existsSync(storageRoot)).toBe(true)
    if (storageRoot !== undefined) await rm(storageRoot, { recursive: true, force: true })
  })
})

function hasDurableArtifact(root: string): boolean {
  const pending = [root]
  while (pending.length > 0) {
    const current = pending.pop()
    if (current === undefined) continue
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) pending.push(path)
      else if (entry.name.startsWith('session.jsonl')) return true
    }
  }
  return false
}
