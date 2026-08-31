/** Deterministic delta, overlap, package-impact, and risk analysis. */

import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import {
  commitCount,
  diffNameStatus,
  diffNames,
  isAncestor,
  mergeBase,
  simulateMerge,
} from './git.ts'
import { UpdateV2Error } from './errors.ts'
import { documentDigest, reconciliationControlPlanePaths } from './state.ts'
import type {
  AnalysisReport,
  ChangedPathReport,
  CustomInvariantManifest,
  FetchedTarget,
  GateLayer,
  IntegrationWave,
  ImpactReport,
  MigrationManifest,
  PatchLedger,
  PathCategory,
  ProtectedPathEntry,
  ProtectedPathPolicy,
  RiskLevel,
  RiskSummary,
  UpdateV2Config,
} from './types.ts'

/** Inputs required to produce one complete analysis report. */
export interface AnalysisInput {
  readonly root: string
  readonly config: UpdateV2Config
  readonly baseCommit: string | null
  readonly customHead: string
  readonly target: FetchedTarget
  readonly integrationId: string
  readonly invariants: CustomInvariantManifest
  readonly ledger: PatchLedger
  readonly protectedPaths: ProtectedPathPolicy
  readonly migrations: MigrationManifest
  readonly simulate: boolean
  /** Optional caller-supplied cache identity; otherwise it is derived here. */
  readonly cacheKey?: string
}

interface WorkspacePackage {
  readonly directory: string
  readonly name: string
  readonly dependencies: readonly string[]
}

/**
 * Derive the cache identity for one exact analysis input.
 * @param input - commits, source, policy, and simulation mode to bind.
 * @returns a stable SHA-256 cache key.
 */
export function analysisCacheKey(input: AnalysisInput): string {
  return documentDigest({
    schemaVersion: 1,
    baseCommit: input.baseCommit,
    customHead: input.customHead,
    target: { url: input.target.url, ref: input.target.ref, commit: input.target.commit },
    simulate: input.simulate,
    config: input.config,
    invariants: input.invariants,
    ledger: input.ledger,
    protectedPaths: input.protectedPaths,
    migrations: input.migrations,
  })
}

/**
 * Analyze one exact custom/upstream pair without mutating a worktree.
 * @param input - repository, policy, commit, and simulation inputs.
 * @returns the deterministic delta, impact, risk, and merge report.
 */
export async function analyzeDelta(input: AnalysisInput): Promise<AnalysisReport> {
  const cacheKey = input.cacheKey ?? analysisCacheKey(input)
  const comparisonBase = input.baseCommit ?? await mergeBase(input.root, input.customHead, input.target.commit)
  if (comparisonBase === '') throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'Git returned an empty comparison base')
  if (input.baseCommit !== null
    && (!await isAncestor(input.root, input.baseCommit, input.customHead)
      || !await isAncestor(input.root, input.baseCommit, input.target.commit))) {
    throw new UpdateV2Error('UPSTREAM_HISTORY_DIVERGED', 'integrated base is not an ancestor of both custom and upstream heads')
  }
  const protectedEntries = [
    ...input.protectedPaths.entries,
    ...reconciliationControlPlanePaths(input.config).map(prefix => ({
      prefix,
      severity: 'critical' as const,
      reason: 'reconciliation control-plane files and generated records are custom-owned',
    })),
    ...input.invariants.entries
      .filter(entry => entry.critical)
      .flatMap(entry => entry.testFiles.map(prefix => ({
        prefix,
        severity: 'critical' as const,
        reason: `critical invariant ${entry.id} must not be weakened by upstream`,
      }))),
    ...input.ledger.entries
      .filter(entry => entry.status === 'active')
      .flatMap(entry => entry.paths.map(prefix => ({
        prefix: ledgerPathPrefix(prefix),
        severity: entry.replacementPolicy === 'CUSTOM_AUTHORITATIVE_UNTIL_SUPERSEDED' ? 'critical' as const : 'high' as const,
        reason: `active custom patch ${entry.id} is ${entry.replacementPolicy.toLowerCase()}`,
      }))),
  ]
  const [upstreamChanges, customNames, upstreamNames, customOnlyCommits, upstreamOnlyCommits, packages] = await Promise.all([
    diffNameStatus(input.root, comparisonBase, input.target.commit),
    diffNames(input.root, comparisonBase, input.customHead),
    diffNames(input.root, comparisonBase, input.target.commit),
    commitCount(input.root, input.customHead, comparisonBase),
    commitCount(input.root, input.target.commit, comparisonBase),
    collectWorkspacePackages(input.root),
  ])
  const customSet = new Set(customNames)
  const upstreamSet = new Set(upstreamNames)
  const overlapSet = new Set([...customSet].filter(path => upstreamSet.has(path)))
  const pathReports = upstreamChanges.map(change => classifyChange(
    input.root,
    change,
    customSet,
    overlapSet,
    protectedEntries,
    packages,
  ))
  const impact = impactReport(pathReports, packages, input.migrations)
  const risk = riskSummary(pathReports, input.config)
  const waves = planIntegrationWaves(pathReports)
  const mergeSimulation = input.simulate
    ? await simulateMerge(input.root, input.customHead, input.target.commit)
    : null
  const statusCounts = countStatuses(upstreamChanges)
  const delta = {
    customHead: input.customHead,
    upstreamHead: input.target.commit,
    comparisonBase,
    integratedBase: input.baseCommit,
    baseIsIntegrated: input.baseCommit !== null,
    customOnlyCommits,
    upstreamOnlyCommits,
    customChangedFiles: customSet.size,
    upstreamChangedFiles: upstreamSet.size,
    overlappingFiles: overlapSet.size,
    upstreamAdded: statusCounts.added,
    upstreamDeleted: statusCounts.deleted,
    upstreamModified: statusCounts.modified,
    upstreamRenamed: statusCounts.renamed,
  }
  return {
    schemaVersion: 1,
    integrationId: input.integrationId,
    generatedAt: new Date().toISOString(),
    cacheKey,
    repositoryRoot: input.root,
    source: input.target,
    delta,
    impact,
    risk,
    paths: pathReports,
    customOnlyPaths: [...customSet].filter(path => !upstreamSet.has(path)).sort(),
    upstreamOnlyPaths: [...upstreamSet].filter(path => !customSet.has(path)).sort(),
    waves,
    initializationRequired: input.baseCommit === null,
    mergeSimulation: mergeSimulation === null ? null : {
      clean: mergeSimulation.clean,
      output: mergeSimulation.output,
      conflictedPaths: mergeSimulation.conflictedPaths,
    },
  }
}

/**
 * Render a concise current-divergence document from an exact report.
 * @param report - exact analysis report to render.
 * @returns the generated English Markdown document.
 */
export function renderDivergenceMarkdown(report: AnalysisReport): string {
  const topRisk = report.paths
    .filter(path => path.risk === 'CRITICAL' || path.risk === 'HIGH')
    .slice(0, 40)
  const lines = [
    '# Current upstream divergence',
    '',
    'English | [中文](current-divergence.zh.md)',
    '',
    `- Generated at: ${report.generatedAt}`,
    `- Custom HEAD: \`${report.delta.customHead}\``,
    `- Upstream target: \`${report.source.commit}\` (${report.source.url} ${report.source.ref})`,
    `- Comparison base: \`${report.delta.comparisonBase}\``,
    `- Integrated base: ${report.delta.integratedBase === null ? 'not initialized' : `\`${report.delta.integratedBase}\``}`,
    '',
    'This file is generated from the exact Git objects recorded in the report. Upstream is input only; it is not an authority over custom code or policy.',
    '',
    '## Delta',
    '',
    `- Custom-only commits: ${String(report.delta.customOnlyCommits)}`,
    `- Upstream-only commits: ${String(report.delta.upstreamOnlyCommits)}`,
    `- Custom changed files: ${String(report.delta.customChangedFiles)}`,
    `- Upstream changed files: ${String(report.delta.upstreamChangedFiles)}`,
    `- Overlapping paths: ${String(report.delta.overlappingFiles)}`,
    `- Upstream additions/deletions/modifications/renames: ${String(report.delta.upstreamAdded)}/${String(report.delta.upstreamDeleted)}/${String(report.delta.upstreamModified)}/${String(report.delta.upstreamRenamed)}`,
    '',
    '## Impact and risk',
    '',
    `- Aggregate risk: **${report.risk.level}**`,
    `- Affected packages: ${report.impact.affectedPackages.length === 0 ? 'none detected' : report.impact.affectedPackages.join(', ')}`,
    `- Downstream packages: ${report.impact.downstreamPackages.length === 0 ? 'none detected' : report.impact.downstreamPackages.join(', ')}`,
    `- Focused tests: ${String(report.impact.focusedTests.length)}`,
    `- Durable-schema migration required: ${report.impact.migrationRequired ? 'yes' : 'no'}`,
    `- Integration waves: ${String(report.waves.length)}`,
    '',
    '## Critical and high-risk paths',
    '',
    ...(topRisk.length === 0 ? ['No critical or high-risk paths were classified.'] : topRisk.map(path => `- \`${path.path}\` — ${path.risk}; ${path.reasons.join('; ')}`)),
    '',
    '## Gate',
    '',
    report.initializationRequired
      ? 'Initialization is required. The comparison base above is an analytical common ancestor, not an accepted integrated base.'
      : report.mergeSimulation === null
        ? 'Merge simulation was not requested.'
        : report.mergeSimulation.clean
          ? 'The non-mutating merge-tree simulation reported no textual conflicts; semantic overlap and protected-path review still apply.'
          : `The non-mutating merge-tree simulation reported conflicts in ${String(report.mergeSimulation.conflictedPaths.length)} path(s).`,
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Render the detailed delta artifact required for one reconciliation evidence directory.
 * @param report - exact analysis report to render.
 * @returns the generated English delta Markdown document.
 */
export function renderDeltaMarkdown(report: AnalysisReport): string {
  const categories = new Map<PathCategory, number>()
  for (const path of report.paths) categories.set(path.category, (categories.get(path.category) ?? 0) + 1)
  const categoryLines = [...categories.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([category, count]) => `- ${category}: ${String(count)} path(s)`)
  const lines = [
    '# Upstream delta',
    '',
    `- Integration: \`${report.integrationId}\``,
    `- Old integrated upstream base: ${report.delta.integratedBase === null ? 'not initialized' : `\`${report.delta.integratedBase}\``}`,
    `- Analytical comparison base: \`${report.delta.comparisonBase}\``,
    `- New upstream target: \`${report.source.commit}\``,
    `- Custom HEAD: \`${report.delta.customHead}\``,
    '',
    '## Commit and file delta',
    '',
    `- Custom-only commits: ${String(report.delta.customOnlyCommits)}`,
    `- Upstream-only commits: ${String(report.delta.upstreamOnlyCommits)}`,
    `- Custom changed files: ${String(report.delta.customChangedFiles)}`,
    `- Upstream changed files: ${String(report.delta.upstreamChangedFiles)}`,
    `- Overlapping files: ${String(report.delta.overlappingFiles)}`,
    `- Upstream additions/deletions/modifications/renames: ${String(report.delta.upstreamAdded)}/${String(report.delta.upstreamDeleted)}/${String(report.delta.upstreamModified)}/${String(report.delta.upstreamRenamed)}`,
    '',
    '## Package and compatibility impact',
    '',
    `- Affected packages: ${report.impact.affectedPackages.length === 0 ? 'none detected' : report.impact.affectedPackages.join(', ')}`,
    `- Downstream packages: ${report.impact.downstreamPackages.length === 0 ? 'none detected' : report.impact.downstreamPackages.join(', ')}`,
    `- Public API paths: ${report.impact.publicApiPaths.length === 0 ? 'none detected' : report.impact.publicApiPaths.join(', ')}`,
    `- Durable schema paths: ${report.impact.durableSchemaPaths.length === 0 ? 'none detected' : report.impact.durableSchemaPaths.join(', ')}`,
    `- Migration required: ${report.impact.migrationRequired ? 'yes' : 'no'}`,
    `- Focused test selectors: ${report.impact.focusedTests.length === 0 ? 'none detected' : report.impact.focusedTests.join(', ')}`,
    '',
    '## Classification',
    '',
    ...(categoryLines.length === 0 ? ['No changed paths were classified.'] : categoryLines),
    '',
    '## Integration waves',
    '',
    ...(report.waves.length === 0
      ? ['No integration wave is required.']
      : report.waves.map(wave => `- ${wave.id} ${wave.label}: ${String(wave.paths.length)} path(s), ${wave.risk}; gates ${wave.requiredGates.join(', ')}`)),
    '',
    '## Custom overlap and risk',
    '',
    `- Risk: **${report.risk.level}**`,
    `- Critical paths: ${report.risk.criticalPaths.length === 0 ? 'none' : report.risk.criticalPaths.join(', ')}`,
    `- High-risk paths: ${report.risk.highPaths.length === 0 ? 'none' : report.risk.highPaths.join(', ')}`,
    `- Semantic overlaps: ${report.risk.semanticOverlaps.length === 0 ? 'none' : report.risk.semanticOverlaps.join(', ')}`,
    ...(report.risk.reasons.length === 0 ? [] : ['', 'Reasons:', ...report.risk.reasons.map(reason => `- ${reason}`)]),
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Render the generated current-divergence document in Chinese.
 * @param report - exact analysis report to render.
 * @returns the generated Chinese Markdown document.
 */
export function renderDivergenceMarkdownZh(report: AnalysisReport): string {
  const topRisk = report.paths
    .filter(path => path.risk === 'CRITICAL' || path.risk === 'HIGH')
    .slice(0, 40)
  const lines = [
    '# 当前 upstream divergence',
    '',
    '[English](current-divergence.md) | 中文',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- Custom HEAD：\`${report.delta.customHead}\``,
    `- Upstream target：\`${report.source.commit}\`（${report.source.url} ${report.source.ref}）`,
    `- Comparison base：\`${report.delta.comparisonBase}\``,
    `- Integrated base：${report.delta.integratedBase === null ? '未初始化' : `\`${report.delta.integratedBase}\``}`,
    '',
    '此文件根据 report 中记录的精确 Git object 生成。Upstream 仅作为输入，不是 custom code 或 policy 的权威来源。',
    '',
    '## Delta',
    '',
    `- Custom-only commits：${String(report.delta.customOnlyCommits)}`,
    `- Upstream-only commits：${String(report.delta.upstreamOnlyCommits)}`,
    `- Custom changed files：${String(report.delta.customChangedFiles)}`,
    `- Upstream changed files：${String(report.delta.upstreamChangedFiles)}`,
    `- Overlapping paths：${String(report.delta.overlappingFiles)}`,
    `- Upstream additions/deletions/modifications/renames：${String(report.delta.upstreamAdded)}/${String(report.delta.upstreamDeleted)}/${String(report.delta.upstreamModified)}/${String(report.delta.upstreamRenamed)}`,
    '',
    '## Impact and risk',
    '',
    `- Aggregate risk：**${report.risk.level}**`,
    `- Affected packages：${report.impact.affectedPackages.length === 0 ? '未检测到' : report.impact.affectedPackages.join('、')}`,
    `- Downstream packages：${report.impact.downstreamPackages.length === 0 ? '未检测到' : report.impact.downstreamPackages.join('、')}`,
    `- Focused tests：${String(report.impact.focusedTests.length)}`,
    `- Durable-schema migration required：${report.impact.migrationRequired ? '是' : '否'}`,
    `- Integration waves：${String(report.waves.length)}`,
    '',
    '## Critical and high-risk paths',
    '',
    ...(topRisk.length === 0 ? ['没有被分类为 critical 或 high-risk 的路径。'] : topRisk.map(path => `- \`${path.path}\` — ${path.risk}；${path.reasons.join('；')}`)),
    '',
    '## Gate',
    '',
    report.initializationRequired
      ? '需要初始化。上面的 comparison base 是分析用 common ancestor，不是已接受的 integrated base。'
      : report.mergeSimulation === null
        ? '未请求 merge simulation。'
        : report.mergeSimulation.clean
          ? '不改变状态的 merge-tree simulation 未报告 textual conflict；仍需进行 semantic overlap 和 protected-path review。'
          : `不改变状态的 merge-tree simulation 在 ${String(report.mergeSimulation.conflictedPaths.length)} 个路径中报告了 conflict。`,
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Return a stable digest for an analysis report.
 * @param report - analysis report to hash.
 * @returns the SHA-256 digest of the canonical report.
 */
export function analysisDigest(report: AnalysisReport): string {
  return documentDigest(report)
}

function classifyChange(
  root: string,
  change: { readonly status: string; readonly oldPath: string | null; readonly path: string; readonly similarity: number | null },
  customSet: ReadonlySet<string>,
  overlapSet: ReadonlySet<string>,
  protectedEntries: readonly ProtectedPathEntry[],
  packages: readonly WorkspacePackage[],
): ChangedPathReport {
  const category = classifyPath(change.path)
  const protectedPath = protectedEntries
    .filter(entry => pathMatches(change.path, entry.prefix) || (change.oldPath !== null && pathMatches(change.oldPath, entry.prefix)))
    .sort((left, right) => severityRank(right.severity) - severityRank(left.severity))[0]
  const customChanged = customSet.has(change.path) || (change.oldPath !== null && customSet.has(change.oldPath))
  const overlap = overlapSet.has(change.path) || (change.oldPath !== null && overlapSet.has(change.oldPath))
    ? semanticOverlap(change.status, category, protectedPath)
    : 'NONE'
  const reasons = new Set<string>()
  if (customChanged) reasons.add('the same path is changed by custom history')
  if (overlap !== 'NONE') reasons.add(`custom/upstream overlap is ${overlap.toLowerCase()}`)
  if (protectedPath !== undefined) reasons.add(`${protectedPath.severity} protected path: ${protectedPath.reason}`)
  if (category === 'SESSION' || category === 'PERSISTENCE') reasons.add('durable session data can change')
  if (category === 'AGENT_LOOP') reasons.add('agent-loop semantics can change')
  if (category === 'SECURITY' || category === 'SANDBOX') reasons.add('security or isolation behavior can change')
  if (category === 'SCHEMA') reasons.add('durable schema or migration behavior can change')
  if (category === 'PUBLIC_API') reasons.add('public package exports or API declarations can change')
  if (change.status.startsWith('D')) reasons.add('upstream deletes a path')
  if (change.status.startsWith('R')) reasons.add('upstream renames a path')
  if (reasons.size === 0) reasons.add(`classified as ${category}`)
  return {
    path: change.path,
    oldPath: change.oldPath,
    status: change.status,
    similarity: change.similarity,
    category,
    risk: riskFor(category, protectedPath, overlap),
    reasons: [...reasons].sort(),
    customChanged,
    upstreamChanged: true,
    overlap,
    protectedSeverity: protectedPath?.severity ?? null,
    tests: focusedTestsFor(root, change.path),
    dependents: dependentsForPath(change.path, packages),
  }
}

function classifyPath(path: string): PathCategory {
  if (path === 'package.json' || path === 'pnpm-lock.yaml' || path.endsWith('/package.json')) return 'DEPENDENCIES'
  if (path.startsWith('.github/') || path.startsWith('scripts/security') || path.includes('/security/')) return 'SECURITY'
  if (path.includes('/schema/') || path.endsWith('.schema.ts') || path.includes('/migrations/')
    || path.endsWith('.sql') || /(^|\/)(manifest|records?)(\/|\.|$)/iu.test(path)) return 'SCHEMA'
  if (path.includes('agent-loop')) return 'AGENT_LOOP'
  if (path.includes('/session') || path.startsWith('packages/session')) return 'SESSION'
  if (path.includes('persistence') || path.includes('/storage/')) return 'PERSISTENCE'
  if (path.includes('compaction')) return 'COMPACTION'
  if (path.includes('sandbox') || path.includes('landlock') || path.includes('isolation')) return 'SANDBOX'
  if (path.includes('workflow')) return 'WORKFLOW'
  if (path.includes('credential') || path.includes('authorization')) return 'SECURITY'
  if (path.startsWith('apps/cli/') || path.includes('/cli/')) return 'CLI'
  if (path.startsWith('apps/web/') || path.startsWith('packages/client/') || path.includes('/web/')) return 'WEB'
  if (path.startsWith('docs/') || path.endsWith('.md') || path.endsWith('.zh.md')) return 'DOCS'
  if (path.includes('/tests/') || path.endsWith('.spec.ts') || path.endsWith('.test.ts') || path.includes('.snapshot.')) return 'TESTS'
  if (path.includes('migration') || path.includes('/schema') || path.endsWith('.sql')) return 'SCHEMA'
  if (path.endsWith('.d.ts') || path.includes('types')) return 'TYPES'
  if (path.startsWith('packages/llm/') || path.includes('provider')) return 'PROVIDER'
  if (path.startsWith('release/') || path.startsWith('.changeset/') || path.includes('release')) return 'RELEASE'
  if (path.startsWith('scripts/') || path.endsWith('.config.ts') || path.includes('tsconfig')) return 'TOOLING'
  if (path.startsWith('build/') || path.endsWith('Dockerfile')) return 'BUILD'
  if (path.includes('/src/index.') || path.endsWith('/index.ts')) return 'PUBLIC_API'
  return 'OTHER'
}

function riskFor(category: PathCategory, protectedPath: ProtectedPathEntry | undefined, overlap: ChangedPathReport['overlap']): RiskLevel {
  if (protectedPath?.severity === 'critical') return 'CRITICAL'
  if (protectedPath?.severity === 'high') return 'HIGH'
  if (overlap === 'SEMANTIC') return 'CRITICAL'
  if (['AGENT_LOOP', 'SESSION', 'PERSISTENCE', 'COMPACTION', 'SANDBOX', 'SECURITY', 'SCHEMA'].includes(category)) return 'CRITICAL'
  if (['PUBLIC_API', 'DEPENDENCIES', 'WORKFLOW', 'PROVIDER', 'CLI', 'RELEASE'].includes(category)) return 'HIGH'
  if (['TYPES', 'BUILD', 'TOOLING'].includes(category)) return 'MEDIUM'
  return 'LOW'
}

function semanticOverlap(
  status: string,
  category: PathCategory,
  protectedPath: ProtectedPathEntry | undefined,
): ChangedPathReport['overlap'] {
  if (protectedPath !== undefined || status.startsWith('D') || status.startsWith('R')) return 'SEMANTIC'
  if (['AGENT_LOOP', 'SESSION', 'PERSISTENCE', 'COMPACTION', 'SANDBOX', 'SECURITY', 'SCHEMA', 'PUBLIC_API'].includes(category)) return 'SEMANTIC'
  return 'PATH'
}

function riskSummary(paths: readonly ChangedPathReport[], config: UpdateV2Config): RiskSummary {
  const criticalPaths = paths.filter(path => path.risk === 'CRITICAL').map(path => path.path).sort()
  const highPaths = paths.filter(path => path.risk === 'HIGH').map(path => path.path).sort()
  const semanticOverlaps = paths.filter(path => path.overlap === 'SEMANTIC').map(path => path.path).sort()
  const reasons = new Set<string>()
  if (criticalPaths.length > 0) reasons.add(`${String(criticalPaths.length)} path(s) are critical by category or protected policy`)
  if (highPaths.length > 0) reasons.add(`${String(highPaths.length)} path(s) are high risk by public, dependency, workflow, provider, CLI, or release impact`)
  if (semanticOverlaps.length > 0) reasons.add(`${String(semanticOverlaps.length)} overlapping path(s) require semantic review`)
  if (paths.some(path => config.autoResolveCategories.includes(path.category))) reasons.add('configured category policy is recorded; merge conflicts still require manual reconciliation')
  const level: RiskLevel = criticalPaths.length > 0 ? 'CRITICAL' : highPaths.length > 0 ? 'HIGH' : paths.some(path => path.risk === 'MEDIUM') ? 'MEDIUM' : 'LOW'
  return { level, reasons: [...reasons].sort(), criticalPaths, highPaths, semanticOverlaps }
}

/**
 * Group a changed-path report into deterministic subsystem integration waves.
 * @param paths - classified upstream paths.
 * @returns ordered waves with the gates required between each wave.
 */
export function planIntegrationWaves(paths: readonly ChangedPathReport[]): readonly IntegrationWave[] {
  const definitions: readonly { readonly id: string; readonly label: string; readonly categories: readonly PathCategory[] }[] = [
    { id: 'W1', label: 'tooling/build/dependencies', categories: ['BUILD', 'TOOLING', 'DEPENDENCIES'] },
    { id: 'W2', label: 'types/contracts/schema', categories: ['TYPES', 'SCHEMA', 'PUBLIC_API'] },
    { id: 'W3', label: 'providers/LLM', categories: ['PROVIDER'] },
    { id: 'W4', label: 'session/persistence', categories: ['SESSION', 'PERSISTENCE'] },
    { id: 'W5', label: 'agent/tool runtime and security', categories: ['AGENT_LOOP', 'SANDBOX', 'SECURITY'] },
    { id: 'W6', label: 'compaction', categories: ['COMPACTION'] },
    { id: 'W7', label: 'workflow/subagents', categories: ['WORKFLOW'] },
    { id: 'W8', label: 'CLI/web', categories: ['CLI', 'WEB'] },
    { id: 'W9', label: 'docs/tests/release/other', categories: ['DOCS', 'TESTS', 'RELEASE', 'OTHER'] },
  ]
  const buckets = new Map<string, ChangedPathReport[]>()
  for (const path of paths) {
    const definition = definitions.find(candidate => candidate.categories.includes(path.category)) ?? definitions.at(-1)
    if (definition === undefined) throw new UpdateV2Error('UPSTREAM_GIT_FAILURE', 'integration wave definitions are empty')
    const bucket = buckets.get(definition.id) ?? []
    bucket.push(path)
    buckets.set(definition.id, bucket)
  }
  return definitions
    .filter(definition => (buckets.get(definition.id)?.length ?? 0) > 0)
    .map((definition) => {
      const bucket = buckets.get(definition.id) ?? []
      const risk = bucket.some(path => path.risk === 'CRITICAL')
        ? 'CRITICAL'
        : bucket.some(path => path.risk === 'HIGH')
          ? 'HIGH'
          : bucket.some(path => path.risk === 'MEDIUM') ? 'MEDIUM' : 'LOW'
      const requiredGates: GateLayer[] = ['G1', 'G2', 'G3']
      if (risk === 'CRITICAL' || risk === 'HIGH') requiredGates.push('G4', 'G5')
      return {
        id: definition.id,
        label: definition.label,
        categories: definition.categories,
        paths: bucket.map(path => path.path).sort(),
        risk,
        requiredGates,
      }
    })
}

function impactReport(
  paths: readonly ChangedPathReport[],
  packages: readonly WorkspacePackage[],
  migrations: MigrationManifest,
): ImpactReport {
  const affectedDirectories = new Set<string>()
  for (const path of paths) {
    const packageMatch = packages
      .filter(pkg => path.path === pkg.directory || path.path.startsWith(`${pkg.directory}/`))
      .sort((left, right) => right.directory.length - left.directory.length)[0]
    if (packageMatch !== undefined) affectedDirectories.add(packageMatch.directory)
  }
  const affected = packages.filter(pkg => affectedDirectories.has(pkg.directory)).map(pkg => pkg.name).sort()
  const affectedNames = new Set(affected)
  const reverse = reverseDependencyClosure(affectedNames, packages)
  const publicApiPaths = paths.filter(path => path.category === 'PUBLIC_API' || path.path.endsWith('/package.json')).map(path => path.path).sort()
  const durableSchemaPaths = paths.filter(path => ['SESSION', 'PERSISTENCE', 'SCHEMA'].includes(path.category)).map(path => path.path).sort()
  const migrationRequired = durableSchemaPaths.length > 0 || migrations.entries.some(entry => (
    entry.required && entry.paths.some(rule => paths.some(path => pathMatches(path.path, rule)))
  ))
  const focusedTests = [...new Set(paths.flatMap(path => path.tests))].sort()
  return {
    affectedPackages: affected,
    downstreamPackages: reverse.filter(name => !affectedNames.has(name)).sort(),
    publicApiPaths,
    durableSchemaPaths,
    migrationRequired,
    focusedTests,
  }
}

function reverseDependencyClosure(seeds: ReadonlySet<string>, packages: readonly WorkspacePackage[]): string[] {
  const consumers = new Map<string, string[]>()
  for (const pkg of packages) {
    for (const dependency of pkg.dependencies) {
      const list = consumers.get(dependency) ?? []
      list.push(pkg.name)
      consumers.set(dependency, list)
    }
  }
  const found = new Set(seeds)
  const queue = [...seeds]
  while (queue.length > 0) {
    const dependency = queue.shift() as string
    for (const consumer of consumers.get(dependency) ?? []) {
      if (found.has(consumer)) continue
      found.add(consumer)
      queue.push(consumer)
    }
  }
  return [...found]
}

async function collectWorkspacePackages(root: string): Promise<WorkspacePackage[]> {
  const directories: string[] = []
  for (const rootEntry of ['packages', 'apps', 'examples']) {
    const base = join(root, rootEntry)
    let firstLevel
    try {
      firstLevel = await readdir(base, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of firstLevel) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue
      const firstPath = join(base, entry.name)
      try {
        await readFile(join(firstPath, 'package.json'), 'utf8')
        directories.push(firstPath)
        continue
      } catch {
        // Nested package groups are inspected below.
      }
      let secondLevel
      try {
        secondLevel = await readdir(firstPath, { withFileTypes: true })
      } catch {
        continue
      }
      for (const child of secondLevel) {
        if (child.isDirectory() && child.name !== 'node_modules') directories.push(join(firstPath, child.name))
      }
    }
  }
  const packages: WorkspacePackage[] = []
  for (const directory of directories) {
    try {
      const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')) as {
        name?: unknown
        dependencies?: unknown
        optionalDependencies?: unknown
        peerDependencies?: unknown
      }
      if (typeof manifest.name !== 'string') continue
      const dependencies = new Set<string>()
      for (const field of [manifest.dependencies, manifest.optionalDependencies, manifest.peerDependencies]) {
        if (typeof field !== 'object' || field === null || Array.isArray(field)) continue
        for (const name of Object.keys(field)) dependencies.add(name)
      }
      packages.push({
        directory: toRepoPath(relative(root, directory)),
        name: manifest.name,
        dependencies: [...dependencies].sort(),
      })
    } catch {
      // A deleted or malformed upstream manifest is represented by its path risk.
    }
  }
  return packages.sort((left, right) => left.directory.localeCompare(right.directory))
}

function focusedTestsFor(root: string, path: string): string[] {
  const packageDirectory = path.split('/').slice(0, path.startsWith('packages/') ? 3 : 2).join('/')
  if (packageDirectory === '' || packageDirectory === path) return []
  // The analyzer does not expand the entire tree for every path. The stable
  // package-relative selector is consumed by the gate runner later.
  void root
  return [`${packageDirectory}/tests`]
}

function dependentsForPath(path: string, packages: readonly WorkspacePackage[]): string[] {
  const packageDirectory = packages
    .filter(pkg => path === pkg.directory || path.startsWith(`${pkg.directory}/`))
    .sort((left, right) => right.directory.length - left.directory.length)[0]
  return packageDirectory === undefined ? [] : [packageDirectory.name]
}

function countStatuses(changes: readonly { readonly status: string }[]): {
  readonly added: number
  readonly deleted: number
  readonly modified: number
  readonly renamed: number
} {
  return {
    added: changes.filter(change => change.status.startsWith('A')).length,
    deleted: changes.filter(change => change.status.startsWith('D')).length,
    modified: changes.filter(change => change.status.startsWith('M')).length,
    renamed: changes.filter(change => change.status.startsWith('R')).length,
  }
}

function pathMatches(path: string, prefix: string): boolean {
  const normalized = prefix.replace(/\/\*\*?$/u, '').replace(/\/+$/u, '')
  return path === normalized || path.startsWith(`${normalized}/`)
}

function ledgerPathPrefix(path: string): string {
  return path.replace(/\/\*\*?$/u, '').replace(/\/+$/u, '')
}

function severityRank(value: ProtectedPathEntry['severity']): number {
  return value === 'critical' ? 2 : 1
}

function toRepoPath(path: string): string {
  return path.split('\\').join('/')
}
