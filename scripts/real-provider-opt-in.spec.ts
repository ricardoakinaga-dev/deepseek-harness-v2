import { afterEach, describe, expect, it } from 'vitest'
import { enforceRealProviderOptIn, REAL_PROVIDER_OPT_IN } from './real-provider-opt-in.ts'

const originalKey = process.env.DEEPSEEK_API_KEY
const originalOptIn = process.env[REAL_PROVIDER_OPT_IN]

afterEach(() => {
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
  else process.env.DEEPSEEK_API_KEY = originalKey
  if (originalOptIn === undefined) delete process.env.DSH_REAL_PROVIDER_TESTS
  else process.env[REAL_PROVIDER_OPT_IN] = originalOptIn
})

describe('real provider opt-in', () => {
  it('removes a credential when the explicit opt-in is absent', () => {
    process.env.DEEPSEEK_API_KEY = 'test-key'
    delete process.env.DSH_REAL_PROVIDER_TESTS

    enforceRealProviderOptIn()

    expect(process.env.DEEPSEEK_API_KEY).toBeUndefined()
  })

  it('preserves a usable credential only with the exact opt-in', () => {
    process.env.DEEPSEEK_API_KEY = 'test-key'
    process.env[REAL_PROVIDER_OPT_IN] = '1'

    enforceRealProviderOptIn()

    expect(process.env.DEEPSEEK_API_KEY).toBe('test-key')
  })

  it('removes blank or whitespace-containing credentials even when opted in', () => {
    process.env[REAL_PROVIDER_OPT_IN] = '1'
    for (const key of ['', '   ', 'test\nkey']) {
      process.env.DEEPSEEK_API_KEY = key

      enforceRealProviderOptIn()

      expect(process.env.DEEPSEEK_API_KEY).toBeUndefined()
    }
  })
})
