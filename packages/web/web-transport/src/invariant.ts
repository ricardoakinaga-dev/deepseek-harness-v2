/** Package-owned invariant companion for `@deepseek-ai/dsh-web-transport`. @module @deepseek-ai/dsh-web-transport/invariant */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-web-transport'

/** Cordis companion plugin name. */
export const name = 'web-transport-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** No runtime invariant: the contract has no mutable runtime data; transport behavior belongs to its provider tests. */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. @param ctx - context with the invariant service. @returns the registration disposer. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
