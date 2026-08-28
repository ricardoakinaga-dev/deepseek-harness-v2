/** Small deterministic microbenchmarks for security and serialization hot paths. */

import { performance } from 'node:perf_hooks'
import { parseExtensionSecurity } from '@deepseek-ai/dsh-extension-security'
import { redactJsonObjectText } from '@deepseek-ai/dsh-redaction'
import { validateFetchUrl } from '../packages/web/web-fetch-http/src/policy.ts'

export interface BenchmarkResult {
  readonly name: string
  readonly iterations: number
  readonly elapsedMs: number
  readonly operationsPerSecond: number
}

/**
 * Conservative throughput floor for one benchmarked hot path. The floor is a
 * catastrophic-regression detector, not a claim of a stable latency SLO: the
 * benchmark runs on shared CI hosts and therefore tolerates ordinary noise.
 */
export interface PerformanceBudget {
  readonly minimumOperationsPerSecond: number
}

/**
 * Measured Linux x64 floors for the current Node support line. They are below
 * the observed Node 22 runs and catch multi-fold regressions without turning
 * host contention into a release failure.
 */
export const PERFORMANCE_BUDGETS: Readonly<Record<string, PerformanceBudget>> = {
  'redaction.json-object-text': { minimumOperationsPerSecond: 40_000 },
  'web.egress-public-url': { minimumOperationsPerSecond: 100_000 },
  'extension.security-manifest': { minimumOperationsPerSecond: 100_000 },
}

/** Result of applying a conservative throughput floor to one benchmark. */
export interface PerformanceBudgetCheck {
  readonly name: string
  readonly measuredOperationsPerSecond: number
  readonly minimumOperationsPerSecond: number
  readonly passed: boolean
}

interface BenchmarkCase {
  readonly name: string
  readonly run: () => void
}

function benchmark(item: BenchmarkCase, iterations: number): BenchmarkResult {
  for (let index = 0; index < 100; index += 1) item.run()
  const startedAt = performance.now()
  for (let index = 0; index < iterations; index += 1) item.run()
  const elapsedMs = Math.max(0.001, performance.now() - startedAt)
  return {
    name: item.name,
    iterations,
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    operationsPerSecond: Math.round(iterations * 1000 / elapsedMs),
  }
}

/** Run the repository's deterministic microbenchmarks. */
export function runBenchmarks(iterations: number): readonly BenchmarkResult[] {
  const payload = '{"token":"sk-fixture-secret","nested":{"password":"fixture-password","value":"safe"}}'
  const security = {
    schema: 1,
    integrity: { algorithm: 'sha256', scope: 'package-tree' },
    trust: 'system',
    isolation: 'in-process',
    capabilities: ['tool'],
    permissions: [],
    conflicts: [],
  } as const
  return [
    benchmark({ name: 'redaction.json-object-text', run: () => { redactJsonObjectText(payload) } }, iterations),
    benchmark({ name: 'web.egress-public-url', run: () => { validateFetchUrl('https://example.com/search?q=fixture', 2048) } }, iterations),
    benchmark({ name: 'extension.security-manifest', run: () => { parseExtensionSecurity(security, 'package-tree') } }, iterations),
  ]
}

/**
 * Compare benchmark output with the repository's conservative throughput
 * floors. Missing benchmark names fail closed so a removed case cannot make a
 * release appear faster by disappearing from the report.
 * @param results - benchmark measurements to evaluate.
 * @returns one check per declared budget, in budget declaration order.
 */
export function evaluatePerformanceBudgets(
  results: readonly BenchmarkResult[],
): readonly PerformanceBudgetCheck[] {
  const measured = new Map(results.map(result => [result.name, result]))
  return Object.entries(PERFORMANCE_BUDGETS).map(([name, budget]) => {
    const result = measured.get(name)
    const measuredOperationsPerSecond = result?.operationsPerSecond ?? 0
    return {
      name,
      measuredOperationsPerSecond,
      minimumOperationsPerSecond: budget.minimumOperationsPerSecond,
      passed: measuredOperationsPerSecond >= budget.minimumOperationsPerSecond,
    }
  })
}
