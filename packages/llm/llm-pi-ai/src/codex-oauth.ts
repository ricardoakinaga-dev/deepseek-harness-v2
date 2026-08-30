/** Hardened ChatGPT/Codex OAuth implementation used by the Host login flow. */

import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { OAuthCredential } from '@earendil-works/pi-ai'
import type { AuthorizationSession } from '@deepseek-ai/dsh-authorization'

const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
const AUTH_BASE_URL = 'https://auth.openai.com'
const AUTHORIZE_URL = `${AUTH_BASE_URL}/oauth/authorize`
const TOKEN_URL = `${AUTH_BASE_URL}/oauth/token`
const REDIRECT_URI = 'http://localhost:1455/auth/callback'
const DEVICE_USER_CODE_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/usercode`
const DEVICE_TOKEN_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/token`
const DEVICE_VERIFICATION_URI = `${AUTH_BASE_URL}/codex/device`
const DEVICE_REDIRECT_URI = `${AUTH_BASE_URL}/deviceauth/callback`
const DEVICE_TIMEOUT_MS = 15 * 60 * 1000
const TOKEN_REQUEST_TIMEOUT_MS = 30_000
const CALLBACK_PORT = 1455
const CALLBACK_HOST = '127.0.0.1'
const CALLBACK_PATH = '/auth/callback'
const MAX_CALLBACK_URL_BYTES = 8192
const MAX_TOKEN_RESPONSE_BYTES = 64 * 1024
const INITIAL_DEVICE_SLOWDOWN_SECONDS = 5
const JWT_CLAIM_PATH = 'https://api.openai.com/auth'

const CALLBACK_SUCCESS_HTML = '<!doctype html><meta charset="utf-8"><title>Login complete</title><h1>Login complete</h1><p>You can close this window.</p>'
const CALLBACK_ERROR_HTML = '<!doctype html><meta charset="utf-8"><title>Login not completed</title><h1>Login not completed</h1><p>Return to Harness and try again.</p>'

interface PkcePair {
  verifier: string
  challenge: string
}

interface CallbackServer {
  wait(): Promise<string>
  close(): Promise<void>
}

interface CancellationWait {
  promise: Promise<never>
  dispose(): void
}

interface DeviceGrant {
  deviceAuthId: string
  userCode: string
  intervalSeconds: number
}

type TokenResponse = Record<string, unknown>

type DevicePollResult =
  | { kind: 'complete'; authorizationCode: string; codeVerifier: string }
  | { kind: 'pending' }
  | { kind: 'slow-down' }

/**
 * Run the ChatGPT/Codex OAuth flow, including browser callback and device-code
 * fallback, without exposing provider response bodies to the authorization UI.
 * @param session - Host authorization session receiving notices and prompts.
 * @returns the provider-owned OAuth credential.
 */
export async function loginCodexOAuth(session: AuthorizationSession): Promise<OAuthCredential> {
  const method = await session.prompt({
    kind: 'select',
    message: 'Choose how to sign in to ChatGPT/Codex.',
    options: [
      { id: 'browser', label: 'Browser login' },
      { id: 'device_code', label: 'Device code login' },
    ],
  })
  if (method === 'browser') return loginBrowser(session)
  if (method === 'device_code') return loginDeviceCode(session)
  throw new Error('The selected Codex login method is not available.')
}

/** Refresh one Codex grant with bounded, caller-cancellable network I/O.
 * @param credential - current Codex OAuth grant whose refresh token is used.
 * @param signal - optional cancellation signal for the token request.
 * @returns the rotated OAuth grant returned by OpenAI.
 */
export async function refreshCodexOAuth(
  credential: OAuthCredential,
  signal?: AbortSignal,
): Promise<OAuthCredential> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: credential.refresh,
    client_id: CLIENT_ID,
  })
  const response = await tokenRequest(TOKEN_URL, body, signal, 'refresh')
  return credentialFromTokenResponse(response, 'refresh')
}

async function loginBrowser(session: AuthorizationSession): Promise<OAuthCredential> {
  const pkce = createPkce()
  const state = randomBytes(32).toString('base64url')
  const url = authorizationUrl(pkce, state)
  const callback = await openCallbackServer(state)
  const manualAbort = new AbortController()
  const manual = session.prompt({
    kind: 'text',
    message: 'Complete login in your browser, or paste the complete redirect URL here.',
    placeholder: REDIRECT_URI,
    signal: manualAbort.signal,
  }).then(
    input => ({ kind: 'manual' as const, input }),
    (error: unknown) => ({ kind: 'error' as const, error }),
  )
  const cancelled = abortPromise(session.signal)
  try {
    session.notify({
      message: 'Open the ChatGPT login page to continue.',
      url,
    })
    const winner = await Promise.race([
      callback.wait().then(code => ({ kind: 'callback' as const, code })),
      manual,
      cancelled.promise,
    ])
    if (winner.kind === 'error') throw winner.error
    if (winner.kind === 'callback') {
      manualAbort.abort()
      return await exchangeCode(winner.code, pkce.verifier, REDIRECT_URI, session.signal)
    }
    await callback.close()
    const code = parseManualRedirect(winner.input, state)
    return await exchangeCode(code, pkce.verifier, REDIRECT_URI, session.signal)
  } finally {
    cancelled.dispose()
    manualAbort.abort()
    await callback.close()
  }
}

async function loginDeviceCode(session: AuthorizationSession): Promise<OAuthCredential> {
  const response = await jsonRequest(
    DEVICE_USER_CODE_URL,
    { client_id: CLIENT_ID },
    session.signal,
    'device-code',
  )
  const grant = deviceGrantFromResponse(response)
  session.notify({
    message: 'Open the device verification page and enter this code.',
    url: DEVICE_VERIFICATION_URI,
    code: grant.userCode,
  })
  const started = Date.now()
  let intervalSeconds = grant.intervalSeconds
  let slowdownSeconds = INITIAL_DEVICE_SLOWDOWN_SECONDS
  while (Date.now() - started < DEVICE_TIMEOUT_MS) {
    await delay(intervalSeconds * 1000, session.signal)
    const poll = await devicePoll(grant, session.signal)
    if (poll.kind === 'complete') {
      return exchangeCode(poll.authorizationCode, poll.codeVerifier, DEVICE_REDIRECT_URI, session.signal)
    }
    if (poll.kind === 'slow-down') {
      intervalSeconds += slowdownSeconds
      slowdownSeconds = Math.min(slowdownSeconds * 2, 60)
    }
  }
  throw new Error('The Codex device login expired. Start a new sign-in attempt.')
}

function createPkce(): PkcePair {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

function authorizationUrl(pkce: PkcePair, state: string): string {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', CLIENT_ID)
  url.searchParams.set('redirect_uri', REDIRECT_URI)
  url.searchParams.set('scope', 'openid profile email offline_access')
  url.searchParams.set('code_challenge', pkce.challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', state)
  url.searchParams.set('id_token_add_organizations', 'true')
  url.searchParams.set('codex_cli_simplified_flow', 'true')
  url.searchParams.set('originator', 'deepseek-harness')
  return url.toString()
}

async function openCallbackServer(state: string): Promise<CallbackServer> {
  let resolveCode!: (code: string) => void
  const code = new Promise<string>((resolve) => { resolveCode = resolve })
  const server = createServer((request, response) => {
    callbackRequest(request, response, state, resolveCode)
  })
  try {
    await listen(server)
  } catch {
    await closeServer(server)
    throw new Error('The Codex callback port 1455 is busy. Close the other login and try again.')
  }
  return {
    wait: () => code,
    close: () => closeServer(server),
  }
}

function callbackRequest(
  request: IncomingMessage,
  response: ServerResponse,
  state: string,
  resolveCode: (code: string) => void,
): void {
  const finish = (status: number, html: string): void => {
    response.statusCode = status
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store, max-age=0')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Permissions-Policy', 'interest-cohort=()')
    response.end(html)
  }
  if (request.method !== 'GET') {
    finish(405, CALLBACK_ERROR_HTML)
    return
  }
  if (!validCallbackHost(request.headers.host)) {
    finish(400, CALLBACK_ERROR_HTML)
    return
  }
  if ((request.url?.length ?? 0) > MAX_CALLBACK_URL_BYTES) {
    finish(414, CALLBACK_ERROR_HTML)
    return
  }
  let url: URL
  try {
    url = new URL(request.url ?? '', `http://${CALLBACK_HOST}:${String(CALLBACK_PORT)}`)
  } catch {
    finish(400, CALLBACK_ERROR_HTML)
    return
  }
  if (url.pathname !== CALLBACK_PATH || url.searchParams.get('state') !== state) {
    finish(400, CALLBACK_ERROR_HTML)
    return
  }
  const authorizationCode = url.searchParams.get('code')
  if (authorizationCode === null || authorizationCode.length === 0) {
    finish(400, CALLBACK_ERROR_HTML)
    return
  }
  finish(200, CALLBACK_SUCCESS_HTML)
  resolveCode(authorizationCode)
}

function validCallbackHost(host: string | undefined): boolean {
  return host === `localhost:${String(CALLBACK_PORT)}`
    || host === `${CALLBACK_HOST}:${String(CALLBACK_PORT)}`
    || host === `[::1]:${String(CALLBACK_PORT)}`
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.removeListener('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen({ host: CALLBACK_HOST, port: CALLBACK_PORT, exclusive: true })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve()
      return
    }
    server.close(() => { resolve() })
  })
}

function parseManualRedirect(input: string, state: string): string {
  if (input.length > MAX_CALLBACK_URL_BYTES) {
    throw new Error('The redirect URL is too long.')
  }
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error('Paste the complete redirect URL, including its state value.')
  }
  if (url.pathname !== CALLBACK_PATH || !validCallbackOrigin(url.origin)) {
    throw new Error('Paste the redirect URL generated by this login attempt.')
  }
  const code = url.searchParams.get('code')
  if (url.searchParams.get('state') !== state) throw new Error('The OAuth state did not match this login attempt.')
  if (code === null || code.length === 0) throw new Error('The redirect URL did not contain an authorization code.')
  return code
}

function validCallbackOrigin(origin: string): boolean {
  return origin === `http://localhost:${String(CALLBACK_PORT)}`
    || origin === `http://${CALLBACK_HOST}:${String(CALLBACK_PORT)}`
    || origin === `http://[::1]:${String(CALLBACK_PORT)}`
}

async function exchangeCode(
  code: string,
  verifier: string,
  redirectUri: string,
  signal: AbortSignal,
): Promise<OAuthCredential> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  })
  const response = await tokenRequest(TOKEN_URL, body, signal, 'exchange')
  return credentialFromTokenResponse(response, 'exchange')
}

async function tokenRequest(
  url: string,
  body: URLSearchParams,
  signal: AbortSignal | undefined,
  operation: string,
): Promise<TokenResponse> {
  return postJsonRequest(
    url,
    body,
    'application/x-www-form-urlencoded',
    signal,
    `token ${operation}`,
    false,
  )
}

async function jsonRequest(
  url: string,
  value: Record<string, string>,
  signal: AbortSignal | undefined,
  operation: string,
): Promise<TokenResponse> {
  return postJsonRequest(url, JSON.stringify(value), 'application/json', signal, operation, true)
}

async function postJsonRequest(
  url: string,
  body: string | URLSearchParams,
  contentType: string,
  signal: AbortSignal | undefined,
  operation: string,
  devicePending: boolean,
): Promise<TokenResponse> {
  if (signal?.aborted === true) throw new Error('Codex login was cancelled.')
  const timeout = AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS)
  const requestSignal = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': contentType },
      body,
      signal: requestSignal,
    })
  } catch {
    if (isAborted(signal)) throw new Error('Codex login was cancelled.')
    throw new Error(`Codex ${operation} request timed out or failed.`)
  }
  const text = await boundedText(response)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`Codex ${operation} returned invalid JSON.`)
  }
  if (!isRecord(parsed)) throw new Error(`Codex ${operation} returned an invalid response.`)
  if (!response.ok) {
    const errorCode = errorCodeFromResponse(parsed)
    if (devicePending && (response.status === 403 || response.status === 404)) {
      throw new DevicePendingError(errorCode === 'slow_down' ? { kind: 'slow-down' } : { kind: 'pending' })
    }
    if (devicePending && errorCode === 'deviceauth_authorization_pending') {
      throw new DevicePendingError({ kind: 'pending' })
    }
    if (devicePending && errorCode === 'slow_down') {
      throw new DevicePendingError({ kind: 'slow-down' })
    }
    throw new Error(`Codex ${operation} was rejected (${String(response.status)}).`)
  }
  return parsed
}

async function boundedText(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_TOKEN_RESPONSE_BYTES) {
    throw new Error('Codex token response was too large.')
  }
  if (response.body === null) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > MAX_TOKEN_RESPONSE_BYTES) {
        await reader.cancel()
        throw new Error('Codex token response was too large.')
      }
      chunks.push(next.value)
    }
  } finally {
    reader.releaseLock()
  }
  return new TextDecoder().decode(concat(chunks, total))
}

function concat(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

function credentialFromTokenResponse(response: TokenResponse, operation: string): OAuthCredential {
  const access = nonEmptyString(response.access_token)
  const refresh = nonEmptyString(response.refresh_token)
  const expiresIn = response.expires_in
  if (access === undefined || refresh === undefined
    || typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error(`Codex token ${operation} response is missing required fields.`)
  }
  const accountId = accountIdFromAccessToken(access)
  if (accountId === undefined) throw new Error('Codex access token did not contain an account id.')
  return {
    type: 'oauth',
    access,
    refresh,
    expires: Date.now() + expiresIn * 1000,
    accountId,
  }
}

function deviceGrantFromResponse(response: TokenResponse): DeviceGrant {
  const deviceAuthId = nonEmptyString(response.device_auth_id)
  const userCode = nonEmptyString(response.user_code)
  const interval = response.interval
  const intervalSeconds = typeof interval === 'string' ? Number(interval.trim()) : interval
  if (deviceAuthId === undefined || userCode === undefined
    || typeof intervalSeconds !== 'number' || !Number.isFinite(intervalSeconds) || intervalSeconds < 0) {
    throw new Error('Codex device login returned an invalid response.')
  }
  return { deviceAuthId, userCode, intervalSeconds }
}

async function devicePoll(
  grant: DeviceGrant,
  signal: AbortSignal,
): Promise<DevicePollResult> {
  const response = await jsonRequest(
    DEVICE_TOKEN_URL,
    { device_auth_id: grant.deviceAuthId, user_code: grant.userCode },
    signal,
    'device login',
  ).catch((error: unknown) => {
    // A pending device grant is represented by an HTTP error body. The token
    // endpoint parser intentionally exposes only the protocol marker.
    if (error instanceof DevicePendingError) return error.result
    throw error
  })
  if (isDevicePollResult(response)) return response
  const authorizationCode = nonEmptyString(response.authorization_code)
  const codeVerifier = nonEmptyString(response.code_verifier)
  if (authorizationCode !== undefined && codeVerifier !== undefined) {
    return { kind: 'complete', authorizationCode, codeVerifier }
  }
  return { kind: 'pending' }
}

function isDevicePollResult(value: TokenResponse | DevicePollResult): value is DevicePollResult {
  return value.kind === 'pending' || value.kind === 'slow-down' || value.kind === 'complete'
}

function accountIdFromAccessToken(token: string): string | undefined {
  const encoded = token.split('.')[1]
  if (encoded === undefined) return undefined
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown
    if (!isRecord(payload) || !isRecord(payload[JWT_CLAIM_PATH])) return undefined
    return nonEmptyString(payload[JWT_CLAIM_PATH].chatgpt_account_id)
  } catch {
    return undefined
  }
}

function abortPromise(signal: AbortSignal): CancellationWait {
  let abort: (() => void) | undefined
  const promise = new Promise<never>((_, reject) => {
    if (signal.aborted) {
      reject(new Error('Codex login was cancelled.'))
      return
    }
    abort = (): void => { reject(new Error('Codex login was cancelled.')) }
    signal.addEventListener('abort', abort, { once: true })
  })
  return {
    promise,
    dispose: () => {
      if (abort !== undefined) signal.removeEventListener('abort', abort)
    },
  }
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (): void => {
      signal.removeEventListener('abort', abort)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    const abort = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      reject(new Error('Codex login was cancelled.'))
    }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
  })
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function errorCodeFromResponse(response: Record<string, unknown>): string | undefined {
  const error = response.error
  if (typeof error === 'string') return error
  if (!isRecord(error)) return undefined
  return nonEmptyString(error.code)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Internal marker for a device endpoint's pending response. */
class DevicePendingError extends Error {
  constructor(readonly result: { kind: 'pending' } | { kind: 'slow-down' }) {
    super('device authorization is pending')
  }
}
