import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as ExtensionSecurityInvariant from '@deepseek-ai/dsh-extension-security/invariant'

describe('extension-security invariant companion', () => {
  it('registers its explained-empty runtime invariant', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    const fiber = await ctx.plugin(ExtensionSecurityInvariant)

    expect(() => {
      ctx.invariants.register('@deepseek-ai/dsh-extension-security', () => {})
    }).toThrow(/already registered/)
    await fiber.dispose()
    await ctx.fiber.dispose()
  })
})
