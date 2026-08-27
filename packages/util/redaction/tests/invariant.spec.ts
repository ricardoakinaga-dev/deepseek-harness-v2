import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as RedactionInvariant from '@deepseek-ai/dsh-redaction/invariant'

describe('redaction invariant companion', () => {
  it('registers its explained-empty runtime invariant', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    const fiber = await ctx.plugin(RedactionInvariant)

    expect(() => {
      ctx.invariants.register('@deepseek-ai/dsh-redaction', () => {})
    }).toThrow(/already registered/)
    await fiber.dispose()
    await ctx.fiber.dispose()
  })
})
