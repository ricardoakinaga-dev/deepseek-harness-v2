import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { AddressInfo } from 'node:net'
import type { LookupAddress, LookupOptions } from 'node:dns'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import { HttpFetchProvider, LOCAL_FETCH_PROVIDER_ID } from '@deepseek-ai/dsh-web-fetch-http'
import type { HttpFetchLimits } from '@deepseek-ai/dsh-web-fetch-http'
import * as fetchPlugin from '@deepseek-ai/dsh-web-fetch-http'
import { classifyContentType, decoderForCharset, isPublicIp, isSameOrigin, parseCharset, validateFetchUrl } from '../src/policy.ts'

type DnsCallback = (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void
type DnsLookup = (hostname: string, options: LookupOptions, callback: DnsCallback) => void
type PinnedRecord = { address: string; family: 4 | 6; ttl: number }
type PinnedCallback = (error: NodeJS.ErrnoException | null, addresses: PinnedRecord[]) => void
type PinnedLookup = (origin: URL, options: LookupOptions, callback: PinnedCallback) => void
type IpFamily = 0 | 4 | 6
type IsIp = (input: string) => IpFamily
type StringSplit = (this: string, separator: string | RegExp, limit?: number) => string[]

const lookupMock = vi.hoisted(() => vi.fn<DnsLookup>())
const forcedIpFamilies = vi.hoisted(() => new Map<string, IpFamily>())
const isIpMock = vi.hoisted(() => vi.fn<IsIp>())
const undiciState = vi.hoisted(() => ({
  lookup: undefined as PinnedLookup | undefined,
  closeCount: 0,
}))

vi.mock('node:dns', () => ({ lookup: lookupMock }))
vi.mock('node:net', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:net')>()
  isIpMock.mockImplementation((input) => {
    const forced = forcedIpFamilies.get(input)
    if (forced !== undefined) return forced
    const family = original.isIP(input)
    return family === 4 || family === 6 ? family : 0
  })
  return { ...original, isIP: isIpMock }
})
vi.mock('undici', () => ({
  Agent: class TestAgent {
    constructor(options: { interceptors: { Agent: Array<{ lookup: PinnedLookup }> } }) {
      undiciState.lookup = options.interceptors.Agent[0]?.lookup
    }

    async close(): Promise<void> {
      undiciState.closeCount++
    }
  },
  interceptors: {
    dns: (options: { lookup: PinnedLookup }): { lookup: PinnedLookup } => ({ lookup: options.lookup }),
  },
}))

const limits: HttpFetchLimits = {
  maxUrlLength: 2048,
  maxResponseBytes: 5_000_000,
  maxBodyChars: 100_000,
  timeoutMs: 5_000,
  maxRedirects: 5,
  userAgent: 'test-agent/1.0',
  allowPrivateNetworks: true,
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void

let server: Server
let base: string
let handler: Handler

beforeEach(async () => {
  lookupMock.mockReset()
  forcedIpFamilies.clear()
  undiciState.lookup = undefined
  undiciState.closeCount = 0
  handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('default') }
  server = createServer((req, res) => { handler(req, res) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await new Promise<void>(resolve => server.close(() => { resolve() }))
})

function provider(overrides: Partial<HttpFetchLimits> = {}): HttpFetchProvider {
  return new HttpFetchProvider({ ...limits, ...overrides })
}

function forceIpFamily(address: string, family: IpFamily): void {
  forcedIpFamilies.set(address, family)
}

function mockDnsAddresses(addresses: LookupAddress[]): void {
  lookupMock.mockImplementation((_hostname, _options, callback) => { callback(null, addresses) })
}

function mockDnsError(): void {
  const error = Object.assign(new Error('deterministic DNS failure'), { code: 'EAI_AGAIN' })
  lookupMock.mockImplementation((_hostname, _options, callback) => { callback(error, []) })
}

function readPinnedRecords(): PinnedRecord[] {
  const lookup = undiciState.lookup
  if (lookup === undefined) throw new Error('publicDispatcher did not install a DNS resolver')
  let failure: NodeJS.ErrnoException | null = null
  let records: PinnedRecord[] | undefined
  lookup(new URL('http://public.test/'), { all: true, order: 'verbatim' }, (error, addresses) => {
    failure = error
    records = addresses
  })
  if (failure !== null) throw failure
  if (records === undefined) throw new Error('pinned lookup did not invoke its callback')
  return records
}

describe('policy helpers', () => {
  it('validates scheme, credentials, and length', () => {
    expect(validateFetchUrl('https://example.com/x', 2048).hostname).toBe('example.com')
    expect(() => validateFetchUrl('ftp://example.com', 2048)).toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
    expect(() => validateFetchUrl('not a url', 2048)).toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
    expect(() => validateFetchUrl('https://user:pass@example.com', 2048)).toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(() => validateFetchUrl(`https://example.com/${'a'.repeat(3000)}`, 2048)).toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
  })

  it('classifies special-use and mapped addresses as non-public', () => {
    expect(isPublicIp('not-an-ip')).toBe(false)
    expect(isPublicIp('8.8.8.8')).toBe(true)
    expect(isPublicIp('0.0.0.0')).toBe(false)
    expect(isPublicIp('127.0.0.1')).toBe(false)
    expect(isPublicIp('10.0.0.1')).toBe(false)
    expect(isPublicIp('224.0.0.1')).toBe(false)
    expect(isPublicIp('100.64.0.1')).toBe(false)
    expect(isPublicIp('100.63.0.1')).toBe(true)
    expect(isPublicIp('100.128.0.1')).toBe(true)
    expect(isPublicIp('169.254.169.254')).toBe(false)
    expect(isPublicIp('169.253.0.1')).toBe(true)
    expect(isPublicIp('172.16.0.1')).toBe(false)
    expect(isPublicIp('172.15.0.1')).toBe(true)
    expect(isPublicIp('172.32.0.1')).toBe(true)
    expect(isPublicIp('192.0.0.1')).toBe(false)
    expect(isPublicIp('192.0.1.1')).toBe(true)
    expect(isPublicIp('192.0.2.1')).toBe(false)
    expect(isPublicIp('192.0.3.1')).toBe(true)
    expect(isPublicIp('192.168.0.1')).toBe(false)
    expect(isPublicIp('192.167.0.1')).toBe(true)
    expect(isPublicIp('192.169.0.1')).toBe(true)
    expect(isPublicIp('192.88.99.1')).toBe(false)
    expect(isPublicIp('192.88.98.1')).toBe(true)
    expect(isPublicIp('198.18.0.1')).toBe(false)
    expect(isPublicIp('198.17.0.1')).toBe(true)
    expect(isPublicIp('198.20.0.1')).toBe(true)
    expect(isPublicIp('198.51.100.1')).toBe(false)
    expect(isPublicIp('198.51.99.1')).toBe(true)
    expect(isPublicIp('203.0.113.1')).toBe(false)
    expect(isPublicIp('203.0.112.1')).toBe(true)
    expect(isPublicIp('::')).toBe(false)
    expect(isPublicIp('198.51.100.10')).toBe(false)
    expect(isPublicIp('::1')).toBe(false)
    expect(isPublicIp('fc00::1')).toBe(false)
    expect(isPublicIp('fe80::1')).toBe(false)
    expect(isPublicIp('ff02::1')).toBe(false)
    expect(isPublicIp('2001:0::1')).toBe(false)
    expect(isPublicIp('2001:2::1')).toBe(false)
    expect(isPublicIp('2001:10::1')).toBe(false)
    expect(isPublicIp('2001:20::1')).toBe(false)
    expect(isPublicIp('2001:4860:4860:0:0:0:0:8888')).toBe(true)
    expect(isPublicIp('2002::1')).toBe(false)
    expect(isPublicIp('2003::1')).toBe(true)
    expect(isPublicIp('::ffff:8.8.8.8')).toBe(true)
    expect(isPublicIp('::ffff:127.0.0.1')).toBe(false)
    expect(isPublicIp('::127.0.0.1')).toBe(false)
    expect(isPublicIp('::ffff:0:8.8.8.8')).toBe(false)
    expect(isPublicIp('64:ff9b::7f00:1')).toBe(false)
    expect(isPublicIp('fec0::1')).toBe(false)
    expect(isPublicIp('fd00::1')).toBe(false)
    expect(isPublicIp('fe00::1')).toBe(true)
    expect(isPublicIp('3fff::1')).toBe(false)
    expect(isPublicIp('3fff:1000::1')).toBe(true)
    expect(isPublicIp('2001:db8::1')).toBe(false)
    expect(isPublicIp('64:ff9a::1')).toBe(true)
  })

  it('fails closed for malformed address parser inputs', () => {
    const malformedIpv6 = [
      '1::2::3',
      '1:2:3',
      '1:gg::1',
      '1::gg',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8::',
      '1.2.3.4:1::',
      '1::999.1.1.1',
    ]
    for (const address of malformedIpv6) {
      forceIpFamily(address, 6)
      expect(isPublicIp(address)).toBe(false)
    }

    const invalidLength = '1.2.3'
    forceIpFamily(invalidLength, 4)
    expect(isPublicIp(invalidLength)).toBe(false)
    const invalidOctet = '999.1.1.1'
    forceIpFamily(invalidOctet, 4)
    expect(isPublicIp(invalidOctet)).toBe(false)

    const validDottedTail = '1::8.8.8.8'
    forceIpFamily(validDottedTail, 6)
    expect(isPublicIp(validDottedTail)).toBe(true)
    const noCompression = '1:2:3:4:5:6:7:8'
    forceIpFamily(noCompression, 6)
    expect(isPublicIp(noCompression)).toBe(true)
    const emptyRight = '1:2:3:4:5:6:7::'
    forceIpFamily(emptyRight, 6)
    expect(isPublicIp(emptyRight)).toBe(true)
  })

  it('handles defensive parser results with a missing split entry', () => {
    const address = 'missing-left'
    const originalSplit = Object.getOwnPropertyDescriptor(String.prototype, 'split')?.value as StringSplit | undefined
    if (originalSplit === undefined) throw new Error('String.prototype.split is unavailable')
    const splitSpy = vi.spyOn(String.prototype, 'split')
    splitSpy.mockImplementation(function (this: string, separator: unknown, limit?: number): string[] {
      if (this === address && separator === '::') {
        const pieces = new Array<string>(2)
        pieces[1] = '1'
        return pieces
      }
      return originalSplit.call(this, separator as string | RegExp, limit)
    })
    try {
      forceIpFamily(address, 6)
      expect(isPublicIp(address)).toBe(false)
    } finally {
      splitSpy.mockRestore()
    }
  })

  it('handles a defensive iterator result with an absent IPv4 tail word', () => {
    const address = '1::8.8.8.8'
    const dottedTail = '8.8.8.8'
    let customApplied = false
    let mapApplied = false
    let someApplied = false
    let mappedResult: number[] | undefined
    const originalSplit = Object.getOwnPropertyDescriptor(String.prototype, 'split')?.value as StringSplit | undefined
    if (originalSplit === undefined) throw new Error('String.prototype.split is unavailable')
    const splitSpy = vi.spyOn(String.prototype, 'split')
    splitSpy.mockImplementation(function (this: string, separator: unknown, limit?: number): string[] {
      const result = originalSplit.call(this, separator as string | RegExp, limit)
      if (this === dottedTail && separator === '.') {
        customApplied = true
        const mapped = [1, 2, 3, 4]
        Object.defineProperty(mapped, 3, { configurable: true, value: undefined })
        Object.defineProperty(mapped, 'some', { configurable: true, value: (): boolean => { someApplied = true; return false } })
        Object.defineProperty(mapped, Symbol.iterator, {
          configurable: true,
          value: function* (): IterableIterator<number> {
            yield* mapped.slice(0, 3)
          },
        })
        Object.defineProperty(result, 'map', { value: (_callback: unknown): number[] => { mapApplied = true; mappedResult = mapped; return mapped } })
      }
      return result
    })
    try {
      forceIpFamily(address, 6)
      const result = isPublicIp(address)
      expect(splitSpy).toHaveBeenCalledWith('.')
      expect(customApplied).toBe(true)
      expect(mapApplied).toBe(true)
      expect(someApplied).toBe(true)
      expect(isIpMock.mock.results.at(-1)?.value).toBe(6)
      expect(mappedResult?.[3]).toBeUndefined()
      expect([...mappedResult!]).toEqual([1, 2, 3])
      expect(result).toBe(false)
    } finally {
      splitSpy.mockRestore()
    }
  })

  it('classifies content types', () => {
    expect(classifyContentType('text/html; charset=utf-8')).toBe('html')
    expect(classifyContentType('application/xhtml+xml')).toBe('html')
    expect(classifyContentType('text/plain')).toBe('text')
    expect(classifyContentType('application/json')).toBe('text')
    expect(classifyContentType('image/png')).toBeUndefined()
    expect(classifyContentType(null)).toBeUndefined()
  })

  it('compares origins', () => {
    expect(isSameOrigin(new URL('https://a.com/x'), new URL('https://a.com/y'))).toBe(true)
    expect(isSameOrigin(new URL('https://a.com'), new URL('https://b.com'))).toBe(false)
    expect(isSameOrigin(new URL('http://a.com'), new URL('https://a.com'))).toBe(false)
  })

  it('parses the charset parameter', () => {
    expect(parseCharset('text/html; charset=UTF-8')).toBe('utf-8')
    expect(parseCharset('text/plain; charset="iso-8859-1"')).toBe('iso-8859-1')
    expect(parseCharset('text/plain')).toBeUndefined()
    expect(parseCharset(null)).toBeUndefined()
  })

  it('builds a decoder for a charset and defaults to UTF-8', () => {
    expect(decoderForCharset(undefined).encoding).toBe('utf-8')
    expect(decoderForCharset('iso-8859-1').encoding).toBe('windows-1252')
    expect(() => decoderForCharset('not-a-charset')).toThrow(expect.objectContaining({ code: 'WEB_UNSUPPORTED_CONTENT_TYPE' }))
  })
})

describe('HttpFetchProvider success', () => {
  it('fetches a text body', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('hello world') }
    const result = await provider().fetch({ url: base })
    expect(provider().available()).toBe(true)
    expect(result.statusCode).toBe(200)
    expect(result.body).toEqual({ kind: 'text', content: 'hello world' })
    expect(result.truncated).toBe(false)
  })

  it('fetches an html body and classifies it as html', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<h1>hi</h1>') }
    const result = await provider().fetch({ url: base })
    expect(result.body).toEqual({ kind: 'html', content: '<h1>hi</h1>' })
  })

  it('sends the configured user agent', async () => {
    let seen: string | undefined
    handler = (req, res) => { seen = req.headers['user-agent']; res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok') }
    await provider().fetch({ url: base })
    expect(seen).toBe('test-agent/1.0')
  })

  it('returns a non-2xx response as a result, not an error', async () => {
    handler = (_req, res) => { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('nope') }
    const result = await provider().fetch({ url: base })
    expect(result.statusCode).toBe(404)
    expect(result.body).toEqual({ kind: 'text', content: 'nope' })
  })
})

describe('HttpFetchProvider caps', () => {
  it('rejects an over-cap Content-Length with WEB_FETCH_TOO_LARGE', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain', 'content-length': '999999' }); res.end('x'.repeat(999999)) }
    await expect(provider({ maxResponseBytes: 10 }).fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_FETCH_TOO_LARGE' }))
  })

  it('truncates a stream that grows past the byte cap', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('abcdefghij') }
    const result = await provider({ maxResponseBytes: 4 }).fetch({ url: base })
    expect(result.body.content).toBe('abcd')
    expect(result.truncated).toBe(true)
  })

  it('does not flag a body that exactly fills the byte cap as truncated', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('abcd') }
    const result = await provider({ maxResponseBytes: 4 }).fetch({ url: base })
    expect(result.body.content).toBe('abcd')
    expect(result.truncated).toBe(false)
  })

  it('truncates a decoded body past the character cap', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('abcdefghij') }
    const result = await provider({ maxBodyChars: 3 }).fetch({ url: base })
    expect(result.body.content).toBe('abc')
    expect(result.truncated).toBe(true)
  })

  it('rejects an unsupported content type', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'image/png' }); res.end('binary') }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_UNSUPPORTED_CONTENT_TYPE' }))
  })

  it('rejects a response with no content type at all', async () => {
    handler = (_req, res) => { res.writeHead(200); res.end('no type') }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_UNSUPPORTED_CONTENT_TYPE' }))
  })

  it('accepts a declared content-length within the cap', async () => {
    handler = (_req, res) => { const body = 'sized'; res.writeHead(200, { 'content-type': 'text/plain', 'content-length': String(body.length) }); res.end(body) }
    const result = await provider().fetch({ url: base })
    expect(result.body.content).toBe('sized')
  })

  it('decodes a non-UTF-8 declared charset', async () => {
    // 0xE9 is "é" in ISO-8859-1; decoded as UTF-8 it would be a replacement char.
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain; charset=iso-8859-1' }); res.end(Buffer.from([0x63, 0x61, 0x66, 0xE9])) }
    const result = await provider().fetch({ url: base })
    expect(result.body.content).toBe('café')
  })

  it('rejects an unsupported declared charset', async () => {
    handler = (_req, res) => { res.writeHead(200, { 'content-type': 'text/plain; charset=not-a-charset' }); res.end('x') }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_UNSUPPORTED_CONTENT_TYPE' }))
  })
})

describe('HttpFetchProvider redirects', () => {
  it('follows a same-origin redirect and reports the final URL', async () => {
    handler = (req, res) => {
      if (req.url === '/start') { res.writeHead(302, { location: '/end' }); res.end() }
      else { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('arrived') }
    }
    const result = await provider().fetch({ url: `${base}/start` })
    expect(result.body.content).toBe('arrived')
    expect(result.url).toBe(`${base}/end`)
  })

  it('blocks a cross-origin redirect with WEB_REDIRECT_BLOCKED', async () => {
    handler = (_req, res) => { res.writeHead(302, { location: 'https://example.com/' }); res.end() }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED' }))
  })

  it('re-validates a redirect target, rejecting same-origin credentials in the Location', async () => {
    const { port } = server.address() as AddressInfo
    handler = (_req, res) => { res.writeHead(302, { location: `http://user:pass@127.0.0.1:${port}/` }); res.end() }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('rejects exceeding the redirect hop cap', async () => {
    handler = (req, res) => {
      const n = Number(new URL(req.url ?? '/', base).searchParams.get('n') ?? '0')
      res.writeHead(302, { location: `/?n=${n + 1}` })
      res.end()
    }
    await expect(provider({ maxRedirects: 2 }).fetch({ url: `${base}/?n=0` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED' }))
  })

  it('follows exactly maxRedirects hops: a chain landing on the Nth redirect succeeds', async () => {
    // maxRedirects: 2 → /?n=0 → /?n=1 → /?n=2(200). Exactly 2 redirects + 1
    // final = 3 requests; the cap is inclusive of the landing request.
    let requests = 0
    handler = (req, res) => {
      requests++
      const n = Number(new URL(req.url ?? '/', base).searchParams.get('n') ?? '0')
      if (n >= 2) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('landed') }
      else { res.writeHead(302, { location: `/?n=${n + 1}` }); res.end() }
    }
    const result = await provider({ maxRedirects: 2 }).fetch({ url: `${base}/?n=0` })
    expect(result.body.content).toBe('landed')
    expect(requests).toBe(3)
  })

  it('makes exactly maxRedirects+1 requests before blocking an over-long chain', async () => {
    // maxRedirects: 2 on an infinite chain: requests at n=0,1,2 (the 3rd is the
    // over-limit redirect, refused before its Location is followed) = 3 total.
    let requests = 0
    handler = (req, res) => {
      requests++
      const n = Number(new URL(req.url ?? '/', base).searchParams.get('n') ?? '0')
      res.writeHead(302, { location: `/?n=${n + 1}` })
      res.end()
    }
    await expect(provider({ maxRedirects: 2 }).fetch({ url: `${base}/?n=0` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED', message: 'exceeded the maximum of 2 redirects' }))
    expect(requests).toBe(3)
  })

  it('reports an over-limit redirect as "exceeded", not cross-origin, even when the over-limit hop points cross-origin', async () => {
    // The redirect budget is checked BEFORE the over-limit hop's target is
    // origin-validated, so the diagnosis is "exceeded", not "cross-origin".
    handler = (req, res) => {
      const n = Number(new URL(req.url ?? '/', base).searchParams.get('n') ?? '0')
      const location = n === 0 ? '/?n=1' : 'https://example.com/'
      res.writeHead(302, { location })
      res.end()
    }
    await expect(provider({ maxRedirects: 1 }).fetch({ url: `${base}/?n=0` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED', message: 'exceeded the maximum of 1 redirects' }))
  })

  it('maxRedirects: 0 follows no redirect but still fetches a direct 200', async () => {
    handler = (req, res) => {
      if (req.url === '/r') { res.writeHead(302, { location: '/done' }); res.end() }
      else { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('direct') }
    }
    await expect(provider({ maxRedirects: 0 }).fetch({ url: `${base}/r` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED' }))
    const direct = await provider({ maxRedirects: 0 }).fetch({ url: `${base}/done` })
    expect(direct.body.content).toBe('direct')
  })

  it('treats a redirect without a Location header as a provider error', async () => {
    handler = (_req, res) => { res.writeHead(302); res.end() }
    await expect(provider().fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('follows a relative same-origin redirect', async () => {
    handler = (req, res) => {
      if (req.url === '/a') { res.writeHead(301, { location: 'b' }); res.end() }
      else { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('landed') }
    }
    const result = await provider().fetch({ url: `${base}/a` })
    expect(result.body.content).toBe('landed')
  })
})

describe('HttpFetchProvider invalid URLs and abort', () => {
  it('rejects a literal private destination by default before network access', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const safe = provider({ allowPrivateNetworks: false })
    await expect(safe.fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects a host name that resolves to loopback by default', async () => {
    mockDnsAddresses([{ address: '127.0.0.1', family: 4 }])
    await expect(provider({ allowPrivateNetworks: false }).fetch({ url: 'http://localhost/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('allows a public IPv4 literal through the public dispatcher without DNS', async () => {
    const fetchSpy = vi.fn(async () => new Response('public', { status: 200, headers: { 'content-type': 'text/plain' } }))
    vi.stubGlobal('fetch', fetchSpy)

    const result = await provider({ allowPrivateNetworks: false }).fetch({ url: 'http://8.8.8.8/' })

    expect(result.body).toEqual({ kind: 'text', content: 'public' })
    expect(lookupMock).not.toHaveBeenCalled()
    expect(fetchSpy).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ dispatcher: expect.anything() as unknown }))
    expect(undiciState.closeCount).toBe(1)
    expect(readPinnedRecords()).toEqual([{ address: '8.8.8.8', family: 4, ttl: 0 }])
  })

  it('allows a public IPv4-mapped literal through the public dispatcher', async () => {
    const fetchSpy = vi.fn(async () => new Response('mapped', { status: 200, headers: { 'content-type': 'text/plain' } }))
    vi.stubGlobal('fetch', fetchSpy)

    const result = await provider({ allowPrivateNetworks: false }).fetch({ url: 'http://[::ffff:8.8.8.8]/' })

    expect(result.body).toEqual({ kind: 'text', content: 'mapped' })
    expect(lookupMock).not.toHaveBeenCalled()
    expect(readPinnedRecords()).toEqual([{ address: '::ffff:808:808', family: 6, ttl: 0 }])
  })

  it('pins every public DNS answer and sends the request through the dispatcher', async () => {
    mockDnsAddresses([
      { address: '93.184.216.34', family: 4 },
      { address: '2001:4860:4860::8888', family: 6 },
    ])
    const fetchSpy = vi.fn(async () => new Response('resolved', { status: 200, headers: { 'content-type': 'text/plain' } }))
    vi.stubGlobal('fetch', fetchSpy)

    const result = await provider({ allowPrivateNetworks: false }).fetch({ url: 'http://public.test/' })

    expect(result.body).toEqual({ kind: 'text', content: 'resolved' })
    expect(lookupMock).toHaveBeenCalledWith('public.test', { all: true, order: 'verbatim' }, expect.any(Function))
    expect(fetchSpy).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ dispatcher: expect.anything() as unknown }))
    expect(readPinnedRecords()).toEqual([
      { address: '93.184.216.34', family: 4, ttl: 0 },
      { address: '2001:4860:4860::8888', family: 6, ttl: 0 },
    ])
    expect(undiciState.closeCount).toBe(1)
  })

  it('rejects a public hostname that resolves without addresses', async () => {
    mockDnsAddresses([])
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    await expect(provider({ allowPrivateNetworks: false }).fetch({ url: 'http://empty.test/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'host name "empty.test" resolved without an address' }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects a public hostname when any DNS answer is private', async () => {
    mockDnsAddresses([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ])
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    await expect(provider({ allowPrivateNetworks: false }).fetch({ url: 'http://mixed.test/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL', message: 'destination "mixed.test (10.0.0.1)" is not a public network address' }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('maps a DNS lookup error to WEB_PROVIDER_ERROR', async () => {
    mockDnsError()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    await expect(provider({ allowPrivateNetworks: false }).fetch({ url: 'http://failure.test/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'could not resolve host "failure.test"' }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('aborts a pending DNS lookup and ignores its late callback', async () => {
    let lateCallback: DnsCallback | undefined
    lookupMock.mockImplementation((_hostname, _options, callback) => { lateCallback = callback })
    const controller = new AbortController()
    const pending = provider({ allowPrivateNetworks: false }).fetch({ url: 'http://pending.test/' }, controller.signal)

    await vi.waitFor(() => { expect(lookupMock).toHaveBeenCalledTimes(1) })
    controller.abort()
    await expect(pending).rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))

    lateCallback?.(null, [{ address: '93.184.216.34', family: 4 }])
    expect(undiciState.closeCount).toBe(0)
  })

  it('rejects before calling DNS when the fused signal is already aborted', async () => {
    const controller = new AbortController()
    let reads = 0
    Object.defineProperty(controller.signal, 'aborted', {
      configurable: true,
      get: () => reads++ > 0,
    })

    await expect(provider({ allowPrivateNetworks: false, timeoutMs: 0 }).fetch({ url: 'http://pre-aborted.test/' }, controller.signal))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
    expect(lookupMock).not.toHaveBeenCalled()
  })

  it('ignores a redundant abort after a DNS callback has settled', async () => {
    mockDnsAddresses([{ address: '93.184.216.34', family: 4 }])
    const controller = new AbortController()
    vi.spyOn(controller.signal, 'removeEventListener').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => new Response('settled', { status: 200, headers: { 'content-type': 'text/plain' } })))

    await expect(provider({ allowPrivateNetworks: false, timeoutMs: 0 }).fetch({ url: 'http://settled.test/' }, controller.signal))
      .resolves.toMatchObject({ body: { content: 'settled' } })
    controller.abort()
    expect(undiciState.closeCount).toBe(1)
  })

  it('rejects a non-http scheme before any network access', async () => {
    await expect(provider().fetch({ url: 'ftp://example.com' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
  })

  it('rejects credentials in the URL', async () => {
    await expect(provider().fetch({ url: 'http://user:pass@127.0.0.1/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('honors a pre-aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(provider().fetch({ url: base }, controller.signal))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })

  it('aborts an in-flight fetch via the signal', async () => {
    handler = (_req, _res) => { /* never responds */ }
    const controller = new AbortController()
    const promise = provider().fetch({ url: base }, controller.signal)
    controller.abort()
    await expect(promise).rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })

  it('times out a slow response with WEB_FETCH_TIMEOUT', async () => {
    handler = (_req, _res) => { /* never responds */ }
    await expect(provider({ timeoutMs: 50 }).fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_FETCH_TIMEOUT' }))
  })

  it('classifies a timeout DURING the body read as WEB_FETCH_TIMEOUT, not WEB_ABORTED', async () => {
    // Promise body that resolves headers (so fetch() returns) but a content-length
    // that outlasts the bytes sent, so readCapped()'s reader awaits more and the
    // timeout fires mid-read — the reader then surfaces a generic AbortError that
    // must still be recovered as the timeout reason via signal.reason.
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': '100' })
      res.write('partial')
      // never send the remaining bytes nor end the response
    }
    await expect(provider({ timeoutMs: 80 }).fetch({ url: base }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_FETCH_TIMEOUT' }))
  })

  it('maps a connection failure to WEB_PROVIDER_ERROR', async () => {
    // Port 1 on loopback is not listening: a real connection failure (not abort).
    await expect(provider().fetch({ url: 'http://127.0.0.1:1/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

})

describe('HttpFetchProvider body cancellation on error paths', () => {
  /** A fake Response whose body.cancel is observable. */
  type FakeInit = { status: number; headers: Record<string, string>; location?: string }
  function fakeResponse(init: FakeInit): { response: Response; cancelled: () => boolean } {
    let cancelled = false
    const headers = new Headers(init.headers)
    if (init.location !== undefined) headers.set('location', init.location)
    const response = {
      status: init.status,
      headers,
      body: { cancel: () => { cancelled = true; return Promise.resolve() } },
    } as unknown as Response
    return { response, cancelled: () => cancelled }
  }

  it('cancels the body when a cross-origin redirect is blocked', async () => {
    const { response, cancelled } = fakeResponse({ status: 302, headers: {}, location: 'https://elsewhere.test/' })
    vi.stubGlobal('fetch', vi.fn(async () => response))
    await expect(provider().fetch({ url: 'http://127.0.0.1:9/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED' }))
    expect(cancelled()).toBe(true)
  })

  it('cancels the body when an unsupported charset is rejected', async () => {
    const { response, cancelled } = fakeResponse({ status: 200, headers: { 'content-type': 'text/plain; charset=not-a-charset' } })
    vi.stubGlobal('fetch', vi.fn(async () => response))
    await expect(provider().fetch({ url: 'http://127.0.0.1:9/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_UNSUPPORTED_CONTENT_TYPE' }))
    expect(cancelled()).toBe(true)
  })

  it('cancels the body when a redirect has no Location header', async () => {
    const { response, cancelled } = fakeResponse({ status: 302, headers: {} })
    vi.stubGlobal('fetch', vi.fn(async () => response))
    await expect(provider().fetch({ url: 'http://127.0.0.1:9/' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
    expect(cancelled()).toBe(true)
  })
})

describe('web-fetch-http plugin registration', () => {
  it('registers the provider into ctx.web (HMR-safe)', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    const fiber = await ctx.plugin(fetchPlugin, { allowPrivateNetworks: true })
    await expect(ctx.web.fetch({ url: `${base}/` }))
      .resolves.toMatchObject({ statusCode: 200 })
    await fiber.dispose()
    await expect(ctx.web.fetch({ url: `${base}/` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_MISSING' }))
  })

  it('has no default export (namespace plugin export shape)', () => {
    expect('default' in fetchPlugin).toBe(false)
  })

  it('rejects a non-positive resource limit at construction', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    await expect(ctx.plugin(fetchPlugin, { maxResponseBytes: -1 }))
      .rejects.toThrow(/maxResponseBytes must be a positive finite number/)
  })

  it('rejects a zero timeout at construction', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    await expect(ctx.plugin(fetchPlugin, { timeoutMs: 0 }))
      .rejects.toThrow(/timeoutMs must be a positive finite number/)
  })

  it('rejects a timeout beyond Node timer range at construction', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    await expect(ctx.plugin(fetchPlugin, { timeoutMs: 2_147_483_648 }))
      .rejects.toThrow(/timeoutMs must be no greater than 2147483647/)
  })

  it('rejects a fractional redirect cap at construction', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    await expect(ctx.plugin(fetchPlugin, { maxRedirects: 1.5 }))
      .rejects.toThrow(/maxRedirects must be a non-negative integer/)
  })

  it('rejects a negative redirect cap at construction', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    await expect(ctx.plugin(fetchPlugin, { maxRedirects: -1 }))
      .rejects.toThrow(/maxRedirects must be a non-negative integer/)
  })

  it('accepts maxRedirects: 0 (follow no redirects) as valid config', async () => {
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: LOCAL_FETCH_PROVIDER_ID })
    const fiber = await ctx.plugin(fetchPlugin, { maxRedirects: 0, allowPrivateNetworks: true })
    await expect(ctx.web.fetch({ url: `${base}/` }))
      .resolves.toMatchObject({ statusCode: 200 })
    await fiber.dispose()
  })
})
