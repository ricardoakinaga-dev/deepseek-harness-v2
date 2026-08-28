import { describe, expect, it } from 'vitest'
import { evaluatePerformanceBudgets, PERFORMANCE_BUDGETS, type BenchmarkResult } from '../bench/performance.ts'

function result(name: string, operationsPerSecond: number): BenchmarkResult {
  return { name, iterations: 100, elapsedMs: 1, operationsPerSecond }
}

describe('performance budgets', () => {
  it('passes measurements at or above every declared floor', () => {
    const checks = evaluatePerformanceBudgets(Object.entries(PERFORMANCE_BUDGETS).map(([name, budget]) =>
      result(name, budget.minimumOperationsPerSecond)))
    expect(checks.every(check => check.passed)).toBe(true)
  })

  it('fails closed when a benchmark is missing', () => {
    const checks = evaluatePerformanceBudgets([])
    expect(checks.every(check => !check.passed)).toBe(true)
  })

  it('reports a single throughput regression without rejecting other cases', () => {
    const names = Object.keys(PERFORMANCE_BUDGETS)
    const checks = evaluatePerformanceBudgets(names.map((name, index) => {
      const budget = PERFORMANCE_BUDGETS[name] as { minimumOperationsPerSecond: number }
      return result(name, index === 0 ? budget.minimumOperationsPerSecond - 1 : budget.minimumOperationsPerSecond)
    }))
    expect(checks.filter(check => !check.passed).map(check => check.name)).toEqual([names[0]])
    expect(checks.slice(1).every(check => check.passed)).toBe(true)
  })
})
