import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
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
    expect(() => { validateAgentLoopSoakOptions({ ...baseOptions, teardownTimeoutMs: 0 }) }).toThrow('--teardown-timeout-ms must be a positive integer')
  })

  it('reports a tiny real create/resume lifecycle with durable events', async () => {
    const report = await runAgentLoopSoak(baseOptions)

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

  it('settles a slow teardown before stopping the cycle or removing its artifact root', async () => {
    let teardownSettled = false
    let rootPresentAtSettlement = false
    let artifactPresentAtSettlement = false
    const report = await runAgentLoopSoak({ ...baseOptions, teardownTimeoutMs: 1 }, {
      beforeTeardown: async (label, storageRoot) => {
        if (label !== 'created agent agent-loop-soak-0') return
        await new Promise<void>(resolve => setTimeout(resolve, 20))
        teardownSettled = true
        rootPresentAtSettlement = existsSync(storageRoot)
        artifactPresentAtSettlement = hasDurableArtifact(storageRoot)
      },
    })

    expect(teardownSettled).toBe(true)
    expect(rootPresentAtSettlement).toBe(true)
    expect(artifactPresentAtSettlement).toBe(true)
    expect(report.operations.resumed).toBe(0)
    expect(report.operations.completedCycles).toBe(0)
    expect(report.failures.some(failure => failure.includes('teardown deadline'))).toBe(true)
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
