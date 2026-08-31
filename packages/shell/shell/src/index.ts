/**
 * Service Definition for the `ctx.shell` capability seam, covering foreground commands and background process
 * handles. Job ids, ownership, polling, and notices belong to
 * `@deepseek-ai/dsh-jobs`, keeping executors independent of sessions.
 * @module @deepseek-ai/dsh-shell
 */

import { Context, Service } from '@deepseek-ai/cordis'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import type { SandboxMode } from '@deepseek-ai/dsh-sandbox'
import type { ShellExecRequest, ShellExecSpec, ShellProcess, ShellRunResult } from './types.ts'
import type { ExecutionResult } from '@deepseek-ai/dsh-execution-result'

/**
 * Settings namespace of this capability, owned here rather than by either
 * executor family because it names the capability, not an implementation: a
 * host composes exactly one provider of `ctx.shell` (the win32 layer swaps the
 * POSIX rows for the pwsh ones, and mounting both fails loud on a duplicate
 * service registration), so the providers share one namespace without ever
 * registering it twice, and a settings document carried between platforms
 * keeps resolving on both.
 */
export const SHELL_SETTINGS_NAMESPACE = settingsNamespace('shell')

export { DSH_ENV_PREFIX } from './types.ts'
export type {
  ShellExecRequest,
  ShellExecSpec,
  ShellProcess,
  ShellProcessRead,
  ShellProcessStatus,
  ShellRunResult,
  ShellSandboxInfo,
  CollectedOutput,
  DshEnvironment,
  DshEnvironmentKey,
} from './types.ts'

/** Infrastructure failure raised when a foreground shell execution cannot settle normally. */
export class ShellExecutionError extends Error {
  /** Structured facts captured at the failure boundary. */
  readonly execution: ExecutionResult
  /** Node-compatible executable error code, when the provider supplied one. */
  readonly code?: string
  /** Node-compatible errno, when the provider supplied one. */
  readonly errno?: number
  /** Node-compatible executable path, when the provider supplied one. */
  readonly path?: string
  /** Node-compatible syscall description, when the provider supplied one. */
  readonly syscall?: string
  /** Node-compatible argv diagnostics, when the provider supplied them. */
  readonly spawnargs?: readonly string[]

  /**
   * Create an infrastructure error with its structured execution result.
   * @param message - human-readable infrastructure failure.
   * @param execution - normalized execution facts.
   * @param cause - original provider error, when available.
   */
  constructor(message: string, execution: ExecutionResult, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'ShellExecutionError'
    this.execution = execution
    // Keep the structured wrapper observable without breaking the existing
    // spawn-error attribution contract. Sandbox consumers use these exact
    // Node fields to distinguish a runner failure from a caller-owned cwd.
    if (typeof cause === 'object' && cause !== null) {
      const diagnostic = cause as {
        code?: unknown
        errno?: unknown
        path?: unknown
        syscall?: unknown
        spawnargs?: unknown
      }
      if (typeof diagnostic.code === 'string') this.code = diagnostic.code
      if (typeof diagnostic.errno === 'number') this.errno = diagnostic.errno
      if (typeof diagnostic.path === 'string') this.path = diagnostic.path
      if (typeof diagnostic.syscall === 'string') this.syscall = diagnostic.syscall
      if (Array.isArray(diagnostic.spawnargs) && diagnostic.spawnargs.every((arg): arg is string => typeof arg === 'string')) {
        this.spawnargs = [...diagnostic.spawnargs]
      }
    }
  }
}
export { parseExitStatus } from './render.ts'
export type { ParsedExitStatus } from './render.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    shell: ShellExecutor
  }

  interface Events {
    /**
     * Live diagnostic feed for every foreground or background shell settlement.
     * The event is machine-oriented and is not a substitute for model-visible
     * session events; consumers that persist it must bind it to their own log.
     * @param execution - immutable structured lifecycle and semantic facts.
     * @mode emit
     */
    'shell/execution'(execution: ExecutionResult): void
  }
}

/**
 * Abstract bash execution service. Subclass, implement the abstract methods,
 * and load the subclass as a plugin — it registers as `ctx.shell` (one
 * implementation per context; loading a second throws, which is cordis'
 * standard duplicate-service behavior).
 *
 * Implementations must honor these semantics:
 * - {@link run} rejects only for infrastructure failures. Nonzero exits,
 *   timeout kills, and abort kills resolve with a {@link ShellRunResult}.
 * - {@link start} returns immediately; the resolved `timeoutMs` applies to
 *   background processes and is recorded in their execution facts. `done`
 *   settles at process close and never rejects; spawn failures settle as
 *   `killed` with the error on stderr.
 * - {@link ShellProcess.readOutput} is incremental: consecutive reads never
 *   repeat output. Lossy reads report truncation and available spill files.
 * - A still-running background process is stopped and awaited when its
 *   owning composition tears down. With the subprocess seam that
 *   boundary is `ctx.subprocess` disposal, so a background process survives
 *   an executor-only reload.
 */
export abstract class ShellExecutor extends Service {
  constructor(ctx: Context) {
    super(ctx, 'shell')
  }

  /**
   * The sandbox mode this executor applies by default, or `undefined` when it
   * does not sandbox commands.
   * @returns the configured default sandbox mode, when supported.
   */
  get sandboxMode(): SandboxMode | undefined {
    return undefined
  }

  /**
   * Apply implementation-owned defaults and caps to a request before execution.
   * @param request - the caller's request; omitted fields get this
   *   implementation's defaults, capped fields are clamped.
   * @returns the fully-specified spec to hand to {@link run}/{@link start}.
   */
  abstract resolve(request: ShellExecRequest): ShellExecSpec

  /**
   * Run a command in the foreground; resolves when it finishes.
   * @param spec - a resolved spec from {@link resolve}, never a raw request.
   * @returns the outcome; nonzero exits, timeout kills, and abort kills
   *   resolve with a descriptive result rather than reject.
   */
  abstract run(spec: ShellExecSpec): Promise<ShellRunResult>

  /**
   * Start a background process and return its handle immediately.
   * @param spec - a resolved spec from {@link resolve}, never a raw request.
   * @returns the live process handle (reads, kill, quiescence promise).
   */
  abstract start(spec: ShellExecSpec): ShellProcess

  /** Publish a structured shell settlement without allowing observers to alter it. */
  protected publishExecution(execution: ExecutionResult): void {
    try {
      this.ctx.emit('shell/execution', execution)
    } catch (error: unknown) {
      this.ctx.logger.warn(`shell execution observer failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

export default ShellExecutor
