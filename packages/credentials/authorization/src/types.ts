/**
 * Wire-safe authorization types, free of cordis/service imports so browser type
 * chains (apiproxy api → client) can consume them without loading this
 * package's Context augmentation.
 * @module @deepseek-ai/dsh-authorization/types
 */

import type { CredentialKey } from '@deepseek-ai/dsh-credentials/types'
import type { Branded } from '@deepseek-ai/dsh-brand'

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * One authorization attempt has finished and released its key. This
     * event carries only the scoped key and terminal outcome, never a token,
     * prompt answer, or provider response.
     * @param key - the credential record the finished attempt was authorizing.
     * @param settlement - how the attempt ended.
     * @mode emit
     */
    'authorization/settled'(key: CredentialKey, settlement: AuthorizationSettlement): void

    /**
     * A host-facing authorization attempt changed state. The view is
     * transient and redacted: it may contain an OAuth URL or a prompt, but
     * never an access token, refresh token, or submitted answer.
     * @param attempt - the current redacted attempt view.
     * @mode emit
     */
    'authorization/updated'(attempt: AuthorizationAttemptView): void
  }
}

/** Opaque id for one host-owned authorization attempt. */
export type AuthorizationAttemptId = Branded<'authorization-attempt-id'>

/** Opaque id for one prompt inside an authorization attempt. */
export type AuthorizationPromptId = Branded<'authorization-prompt-id'>

/** One way a flow can obtain its credential, named by the flow that offers it. */
export interface AuthorizationMethod {
  /** Flow-owned identifier, echoed back when a caller picks this method. */
  id: string
  /** User-facing label for a picker. */
  label: string
}

/** A running flow's report to whoever is watching it. Never carries a secret. */
export interface AuthorizationNotice {
  /** What is happening, or what the human must do next. */
  message: string
  /** A page the human must open to continue. */
  url?: string
  /** A short code the human must enter on that page. */
  code?: string
}

/** One choice offered by a `select` prompt. */
export interface AuthorizationPromptOption {
  /** Value returned when this option is chosen. */
  id: string
  /** User-facing label. */
  label: string
  /** Optional extra context rendered by capable surfaces. */
  description?: string
}

/**
 * A question a flow must have answered before it can continue. `secret` differs
 * from `text` only in presentation — a surface masks it and keeps it out of
 * logs — and `select` answers with the chosen option's `id`.
 */
export type AuthorizationPrompt = {
  /**
   * Withdraws this prompt alone, leaving the flow running. A flow that races a
   * typed code against a browser callback aborts the losing prompt here; the
   * whole authorization is cancelled through the request's signal instead.
   */
  signal?: AbortSignal
} & ({
  kind: 'text'
  message: string
  placeholder?: string
} | {
  kind: 'secret'
  message: string
  placeholder?: string
} | {
  kind: 'select'
  message: string
  options: readonly AuthorizationPromptOption[]
})

/** How one authorization attempt ended, as its own caller sees it. */
export type AuthorizationStatus = 'authorized' | 'cancelled'

/**
 * How one attempt ended, as an onlooker sees it. A failure reaches its caller
 * as a thrown error rather than an outcome, so `failed` exists only here — on
 * the event stream, where a watcher that did not start the attempt has no
 * other way to tell a refusal from a breakage.
 */
export type AuthorizationSettlement = AuthorizationStatus | 'failed'

/** The result of one `begin()` attempt. */
export interface AuthorizationOutcome {
  /** `authorized` once the record is committed and observed; `cancelled` when the human or caller withdrew. */
  status: AuthorizationStatus
}

/** A registered flow as a surface sees it: what it authorizes and whether it is busy. */
export interface AuthorizationEntry {
  /** The credential record this flow writes. */
  key: CredentialKey
  /** User-facing name of what is being authorized. */
  label: string
  /** The methods this flow offers, most preferred first. */
  methods: readonly AuthorizationMethod[]
  /** Whether an attempt for this key is running right now. */
  inFlight: boolean
}

/** Lifecycle state projected to a remote configuration surface. */
export type AuthorizationAttemptState = 'starting' | 'waiting' | 'authorized' | 'cancelled' | 'failed'

/** Prompt projection without the process-local cancellation signal. */
export type AuthorizationPromptView = {
  /** Correlates the answer with the prompt currently waiting in the host. */
  id: AuthorizationPromptId
} & ({
  kind: 'text'
  message: string
  placeholder?: string
} | {
  kind: 'secret'
  message: string
  placeholder?: string
} | {
  kind: 'select'
  message: string
  options: readonly AuthorizationPromptOption[]
})

/** Redacted, transient view of one host-owned authorization attempt. */
export interface AuthorizationAttemptView {
  /** Host-local correlation id used by respond/cancel. */
  attemptId: AuthorizationAttemptId
  /** Credential record the flow owns. */
  key: CredentialKey
  /** Method selected when the attempt started. */
  method: string
  /** Current lifecycle state. */
  state: AuthorizationAttemptState
  /** Latest provider instruction; never contains access or refresh tokens. */
  notice?: AuthorizationNotice
  /** Prompt currently waiting for an answer, if any. */
  prompt?: AuthorizationPromptView
  /** Fixed user-safe failure text, present only in the `failed` state. */
  error?: string
}
