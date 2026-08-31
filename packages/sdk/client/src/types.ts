/**
 * Types for the TypeScript SDK client: launch options, notification shapes,
 * and owned activity results.
 *
 * @module @deepseek-ai/dsh-sdk-client/types
 */

import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** One server-to-client notification as received off the wire. */
export interface HarnessNotification {
  /** The JSON-RPC notification method name. */
  method: string
  /** The raw params object; see `HarnessSdkNotificationMap` for the shapes per method. */
  params: Record<string, unknown>
}

/** Predicate deciding whether a subscription receives a notification. */
export type NotificationFilter = (notification: HarnessNotification) => boolean

/** Launch and timeout options for {@link HarnessClient}. */
export interface HarnessClientOptions {
  /** The runtime executable (the `dsh-jsonrpc-agent` bin, a packaged exe, or `node`). */
  command: string
  /** Arguments passed to {@link command}. */
  args?: string[]
  /** Working directory for the runtime process itself. */
  cwd?: string
  /**
   * The complete child environment. `undefined` inherits the parent env
   * verbatim; passing an object replaces it entirely, so callers own
   * credential policy (see `scrubbedParentEnv` in `@deepseek-ai/dsh-subprocess`
   * for the shared scrub-then-merge base).
   */
  env?: NodeJS.ProcessEnv
  /** Per-request timeout (ms); `undefined` waits indefinitely (a turn can legitimately run long). */
  requestTimeoutMs?: number
  /** Bound (ms) on the protocol `shutdown` exchange inside `close()` (default 1000). */
  shutdownTimeoutMs?: number
  /** Grace (ms) for the runtime's stdin-EOF quiesce during `close()` (default 6000). */
  disposeEofGraceMs?: number
  /** Termination confirmation window (ms) after SIGTERM/SIGKILL during `close()` (default 3000). */
  disposeGraceMs?: number
}

/** Options for the high-level {@link DeepSeekHarness} wrapper. */
export interface DeepSeekHarnessOptions {
  /** Launch spec for the runtime subprocess (command, args, cwd, env, timeouts). */
  launch: HarnessClientOptions
  /** Workspace cwd recorded on every SDK-created session (default: the launch cwd, else `process.cwd()`). */
  cwd?: string
  /** Provider route for SDK-created agents (default `deepseek-official`). */
  provider?: string
  /** Model for SDK-created agents (default `deepseek-v4-flash`). */
  model?: string
  /** Maximum output tokens for each conversation-model request. */
  maxTokens?: number
}

/** Terminal status projected from the durable quality event stream. */
export type RunQualityStatus = 'not-run' | 'incomplete' | 'inconclusive' | 'complete'

/** One quality run projected for an SDK caller without exposing the full ledger. */
export interface RunQualityProjection {
  /** Whether this run has an authoritative, usable terminal state. */
  status: Exclude<RunQualityStatus, 'not-run'>
  /** Durable quality-run identity. */
  runId: string
  /** Last durable arbiter verdict, when arbitration has been recorded. */
  verdict: 'PASS' | 'CONDITIONAL_PASS' | 'FAIL' | 'BLOCKED' | 'INCONCLUSIVE' | null
  /** Last durable quality score, when arbitration has been recorded. */
  qualityScore: number | null
  /** Last durable evidence coverage, when arbitration has been recorded. */
  evidenceCoverage: number | null
  /** Blockers recorded by the arbiter. */
  blockers: string[]
  /** Number of evidence records marked stale in the projected stream. */
  staleEvidenceCount: number
  /** Number of currently open conflicts in the projected stream. */
  openConflictCount: number
  /** Formal durable stop reason, when the run has stopped. */
  stopReason: string | null
  /** Whether a durable completion attestation was observed. */
  attestationPresent: boolean
}

/** Compact quality scorecard attached to every SDK run result. */
export interface RunQualitySummary {
  /** Aggregate status across the runs observed in this activity interval. */
  status: RunQualityStatus
  /** Quality runs in durable event order. */
  runs: RunQualityProjection[]
}

/** One owned session activity interval, from enqueue receipt through idle. */
export interface RunResult {
  /** The session the activity ran on. */
  sessionId: string
  /** Concatenated text of the interval's last assistant message (empty when none). */
  finalResponse: string
  /** Every `session.event` payload for the root session, in wire order. */
  events: SessionEvent[]
  /** Every notification for the root session and discovered descendants, in wire order. */
  notifications: HarnessNotification[]
  /** Quality scorecard projected from the root session's durable event stream. */
  quality: RunQualitySummary
}

/** Re-exported content-block alias so SDK callers need no extra import. */
export type { ContentBlock }
