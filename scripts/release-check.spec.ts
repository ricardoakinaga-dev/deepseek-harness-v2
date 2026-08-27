import { describe, expect, it } from 'vitest'
import { RELEASE_CHECK_STEPS, RELEASE_E2E_ENV, RELEASE_NATIVE_ENV, RELEASE_PACK_DIRS, RELEASE_SECURITY_ENV } from './release-check.ts'

describe('release check orchestration', () => {
  it('passes release-family flags directly through pnpm run', () => {
    expect(RELEASE_CHECK_STEPS.slice(1, 3)).toEqual([
      ['DSH release family', ['run', 'release:verify', '--family', 'dsh']],
      ['vendored release family', ['run', 'release:verify', '--family', 'vendor']],
    ])
  })

  it('keeps the release sequence non-publishing and ordered', () => {
    expect(RELEASE_CHECK_STEPS.map(([label]) => label)).toEqual([
      'immutable install',
      'DSH release family',
      'vendored release family',
      'security',
      'performance',
      'CI primary gates',
      'CI artifact and browser consumer gates',
      'DSH packed artifacts',
      'vendored packed artifacts',
      'Landlock build',
      'Landlock native build',
      'Landlock launcher tests',
      'Landlock packed artifact',
      'Landlock packed install world-proof',
      'packed install smoke',
      'real-API-independent e2e',
    ])
    expect(RELEASE_CHECK_STEPS.every(([, args]) => !args.includes('publish'))).toBe(true)
  })

  it('has a dedicated independent e2e step for release orchestration', () => {
    expect(RELEASE_CHECK_STEPS.at(-1)).toEqual(['real-API-independent e2e', ['run', 'test:e2e']])
  })

  it('rehearses both release families and the native runtime from exact generated directories', () => {
    expect(RELEASE_CHECK_STEPS).toContainEqual([
      'DSH packed artifacts',
      ['run', 'release:pack', '--family', 'dsh', '--out', RELEASE_PACK_DIRS.dsh],
    ])
    expect(RELEASE_CHECK_STEPS).toContainEqual([
      'packed install smoke',
      [
        'run',
        'release:verify-packed-install',
        '--family',
        'dsh',
        '--from',
        RELEASE_PACK_DIRS.dsh,
        '--from',
        RELEASE_PACK_DIRS.vendor,
        '--from',
        RELEASE_PACK_DIRS.landlock,
      ],
    ])
    expect(RELEASE_CHECK_STEPS).toContainEqual([
      'Landlock packed artifact',
      [
        '--dir',
        'native/landlock-run',
        'run',
        'release:pack',
        '--',
        RELEASE_PACK_DIRS.landlock,
        '--current-platform-only',
      ],
    ])
    expect(RELEASE_CHECK_STEPS).toContainEqual([
      'Landlock packed install world-proof',
      [
        '--dir',
        'native/landlock-run',
        'run',
        'release:verify-packed-install',
        '--',
        RELEASE_PACK_DIRS.landlock,
        '--current-platform-only',
      ],
    ])
  })

  it('serializes the process-heavy release e2e lane', () => {
    expect(RELEASE_E2E_ENV).toEqual({ DSH_E2E_MAX_WORKERS: '1' })
  })

  it('does not inherit the dependency-audit bypass into a release', () => {
    expect(RELEASE_SECURITY_ENV).toEqual({ DSH_SKIP_DEPENDENCY_AUDIT: '0' })
  })

  it('requires the native packed world-proof to run on an enforcing kernel', () => {
    expect(RELEASE_NATIVE_ENV).toEqual({ NALR_REQUIRE_LANDLOCK: '1' })
  })
})
