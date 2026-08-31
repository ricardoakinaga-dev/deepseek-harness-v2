/** Typed documents and reports owned by the upstream reconciliation engine. */

/** The on-disk schema version for every `.upstream` document. */
export const UPSTREAM_SCHEMA_VERSION = 1 as const

/** Lifecycle states persisted for one reconciliation integration. */
export type IntegrationStatus =
  | 'DISCOVERED'
  | 'ANALYZED'
  | 'PLANNED'
  | 'MERGING'
  | 'CONFLICTED'
  | 'RECONCILED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'STALE'
  | 'PROMOTED'
  | 'ABORTED'

/** Operation selected by `dsh update-v2`. */
export type UpdateV2Operation =
  | 'run'
  | 'status'
  | 'check'
  | 'dry-run'
  | 'report'
  | 'promote'
  | 'abort'
  | 'rollback'
  | 'initialize'
  | 'resume'
  | 'verify-candidate'

/** A configured upstream source and ref. */
export interface UpstreamSource {
  readonly url: string
  readonly ref: string
}

/** Repository-local reconciliation configuration. */
export interface UpdateV2Config {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly repository: string
  readonly branch: string
  readonly remoteName: string
  readonly upstream: UpstreamSource
  readonly stateDirectory: string
  readonly worktreeDirectory: string
  readonly integrationBranchPrefix: string
  readonly protectedPathPolicy: string
  readonly patchLedger: string
  readonly customInvariants: string
  readonly migrations: string
  readonly maxCommandMs: number
  readonly maxAutoRisk: RiskLevel
  readonly validationProfile: string
  readonly promotionPolicy: 'explicit-confirmation'
  readonly autoResolveCategories: readonly PathCategory[]
}

/** Explicit base document; null means that initialization has not happened. */
export interface BaseDocument {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly repository: string
  readonly branch: string
  readonly integratedCommit: string | null
  readonly integratedAt: string | null
  readonly integrationCommit: string | null
  readonly customHeadAtIntegration: string | null
  readonly upstream: UpstreamSource | null
}

/** One invariant or validation command that must remain present and executable. */
export interface CustomInvariantEntry {
  readonly id: string
  readonly description: string
  readonly severity: 'critical' | 'high' | 'medium'
  readonly area: string
  readonly owner: string
  readonly status: 'active' | 'deferred'
  readonly command: readonly string[]
  readonly testFiles: readonly string[]
  readonly protectedPaths: readonly string[]
  readonly critical: boolean
}

/** Machine-readable custom invariant manifest. */
export interface CustomInvariantManifest {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly entries: readonly CustomInvariantEntry[]
}

/** Replacement policy for a path changed by both custom and upstream history. */
export type ReplacementPolicy =
  | 'AUTO_ACCEPT_UPSTREAM'
  | 'ACCEPT_IF_INVARIANTS_PASS'
  | 'MANUAL_RECONCILIATION'
  | 'CUSTOM_AUTHORITATIVE_UNTIL_SUPERSEDED'
  | 'DEPRECATED'

/** One deliberate custom patch policy. */
export interface PatchLedgerEntry {
  readonly id: string
  readonly title: string
  readonly area: string
  readonly description: string
  readonly paths: readonly string[]
  readonly introducedAt: string
  readonly upstreamBase: string | null
  readonly relatedInvariants: readonly string[]
  readonly tests: readonly string[]
  readonly replacementPolicy: ReplacementPolicy
  readonly status: 'active' | 'partially-upstreamed' | 'fully-upstreamed' | 'deprecated'
}

/** Durable patch ledger. */
export interface PatchLedger {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly entries: readonly PatchLedgerEntry[]
}

/** Severity used by protected-path policy. */
export type ProtectedPathSeverity = 'critical' | 'high'

/** One protected path prefix that cannot receive an implicit resolution. */
export interface ProtectedPathEntry {
  readonly prefix: string
  readonly severity: ProtectedPathSeverity
  readonly reason: string
}

/** Durable protected-path policy. */
export interface ProtectedPathPolicy {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly entries: readonly ProtectedPathEntry[]
}

/** Migration rule attached to a durable schema change. */
export interface MigrationEntry {
  readonly id: string
  readonly paths: readonly string[]
  readonly required: boolean
  readonly notes: string
}

/** Durable migration manifest. */
export interface MigrationManifest {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly entries: readonly MigrationEntry[]
}

/** A changed path as classified by the analyzer. */
export interface ChangedPathReport {
  readonly path: string
  readonly oldPath: string | null
  readonly status: string
  readonly similarity: number | null
  readonly category: PathCategory
  readonly risk: RiskLevel
  readonly reasons: readonly string[]
  readonly customChanged: boolean
  readonly upstreamChanged: boolean
  readonly overlap: OverlapKind
  readonly protectedSeverity: ProtectedPathSeverity | null
  readonly tests: readonly string[]
  readonly dependents: readonly string[]
}

/** Classification used for impact and gate selection. */
export type PathCategory =
  | 'BUILD'
  | 'TOOLING'
  | 'DEPENDENCIES'
  | 'TYPES'
  | 'PUBLIC_API'
  | 'SESSION'
  | 'PERSISTENCE'
  | 'AGENT_LOOP'
  | 'COMPACTION'
  | 'SANDBOX'
  | 'SECURITY'
  | 'WORKFLOW'
  | 'PROVIDER'
  | 'CLI'
  | 'WEB'
  | 'DOCS'
  | 'TESTS'
  | 'RELEASE'
  | 'SCHEMA'
  | 'OTHER'

/** Deterministic risk level for one changed path or report. */
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

/** Why a path is shared by custom and upstream history. */
export type OverlapKind = 'NONE' | 'PATH' | 'SEMANTIC'

/** Exact target commit fetched from the configured source. */
export interface FetchedTarget extends UpstreamSource {
  readonly commit: string
  readonly fetchedAt: string
}

/** Commit relationship and changed-file counts. */
export interface DeltaSummary {
  readonly customHead: string
  readonly upstreamHead: string
  readonly comparisonBase: string
  readonly integratedBase: string | null
  readonly baseIsIntegrated: boolean
  readonly customOnlyCommits: number
  readonly upstreamOnlyCommits: number
  readonly customChangedFiles: number
  readonly upstreamChangedFiles: number
  readonly overlappingFiles: number
  readonly upstreamAdded: number
  readonly upstreamDeleted: number
  readonly upstreamModified: number
  readonly upstreamRenamed: number
}

/** Package graph and affected test impact. */
export interface ImpactReport {
  readonly affectedPackages: readonly string[]
  readonly downstreamPackages: readonly string[]
  readonly publicApiPaths: readonly string[]
  readonly durableSchemaPaths: readonly string[]
  readonly migrationRequired: boolean
  readonly focusedTests: readonly string[]
}

/** Aggregate risk with stable reasons. */
export interface RiskSummary {
  readonly level: RiskLevel
  readonly reasons: readonly string[]
  readonly criticalPaths: readonly string[]
  readonly highPaths: readonly string[]
  readonly semanticOverlaps: readonly string[]
}

/** Complete analysis report persisted before a candidate can exist. */
export interface AnalysisReport {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly integrationId: string
  readonly generatedAt: string
  /** Cache identity derived from exact commits and policy documents. */
  readonly cacheKey: string
  readonly repositoryRoot: string
  readonly source: FetchedTarget
  readonly delta: DeltaSummary
  readonly impact: ImpactReport
  readonly risk: RiskSummary
  readonly paths: readonly ChangedPathReport[]
  readonly customOnlyPaths: readonly string[]
  readonly upstreamOnlyPaths: readonly string[]
  readonly waves: readonly IntegrationWave[]
  readonly initializationRequired: boolean
  readonly mergeSimulation: MergeSimulation | null
}

/** One deterministic subsystem wave for a large upstream delta. */
export interface IntegrationWave {
  readonly id: string
  readonly label: string
  readonly categories: readonly PathCategory[]
  readonly paths: readonly string[]
  readonly risk: RiskLevel
  readonly requiredGates: readonly GateLayer[]
}

/** Result of Git's non-mutating merge-tree simulation. */
export interface MergeSimulation {
  readonly clean: boolean
  readonly output: string
  readonly conflictedPaths: readonly string[]
}

/** One validation command result. */
export interface GateResult {
  readonly layer: GateLayer
  readonly id: string
  readonly command: readonly string[]
  readonly status: 'PASS' | 'FAIL' | 'MISSING'
  readonly exitCode: number | null
  readonly durationMs: number
  readonly stdout: string
  readonly stderr: string
}

/** Validation layer from repository integrity through Linux-specific checks. */
export type GateLayer = 'G0' | 'G1' | 'G2' | 'G3' | 'G4' | 'G5'

/** Layered validation result. */
export interface ValidationReport {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly generatedAt: string
  readonly candidateCommit: string
  readonly gates: readonly GateResult[]
  readonly passed: boolean
}

/** Evidence manifest binding all inputs that can make a candidate stale. */
export interface EvidenceManifest {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly integrationId: string
  readonly generatedAt: string
  readonly customHead: string
  readonly baseCommit: string | null
  readonly upstream: FetchedTarget
  readonly candidateMergeCommit: string | null
  readonly candidateCommit: string | null
  readonly configDigest: string
  readonly invariantDigest: string
  readonly ledgerDigest: string
  readonly protectedPathsDigest: string
  readonly migrationsDigest: string
  readonly analysisDigest: string
  readonly validationDigest: string | null
  readonly toolchain: ToolchainIdentity
}

/** Toolchain identity recorded with evidence. */
export interface ToolchainIdentity {
  readonly node: string
  readonly git: string
  readonly platform: string
  readonly packageManager: string
}

/** Durable integration record. */
export interface IntegrationState {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly integrationId: string | null
  readonly status: IntegrationStatus
  readonly customHead: string | null
  readonly baseCommit: string | null
  readonly upstream: FetchedTarget | null
  readonly mergeBase: string | null
  readonly candidateBranch: string | null
  readonly candidateWorktree: string | null
  readonly candidateMergeCommit: string | null
  readonly candidateCommit: string | null
  readonly evidenceDirectory: string | null
  readonly conflicts: readonly string[]
  readonly staleReason: string | null
  readonly updatedAt: string
}

/** Request accepted by the public library entry point. */
export interface UpdateV2Request {
  readonly root?: string
  readonly operation?: UpdateV2Operation
  readonly yes?: boolean
  readonly noInput?: boolean
  readonly upstreamUrl?: string
  readonly upstreamRef?: string
  readonly integrationId?: string
  readonly rollbackRef?: string
}

/** Stable result returned by every public update operation. */
export interface UpdateV2Result {
  readonly schemaVersion: typeof UPSTREAM_SCHEMA_VERSION
  readonly operation: UpdateV2Operation
  readonly status: IntegrationStatus | 'INITIALIZATION_REQUIRED' | 'NO_STATE'
  readonly root: string
  readonly currentHead: string | null
  readonly branch: string | null
  readonly dirty: boolean | null
  /** Latest upstream object known from a persisted fetch, if any. */
  readonly latestKnownUpstream: string | null
  /** Number of commits in the known upstream target that are absent from custom HEAD. */
  readonly commitsBehind: number | null
  /** Whether the known upstream target differs from custom HEAD in an update direction. */
  readonly updateAvailable: boolean | null
  /** Schema version of the custom invariant manifest used by the operation. */
  readonly customInvariantVersion: number | null
  /** Number of active entries in the custom invariant manifest used by the operation. */
  readonly activeInvariantCount: number | null
  readonly message: string
  readonly blocked: boolean
  readonly integrationId: string | null
  readonly report: AnalysisReport | null
  readonly validation: ValidationReport | null
  readonly evidence: EvidenceManifest | null
}
