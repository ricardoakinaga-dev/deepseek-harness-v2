import { EventEmitter } from 'node:events'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { LookupAddress } from 'node:dns'
import type { Duplex } from 'node:stream'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpFetchProviderForTests, HttpFetchProvider, NodeHardenedHttpClient } from '../src/provider.ts'
import type { HttpFetchAuditEvent, HttpFetchLimits, HttpFetchTransportRequest } from '../src/provider.ts'

const defaultLookup = vi.hoisted(() => vi.fn())
const httpsRequestMock = vi.hoisted(() => vi.fn())
const tlsConnectMock = vi.hoisted(() => vi.fn())

vi.mock('node:dns/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns/promises')>()
  return { ...actual, lookup: defaultLookup }
})

vi.mock('node:https', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:https')>()
  return { ...actual, request: httpsRequestMock }
})

vi.mock('node:tls', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:tls')>()
  return { ...actual, connect: tlsConnectMock }
})

type NetModule = typeof import('node:net')

let reportedPeerAddress: string | undefined

vi.mock('node:net', async (importOriginal) => {
  const actual = await importOriginal<NetModule>()
  const connect = ((options: unknown) => {
    const input: Record<string, unknown> = typeof options === 'object' && options !== null
      ? { ...(options as Record<string, unknown>) }
      : { host: options }
    const originalHost = String(input.host)
    const requestedPort = Number(input.port)
    const connectedPort = requestedPort === 80 || requestedPort === 443
      ? fixturePortForMock ?? requestedPort
      : requestedPort
    const socket = actual.connect({
      ...input,
      host: '127.0.0.1',
      port: connectedPort,
    } as unknown as Parameters<NetModule['connect']>[0])
    socket.prependOnceListener('connect', () => {
      Object.defineProperty(socket, 'remoteAddress', {
        configurable: true,
        value: reportedPeerAddress ?? originalHost,
      })
    })
    return socket
  }) as NetModule['connect']
  return { ...actual, connect }
})

const limits: HttpFetchLimits = {
  maxUrlLength: 2048,
  maxResponseBytes: 1024,
  maxBodyChars: 1024,
  timeoutMs: 1_000,
  maxRedirects: 2,
  userAgent: 'web-fetch-http-default-transport-test/1.0',
}

const PUBLIC_ADDRESS = '93.184.216.34'
const HOSTNAME = 'fixture.test'
const PUBLIC_IPV6 = '2001:4860:4860::8888'

let server: Server
let port: number
let fixturePortForMock: number | undefined
let requestCount = 0
let receivedHost = ''
let receivedPath = ''
let receivedMethod = ''
let receivedBody = ''

function provider(): HttpFetchProvider {
  return createHttpFetchProviderForTests(limits, {
    resolveHost: async (): Promise<readonly LookupAddress[]> => [{ address: PUBLIC_ADDRESS, family: 4 }],
  })
}

function mockHttpsResponse(response: IncomingMessage): void {
  const request = new EventEmitter() as EventEmitter & { end: () => void }
  request.end = () => {}
  httpsRequestMock.mockImplementation((rawOptions: unknown, rawCallback: unknown) => {
    const options = rawOptions as {
      agent: {
        createConnection: (
          requestOptions: unknown,
          callback: (error: Error | null, socket: Duplex) => void,
        ) => Duplex | null | undefined
      }
      servername: string
    }
    const callback = rawCallback as (responseValue: IncomingMessage) => void
    queueMicrotask(() => {
      options.agent.createConnection(options, (error, socket) => {
        if (error !== null) {
          request.emit('error', error)
          return
        }
        callback(response)
        socket.destroy()
      })
    })
    return request
  })
}

async function listen(serverToListen: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    serverToListen.once('error', reject)
    serverToListen.listen(0, '127.0.0.1', () => {
      serverToListen.off('error', reject)
      resolve()
    })
  })
  return (serverToListen.address() as AddressInfo).port
}

async function closedPort(): Promise<number> {
  const temporary = createServer()
  const unusedPort = await listen(temporary)
  await new Promise<void>((resolve, reject) => {
    temporary.close((error) => {
      if (error === undefined) resolve()
      else reject(error)
    })
  })
  return unusedPort
}

beforeAll(async () => {
  server = createServer((request, response) => {
    requestCount++
    receivedHost = request.headers.host ?? ''
    receivedPath = request.url ?? ''
    receivedMethod = request.method ?? ''
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      receivedBody = Buffer.concat(chunks).toString('utf8')
      if (request.url === '/empty') {
        response.writeHead(204, {
          'content-type': 'text/plain',
          'set-cookie': ['one=1', 'two=2'],
        })
        response.end()
        return
      }
      if (request.url === '/redirect') {
        response.writeHead(302, { location: '/followed' })
        response.end()
        return
      }
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end(request.url === '/bounded' ? 'abcdefghij' : 'default transport')
    })
  })
  port = await listen(server)
  fixturePortForMock = port
})

beforeEach(() => {
  reportedPeerAddress = undefined
  defaultLookup.mockReset()
  httpsRequestMock.mockReset()
  tlsConnectMock.mockReset()
  tlsConnectMock.mockImplementation((options: { socket: Duplex }) => options.socket)
  requestCount = 0
  receivedHost = ''
  receivedPath = ''
  receivedMethod = ''
  receivedBody = ''
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) resolve()
      else reject(error)
    })
  })
})

describe('web-fetch-http default Node transport', () => {
  it('routes authenticated POST requests through the pinned transport and never follows redirects', async () => {
    defaultLookup.mockResolvedValue([{ address: PUBLIC_ADDRESS, family: 4 }])
    const events: HttpFetchAuditEvent[] = []
    const client = new NodeHardenedHttpClient(limits, event => events.push(event))
    const response = await client.request({
      url: `http://${HOSTNAME}:${port}/api?token=fixture-secret#fragment-secret`,
      method: 'POST',
      headers: { authorization: 'Bearer fixture-secret', 'content-type': 'application/json' },
      body: '{"query":"hello"}',
    })
    expect(response.status).toBe(200)
    expect(receivedMethod).toBe('POST')
    expect(receivedBody).toBe('{"query":"hello"}')
    expect(events.slice(0, 3).map(event => event.phase)).toEqual(['start', 'destination', 'complete'])
    expect(events[0]).toMatchObject({
      phase: 'start', decision: 'allow', url: `http://${HOSTNAME}:${port}/api?token=REDACTED#REDACTED`,
    })
    expect(events[1]).toMatchObject({
      phase: 'destination', decision: 'allow', hostname: HOSTNAME, resolvedAddresses: [PUBLIC_ADDRESS],
    })
    expect(events[2]).toMatchObject({
      phase: 'complete', decision: 'allow', statusCode: 200, responseBytes: 'default transport'.length,
    })
    await expect(client.request({
      url: `http://${HOSTNAME}:${port}/redirect`,
      method: 'POST',
      headers: { authorization: 'Bearer fixture-secret' },
      body: 'secret-body',
    })).rejects.toThrow(expect.objectContaining({ code: 'WEB_REDIRECT_BLOCKED' }))
    expect(requestCount).toBe(2)
    expect(events.at(-1)).toMatchObject({ phase: 'failure', decision: 'block', reason: 'WEB_REDIRECT_BLOCKED' })
    expect(JSON.stringify(events)).not.toContain('fixture-secret')
    expect(JSON.stringify(events)).not.toContain('fragment-secret')

    const noBody = await client.request({
      url: `http://${HOSTNAME}:${port}/empty`, method: 'GET', headers: {},
    })
    expect(noBody.status).toBe(204)
  })

  it('applies the same private-address and response-byte policy to authenticated requests', async () => {
    await expect(new NodeHardenedHttpClient(limits).request({
      url: 'http://127.0.0.1/private',
      method: 'POST',
      headers: { authorization: 'Bearer fixture-secret' },
      body: 'secret-body',
    })).rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    defaultLookup.mockResolvedValue([{ address: PUBLIC_ADDRESS, family: 4 }])
    const response = await new NodeHardenedHttpClient({ ...limits, maxResponseBytes: 4 }).request({
      url: `http://${HOSTNAME}:${port}/bounded`,
      method: 'POST',
      headers: {},
      body: 'request',
    })
    expect(await response.text()).toBe('abcd')
  })

  it('uses the default DNS resolver when no resolver seam is supplied', async () => {
    defaultLookup.mockResolvedValue([{ address: PUBLIC_ADDRESS, family: 4 }])
    const transport = {
      request: async (_input: HttpFetchTransportRequest) =>
        new Response('default resolver', { headers: { 'content-type': 'text/plain' } }),
    }
    const result = await createHttpFetchProviderForTests(limits, { transport }).fetch({ url: `http://${HOSTNAME}/resolver` })

    expect(result.body).toEqual({ kind: 'text', content: 'default resolver' })
    expect(defaultLookup).toHaveBeenCalledWith(HOSTNAME, { all: true, order: 'verbatim' })
  })

  it('uses a literal public address without consulting DNS', async () => {
    defaultLookup.mockResolvedValue([{ address: PUBLIC_ADDRESS, family: 4 }])
    const client = new NodeHardenedHttpClient(limits)
    const response = await client.request({
      url: `http://${PUBLIC_ADDRESS}:${port}/empty`, method: 'GET', headers: {},
    })
    expect(response.status).toBe(204)
    expect(defaultLookup).not.toHaveBeenCalled()
  })

  it('rejects a pre-aborted authenticated request before starting the deadline', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(new NodeHardenedHttpClient(limits).request({
      url: `http://${HOSTNAME}:${port}/empty`, method: 'GET', headers: {},
    }, controller.signal)).rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })

  it('records and translates a DNS resolver failure without exposing its message', async () => {
    defaultLookup.mockRejectedValue(new Error('resolver secret.example.internal failed'))
    const events: HttpFetchAuditEvent[] = []
    const client = new NodeHardenedHttpClient(limits, event => events.push(event))

    await expect(client.request({ url: `http://${HOSTNAME}/dns-failure`, method: 'POST', headers: {} }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'destination', decision: 'error', reason: 'WEB_PROVIDER_ERROR' }),
      expect.objectContaining({ phase: 'failure', decision: 'error', reason: 'WEB_PROVIDER_ERROR' }),
    ]))
    expect(JSON.stringify(events)).not.toContain('resolver secret')
  })

  it('redacts an invalid request URL in the transport audit record', async () => {
    const events: HttpFetchAuditEvent[] = []
    const client = new NodeHardenedHttpClient(limits, event => events.push(event))

    await expect(client.request({ url: 'not a url', method: 'POST', headers: {} }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
    expect(events[0]).toMatchObject({ phase: 'start', url: '[invalid URL]' })
    expect(events.at(-1)).toMatchObject({ phase: 'failure', url: '[invalid URL]', reason: 'WEB_INVALID_URL' })
  })

  it.each([
    [`http://${PUBLIC_ADDRESS}/literal-v4`, { address: PUBLIC_ADDRESS, family: 4 }],
    [`http://[${PUBLIC_IPV6}]/literal-v6`, { address: PUBLIC_IPV6, family: 6 }],
  ] as const)('pins a literal destination without DNS: %s', async (url, expectedAddress) => {
    const request = vi.fn(async (input: HttpFetchTransportRequest) => {
      expect(input.addresses).toEqual([expectedAddress])
      return new Response('literal', { headers: { 'content-type': 'text/plain' } })
    })
    const result = await createHttpFetchProviderForTests(limits, { transport: { request } }).fetch({ url })

    expect(result.body).toEqual({ kind: 'text', content: 'literal' })
    expect(defaultLookup).not.toHaveBeenCalled()
  })

  it('pins the validated address while preserving the URL hostname and request path', async () => {
    const result = await provider().fetch({ url: `http://${HOSTNAME}:${port}/hello?value=1` })

    expect(result.body).toEqual({ kind: 'text', content: 'default transport' })
    expect(receivedHost).toBe(`${HOSTNAME}:${port}`)
    expect(receivedPath).toBe('/hello?value=1')
    expect(requestCount).toBe(1)
  })

  it('uses the protocol default port when the URL omits an explicit port', async () => {
    const result = await provider().fetch({ url: `http://${HOSTNAME}/default-port` })

    expect(result.body).toEqual({ kind: 'text', content: 'default transport' })
    expect(receivedHost).toBe(HOSTNAME)
    expect(receivedPath).toBe('/default-port')
  })

  it('retains the HTTPS hostname for SNI while pinning the default port', async () => {
    const resume = vi.fn()
    const response = {
      statusCode: 204,
      headers: { 'content-type': 'text/plain', 'set-cookie': ['one=1', 'two=2'] },
      resume,
    } as unknown as IncomingMessage
    mockHttpsResponse(response)

    const result = await provider().fetch({ url: `https://${HOSTNAME}/secure` })

    expect(result.body).toEqual({ kind: 'text', content: '' })
    expect(result.statusCode).toBe(204)
    expect(resume).toHaveBeenCalledOnce()
    expect(tlsConnectMock).toHaveBeenCalledWith(expect.objectContaining({ servername: HOSTNAME }))
  })

  it('rejects an HTTPS peer mismatch before starting TLS', async () => {
    reportedPeerAddress = '127.0.0.1'
    const response = {
      statusCode: 204,
      headers: { 'content-type': 'text/plain' },
      resume: vi.fn(),
    } as unknown as IncomingMessage
    mockHttpsResponse(response)

    await expect(provider().fetch({ url: `https://${HOSTNAME}/peer-mismatch` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(tlsConnectMock).not.toHaveBeenCalled()
  })

  it('maps an HTTPS TLS setup failure to WEB_PROVIDER_ERROR', async () => {
    tlsConnectMock.mockImplementation(() => { throw new Error('synthetic TLS failure') })
    const response = {
      statusCode: 204,
      headers: { 'content-type': 'text/plain' },
      resume: vi.fn(),
    } as unknown as IncomingMessage
    mockHttpsResponse(response)

    await expect(provider().fetch({ url: `https://${HOSTNAME}/tls-failure` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('maps an HTTPS connection failure to WEB_PROVIDER_ERROR', async () => {
    const unusedPort = await closedPort()
    const response = {
      statusCode: 204,
      headers: { 'content-type': 'text/plain' },
      resume: vi.fn(),
    } as unknown as IncomingMessage
    mockHttpsResponse(response)

    await expect(provider().fetch({ url: `https://${HOSTNAME}:${unusedPort}/connection-failure` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('converts a no-body Node response and repeated headers through the default transport', async () => {
    const result = await provider().fetch({ url: `http://${HOSTNAME}:${port}/empty` })

    expect(result.statusCode).toBe(204)
    expect(result.body).toEqual({ kind: 'text', content: '' })
    expect(requestCount).toBe(1)
  })

  it('rejects a connected peer that differs from the validated public address', async () => {
    reportedPeerAddress = '127.0.0.1'

    await expect(provider().fetch({ url: `http://${HOSTNAME}:${port}/blocked-peer` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(requestCount).toBe(0)
  })

  it('maps a default transport connection failure to WEB_PROVIDER_ERROR', async () => {
    const unusedPort = await closedPort()

    await expect(provider().fetch({ url: `http://${HOSTNAME}:${unusedPort}/refused` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })
})
