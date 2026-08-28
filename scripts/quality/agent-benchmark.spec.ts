import { describe, expect, it } from 'vitest'
import { percentile, summarize } from './agent-benchmark.ts'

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
