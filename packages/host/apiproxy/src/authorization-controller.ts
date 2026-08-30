/**
 * Host-side coordinator for human-paced authorization. A browser starts an
 * attempt with a short unary call, while this controller keeps the provider
 * flow alive, projects notices/prompts, and accepts answers through later
 * calls. The only durable write remains the provider-owned credential store.
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {
  AuthorizationAttemptId, AuthorizationAttemptState, AuthorizationAttemptView,
  AuthorizationPrompt, AuthorizationPromptId, AuthorizationPromptView, AuthorizationNotice,
  AuthorizationService,
} from '@deepseek-ai/dsh-authorization'
import { parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials'
import type { AuthorizationFlowView } from './api/authorization.ts'

/** Stable controller error codes mapped by the authorization RPC implementation. */
export type AuthorizationControllerErrorCode =
  | 'authorization-unavailable'
  | 'authorization-flow-not-found'
  | 'authorization-method-invalid'
  | 'authorization-busy'
  | 'authorization-attempt-not-found'
  | 'authorization-prompt-stale'
  | 'authorization-answer-invalid'
  | 'authorization-logout-failed'

/** A safe, typed rejection from the Host authorization coordinator. */
export class AuthorizationControllerError extends Error {
  /** Stable machine-readable error code for the Host RPC mapper. */
  readonly code: AuthorizationControllerErrorCode

  constructor(code: AuthorizationControllerErrorCode, message: string) {
    super(message)
    this.name = 'AuthorizationControllerError'
    this.code = code
  }
}

/** Internal prompt waiter; its answer never enters a durable or event record. */
interface PromptWaiter {
  readonly id: AuthorizationPromptId
  readonly resolve: (answer: string) => void
  readonly reject: (error: unknown) => void
  readonly cleanup: () => void
}

/** Internal attempt record, including the controller-only signal and waiter. */
interface AttemptRecord {
  readonly attemptId: AuthorizationAttemptId
  readonly key: CredentialKey
  readonly method: string
  readonly controller: AbortController
  state: AuthorizationAttemptState
  notice?: AuthorizationNotice | undefined
  prompt?: AuthorizationPromptView | undefined
  waiter?: PromptWaiter | undefined
  error?: string | undefined
}

/** Redacted failure text exposed to every browser, independent of provider errors. */
const SAFE_FAILURE = 'Authorization failed. Please try again.'

/** Error used only to withdraw a provider's losing per-prompt race. */
const promptWithdrawn = (): Error => new Error('authorization prompt withdrawn')

/**
 * Host-owned lifecycle coordinator. One controller attempt is allowed per
 * credential key; settled attempts remain as bounded-by-flow status until a
 * later attempt for the same key replaces them.
 */
export class AuthorizationController {
  private readonly attempts = new Map<AuthorizationAttemptId, AttemptRecord>()
  private readonly byKey = new Map<CredentialKey, AttemptRecord>()
  private disposed = false

  constructor(private readonly ctx: Context) {}

  /**
   * Read the registered flows and value-free credential state.
   * @returns flow rows and current transient attempts.
   * @throws {AuthorizationControllerError} when the authorization seam is absent.
   */
  async list(): Promise<{ flows: AuthorizationFlowView[]; attempts: AuthorizationAttemptView[] }> {
    const authorization = this.service()
    const credentials = this.ctx.get('credentials')
    if (credentials === undefined) throw this.unavailable()
    const entries = authorization.list()
    const flows = await Promise.all(entries.map(async (entry): Promise<AuthorizationFlowView> => {
      const record = await credentials.describeRecord(entry.key)
      return {
        ...entry,
        configured: record.configured,
        writable: record.writable,
      }
    }))
    const currentKeys = new Set(entries.map(entry => entry.key))
    const attempts = [...this.attempts.values()]
      .filter(attempt => currentKeys.has(attempt.key))
      .map(attempt => this.view(attempt))
    return { flows, attempts }
  }

  /**
   * Start a flow and return immediately; provider notices and prompts are
   * delivered through `authorization/updated` while the flow continues.
   * @param input - credential key and optional registered method.
   * @returns the initial attempt view.
   */
  start(input: { key: string; method?: string }): AuthorizationAttemptView {
    const authorization = this.service()
    let key: CredentialKey
    try {
      key = parseCredentialKey(input.key)
    } catch {
      throw new AuthorizationControllerError(
        'authorization-flow-not-found', `No authorization flow is registered for "${input.key}".`)
    }
    const entry = authorization.describe(key)
    if (entry === undefined) {
      throw new AuthorizationControllerError(
        'authorization-flow-not-found', `No authorization flow is registered for "${input.key}".`)
    }
    if (entry.inFlight) {
      throw new AuthorizationControllerError(
        'authorization-busy', 'An authorization attempt is already running for this provider.')
    }
    const method = input.method ?? entry.methods[0]?.id
    if (method === undefined || !entry.methods.some(candidate => candidate.id === method)) {
      throw new AuthorizationControllerError(
        'authorization-method-invalid', 'The selected authorization method is not available.')
    }
    const previous = this.byKey.get(key)
    if (previous !== undefined && this.active(previous)) {
      throw new AuthorizationControllerError(
        'authorization-busy', 'An authorization attempt is already running for this provider.')
    }
    if (previous !== undefined) this.attempts.delete(previous.attemptId)

    const attempt: AttemptRecord = {
      attemptId: randomUUID() as AuthorizationAttemptId,
      key,
      method,
      controller: new AbortController(),
      state: 'starting',
    }
    this.attempts.set(attempt.attemptId, attempt)
    this.byKey.set(key, attempt)
    this.publish(attempt)
    // The Connection carrier learns the returned attempt id after this method
    // resolves and binds it to the issuing WebSocket. Defer provider execution
    // one turn so an immediate prompt/notice cannot be published before that
    // lease exists; the start response itself already carries the `starting`
    // snapshot.
    setTimeout(() => { void this.run(attempt, authorization) }, 0)
    return this.view(attempt)
  }

  /**
   * Answer the prompt currently projected for an attempt.
   * @param input - attempt id, prompt id, and the answer value.
   */
  respond(input: { attemptId: string; promptId: string; answer: string }): void {
    const attempt = this.attempts.get(input.attemptId as AuthorizationAttemptId)
    if (attempt === undefined || !this.active(attempt)) {
      throw new AuthorizationControllerError(
        'authorization-attempt-not-found', 'This authorization attempt is no longer active.')
    }
    const waiter = attempt.waiter
    if (waiter === undefined || attempt.prompt?.id !== input.promptId) {
      throw new AuthorizationControllerError(
        'authorization-prompt-stale', 'This authorization prompt is no longer active.')
    }
    if (input.answer.length === 0) {
      throw new AuthorizationControllerError(
        'authorization-answer-invalid', 'The authorization answer cannot be empty.')
    }
    if (attempt.prompt.kind === 'select'
      && !attempt.prompt.options.some(option => option.id === input.answer)) {
      throw new AuthorizationControllerError(
        'authorization-answer-invalid', 'The selected authorization option is not available.')
    }
    this.clearPrompt(attempt)
    waiter.resolve(input.answer)
  }

  /**
   * Withdraw one attempt. The prompt is rejected first so a flow cannot stay
   * suspended on a browser answer after its host signal has been cancelled.
   * @param attemptId - host-owned attempt id.
   */
  cancel(attemptId: string): void {
    const attempt = this.attempts.get(attemptId as AuthorizationAttemptId)
    if (attempt === undefined) {
      throw new AuthorizationControllerError(
        'authorization-attempt-not-found', 'This authorization attempt no longer exists.')
    }
    if (!this.active(attempt)) return
    const waiter = attempt.waiter
    this.clearPrompt(attempt)
    waiter?.reject(promptWithdrawn())
    attempt.controller.abort()
  }

  /**
   * Remove a provider-owned local grant. An active attempt or an external
   * flow still holding the authorization key prevents a concurrent delete.
   * @param rawKey - scoped credential key.
   */
  async logout(rawKey: string): Promise<void> {
    const authorization = this.service()
    let key: CredentialKey
    try {
      key = parseCredentialKey(rawKey)
    } catch {
      throw new AuthorizationControllerError(
        'authorization-flow-not-found', `No authorization flow is registered for "${rawKey}".`)
    }
    const entry = authorization.describe(key)
    if (entry === undefined) {
      throw new AuthorizationControllerError(
        'authorization-flow-not-found', `No authorization flow is registered for "${rawKey}".`)
    }
    const attempt = this.byKey.get(key)
    if (entry.inFlight || (attempt !== undefined && this.active(attempt))) {
      throw new AuthorizationControllerError(
        'authorization-busy', 'Cancel the active authorization attempt before signing out.')
    }
    const credentials = this.ctx.get('credentials')
    if (credentials === undefined) throw this.unavailable()
    try {
      await credentials.deleteRecord(key)
    } catch {
      throw new AuthorizationControllerError(
        'authorization-logout-failed', 'The local authorization could not be removed.')
    }
  }

  /** Return redacted active attempt snapshots for a host-stream baseline.
   * @returns active attempts that have not reached a terminal state.
   */
  snapshots(): AuthorizationAttemptView[] {
    return [...this.attempts.values()].filter(attempt => this.active(attempt)).map(attempt => this.view(attempt))
  }

  /** Abort active work when the owning Host context is disposed. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const attempt of this.attempts.values()) {
      const waiter = attempt.waiter
      this.clearPrompt(attempt)
      waiter?.reject(promptWithdrawn())
      attempt.controller.abort()
    }
    this.attempts.clear()
    this.byKey.clear()
  }

  /** Start the provider flow and project only fixed, safe terminal text. */
  private async run(attempt: AttemptRecord, authorization: AuthorizationService): Promise<void> {
    try {
      const outcome = await authorization.begin({
        key: attempt.key,
        method: attempt.method,
        signal: attempt.controller.signal,
        interaction: {
          notify: (notice) => {
            if (!this.active(attempt)) return
            attempt.state = 'waiting'
            attempt.notice = this.safeNotice(notice)
            this.publish(attempt)
          },
          prompt: prompt => this.waitForPrompt(attempt, prompt),
        },
      })
      if (!this.active(attempt)) return
      this.finish(attempt, outcome.status === 'authorized' ? 'authorized' : 'cancelled')
    } catch {
      if (!this.active(attempt)) return
      if (attempt.controller.signal.aborted) {
        this.finish(attempt, 'cancelled')
        return
      }
      // Provider errors can include response bodies, token metadata, or local
      // paths. Keep those details in the provider's own diagnostics only; the
      // browser receives one actionable, non-sensitive message.
      this.ctx.logger.warn('authorization: provider flow failed for "%s"', attempt.key)
      this.finish(attempt, 'failed')
    }
  }

  /** Project one provider prompt and wait for its later RPC answer. */
  private waitForPrompt(attempt: AttemptRecord, prompt: AuthorizationPrompt): Promise<string> {
    if (!this.active(attempt)) return Promise.reject(promptWithdrawn())
    if (attempt.waiter !== undefined) {
      return Promise.reject(new AuthorizationControllerError(
        'authorization-prompt-stale', 'The provider requested overlapping authorization prompts.'))
    }
    const id = randomUUID() as AuthorizationPromptId
    const view = this.promptView(id, prompt)
    let resolveWaiter!: (answer: string) => void
    let rejectWaiter!: (error: unknown) => void
    const waiting = new Promise<string>((resolve, reject) => {
      resolveWaiter = resolve
      rejectWaiter = reject
    })
    const abortPrompt = (): void => {
      if (attempt.waiter?.id !== id) return
      this.clearPrompt(attempt)
      rejectWaiter(promptWithdrawn())
    }
    const signals = [prompt.signal, attempt.controller.signal]
    for (const signal of signals) signal?.addEventListener('abort', abortPrompt, { once: true })
    const waiter: PromptWaiter = {
      id,
      resolve: resolveWaiter,
      reject: rejectWaiter,
      cleanup: () => {
        for (const signal of signals) signal?.removeEventListener('abort', abortPrompt)
      },
    }
    attempt.waiter = waiter
    attempt.prompt = view
    attempt.state = 'waiting'
    this.publish(attempt)
    if (prompt.signal?.aborted === true || attempt.controller.signal.aborted) abortPrompt()
    return waiting.finally(() => {
      if (attempt.waiter?.id === id) this.clearPrompt(attempt)
    })
  }

  /** Settle an attempt and leave the redacted terminal view for reconnects. */
  private finish(attempt: AttemptRecord, state: Exclude<AuthorizationAttemptState, 'starting' | 'waiting'>): void {
    if (!this.active(attempt)) return
    this.clearPrompt(attempt)
    attempt.state = state
    if (state === 'failed') attempt.error = SAFE_FAILURE
    this.publish(attempt)
  }

  /** Remove a pending prompt and unregister its abort listeners. */
  private clearPrompt(attempt: AttemptRecord): void {
    const waiter = attempt.waiter
    if (waiter === undefined) {
      attempt.prompt = undefined
      return
    }
    attempt.waiter = undefined
    attempt.prompt = undefined
    waiter.cleanup()
    this.publish(attempt)
  }

  /** A controller attempt is active until it receives a terminal state. */
  private active(attempt: AttemptRecord): boolean {
    return !this.disposed && (attempt.state === 'starting' || attempt.state === 'waiting')
  }

  /** Resolve the optional service once, with one stable public error. */
  private service(): AuthorizationService {
    const service = this.ctx.get('authorization')
    if (service === undefined) throw this.unavailable()
    return service
  }

  /** Construct the unavailable error in one place. */
  private unavailable(): AuthorizationControllerError {
    return new AuthorizationControllerError(
      'authorization-unavailable', 'This deployment does not provide authorization flows.')
  }

  /** Keep notices wire-safe and reject non-web URLs before they reach a link. */
  private safeNotice(notice: AuthorizationNotice): AuthorizationNotice {
    if (notice.url === undefined) return { message: notice.message, ...notice.code === undefined ? {} : { code: notice.code } }
    try {
      const url = new URL(notice.url)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return { message: notice.message, ...notice.code === undefined ? {} : { code: notice.code } }
      }
    } catch {
      return { message: notice.message, ...notice.code === undefined ? {} : { code: notice.code } }
    }
    return {
      message: notice.message,
      url: notice.url,
      ...notice.code === undefined ? {} : { code: notice.code },
    }
  }

  /** Convert the process-local prompt to a remote-safe view. */
  private promptView(id: AuthorizationPromptId, prompt: AuthorizationPrompt): AuthorizationPromptView {
    switch (prompt.kind) {
      case 'select':
        return { id, kind: 'select', message: prompt.message, options: prompt.options.map(option => ({ ...option })) }
      case 'secret':
        return { id, kind: 'secret', message: prompt.message, ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder } }
      default:
        return { id, kind: 'text', message: prompt.message, ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder } }
    }
  }

  /** Copy a record into the value-free event/API projection. */
  private view(attempt: AttemptRecord): AuthorizationAttemptView {
    return {
      attemptId: attempt.attemptId,
      key: attempt.key,
      method: attempt.method,
      state: attempt.state,
      ...attempt.notice === undefined ? {} : { notice: { ...attempt.notice } },
      ...attempt.prompt === undefined ? {} : { prompt: this.copyPrompt(attempt.prompt) },
      ...attempt.error === undefined ? {} : { error: attempt.error },
    }
  }

  /** Clone a prompt projection so consumers cannot mutate controller state. */
  private copyPrompt(prompt: AuthorizationPromptView): AuthorizationPromptView {
    return prompt.kind === 'select'
      ? { ...prompt, options: prompt.options.map(option => ({ ...option })) }
      : { ...prompt }
  }

  /** Emit a redacted event for every connected Host stream. */
  private publish(attempt: AttemptRecord): void {
    if (this.disposed) return
    this.ctx.emit('authorization/updated', this.view(attempt))
  }
}
