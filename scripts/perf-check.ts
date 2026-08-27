/** Run deterministic microbenchmarks and publish a machine-readable result. */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluatePerformanceBudgets, PERFORMANCE_BUDGETS, runBenchmarks } from '../bench/performance.ts'

const DEFAULT_ITERATIONS = 20_000

function iterationsFromEnv(): number {
  const raw = process.env.DSH_PERF_ITERATIONS
  if (raw === undefined || raw === '') return DEFAULT_ITERATIONS
  const value = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(value) || value < 100 || String(value) !== raw) {
    throw new Error(`perf-check: DSH_PERF_ITERATIONS must be an integer >= 100, got ${JSON.stringify(raw)}`)
  }
  return value
}

function main(): number {
  const root = resolve(import.meta.dirname, '..')
  const results = runBenchmarks(iterationsFromEnv())
  const budgetChecks = evaluatePerformanceBudgets(results)
  const budgetsPassed = budgetChecks.every(check => check.passed)
  const artifactDirectory = join(root, 'artifacts', 'engineering', 'performance')
  mkdirSync(artifactDirectory, { recursive: true })
  const payload = {
    schemaVersion: 1,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    generatedAt: new Date().toISOString(),
    budgets: PERFORMANCE_BUDGETS,
    budgetChecks,
    budgetsPassed,
    results,
  }
  writeFileSync(join(artifactDirectory, 'latest.json'), `${JSON.stringify(payload, null, 2)}\n`)
  console.log(JSON.stringify(payload, null, 2))
  if (!budgetsPassed) {
    console.error(`perf-check: throughput budget failed: ${budgetChecks.filter(check => !check.passed).map(check => `${check.name}=${String(check.measuredOperationsPerSecond)} < ${String(check.minimumOperationsPerSecond)}`).join(', ')}`)
    return 1
  }
  return 0
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(`perf-check: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
