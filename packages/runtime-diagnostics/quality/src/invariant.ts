/** Package-owned invariant companion for `@deepseek-ai/dsh-quality`. */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-quality'

/** Cordis companion plugin name. */
export const name = 'quality-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * The quality package owns pure calculators and a service definition; its
 * mutable event relation is validated by the provider's replay tests.
 */
const install: InvariantInstaller = () => {
  // No runtime invariant: this package exports pure rules and an abstract service; the provider folds durable relations.
}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
