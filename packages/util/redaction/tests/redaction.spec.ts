import { describe, expect, it } from 'vitest'
import {
  REDACTED_JSON_OBJECT,
  REDACTED_VALUE,
  redactJsonObject,
  redactJsonObjectText,
  redactSensitiveText,
  redactSensitiveValue,
} from '@deepseek-ai/dsh-redaction'

describe('redaction', () => {
  it('redacts credential keys recursively while retaining ordinary fields', () => {
    expect(redactSensitiveValue({
      query: 'find docs',
      api_key: 'fixture-secret',
      nested: { refreshToken: 'fixture-refresh', count: 2 },
      values: [{ password: 'fixture-password' }],
    })).toEqual({
      query: 'find docs',
      api_key: REDACTED_VALUE,
      nested: { refreshToken: REDACTED_VALUE, count: 2 },
      values: [{ password: REDACTED_VALUE }],
    })
  })

  it('scrubs labeled text, URL query credentials, and JWTs', () => {
    const text = 'authorization: Bearer bearer-secret api_key=fixture-secret https://x.test/?token=url-secret eyJabcdefghijk.abcdefghijk.abcdefghijk'
    const redacted = redactSensitiveText(text)
    expect(redacted).not.toContain('bearer-secret')
    expect(redacted).not.toContain('fixture-secret')
    expect(redacted).not.toContain('url-secret')
    expect(redacted).not.toContain('eyJabcdefghijk')
  })

  it('keeps producer redaction markers stable and serializes deep objects iteratively', () => {
    expect(redactSensitiveText('https://x.test/?token=REDACTED')).toBe('https://x.test/?token=[REDACTED]')
    let nested: unknown = 'leaf'
    for (let index = 0; index < 5_000; index++) nested = [nested]
    const logged = redactJsonObject({ nested, url: 'https://x.test/?token=REDACTED' })
    expect(logged).toContain('"url":"https://x.test/?token=[REDACTED]"')
    expect(logged).toContain('"leaf"')
  })

  it('covers already-safe headers, encoded markers, scalar leaves, and root arrays', () => {
    expect(redactSensitiveText(
      'authorization: Bearer [REDACTED] token=%5BREDACTED%5D secret=%',
    )).toBe('authorization: Bearer [REDACTED] token=%5BREDACTED%5D secret=[REDACTED]')
    expect(redactSensitiveValue(undefined)).toBe(REDACTED_VALUE)
    expect(redactSensitiveValue([false])).toEqual([false])
    expect(redactJsonObject({
      nothing: null,
      disabled: false,
      finite: 1,
      overflow: Number.POSITIVE_INFINITY,
      values: [1, 2],
    })).toBe('{"nothing":null,"disabled":false,"finite":1,"overflow":null,"values":[1,2]}')
  })

  it('fails closed for malformed or non-object durable projections', () => {
    expect(redactJsonObjectText('not-json')).toBe(REDACTED_JSON_OBJECT)
    expect(redactJsonObjectText('[]')).toBe(REDACTED_JSON_OBJECT)
    expect(redactJsonObject('[]')).toBe(REDACTED_JSON_OBJECT)
    expect(redactJsonObject({ token: 'secret', safe: true })).toBe('{"token":"[REDACTED]","safe":true}')
  })

  it('preserves safe JSON formatting but canonicalizes duplicate sensitive keys', () => {
    const safe = '{ "command": "echo ok", "description": "safe" }'
    expect(redactJsonObjectText(safe)).toBe(safe)
    expect(redactJsonObjectText('{"token":"secret","token":"safe"}'))
      .toBe('{"token":"[REDACTED]"}')
  })

  it('does not throw on cyclic diagnostics', () => {
    const value: Record<string, unknown> = { safe: true }
    value.self = value
    expect(redactSensitiveValue(value)).toEqual({ safe: true, self: REDACTED_VALUE })
  })
})
