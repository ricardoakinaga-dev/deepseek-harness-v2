import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertWebAssetBudgets,
  inspectWebAssets,
  WEB_ASSET_BUDGETS,
  type WebAssetBudget,
} from './web-asset-budget.ts'

const roots: string[] = []

function fixture(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-web-asset-budget-'))
  roots.push(root)
  for (const [path, contents] of Object.entries(files)) {
    const absolute = join(root, path)
    mkdirSync(join(absolute, '..'), { recursive: true })
    writeFileSync(absolute, contents)
  }
  return root
}

function budgetsWithRawLimit(maxRawBytes: number): readonly WebAssetBudget[] {
  return WEB_ASSET_BUDGETS.map(budget => ({ ...budget, maxRawBytes }))
}

function thrownMessage(action: () => void): string {
  try {
    action()
  } catch (error: unknown) {
    if (error instanceof Error) return error.message
    throw error
  }
  throw new Error('expected action to throw')
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('built Web asset budget evidence', () => {
  it('records a sorted inventory and deterministic compressed sizes for hashed initial assets', () => {
    const root = fixture({
      'assets/index-new-js-hash.js': 'export const answer = 42\n',
      'assets/index-new-css-hash.css': 'body { color: black; }\n',
      'assets/lazy-chunk.js': 'export const lazy = true\n',
      'assets/index-new-js-hash.js.map': '{}\n',
      'fonts/example.woff2': 'font bytes\n',
      'index.html': '<main></main>\n',
    })

    const first = inspectWebAssets(root)
    const second = inspectWebAssets(root)

    expect(first).toEqual(second)
    expect(first.passed).toBe(true)
    expect(first.assets.map(asset => asset.path)).toEqual([
      'assets/index-new-css-hash.css',
      'assets/index-new-js-hash.js',
      'assets/index-new-js-hash.js.map',
      'assets/lazy-chunk.js',
      'fonts/example.woff2',
      'index.html',
    ])
    const javascript = first.assets.find(asset => asset.path === 'assets/index-new-js-hash.js')
    if (javascript === undefined) throw new Error('expected the hashed JavaScript asset in the inventory')
    expect(javascript.rawBytes).toBe(25)
    expect(javascript.gzipBytes).toBeTypeOf('number')
    expect(javascript.brotliBytes).toBeTypeOf('number')
    expect(first.assets.find(asset => asset.path === 'fonts/example.woff2')).toEqual({
      path: 'fonts/example.woff2',
      rawBytes: 11,
      gzipBytes: null,
      brotliBytes: null,
    })
    expect(first.budgets.every(budget => budget.passed)).toBe(true)
    expect(() => { assertWebAssetBudgets(first) }).not.toThrow()
  })

  it('fails with the targeted asset and metric when a JS/CSS raw budget is exceeded', () => {
    const root = fixture({
      'assets/index-next-js-hash.js': 'export const answer = 42\n',
      'assets/index-next-css-hash.css': 'body { color: black; }\n',
    })

    const report = inspectWebAssets(root, budgetsWithRawLimit(1))

    expect(report.passed).toBe(false)
    const message = thrownMessage(() => { assertWebAssetBudgets(report) })
    expect(message).toContain('initial-js: assets/index-next-js-hash.js: raw bytes 25 exceeds 1')
    expect(message).toContain('initial-css: assets/index-next-css-hash.css: raw bytes 23 exceeds 1')
  })

  it('fails clearly when the built Web directory is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-web-asset-budget-missing-'))
    roots.push(root)

    const message = thrownMessage(() => { inspectWebAssets(join(root, 'dist')) })
    expect(message).toContain('built Web output is missing or unreadable')
    expect(message).toContain('run `pnpm run build:web` first')
  })

  it('fails closed when a directory exists but its hashed initial assets are absent', () => {
    const root = fixture({ 'manifest.webmanifest': '{}\n' })

    const report = inspectWebAssets(root)

    expect(report.passed).toBe(false)
    const message = thrownMessage(() => { assertWebAssetBudgets(report) })
    expect(message).toContain('initial-js: no built asset matched selector "assets/index-*.js"')
    expect(message).toContain('initial-css: no built asset matched selector "assets/index-*.css"')
  })
})
