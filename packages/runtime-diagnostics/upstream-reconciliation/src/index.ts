/**
 * Boot-free, evidence-bound upstream reconciliation for the custom DeepSeek
 * Harness repository. The library separates read-only Git analysis from
 * candidate mutation and exposes no model or profile-boot dependency.
 * @module @deepseek-ai/dsh-upstream-reconciliation
 */

export { UpdateV2Error } from './errors.ts'
export type { UpdateV2ErrorCode } from './errors.ts'
export { runUpdateV2, renderUpdateV2Result } from './lifecycle.ts'
export {
  defaultConfig,
  emptyBase,
  emptyIntegrationState,
  assertNoSymlinkPath,
  assertIntegratedBaseBinding,
  assertUpdateLockOwner,
  loadDocuments,
  overrideConfig,
  resolveRepositoryPath,
  resolveWorktreePath,
  updaterOwnedPaths,
  reconciliationControlPlanePaths,
  reconciliationControlPlaneFiles,
  validateConfig,
  validateSource,
  withUpdateLock,
  writeDefaultDocuments,
} from './state.ts'
export { analysisCacheKey, analyzeDelta, analysisDigest, planIntegrationWaves, renderDeltaMarkdown, renderDivergenceMarkdown } from './analysis.ts'
export type { AnalysisInput } from './analysis.ts'
export { loadAnalysisCache, writeAnalysisCache } from './evidence.ts'
export { runCustomInvariantGates, validateCustomInvariantManifest } from './invariants.ts'
export type { CustomInvariantCheck } from './invariants.ts'
export { repositoryRoot } from './git.ts'
export { runProcess } from './git.ts'
export type {
  AnalysisReport,
  BaseDocument,
  CustomInvariantEntry,
  CustomInvariantManifest,
  DeltaSummary,
  EvidenceManifest,
  FetchedTarget,
  GateLayer,
  GateResult,
  ImpactReport,
  IntegrationWave,
  IntegrationState,
  IntegrationStatus,
  MigrationEntry,
  MigrationManifest,
  OverlapKind,
  PatchLedger,
  PatchLedgerEntry,
  PathCategory,
  ProtectedPathEntry,
  ProtectedPathPolicy,
  ReplacementPolicy,
  RiskLevel,
  RiskSummary,
  ToolchainIdentity,
  UpdateV2Config,
  UpdateV2Operation,
  UpdateV2Request,
  UpdateV2Result,
  UpstreamSource,
  ValidationReport,
} from './types.ts'
