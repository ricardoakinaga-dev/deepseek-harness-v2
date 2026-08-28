/** Package-owned invariant companion for `@deepseek-ai/dsh-redaction`. @module @deepseek-ai/dsh-redaction/invariant */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-redaction'

/** Cordis companion plugin name. */
export const name = 'redaction-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** No runtime invariant: this pure utility's recursive value transformation is covered by unit tests. */
const install: InvariantInstaller = () => {}

/** Register the package's invariant companion. @param ctx - context with the invariant service. @returns the registration disposer. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
