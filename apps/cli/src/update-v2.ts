/** CLI adapter for the boot-free upstream reconciliation service. */

import {
  runUpdateV2,
  renderUpdateV2Result,
  type UpdateV2Request,
  type UpdateV2Operation,
  type UpdateV2Result,
  UpdateV2Error,
} from '@deepseek-ai/dsh-upstream-reconciliation'
import type { DshInvocation } from './args.ts'
import { cliErrorMessage, CLI_EXIT_CODES, UPDATE_V2_EXIT_CODES, type CliExitCategory } from './exit-codes.ts'

type UpdateV2Invocation = Extract<DshInvocation, { mode: 'update-v2' }>

interface UpdateV2ErrorReport {
  schemaVersion: 1
  operation: UpdateV2Operation
  valid: false
  error: {
    category: CliExitCategory
    code: number
    message: string
    domainCode?: string
    details?: Readonly<Record<string, string | number | boolean | null>>
  }
}

function requestFor(invocation: UpdateV2Invocation): UpdateV2Request {
  return {
    operation: invocation.operation,
    ...(invocation.root === undefined ? {} : { root: invocation.root }),
    ...(invocation.upstreamUrl === undefined ? {} : { upstreamUrl: invocation.upstreamUrl }),
    ...(invocation.upstreamRef === undefined ? {} : { upstreamRef: invocation.upstreamRef }),
    ...(invocation.integrationId === undefined ? {} : { integrationId: invocation.integrationId }),
    ...(invocation.rollbackRef === undefined ? {} : { rollbackRef: invocation.rollbackRef }),
    yes: invocation.yes,
    noInput: invocation.noInput,
  }
}

function categoryForCode(code: number): CliExitCategory {
  for (const [category, value] of Object.entries(CLI_EXIT_CODES) as Array<[CliExitCategory, number]>) {
    if (value === code) return category
  }
  return 'runtime'
}

function resultExitCode(result: UpdateV2Result): number {
  if (!result.blocked) return CLI_EXIT_CODES.success
  if (result.status === 'REJECTED' || result.report?.risk.level === 'CRITICAL') return CLI_EXIT_CODES.security
  return CLI_EXIT_CODES.validation
}

function errorExitCode(error: unknown): number {
  if (error instanceof UpdateV2Error) return UPDATE_V2_EXIT_CODES[error.code]
  return CLI_EXIT_CODES.runtime
}

function writeError(invocation: UpdateV2Invocation, error: unknown): number {
  const code = errorExitCode(error)
  const message = cliErrorMessage(error)
  if (invocation.json) {
    const report: UpdateV2ErrorReport = {
      schemaVersion: 1,
      operation: invocation.operation,
      valid: false,
      error: {
        category: categoryForCode(code),
        code,
        message,
        ...(error instanceof UpdateV2Error ? { domainCode: error.code, details: error.details } : {}),
      },
    }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } else {
    process.stderr.write(`dsh update-v2: ${message}\n`)
  }
  return code
}

/** Execute one parsed `dsh update-v2` invocation and return its CLI code. */
export async function runUpdateV2Command(invocation: UpdateV2Invocation): Promise<number> {
  try {
    const result = await runUpdateV2(requestFor(invocation))
    if (invocation.json) process.stdout.write(`${JSON.stringify(result)}\n`)
    else process.stdout.write(renderUpdateV2Result(result))
    return resultExitCode(result)
  } catch (error) {
    return writeError(invocation, error)
  }
}
