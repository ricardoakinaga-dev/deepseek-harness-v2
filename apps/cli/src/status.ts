/**
 * Read-only profile status for `dsh status`.
 *
 * The status command intentionally stays on the profile/configuration plane:
 * it resolves the same bundle and patch layers as profile boot, composes the
 * resulting Loader entries, and never initializes or boots the profile.
 * @module @deepseek-ai/dsh/status
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import {
  composeEntries,
  loadOverlayPatches,
  loadProfile,
  PROFILE_PATCH_FILENAME,
  PROFILE_TEMPLATES,
  readProfileManifest,
  resolveProfileDir,
} from '@deepseek-ai/dsh-app-boot'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { INSTALL_ANCHOR } from './profile-boot.ts'

const NAME = 'dsh'
const STATUS_ERROR_CODE = 'DSH_STATUS_FAILED'

/** Output formats supported by the status command. */
export type StatusFormat = 'human' | 'json'

/** One non-group Loader entry in the composed profile inventory. */
interface ProfileStatusEntry {
  readonly id: string
  readonly module: string
  readonly enabled: boolean
}

/** Presence and location of one read-only patch layer. */
interface ProfileStatusPatch {
  readonly path: string
  readonly present: boolean
}

/** Stable, boot-free profile status payload. */
export interface ProfileStatus {
  readonly schemaVersion: 1
  readonly profile: string
  readonly profileDirectory: string
  /** Whether the profile has a package.json on disk. */
  readonly initialized: boolean
  /** `template` means a shipped template was inspected without initialization. */
  readonly source: 'profile' | 'template'
  readonly manifest: ProfileStatusPatch
  readonly bundles: readonly string[]
  readonly patches: {
    readonly profile: ProfileStatusPatch
    readonly home: ProfileStatusPatch
  }
  readonly entries: readonly ProfileStatusEntry[]
}

/** Read one optional patch file without creating it. */
function readOptionalPatch(path: string): { patch: ProfileStatusPatch; patches: PatchOptions[] } {
  const present = existsSync(path)
  return {
    patch: { path, present },
    patches: present ? loadOverlayPatches(NAME, path) : [],
  }
}

/** Convert one composed Loader row into the stable status projection. */
function projectEntry(entry: EntryOptions): ProfileStatusEntry {
  return {
    id: entry.id,
    module: entry.name,
    enabled: entry.disabled !== true,
  }
}

/**
 * Read one profile's effective configured plugin inventory without booting it.
 * Missing shipped profiles are inspected from their template and remain absent
 * on disk; missing custom profiles fail with the same hint as profile boot.
 * @param profile - profile name under the Harness home.
 * @param home - Harness home used for the read.
 * @param installAnchor - dsh package manifest used for installation bundles.
 * @returns the stable status payload.
 */
export function readProfileStatus(
  profile: string,
  home: string = resolveDshHome(),
  installAnchor: string = INSTALL_ANCHOR,
): ProfileStatus {
  const profileDirectory = resolveProfileDir(profile, home)
  const manifestPath = join(profileDirectory, 'package.json')
  const initialized = existsSync(manifestPath)
  const templateBundles = PROFILE_TEMPLATES[profile]
  if (!initialized && templateBundles === undefined) {
    throw new Error(
      `${NAME}: profile ${JSON.stringify(profile)} does not exist; create it with 'dsh plugin --profile ${profile} add <package>'`,
    )
  }

  const bundles = initialized
    ? readProfileManifest(NAME, profileDirectory).dsh?.profile?.bundles ?? []
    : [...(templateBundles as readonly string[])]
  const homePatch = readOptionalPatch(join(home, PROFILE_PATCH_FILENAME))
  const resolvedProfile = loadProfile(NAME, profile, installAnchor, home, {
    userLayer: false,
    initializeMissing: false,
  })
  const bundlePatches = resolvedProfile.layers.map(layer => layer.patches)
  const profilePatch = readOptionalPatch(join(profileDirectory, PROFILE_PATCH_FILENAME))
  const entries = composeEntries([
    ...bundlePatches,
    profilePatch.patches,
    homePatch.patches,
  ])
    .filter(entry => entry.group !== true)
    .map(projectEntry)

  return {
    schemaVersion: 1,
    profile,
    profileDirectory,
    initialized,
    source: initialized ? 'profile' : 'template',
    manifest: { path: manifestPath, present: initialized },
    bundles: [...bundles],
    patches: {
      profile: profilePatch.patch,
      home: homePatch.patch,
    },
    entries,
  }
}

/** Render a status payload as stable human-readable text or formatted JSON. */
export function renderProfileStatus(status: ProfileStatus, format: StatusFormat = 'human'): string {
  if (format === 'json') return `${JSON.stringify(status, undefined, 2)}\n`
  const lines = [
    `Profile: ${status.profile}`,
    `Profile directory: ${status.profileDirectory}`,
    `Configuration: ${status.source === 'profile' ? 'initialized profile' : 'shipped template (not initialized)'}`,
    `Manifest: ${status.manifest.present ? 'present' : 'absent'} (${status.manifest.path})`,
    `Bundles (${status.bundles.length}):`,
    ...status.bundles.map(bundle => `  - ${bundle}`),
    'Patch layers:',
    `  profile: ${status.patches.profile.present ? 'present' : 'absent'} (${status.patches.profile.path})`,
    `  home: ${status.patches.home.present ? 'present' : 'absent'} (${status.patches.home.path})`,
    `Plugin inventory (${status.entries.length}):`,
    ...status.entries.map(entry => `  - ${entry.id}: ${entry.module} [${entry.enabled ? 'enabled' : 'disabled'}]`),
  ]
  return `${lines.join('\n')}\n`
}

/* v8 ignore start -- the built CLI dispatch is covered by the published-bin tests. */
/**
 * Print one profile status and return a stable process status.
 * @param profile - profile name to inspect.
 * @param format - human or machine-readable output format.
 * @returns zero when inspection succeeds, otherwise one.
 */
export function runStatus(profile: string, format: StatusFormat): number {
  try {
    process.stdout.write(renderProfileStatus(readProfileStatus(profile), format))
    return 0
  } catch {
    const remediation = 'Run dsh status --profile <name> --format json and verify the profile installation.'
    if (format === 'json') {
      process.stderr.write(`${JSON.stringify({
        schemaVersion: 1,
        error: {
          code: STATUS_ERROR_CODE,
          message: 'The requested profile could not be inspected.',
          remediation,
        },
      })}\n`)
    } else {
      process.stderr.write(`dsh status: The requested profile could not be inspected.\n${remediation}\n`)
    }
    return 1
  }
}
/* v8 ignore stop */
