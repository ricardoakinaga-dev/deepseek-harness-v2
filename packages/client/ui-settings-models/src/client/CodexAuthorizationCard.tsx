/** Browser card for the Host-owned ChatGPT/Codex authorization flow. */

import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type {
  AuthorizationAttemptView, AuthorizationFlowView, IApiClient, SettingsNamespaceView,
} from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelsSettingsStore, ProviderRow } from './store.ts'
import { messageOf } from './store.ts'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

/** The provider-owned record and settings route used by the Codex catalog entry. */
export const CODEX_AUTHORIZATION_KEY = 'llm-pi-ai/openai-codex'
const CODEX_SETTINGS_NAMESPACE = 'llm-pi-ai'
const CODEX_SETTINGS_PATH = ['providers', 'openai-codex']

/** Dependencies for the ChatGPT/Codex card. */
export interface CodexAuthorizationCardProps {
  /** Host authorization controller and its redacted snapshot. */
  controller: ModelsSettingsStore
  /** The registered Codex authorization flow, if the Host mounted it. */
  flow: AuthorizationFlowView | undefined
  /** Attempts are page-bound to this browser socket. */
  attempts: readonly AuthorizationAttemptView[]
  /** Current Codex settings row, used to enable the provider after login. */
  row: ProviderRow | undefined
  /** Settings namespace revision for the post-login profile materialization. */
  namespace: SettingsNamespaceView | undefined
  /** Settings write face; authorization mutations remain on the controller. */
  api: Pick<IApiClient, 'settings'>
  /** Localized copy. */
  t: (key: keyof typeof en) => string
  /** Whether settings writes are available in this deployment. */
  settingsWritable: boolean
}

function latestAttempt(
  attempts: readonly AuthorizationAttemptView[],
): AuthorizationAttemptView | undefined {
  return [...attempts].reverse().find(attempt => attempt.key === CODEX_AUTHORIZATION_KEY)
}

function isActive(attempt: AuthorizationAttemptView | undefined): boolean {
  return attempt?.state === 'starting' || attempt?.state === 'waiting'
}

/** Render a safe URL notice, a code, or neither. */
function noticeView(attempt: AuthorizationAttemptView | undefined, t: CodexAuthorizationCardProps['t']): ReactNode {
  const notice = attempt?.notice
  if (notice === undefined) return null
  return (
    <div className={styles['authorizationNotice']}>
      <p>{notice.message}</p>
      {notice.code === undefined ? null : (
        <code className={styles['authorizationCode']}>{notice.code}</code>
      )}
      {notice.url === undefined ? null : (
        <a href={notice.url} target="_blank" rel="noreferrer" className={styles['authorizationLink']}>
          {t('authOpenLink')}
        </a>
      )}
    </div>
  )
}

/**
 * Sign in with ChatGPT/Codex through a page-bound Host authorization attempt.
 * Prompt answers stay in this component until the one protected RPC call and
 * are never copied into the Models snapshot, generic envelope tap, or URL.
 * @param props - flow snapshot, controller, settings state, and copy.
 * @returns the card, or null when this Host has no Codex flow.
 */
export function CodexAuthorizationCard(props: CodexAuthorizationCardProps): ReactNode {
  const { controller, flow, attempts, row, namespace, api, t, settingsWritable } = props
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const enabledKeys = useRef(new Set<string>())
  const attempt = latestAttempt(attempts)
  const prompt = attempt?.prompt
  const active = isActive(attempt)
  const canWrite = settingsWritable && flow?.writable === true

  useEffect(() => {
    setAnswer('')
    setFailure(undefined)
  }, [prompt?.id])

  // A successful grant is immediately useful: materialize the dormant catalog
  // profile so the model picker can use the just-authorized account without a
  // second settings form. Existing custom profile fields are left untouched.
  useEffect(() => {
    const authorized = flow?.configured === true || attempt?.state === 'authorized'
    const enableKey = attempt?.state === 'authorized'
      ? attempt.attemptId
      : flow?.configured === true ? 'configured' : undefined
    if (!authorized || enableKey === undefined || row?.configured === true
      || namespace === undefined || !canWrite || enabledKeys.current.has(enableKey)) return
    enabledKeys.current.add(enableKey)
    let disposed = false
    void api.settings.mutate({
      ns: CODEX_SETTINGS_NAMESPACE,
      ops: [{ op: 'set', path: CODEX_SETTINGS_PATH, value: {} }],
      expectedRevision: namespace.revision,
    }).then((response) => {
      if (disposed) return
      if (!response.result.ok) {
        enabledKeys.current.delete(enableKey)
        setFailure(response.result.error.message)
        return
      }
      void controller.load()
    }, (error: unknown) => {
      enabledKeys.current.delete(enableKey)
      if (!disposed) setFailure(messageOf(error))
    })
    return () => { disposed = true }
  }, [api.settings, attempt?.attemptId, attempt?.state, canWrite, controller, flow?.configured, namespace, row?.configured])

  const start = (): void => {
    if (flow === undefined || !canWrite || active || busy) return
    setBusy(true)
    setFailure(undefined)
    void controller.startAuthorization(CODEX_AUTHORIZATION_KEY, 'oauth').catch((error: unknown) => {
      setFailure(messageOf(error))
    }).finally(() => { setBusy(false) })
  }

  const respond = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (attempt === undefined || prompt === undefined || answer.length === 0 || busy) return
    const submittedAnswer = answer
    setAnswer('')
    setBusy(true)
    setFailure(undefined)
    void controller.respondAuthorization(attempt.attemptId, prompt.id, submittedAnswer).catch((error: unknown) => {
      setFailure(messageOf(error))
    }).finally(() => { setBusy(false) })
  }

  const cancel = (): void => {
    if (attempt === undefined || !active || busy) return
    setBusy(true)
    void controller.cancelAuthorization(attempt.attemptId).catch((error: unknown) => {
      setFailure(messageOf(error))
    }).finally(() => { setBusy(false) })
  }

  const logout = (): void => {
    if (flow === undefined || busy || active) return
    setBusy(true)
    setFailure(undefined)
    void controller.logoutAuthorization(CODEX_AUTHORIZATION_KEY).catch((error: unknown) => {
      setFailure(messageOf(error))
    }).finally(() => { setBusy(false) })
  }

  if (flow === undefined) return null
  return (
    <section className={styles['authorizationCard']} aria-labelledby="codex-authorization-title">
      <div className={styles['authorizationHeader']}>
        <div>
          <h3 id="codex-authorization-title" className={styles['authorizationTitle']}>
            {t('authTitle')}
          </h3>
          <p className={styles['authorizationDescription']}>{t('authDescription')}</p>
        </div>
        {flow.configured && !active ? (
          <span className={styles['authorizationConnected']} role="status">{t('authConnected')}</span>
        ) : null}
      </div>
      {noticeView(attempt, t)}
      {attempt?.error === undefined ? null : <p className={styles['error']}>{attempt.error}</p>}
      {attempt?.state === 'cancelled' ? <p className={styles['authorizationStatus']}>{t('authCancelled')}</p> : null}
      {prompt === undefined || !active ? null : (
        <form className={styles['authorizationPrompt']} onSubmit={respond}>
          <label className={styles['fieldLabel']} htmlFor={`codex-prompt-${prompt.id}`}>{prompt.message}</label>
          {prompt.kind === 'select'
            ? (
              <select
                id={`codex-prompt-${prompt.id}`}
                className={`${styles['input']} ${styles['selectInput']}`}
                value={answer}
                onChange={(event) => { setAnswer(event.target.value) }}
                disabled={busy}
              >
                <option value="">{t('authChooseOption')}</option>
                {prompt.options.map(option => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            )
            : (
              <input
                id={`codex-prompt-${prompt.id}`}
                className={styles['input']}
                type={prompt.kind === 'secret' ? 'password' : 'text'}
                value={answer}
                placeholder={prompt.placeholder}
                onChange={(event) => { setAnswer(event.target.value) }}
                autoComplete="off"
                disabled={busy}
              />
            )}
          <div className={styles['authorizationActions']}>
            <button type="button" className={styles['secondaryButton']} disabled={busy} onClick={cancel}>
              {t('authCancel')}
            </button>
            <button type="submit" className={styles['primaryButton']} disabled={busy || answer.length === 0}>
              {t('authContinue')}
            </button>
          </div>
        </form>
      )}
      {active && prompt === undefined ? (
        <div className={styles['authorizationActions']}>
          <button type="button" className={styles['secondaryButton']} disabled={busy} onClick={cancel}>
            {t('authCancel')}
          </button>
        </div>
      ) : null}
      {failure === undefined ? null : <p className={styles['error']}>{failure}</p>}
      {!active && !flow.configured && attempt?.state !== 'failed' && attempt?.state !== 'cancelled' ? (
        <button type="button" className={styles['primaryButton']} disabled={!canWrite || busy} onClick={start}>
          {busy ? t('authStarting') : t('authSignIn')}
        </button>
      ) : null}
      {!active && flow.configured ? (
        <button type="button" className={styles['secondaryButton']} disabled={busy} onClick={logout}>
          {t('authSignOut')}
        </button>
      ) : null}
      {attempt?.state === 'failed' || attempt?.state === 'cancelled'
        ? <button type="button" className={styles['primaryButton']} disabled={!canWrite || busy} onClick={start}>{t('authTryAgain')}</button>
        : null}
      {!canWrite && !flow.configured ? <p className={styles['notice']}>{t('authUnavailable')}</p> : null}
      <p className={styles['authorizationFootnote']}>{t('authLocalGrant')}</p>
    </section>
  )
}
