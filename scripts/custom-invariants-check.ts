/** Execute the repository's explicit custom invariant manifest. */

import { resolve } from 'node:path'
import {
  loadDocuments,
  repositoryRoot,
  runCustomInvariantGates,
  type CustomInvariantCheck,
} from '@deepseek-ai/dsh-upstream-reconciliation'

/** Run all active custom invariant gates from the current repository root. */
export async function runCustomInvariants(root: string): Promise<CustomInvariantCheck> {
  const documents = await loadDocuments(root)
  return runCustomInvariantGates(root, documents.invariants, documents.config.maxCommandMs)
}

async function main(): Promise<void> {
  const root = await repositoryRoot(resolve(process.cwd()))
  const result = await runCustomInvariants(root)
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  if (!result.passed) process.exitCode = 1
}

if (import.meta.main) {
  await main()
}
