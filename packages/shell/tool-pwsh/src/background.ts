/**
 * Generic-task adaptation for background pwsh process handles — the shell-agnostic
 * twin of `dsh-tool-bash`'s background adaptation.
 *
 * @module @deepseek-ai/dsh-tool-pwsh/background
 */

import type { ShellProcess } from '@deepseek-ai/dsh-shell'
import type { JobOutcome } from '@deepseek-ai/dsh-jobs'

/* jscpd:ignore-start -- deliberate twin of dsh-tool-bash/background.ts (Agent Note). */

/**
 * Map a settled background process onto the generic task-outcome vocabulary:
 * `killed` stays `killed` (detail: the signal when one is known), everything
 * else is `completed` with the exit code as detail. A nonzero command exit is
 * reported, not failed, exactly like the foreground rendering.
 * @param proc - the settled process handle.
 * @returns the outcome for the `ctx.jobs` registration.
 */
export function processOutcome(proc: ShellProcess): JobOutcome {
  if (proc.execution?.executionStatus === 'transport-failed') {
    return {
      status: 'failed',
      detail: proc.execution.failureCategory === null
        ? 'execution transport failed'
        : `execution: ${proc.execution.failureCategory}`,
      execution: proc.execution,
    }
  }
  if (proc.status === 'killed') {
    return {
      status: 'killed',
      detail: proc.signal !== null ? `signal: ${proc.signal}` : 'killed before exit',
      ...proc.execution === undefined ? {} : { execution: proc.execution },
    }
  }
  return {
    status: 'completed',
    detail: `exit code: ${proc.exitCode ?? 0}`,
    ...proc.execution === undefined ? {} : { execution: proc.execution },
  }
}
/* jscpd:ignore-end */
