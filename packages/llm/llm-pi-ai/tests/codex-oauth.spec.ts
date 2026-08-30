import { request } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizationNotice, AuthorizationPrompt, AuthorizationSession } from '@deepseek-ai/dsh-authorization'
import { loginCodexOAuth, refreshCodexOAuth } from '../src/codex-oauth.ts'

const TOKEN_URL = 'https://auth.openai.com/oauth/token'
const DEVICE_USER_CODE_URL = 'https://auth.openai.com/api/accounts/deviceauth/usercode'
const DEVICE_TOKEN_URL = 'https://auth.openai.com/api/accounts/deviceauth/token'

function accessToken(accountId = 'acct-test'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({
    'https://api.openai.com/auth': { chatgpt_account_id: accountId },
  })).toString('base64url')
  return `${header}.${payload}.signature`
}

function tokenBody(refresh = 'refresh-rotated'): Record<string, unknown> {
  return { access_token: accessToken(), refresh_token: refresh, expires_in: 3600 }
}

function response(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function session(
  answers: string[],
  notices: AuthorizationNotice[],
): AuthorizationSession {
  return {
    method: 'oauth',
    signal: new AbortController().signal,
    notify: (notice) => { notices.push(notice) },
    prompt: (_prompt: AuthorizationPrompt) => Promise.resolve(answers.shift() ?? ''),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ChatGPT/Codex OAuth', () => {
  it('refreshes through the OpenAI token endpoint and preserves the account id', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response(tokenBody())))
    vi.stubGlobal('fetch', fetchMock)
    const credential = await refreshCodexOAuth({
      type: 'oauth', access: accessToken('acct-old'), refresh: 'refresh-old', expires: 1, accountId: 'acct-old',
    })

    expect(credential.type).toBe('oauth')
    expect(credential.access).toContain('.')
    expect(credential.refresh).toBe('refresh-rotated')
    expect(credential.accountId).toBe('acct-test')
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(TOKEN_URL)
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/x-www-form-urlencoded' })
    const body = init.body as URLSearchParams
    expect(body.toString()).toContain('grant_type=refresh_token')
    expect(body.toString()).toContain('refresh_token=refresh-old')
  })

  it('completes browser callback login with state validation and no-store response headers', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(response(tokenBody('refresh-browser'))))
    vi.stubGlobal('fetch', fetchMock)
    const notices: AuthorizationNotice[] = []
    const select = session(['browser'], notices)
    let callbackResult: Promise<{ status: number; cacheControl: string | undefined }> | undefined
    select.prompt = (prompt: AuthorizationPrompt): Promise<string> => {
      if (prompt.kind === 'select') return Promise.resolve('browser')
      return new Promise(() => {})
    }
    const notify = (notice: AuthorizationNotice): void => { notices.push(notice) }
    select.notify = (notice) => {
      notify(notice)
      if (notice.url === undefined) return
      const state = new URL(notice.url).searchParams.get('state')
      if (state === null) return
      callbackResult = new Promise((resolve, reject) => {
        const callback = request({
          hostname: '127.0.0.1',
          port: 1455,
          path: `/auth/callback?code=browser-code&state=${encodeURIComponent(state)}`,
          method: 'GET',
        }, (result) => {
          result.resume()
          result.once('end', () => {
            resolve({
              status: result.statusCode ?? 0,
              cacheControl: result.headers['cache-control'],
            })
          })
        })
        callback.once('error', reject)
        callback.end()
      })
    }

    const credentialPromise = loginCodexOAuth(select)
    const credential = await credentialPromise
    const callback = await callbackResult
    expect(credential).toMatchObject({ type: 'oauth', refresh: 'refresh-browser', accountId: 'acct-test' })
    expect(callback).toEqual({ status: 200, cacheControl: 'no-store, max-age=0' })
    expect(notices[0]?.url).toContain('code_challenge_method=S256')
  })

  it('polls device authorization without exposing provider error bodies', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ device_auth_id: 'device-1', user_code: 'ABCD-EFGH', interval: 0 }))
      .mockResolvedValueOnce(response({ error: 'deviceauth_authorization_pending' }, 403))
      .mockResolvedValueOnce(response({ authorization_code: 'device-code', code_verifier: 'device-verifier' }))
      .mockResolvedValueOnce(response(tokenBody('refresh-device')))
    vi.stubGlobal('fetch', fetchMock)
    const notices: AuthorizationNotice[] = []
    const credential = await loginCodexOAuth(session(['device_code'], notices))

    expect(credential).toMatchObject({ type: 'oauth', refresh: 'refresh-device', accountId: 'acct-test' })
    expect(notices).toEqual([{
      message: 'Open the device verification page and enter this code.',
      url: 'https://auth.openai.com/codex/device',
      code: 'ABCD-EFGH',
    }])
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(DEVICE_USER_CODE_URL)
    expect(fetchMock.mock.calls[1]?.[0]).toBe(DEVICE_TOKEN_URL)
    expect(fetchMock.mock.calls[2]?.[0]).toBe(DEVICE_TOKEN_URL)
    expect(fetchMock.mock.calls[3]?.[0]).toBe(TOKEN_URL)
  })

  it('returns a fixed cancellation error when refresh is already aborted', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    controller.abort()

    await expect(refreshCodexOAuth({
      type: 'oauth', access: accessToken(), refresh: 'refresh-old', expires: 1,
    }, controller.signal)).rejects.toThrow('Codex login was cancelled.')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
