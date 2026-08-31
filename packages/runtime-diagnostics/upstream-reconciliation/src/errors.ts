/** Stable typed failures raised by the upstream reconciliation engine. */

/** Machine-readable reconciliation error code. */
export type UpdateV2ErrorCode =
  | 'UPSTREAM_CONFIG_INVALID'
  | 'UPSTREAM_BASE_REQUIRED'
  | 'UPSTREAM_DIRTY_WORKTREE'
  | 'UPSTREAM_LOCK_HELD'
  | 'UPSTREAM_INVALID_INPUT'
  | 'UPSTREAM_GIT_FAILURE'
  | 'UPSTREAM_CRITICAL_FINDING'
  | 'UPSTREAM_CONFLICT'
  | 'UPSTREAM_STALE'
  | 'UPSTREAM_NOT_VERIFIED'
  | 'UPSTREAM_NOT_FOUND'
  | 'UPSTREAM_GATE_FAILED'
  | 'UPSTREAM_ROLLBACK_CONFLICT'
  | 'UPSTREAM_HISTORY_DIVERGED'

/** Error carrying a stable reconciliation code and structured context. */
export class UpdateV2Error extends Error {
  /** Stable machine-readable code. */
  readonly code: UpdateV2ErrorCode
  /** Optional structured facts safe to render as JSON. */
  readonly details: Readonly<Record<string, string | number | boolean | null>>

  /**
   * Create a typed reconciliation error.
   * @param code - stable failure code.
   * @param message - operator-facing explanation.
   * @param details - non-secret structured context.
   * @param cause - lower-level failure, when present.
   */
  constructor(
    code: UpdateV2ErrorCode,
    message: string,
    details: Readonly<Record<string, string | number | boolean | null>> = {},
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'UpdateV2Error'
    this.code = code
    this.details = details
  }
}
