/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-workflow-control-file`.
 * @module @deepseek-ai/dsh-workflow-control-file/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-workflow-control-file'

/** Cordis companion plugin name. */
export const name = 'workflow-control-file-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: file fencing and restart behavior are IO contracts
 * proven by the provider tests; workflow state relationships remain owned by
 * `@deepseek-ai/dsh-workflow`.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
