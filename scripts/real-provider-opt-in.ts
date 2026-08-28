/**
 * Remove live-provider credentials from test processes unless paid tests were
 * explicitly enabled.
 */
export const REAL_PROVIDER_OPT_IN = 'DSH_REAL_PROVIDER_TESTS'

/**
 * Enforce the repository's live-provider opt-in before Vitest discovers tests.
 * A missing, malformed, or blank opt-in makes the credential unavailable to
 * every test and child process launched by that test process.
 */
export function enforceRealProviderOptIn(): void {
  const key = process.env.DEEPSEEK_API_KEY
  const optedIn = process.env[REAL_PROVIDER_OPT_IN] === '1'
  if (!optedIn || key === undefined || key.trim() === '' || /\s/.test(key)) {
    delete process.env.DEEPSEEK_API_KEY
  }
}
