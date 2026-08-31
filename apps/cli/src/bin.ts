#!/usr/bin/env node
/**
 * dsh — command-line entry. Dynamic imports per mode keep unrelated modes out
 * of each dispatch path; the adapter prints and exits for
 * `--help`/`--version`/a parse error, so only a valid mode reaches the switch.
 * @module @deepseek-ai/dsh/bin
 */

/* v8 ignore file -- built-bin acceptance exercises this self-executing dispatch. */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot'
import { parseDshArgs } from './args.ts'

// Both the source tree (apps/cli/src) and the bundled bin (apps/cli/lib) sit
// one directory under apps/cli, so the checked-in manifest resolves with the
// same relative hop from either artifact.
/** This app's version, read from its checked-in package.json. */
function readVersion(): string {
  const manifest = JSON.parse(
    readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
  ) as { version?: unknown }
  return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
}

// The parser keeps an empty argv as a usage error for library callers. The
// executable has a friendlier shell convention: no command prints launcher
// help and exits successfully.
const argv = process.argv.slice(2)
const invocation = parseDshArgs(argv.length === 0 ? ['--help'] : argv, readVersion())

switch (invocation.mode) {
  case 'profile': {
    const { runProfile } = await import('./profile-boot.ts')
    await runProfile({
      environment: loadLayeredEnv('dsh'),
      profile: invocation.profile,
      patchFiles: invocation.patches,
      args: invocation.args,
    })
    break
  }
  case 'plugin': {
    const { runPlugin } = await import('./plugin.ts')
    process.exit(runPlugin(invocation.profile, invocation.args))
    break
  }
  case 'plugin-list': {
    const { runPluginList } = await import('./plugin-operations.ts')
    process.exitCode = runPluginList(invocation)
    break
  }
  case 'plugin-inspect': {
    const { runPluginInspect } = await import('./plugin-operations.ts')
    process.exitCode = runPluginInspect(invocation)
    break
  }
  case 'plugin-validate': {
    const { runPluginValidate } = await import('./plugin-operations.ts')
    process.exitCode = runPluginValidate(invocation)
    break
  }
  case 'plugin-unsupported': {
    const { runPluginUnsupported } = await import('./plugin-operations.ts')
    process.exitCode = runPluginUnsupported(invocation)
    break
  }
  case 'dump-config': {
    const { runDumpConfig } = await import('./dump-config.ts')
    runDumpConfig(invocation.profile, invocation.defaultOnly, invocation.patches)
    break
  }
  case 'doctor': {
    const { runDoctor } = await import('./doctor.ts')
    process.exitCode = runDoctor(invocation)
    break
  }
  case 'status': {
    if (invocation.operation === 'status' && invocation.profile !== undefined
      && (invocation.format !== undefined || (invocation.json && !invocation.strict))) {
      const { runStatus } = await import('./status.ts')
      process.exitCode = runStatus(invocation.profile, invocation.format ?? 'json')
    } else {
      const { runStatus } = await import('./doctor.ts')
      process.exitCode = runStatus(invocation)
    }
    break
  }
  case 'version': {
    const { runVersion } = await import('./operational.ts')
    process.exitCode = runVersion(invocation, readVersion())
    break
  }
  case 'readiness': {
    const { runReadiness } = await import('./readiness.ts')
    process.exitCode = runReadiness(invocation)
    break
  }
  case 'update-v2': {
    const { runUpdateV2Command } = await import('./update-v2.ts')
    process.exitCode = await runUpdateV2Command(invocation)
    break
  }
  case 'skill-list': {
    const { runSkillList } = await import('./skill-operations.ts')
    process.exitCode = await runSkillList(invocation)
    break
  }
  case 'skill-inspect': {
    const { runSkillInspect } = await import('./skill-operations.ts')
    process.exitCode = await runSkillInspect(invocation)
    break
  }
  case 'skill-validate': {
    const { runSkillValidate } = await import('./skill-operations.ts')
    process.exitCode = await runSkillValidate(invocation)
    break
  }
  case 'skill-create': {
    const { runSkillCreate } = await import('./skill-operations.ts')
    process.exitCode = await runSkillCreate(invocation)
    break
  }
  case 'skill-unsupported': {
    const { runSkillUnsupported } = await import('./skill-operations.ts')
    process.exitCode = runSkillUnsupported(invocation)
    break
  }
  case 'profile-list': {
    const { runProfileList } = await import('./operational.ts')
    process.exitCode = runProfileList(invocation)
    break
  }
  case 'profile-inspect': {
    const { runProfileInspect } = await import('./operational.ts')
    process.exitCode = runProfileInspect(invocation)
    break
  }
  case 'session-list': {
    const { runSessionList } = await import('./operational.ts')
    process.exitCode = await runSessionList(invocation)
    break
  }
  case 'session-inspect': {
    const { runSessionInspect } = await import('./operational.ts')
    process.exitCode = await runSessionInspect(invocation)
    break
  }
  case 'session-quality': {
    const { runSessionQuality } = await import('./operational.ts')
    process.exitCode = await runSessionQuality(invocation)
    break
  }
  case 'session-delete': {
    const { runSessionDelete } = await import('./operational.ts')
    process.exitCode = await runSessionDelete(invocation)
    break
  }
  case 'session-export': {
    const { runSessionExport } = await import('./operational.ts')
    process.exitCode = await runSessionExport(invocation)
    break
  }
  case 'session-verify': {
    const { runSessionVerify } = await import('./operational.ts')
    process.exitCode = await runSessionVerify(invocation)
    break
  }
  case 'session-timeline': {
    const { runSessionTimeline } = await import('./operational.ts')
    process.exitCode = await runSessionTimeline(invocation)
    break
  }
  case 'session-fork': {
    const { runSessionFork } = await import('./operational.ts')
    process.exitCode = runSessionFork(invocation)
    break
  }
  case 'session-resume': {
    const { runSessionResume } = await import('./operational.ts')
    process.exitCode = runSessionResume(invocation)
    break
  }
  case 'agent-list': {
    const { runAgentList } = await import('./operational.ts')
    process.exitCode = await runAgentList(invocation)
    break
  }
  case 'agent-inspect': {
    const { runAgentInspect } = await import('./operational.ts')
    process.exitCode = await runAgentInspect(invocation)
    break
  }
  case 'agent-validate': {
    const { runAgentValidate } = await import('./operational.ts')
    process.exitCode = await runAgentValidate(invocation)
    break
  }
  case 'agent-create': {
    const { runAgentCreate } = await import('./operational.ts')
    process.exitCode = await runAgentCreate(invocation)
    break
  }
  case 'agent-clone': {
    const { runAgentClone } = await import('./operational.ts')
    process.exitCode = await runAgentClone(invocation)
    break
  }
  case 'agent-edit': {
    const { runAgentEdit } = await import('./operational.ts')
    process.exitCode = runAgentEdit(invocation)
    break
  }
  case 'agent-run': {
    const { runAgentRun } = await import('./operational.ts')
    process.exitCode = await runAgentRun(invocation)
    break
  }
  case 'agent-resume': {
    const { runAgentResume } = await import('./operational.ts')
    process.exitCode = runAgentResume(invocation)
    break
  }
  case 'agent-remove': {
    const { runAgentRemove } = await import('./operational.ts')
    process.exitCode = await runAgentRemove(invocation)
    break
  }
  case 'workflow-list': {
    const { PROFILE_TEMPLATES, resolveProfileDir } = await import('@deepseek-ai/dsh-app-boot')
    if (!existsSync(resolveProfileDir(invocation.profile)) && PROFILE_TEMPLATES[invocation.profile] !== undefined) {
      const { runInventory } = await import('./inventory.ts')
      process.exitCode = await runInventory({
        resource: 'workflow',
        action: 'list',
        profile: invocation.profile,
        format: invocation.json ? 'json' : 'human',
      })
    } else {
      const { runWorkflowList } = await import('./operational.ts')
      process.exitCode = await runWorkflowList(invocation)
    }
    break
  }
  case 'workflow-inspect': {
    const { runWorkflowInspect } = await import('./operational.ts')
    process.exitCode = await runWorkflowInspect(invocation)
    break
  }
  case 'workflow-validate': {
    const { runWorkflowValidate } = await import('./operational.ts')
    process.exitCode = await runWorkflowValidate(invocation)
    break
  }
  case 'workflow-status': {
    const { runWorkflowStatus } = await import('./operational.ts')
    process.exitCode = await runWorkflowStatus(invocation)
    break
  }
  case 'workflow-cancel': {
    const { runWorkflowCancel } = await import('./operational.ts')
    process.exitCode = await runWorkflowCancel(invocation)
    break
  }
  case 'workflow-run': {
    const { runWorkflowRun } = await import('./operational.ts')
    process.exitCode = runWorkflowRun(invocation)
    break
  }
  default:
    invocation satisfies never
    throw new Error(`dsh: unhandled invocation mode ${JSON.stringify(invocation)}`)
}
