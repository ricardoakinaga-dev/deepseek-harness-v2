/** Event-free promise wait for one published one-shot subagent run. */

import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { SubagentError } from './error.ts'
import type { SubagentResult, SubagentRun } from './types.ts'

/** Timeout reason used by {@link awaitAgent}; it is distinct from child failure. */
export const SUBAGENT_WAIT_TIMEOUT = 'SUBAGENT_WAIT_TIMEOUT'

/**
 * Await one published child without polling its identity, session, or status.
 * The run's own promise is the completion subscription; this helper does not
 * dispose the handle because completion and resource quiescence are separate
 * obligations for the holder.
 * @param run - published one-shot run.
 * @param timeoutMs - positive finite wait bound in milliseconds.
 * @param signal - optional cancellation of this wait.
 * @returns the child's terminal result.
 * @throws {@link SubagentError} with `TIMEOUT` or `CANCELLED` for wait control
 *   failures; infrastructure rejection from `run.result` is preserved.
 */
export function awaitAgent(
  run: SubagentRun,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<SubagentResult> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new SubagentError(
      `invalid subagent wait timeout: expected a positive number of milliseconds, got ${JSON.stringify(timeoutMs)}`,
      'INVALID_TIMEOUT',
    )
  }
  if (signal?.aborted) {
    return Promise.reject(new SubagentError('subagent wait aborted', 'CANCELLED'))
  }

  const d = deadline(signal, timeoutMs, SUBAGENT_WAIT_TIMEOUT)
  return new Promise<SubagentResult>((resolve, reject) => {
    let settled = false
    const cleanup = (): void => {
      d.signal.removeEventListener('abort', onAbort)
      d[Symbol.dispose]()
    }
    const settle = (callback: () => void): void => {
      if (settled) return
      settled = true
      cleanup()
      callback()
    }
    const onAbort = (): void => {
      settle(() => {
        if (timeoutOf(d.signal, SUBAGENT_WAIT_TIMEOUT) !== undefined) {
          reject(new SubagentError(`subagent wait timed out after ${timeoutMs}ms`, 'TIMEOUT'))
        } else {
          reject(new SubagentError('subagent wait aborted', 'CANCELLED'))
        }
      })
    }
    d.signal.addEventListener('abort', onAbort, { once: true })
    void run.result.then(
      (result) => {
        settle(() => { resolve(result) })
      },
      (error: unknown) => {
        settle(() => { reject(error instanceof Error ? error : new Error(String(error), { cause: error })) })
      },
    )
  })
}
