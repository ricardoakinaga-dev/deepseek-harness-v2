/** Stable exit codes for the operational dsh command family. */

import type { UpdateV2ErrorCode } from '@deepseek-ai/dsh-upstream-reconciliation'

/**
 * Exit-code categories emitted by the CLI-owned command surfaces.
 *
 * The numeric values are part of the automation interface. The legacy plugin
 * package-manager forwarder is the one exception: it propagates pnpm's exit
 * code because pnpm owns that operation.
 */
export const CLI_EXIT_CODES = {
  /** The command completed successfully. */
  success: 0,
  /** The command line did not match a supported invocation. */
  usage: 2,
  /** A local profile or configuration document is unusable. */
  configuration: 3,
  /** The requested data or input failed validation. */
  validation: 4,
  /** The current user cannot perform the requested filesystem operation. */
  permission: 5,
  /** A required provider could not be loaded or queried. */
  provider: 6,
  /** An unexpected runtime failure occurred. */
  runtime: 7,
  /** The operation is rejected by a security or capability policy. */
  security: 8,
  /** The requested profile, plugin, skill, preset, or session is absent. */
  notFound: 9,
} as const

/** A CLI exit-code category. */
export type CliExitCategory = keyof typeof CLI_EXIT_CODES

/** CLI-owned exit-code mapping for typed upstream reconciliation failures. */
export const UPDATE_V2_EXIT_CODES: Readonly<Record<UpdateV2ErrorCode, number>> = {
  UPSTREAM_CONFIG_INVALID: CLI_EXIT_CODES.configuration,
  UPSTREAM_BASE_REQUIRED: CLI_EXIT_CODES.validation,
  UPSTREAM_DIRTY_WORKTREE: CLI_EXIT_CODES.validation,
  UPSTREAM_LOCK_HELD: CLI_EXIT_CODES.validation,
  UPSTREAM_INVALID_INPUT: CLI_EXIT_CODES.validation,
  UPSTREAM_GIT_FAILURE: CLI_EXIT_CODES.provider,
  UPSTREAM_CRITICAL_FINDING: CLI_EXIT_CODES.security,
  UPSTREAM_CONFLICT: CLI_EXIT_CODES.validation,
  UPSTREAM_STALE: CLI_EXIT_CODES.validation,
  UPSTREAM_NOT_VERIFIED: CLI_EXIT_CODES.validation,
  UPSTREAM_NOT_FOUND: CLI_EXIT_CODES.notFound,
  UPSTREAM_GATE_FAILED: CLI_EXIT_CODES.validation,
  UPSTREAM_ROLLBACK_CONFLICT: CLI_EXIT_CODES.validation,
  UPSTREAM_HISTORY_DIVERGED: CLI_EXIT_CODES.validation,
}

interface ErrorLike {
  code?: unknown
  name?: unknown
  message?: unknown
}

function errorLike(error: unknown): ErrorLike {
  return typeof error === 'object' && error !== null ? error : {}
}

/**
 * Classify an operational error when the owning operation did not provide a
 * more precise category.
 * @param error - the thrown operation error.
 * @param fallback - category used when no stable classifier applies.
 * @returns the stable process exit code.
 */
export function classifyCliError(error: unknown, fallback: CliExitCategory = 'runtime'): number {
  const value = errorLike(error)
  const code = typeof value.code === 'string' ? value.code : ''
  if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'NOT_FOUND') return CLI_EXIT_CODES.notFound
  if (code === 'EACCES' || code === 'EPERM' || code === 'PERMISSION_DENIED') return CLI_EXIT_CODES.permission
  if (code === 'PROVIDER_UNAVAILABLE' || code === 'PROVIDER_ERROR') return CLI_EXIT_CODES.provider

  const name = typeof value.name === 'string' ? value.name : ''
  if (name === 'UnknownPresetError') return CLI_EXIT_CODES.notFound

  const message = typeof value.message === 'string' ? value.message.toLowerCase() : String(error).toLowerCase()
  if (message.includes('permission denied') || message.includes('cannot be written') || message.includes('not writable')) {
    return CLI_EXIT_CODES.permission
  }
  if (message.includes('provider') && (message.includes('unavailable') || message.includes('failed'))) {
    return CLI_EXIT_CODES.provider
  }
  if (message.includes('does not exist') || message.includes('not found') || message.includes('unknown ')) {
    return CLI_EXIT_CODES.notFound
  }
  if (message.includes('invalid') || message.includes('malformed') || message.includes('must be ')
    || message.includes('cannot be parsed') || message.includes('cannot parse')
    || message.includes('does not expose') || message.includes('refus')) {
    return CLI_EXIT_CODES.validation
  }
  return CLI_EXIT_CODES[fallback]
}

/**
 * Return a safe message for a CLI diagnostic without leaking an unknown value.
 * @param error - the thrown operation error.
 * @returns the human-readable error message.
 */
export function cliErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
