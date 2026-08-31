/**
 * Local Service Provider for the bash capability seam over the subprocess
 * capability seam. Public commands run as `bash -c` in a managed process group spawned
 * through `ctx.subprocess`; subclasses may reuse the same mechanics with an
 * explicit argv. This executor owns command defaulting, deadlines and cause
 * classification, the model-friendly terminal environment, and the model-facing
 * stdout/stderr merge for background reads. Execution policy belongs in
 * `tools/pre-execute` or a sandboxing executor.
 * @module @deepseek-ai/dsh-bash-local
 */

import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { SHELL_SETTINGS_NAMESPACE, ShellExecutionError, ShellExecutor } from '@deepseek-ai/dsh-shell'
import type { ShellExecRequest, ShellExecSpec, ShellProcess, ShellProcessRead, ShellRunResult, CollectedOutput } from '@deepseek-ai/dsh-shell'
import type { SubprocessCollect, SubprocessHandle, SubprocessOutputReader, SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { installSettingsSection } from '@deepseek-ai/dsh-settings'
import { clampTimeout, deadline, MAX_TIMER_DELAY_MS, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { finishExecution, startExecution } from '@deepseek-ai/dsh-execution-result'

/**
 * Model-friendly environment overrides: disable colors, pagers, and
 * interactive terminal features that would garble tool output (the same set
 * Codex hardcodes; Claude Code achieves it via TERM=dumb). Bash-tool policy —
 * merged first into the spawn's explicit env, so a trusted caller's own entry
 * still wins; the subprocess service applies its credential scrub independently.
 */
export const ENV_OVERRIDES = {
  NO_COLOR: '1',
  TERM: 'dumb',
  PAGER: 'cat',
  GIT_PAGER: 'cat',
} as const

/** Default SIGTERM→SIGKILL grace period (the `graceMs` config; matches OpenCode's 3s). */
const DEFAULT_GRACE_MS = 3_000

/** Default per-stream spill cap (the `maxSpillBytes` config). */
const DEFAULT_MAX_SPILL_BYTES = 64 * 1024 * 1024

/** Plugin config (all optional — `static Config` supplies the defaults). */
export interface Config {
  /** Default working directory for commands (default: process.cwd()). */
  cwd?: string
  /** Default foreground timeout in milliseconds. */
  timeoutMs?: number
  /** Upper bound for per-call timeout overrides. */
  maxTimeoutMs?: number
  /** Per-stream in-memory output cap; overflow spills to a temp file. */
  maxOutputBytes?: number
  /** Per-stream spill-file cap; larger streams retain only their in-memory tail. */
  maxSpillBytes?: number
  /** Grace period for kill escalation and inherited pipes; at most `MAX_TIMER_DELAY_MS`. */
  graceMs?: number
}

/** The shape after schemastery applied the defaults (cwd has none). */
type ResolvedConfig = Required<Omit<Config, 'cwd'>> & Pick<Config, 'cwd'>

/** Project a settled collect-mode reader into the final CollectedOutput shape. */
function finalOutput(reader: SubprocessOutputReader): CollectedOutput {
  const read = reader.readFrom(0)
  return {
    text: read.text,
    truncated: read.lossy,
    ...read.spillPath !== undefined ? { spillPath: read.spillPath } : {},
  }
}

interface ExecutionCause {
  timedOut: boolean
  cancelled: boolean
}

interface ExecutionCauseWatch {
  finish(): ExecutionCause
}

/**
 * Observe the first deadline cause until the subprocess tree exits. The
 * subprocess `done` promise may wait for pipe draining, so classifying from
 * the signal after `done` would turn a naturally exited command into a
 * timeout. Tree exit removes the listener before that drain window.
 */
function watchExecutionCause(handle: SubprocessHandle, signal: AbortSignal, timeoutCode: string): ExecutionCauseWatch {
  let finalized = false
  let treeExited = false
  let timedOut = false
  let cancelled = false
  const onAbort = (): void => {
    if (finalized || treeExited) return
    if (timeoutOf(signal, timeoutCode) !== undefined) timedOut = true
    else cancelled = true
  }
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  void handle.waitForExit().then(
    () => {
      treeExited = true
      if (!finalized) signal.removeEventListener('abort', onAbort)
    },
    () => {
      // The settled subprocess outcome remains authoritative when a provider
      // cannot observe tree liveness; finish() still removes this listener.
    },
  )
  return {
    finish: (): ExecutionCause => {
      finalized = true
      signal.removeEventListener('abort', onAbort)
      return { timedOut, cancelled }
    },
  }
}

function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`bash-local: ${name} must be a positive finite number`)
  }
}

/**
 * Reject a resolved section this executor could not run with. The schema
 * expresses neither "positive and finite" nor the timer bound `graceMs` has to
 * fit, so a stored value is refused where it is written instead of failing at
 * the next command.
 * @param config - the resolved section, schema-valid by construction.
 * @throws Error naming the field that cannot be used.
 */
export function assertServiceableBashConfig(config: Config): void {
  const resolved = config as ResolvedConfig
  assertPositiveFinite('timeoutMs', resolved.timeoutMs)
  assertPositiveFinite('maxTimeoutMs', resolved.maxTimeoutMs)
  assertPositiveFinite('maxOutputBytes', resolved.maxOutputBytes)
  assertPositiveFinite('maxSpillBytes', resolved.maxSpillBytes)
  assertPositiveFinite('graceMs', resolved.graceMs)
  if (resolved.graceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`bash-local: graceMs must be no greater than ${MAX_TIMER_DELAY_MS}`)
  }
}

/**
 * Local bash executor over `ctx.subprocess`. Bounded output, spill files, and
 * process-group SIGTERM→SIGKILL escalation are the subprocess service's
 * mechanics; this executor supplies their configured budgets per spawn, so a
 * still-running background process stays managed (killed and joined at
 * composition teardown) even across an executor reload.
 */
export class LocalBashExecutor extends ShellExecutor {
  static inject = ['subprocess']

  static Config: z<Config> = z.object({
    cwd: z.string(),
    timeoutMs: z.number().default(120_000),
    maxTimeoutMs: z.number().default(600_000),
    maxOutputBytes: z.number().default(64_000),
    maxSpillBytes: z.number().default(DEFAULT_MAX_SPILL_BYTES),
    graceMs: z.number().default(DEFAULT_GRACE_MS),
  })

  /** The currently authoritative config: the settings section, or the composition entry. */
  private source: () => ResolvedConfig

  /** Validated config (schemastery applied the defaults before construction). */
  get config(): ResolvedConfig {
    return this.source()
  }

  constructor(ctx: Context, config: Config) {
    super(ctx)
    // Schemastery fills these fields before construction; the type does not encode that step.
    const entry = config as ResolvedConfig
    assertServiceableBashConfig(entry)
    this.source = () => entry
    installSettingsSection(ctx, SHELL_SETTINGS_NAMESPACE, LocalBashExecutor.Config, entry, {
      validate: assertServiceableBashConfig,
      setSource: (current) => {
        this.source = current as () => ResolvedConfig
      },
      // Every field is read through the getter at each command, so nothing
      // derived from the source needs rebuilding when the document changes.
      onChange: () => {},
    })
  }

  /**
   * Resolve a request into a fully-specified spec: fill `workdir` from
   * `config.cwd` (else `process.cwd()`), and `timeoutMs` from
   * `config.timeoutMs`, capped at `config.maxTimeoutMs`. The tool layer calls
   * this before {@link run}/{@link start}, so those methods receive explicit
   * values and never re-default.
   */
  resolve(request: ShellExecRequest): ShellExecSpec {
    const timeoutMs = clampTimeout(
      request.timeoutMs,
      this.config.timeoutMs,
      this.config.maxTimeoutMs,
      'bash-local: request.timeoutMs',
    )
    const stdoutMaxBytes = request.stdoutMaxBytes ?? this.config.maxOutputBytes
    assertPositiveFinite('request.stdoutMaxBytes', stdoutMaxBytes)
    return {
      command: request.command,
      workdir: request.workdir ?? this.config.cwd ?? process.cwd(),
      timeoutMs,
      stdoutMaxBytes,
      ...request.signal ? { signal: request.signal } : {},
      // Carry stdin/ordinary env/trusted dshEnv through verbatim — optional,
      // no config default. The subprocess service owns the scrub and merge order.
      ...request.stdin !== undefined ? { stdin: request.stdin } : {},
      ...request.env !== undefined ? { env: request.env } : {},
      ...request.dshEnv !== undefined ? { dshEnv: request.dshEnv } : {},
      // Carry a sandbox policy through verbatim: this executor never
      // confines, so the field is inert here (the seam contract) — a
      // sandboxing subclass overrides resolve() to stamp its default instead.
      sandboxPolicy: request.sandboxPolicy,
    }
  }

  /** Map one resolved bash spec and explicit argv onto a fully-specified subprocess spawn. */
  // XXX(stateful-shell): evaluate persistent cwd or PTY sessions when workflows require shell state.
  private spawnSpec(
    spec: ShellExecSpec,
    argv: readonly string[],
    stdoutMaxBytes: number,
    signal: AbortSignal | undefined,
  ): SubprocessSpawnSpec {
    const collect = (maxBytes: number): SubprocessCollect =>
      ({ maxBytes, spill: { maxBytes: this.config.maxSpillBytes } })
    return {
      argv,
      cwd: spec.workdir,
      stdio: {
        stdin: spec.stdin !== undefined ? { data: spec.stdin } : 'ignore',
        stdout: collect(stdoutMaxBytes),
        stderr: collect(this.config.maxOutputBytes),
      },
      graceMs: this.config.graceMs,
      signal,
      // One explicit env map for the seam, layered so the trusted dshEnv
      // snapshot beats both the caller's env and the terminal overrides; the
      // subprocess service merges the whole map after its ambient scrub.
      env: { ...ENV_OVERRIDES, ...spec.env, ...spec.dshEnv },
    }
  }

  /** The collect-mode readers the executor itself requested (present by construction). */
  private static collected(handle: SubprocessHandle): { stdout: SubprocessOutputReader; stderr: SubprocessOutputReader } {
    const { stdout, stderr } = handle.collected
    /* v8 ignore start -- collect dispositions expose both readers by the seam contract; defensive. */
    if (stdout === undefined || stderr === undefined) {
      throw new Error('bash-local: subprocess implementation dropped a requested collect stream')
    }
    /* v8 ignore stop */
    return { stdout, stderr }
  }

  async run(spec: ShellExecSpec): Promise<ShellRunResult> {
    return this.runArgv(spec, ['bash', '-c', spec.command])
  }

  /**
   * Run an explicit argv with the foreground lifecycle, environment, output,
   * timeout, and cancellation semantics of this executor. Subclasses use this
   * after replacing the public command's shell argv at an execution boundary.
   * @param spec - resolved execution settings and caller-owned command metadata.
   * @param argv - exact executable and arguments to hand to `ctx.subprocess`.
   * @returns the settled foreground result with collected output and cause facts.
   */
  protected async runArgv(spec: ShellExecSpec, argv: readonly string[]): Promise<ShellRunResult> {
    const executionStart = startExecution('bash')
    // One deadline combines timeout and upstream cancellation; disposal clears its timer.
    using d = deadline(spec.signal, spec.timeoutMs, 'BASH_TIMEOUT')
    try {
      const handle = this.ctx.subprocess.spawn(this.spawnSpec(spec, argv, spec.stdoutMaxBytes, d.signal))
      const cause = watchExecutionCause(handle, d.signal, 'BASH_TIMEOUT')
      const outcome = await handle.done
      const collected = LocalBashExecutor.collected(handle)
      const { timedOut, cancelled } = cause.finish()
      const stdout = finalOutput(collected.stdout)
      const stderr = finalOutput(collected.stderr)
      const execution = finishExecution(executionStart, {
        exitCode: outcome.exitCode,
        // A timeout owns the structured lifecycle cause; the raw termination
        // signal remains available on the foreground result.
        signal: timedOut ? null : outcome.signal,
        timedOut,
        cancelled,
        stdout,
        stderr,
      })
      this.publishExecution(execution)
      return {
        ...outcome,
        timedOut,
        aborted: cancelled,
        timeoutMs: spec.timeoutMs,
        stdout,
        stderr,
        execution,
      }
    } catch (error: unknown) {
      const execution = finishExecution(executionStart, {
        transportStatus: 'failed',
        failureCategory: 'ENVIRONMENT_FAILURE',
      })
      this.publishExecution(execution)
      throw new ShellExecutionError(`bash-local: foreground execution failed before settlement: ${String(error)}`, execution, error)
    }
  }

  start(spec: ShellExecSpec): ShellProcess {
    return this.startArgv(spec, ['bash', '-c', spec.command])
  }

  /**
   * Start an explicit argv with the background lifecycle, environment, output,
   * cancellation, and process-tree ownership semantics of this executor.
   * Subclasses use this after replacing the public command's shell argv at an
   * execution boundary.
   * @param spec - resolved execution settings and caller-owned command metadata.
   * @param argv - exact executable and arguments to hand to `ctx.subprocess`.
   * @returns the live background handle; spawn rejection settles it as killed.
   */
  protected startArgv(spec: ShellExecSpec, argv: readonly string[]): ShellProcess {
    const executionStart = startExecution('bash')
    // Background runs own their deadline until settlement; callers can still
    // stop them earlier through kill() or spec.signal.
    const d = deadline(spec.signal, spec.timeoutMs, 'BASH_TIMEOUT')
    let running: SubprocessHandle
    let collected: { stdout: SubprocessOutputReader; stderr: SubprocessOutputReader }
    try {
      running = this.ctx.subprocess.spawn(this.spawnSpec(spec, argv, this.config.maxOutputBytes, d.signal))
      collected = LocalBashExecutor.collected(running)
    } catch (error: unknown) {
      d[Symbol.dispose]()
      const note = `spawn failed: ${String(error)}`
      const cancelled = spec.signal?.aborted === true
      const execution = finishExecution(executionStart, {
        transportStatus: 'failed',
        cancelled,
        failureCategory: cancelled ? 'CANCELLED' : 'ENVIRONMENT_FAILURE',
        stderr: note,
      })
      this.publishExecution(execution)
      let resolveDone!: () => void
      const done = new Promise<void>((resolve) => { resolveDone = resolve })
      let consumed = false
      const proc: ShellProcess = {
        status: 'killed',
        exitCode: null,
        signal: null,
        execution,
        done,
        readOutput: (): ShellProcessRead => {
          if (consumed) return { delta: '', lossy: false }
          consumed = true
          return { delta: `[stderr]\n${note}`, lossy: false }
        },
        kill: (): boolean => false,
      }
      queueMicrotask(() => {
        try {
          this.onProcessDone(proc, note, true, error)
        } catch (hookError: unknown) {
          this.ctx.logger.warn(`bash-local: spawn-failure settlement hook failed: ${hookError instanceof Error ? hookError.message : String(hookError)}`)
        } finally {
          resolveDone()
        }
      })
      return proc
    }
    const cause = watchExecutionCause(running, d.signal, 'BASH_TIMEOUT')

    // A spawn failure produces no process output, so the subprocess service has nothing
    // to buffer; the note is delivered exactly once through the read path.
    let spawnFailureNote: string | undefined
    const consumeSpawnFailure = (): string => {
      const note = spawnFailureNote ?? ''
      spawnFailureNote = undefined
      return note
    }

    let stdoutOffset = 0
    let stderrOffset = 0
    let cancelRequested = false
    const proc: ShellProcess = {
      status: 'running',
      exitCode: null,
      signal: null,
      done: running.done.then((outcome) => {
        try {
          const observed = cause.finish()
          const timedOut = observed.timedOut
          const cancelled = !timedOut && (observed.cancelled || cancelRequested || spec.signal?.aborted === true)
          // Any signal termination is killed, including a command signaling itself.
          if (proc.status === 'running') {
            proc.status = timedOut || cancelled || outcome.signal !== null ? 'killed' : 'completed'
          }
          proc.exitCode = outcome.exitCode
          proc.signal = outcome.signal
          proc.execution = finishExecution(executionStart, {
            exitCode: outcome.exitCode,
            // A timeout owns the structured lifecycle cause; the raw
            // termination signal remains available on the process handle.
            signal: timedOut ? null : outcome.signal,
            timedOut,
            cancelled,
            stdout: finalOutput(collected.stdout),
            stderr: finalOutput(collected.stderr),
          })
          this.publishExecution(proc.execution)
          this.onProcessDone(proc, collected.stderr.readFrom(0).text, false)
        } finally {
          d[Symbol.dispose]()
        }
      }, (error: unknown) => {
        try {
          cause.finish()
          // Background spawn failures settle as killed and surface through the read path.
          proc.status = 'killed'
          spawnFailureNote = `spawn failed: ${String(error)}`
          proc.execution = finishExecution(executionStart, {
            transportStatus: 'failed',
            failureCategory: 'ENVIRONMENT_FAILURE',
            stderr: spawnFailureNote,
          })
          this.publishExecution(proc.execution)
          this.onProcessDone(proc, spawnFailureNote, true, error)
        } finally {
          d[Symbol.dispose]()
        }
      }),
      readOutput: (): ShellProcessRead => {
        const out = collected.stdout.readFrom(stdoutOffset)
        const err = collected.stderr.readFrom(stderrOffset)
        stdoutOffset = out.nextOffset
        stderrOffset = err.nextOffset

        // A failed spawn never produced process output, so the note and real
        // stderr text are mutually exclusive.
        const errText = err.text.length > 0 ? err.text : consumeSpawnFailure()
        // Single newline between sections: stdout chunks usually end with one
        // already; add it only when missing.
        const separator = out.text.length > 0 && !out.text.endsWith('\n') ? '\n' : ''
        const delta = out.text
          + (errText.length > 0 ? `${separator}[stderr]\n${errText}` : '')
        return {
          delta,
          lossy: out.lossy || err.lossy,
          ...out.spillPath !== undefined ? { stdoutSpillPath: out.spillPath } : {},
          ...err.spillPath !== undefined ? { stderrSpillPath: err.spillPath } : {},
        }
      },
      kill: (): boolean => {
        if (proc.status !== 'running') return false
        cancelRequested = true
        proc.status = 'killed'
        try {
          running.terminate()
        } finally {
          d[Symbol.dispose]()
        }
        return true
      },
    }
    return proc
  }

  /**
   * Settlement hook for subclasses that attach execution facts to a process.
   * Called after exit facts or spawn-failure output are stamped and before
   * {@link ShellProcess.done} resolves. The base implementation is intentionally
   * empty.
   * @param _proc - the settled process handle.
   * @param _stderr - the process's retained stderr tail used by subclasses for settlement classification.
   * @param _spawnFailed - whether the subprocess promise rejected before a process started.
   * @param _spawnError - the original spawn rejection reason, which may itself be undefined.
   */
  protected onProcessDone(_proc: ShellProcess, _stderr: string, _spawnFailed: boolean, _spawnError?: unknown): void {}
}

export default LocalBashExecutor
