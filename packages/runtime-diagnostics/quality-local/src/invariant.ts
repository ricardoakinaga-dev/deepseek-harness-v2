/** Package-owned invariant companion for `@deepseek-ai/dsh-quality-local`. */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-quality-local'

/** Cordis companion plugin name. */
export const name = 'quality-local-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** The provider's event-fold relation is exercised through its focused replay tests. */
const install: InvariantInstaller = () => {
  // No runtime invariant: provider relations are checked while replaying the quality event log.
}

/** Register the package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
