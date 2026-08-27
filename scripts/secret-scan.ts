/** Scan repository text for high-confidence provider-key forms without printing matches. */

import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

interface SecretFinding {
  readonly path: string
  readonly line: number
  readonly kind: string
}

const PATTERNS: readonly { readonly kind: string; readonly pattern: RegExp }[] = [
  { kind: 'provider-key', pattern: /\b(?:sk|dsk|ghp|gho|xox[baprs])-[A-Za-z0-9_-]{16,}\b/gu },
  { kind: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/gu },
  { kind: 'google-api-key', pattern: /\bAIza[A-Za-z0-9_-]{30,}\b/gu },
]

function repositoryFiles(root: string): string[] {
  const result = spawnSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z', '--'], { encoding: 'buffer' })
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`secret-scan: Git file listing failed: ${result.error?.message ?? String(result.stderr)}`)
  }
  return (result.stdout as Buffer).toString('utf8').split('\0').filter(Boolean).sort()
}

function isFixturePath(path: string): boolean {
  const normalized = path.toLowerCase()
  return normalized.startsWith('artifacts/')
    || normalized.includes('/node_modules/')
    || normalized.includes('/tests/')
    || normalized.includes('/fixtures/')
    || normalized.includes('/snapshots/')
    || normalized.includes('.snapshot.')
}

function isFixtureValue(value: string): boolean {
  const normalized = value.toLowerCase()
  return ['fixture', 'dummy', 'example', 'placeholder', 'your-key', 'test-key'].some(marker => normalized.includes(marker))
}

/** Return high-confidence credential findings while suppressing expected test fixture values. */
export function scanRepository(root: string): readonly SecretFinding[] {
  const findings: SecretFinding[] = []
  for (const path of repositoryFiles(root)) {
    if (isFixturePath(path)) continue
    const absolute = resolve(root, path)
    let content: string
    try {
      content = readFileSync(absolute, 'utf8')
    } catch {
      continue
    }
    for (const { kind, pattern } of PATTERNS) {
      pattern.lastIndex = 0
      for (const match of content.matchAll(pattern)) {
        const value = match[0]
        if (isFixtureValue(value)) continue
        const offset = match.index
        findings.push({ path, line: content.slice(0, offset).split('\n').length, kind })
      }
    }
  }
  return findings
}

function main(): number {
  const root = resolve(import.meta.dirname, '..')
  const findings = scanRepository(root)
  if (findings.length > 0) {
    for (const finding of findings) console.error(`secret-scan: ${finding.path}:${String(finding.line)} matched ${finding.kind}`)
    return 1
  }
  console.log(`secret-scan: ${String(repositoryFiles(root).length)} repository files checked; no high-confidence credential forms found.`)
  return 0
}

const entryPath = process.argv[1]
if (entryPath !== undefined && resolve(entryPath) === fileURLToPath(import.meta.url)) process.exitCode = main()
