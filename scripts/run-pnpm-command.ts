import { spawnSync } from 'node:child_process'
import { pnpmInvocation } from './pnpm-invocation.ts'

/**
 * Run one pnpm command from a repository script and inherit its output.
 *
 * @param root Repository directory used as the child working directory.
 * @param prefix Prefix used for the orchestration log line.
 * @param label Human-readable step name.
 * @param args pnpm arguments, including the command to run.
 * @param env Environment passed to the child process.
 * @returns The child process exit status, or `1` when no status is available.
 */
export function runPnpmCommand(
  root: string,
  prefix: string,
  label: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): number {
  console.log(`${prefix}: ${label}`)
  const invocation = pnpmInvocation(args)
  const result = spawnSync(invocation.command, invocation.args, { cwd: root, env, stdio: 'inherit' })
  if (result.error !== undefined) throw result.error
  return result.status ?? 1
}
