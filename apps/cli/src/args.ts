/**
 * Commander adapter for the `dsh` command line.
 *
 * The launcher parses only what it owns — which profile to boot, which extra
 * patch overlays to apply, and the config dumps — and hands **everything after
 * its own flags** to the booted tree verbatim, where injected app plugins parse
 * their own flag families and print their own `--help` (see
 * `@deepseek-ai/dsh-cmdline`). Launcher flags therefore come first: the first
 * token this parser does not recognize starts the inner arguments, so
 * `dsh --profile tui --resume abc` boots the tui profile with `--resume abc`,
 * and `dsh --profile web -h` prints the web app's help, not this one's.
 *
 * `web` is a hardcoded alias for `--profile web`; `plugin` exposes read-only
 * inventory and a narrowly allowlisted, explicitly confirmed package-manager
 * escape hatch. `doctor`, `status`, `health`,
 * `version`, `profile`, `agent`, `workflow`, and `session` expose operational
 * commands. Read-only and fail-closed modes never enter the profile launcher;
 * the explicit agent run mode delegates to the existing headless runner only
 * when its row is present.
 * @module @deepseek-ai/dsh/args
 */

import { resolve } from 'node:path'
import { Command, CommanderError } from 'commander'
import type { UpdateV2Operation } from '@deepseek-ai/dsh-upstream-reconciliation'
import { CLI_EXIT_CODES } from './exit-codes.ts'

/** Boot a named profile and hand it the invocation's inner arguments. */
interface ProfileInvocation {
  mode: 'profile'
  profile: string
  /** Extra patch-list overlays applied after the profile's own layer, in argv order. */
  patches: string[]
  /** Everything after the launcher's own flags, verbatim, for injected app plugins. */
  args: string[]
}

/** Print a composed profile tree and exit without booting. */
interface DumpConfigInvocation {
  mode: 'dump-config'
  profile: string
  /** Omit the profile's user layer and --patch overlays; print bundle layers only. */
  defaultOnly: boolean
  patches: string[]
}

/** Manage a profile's plugins through the guarded package-manager escape hatch. */
interface PluginInvocation {
  mode: 'plugin'
  profile: string
  /** Package-manager arguments after the parser's profile flags. The runner applies its allowlist. */
  args: string[]
}

/** Read-only plugin inventory operation. */
interface PluginListInvocation {
  mode: 'plugin-list'
  profile: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Read-only inspection of one declared profile plugin. */
interface PluginInspectInvocation {
  mode: 'plugin-inspect'
  profile: string
  plugin: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Read-only validation of a profile's declared plugin graph. */
interface PluginValidateInvocation {
  mode: 'plugin-validate'
  profile: string
  plugin?: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Explicit fail-closed result for plugin lifecycle operations without a safe service. */
interface PluginUnsupportedInvocation {
  mode: 'plugin-unsupported'
  profile: string
  action: 'install' | 'enable' | 'disable'
  /** Arguments are retained for an actionable refusal and never executed. */
  args: string[]
  /** Emit a stable machine-readable refusal instead of terminal prose. */
  json: boolean
}

/** Inspect the local runtime and an optional profile without booting it. */
interface DoctorInvocation {
  mode: 'doctor'
  /** Emit the same report as stable JSON instead of terminal prose. */
  json: boolean
  /** Treat diagnostic warnings as a nonzero result. */
  strict: boolean
  /** Optional profile to inspect without creating or healing it. */
  profile?: string
}

/** Render boot-free runtime diagnostics under the status or health name. */
interface StatusInvocation {
  mode: 'status'
  operation: 'status' | 'health'
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
  /** Treat diagnostic warnings as a nonzero result. */
  strict: boolean
  /** Optional profile to inspect without creating or healing it. */
  profile?: string
  /** Select the profile-composition renderer used by the legacy status surface. */
  format?: 'human' | 'json'
}

/** Print the installed CLI version without loading a profile. */
interface VersionInvocation {
  mode: 'version'
  /** Emit a stable machine-readable report instead of the short version line. */
  json: boolean
}

/** Inspect the boot-free, target-scoped Phase 5 readiness record. */
interface ReadinessInvocation {
  mode: 'readiness'
  /** Emit the validated summaries as JSON. */
  json: boolean
  /** Scope to render; both is the default. */
  scope: 'linux' | 'universal' | 'both'
  /** Optional repository-relative readiness artifact. */
  artifact?: string
}

/** Invoke the boot-free upstream reconciliation service. */
interface UpdateV2Invocation {
  mode: 'update-v2'
  operation: UpdateV2Operation
  /** Repository root inspected or reconciled by the service. */
  root?: string
  /** Upstream remote URL override. */
  upstreamUrl?: string
  /** Upstream ref override. */
  upstreamRef?: string
  /** Existing integration record to operate on. */
  integrationId?: string
  /** Ref used by the rollback operation. */
  rollbackRef?: string
  /** Explicitly authorize a mutating operation. */
  yes: boolean
  /** Refuse any interactive confirmation attempt. */
  noInput: boolean
  /** Emit one machine-readable JSON object. */
  json: boolean
}

/** Read-only local skill catalog operation. */
interface SkillListInvocation {
  mode: 'skill-list'
  cwd: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Read one local skill through the existing skill registry. */
interface SkillInspectInvocation {
  mode: 'skill-inspect'
  name: string
  cwd: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Validate one or all local skills through the existing skill registry. */
interface SkillValidateInvocation {
  mode: 'skill-validate'
  name?: string
  cwd: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Create a local user skill scaffold without remote installation. */
interface SkillCreateInvocation {
  mode: 'skill-create'
  name: string
  description?: string
  /** Do not write; report the validated plan. */
  dryRun: boolean
  /** Explicitly authorize the local write. */
  yes: boolean
  /** State that no interactive confirmation may be attempted. */
  noInput: boolean
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Fail closed for skill lifecycle actions without a safe local service. */
interface SkillUnsupportedInvocation {
  mode: 'skill-unsupported'
  action: 'install' | 'enable' | 'disable' | 'remove'
  target?: string
  /** Emit a stable machine-readable refusal instead of terminal prose. */
  json: boolean
}

/** List profile directories without initializing or booting them. */
interface ProfileListInvocation {
  mode: 'profile-list'
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Inspect or validate one profile without initializing or booting it. */
interface ProfileInspectInvocation {
  mode: 'profile-inspect'
  profile: string
  /** `validate` gives the same read-only report an operator can gate on. */
  operation: 'inspect' | 'validate'
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** List durable sessions through the selected profile's persistence service. */
interface SessionListInvocation {
  mode: 'session-list'
  profile: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Inspect one durable session through the selected profile's persistence service. */
interface SessionInspectInvocation {
  mode: 'session-inspect'
  profile: string
  session: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Project quality runs from one durable session without resuming it. */
interface SessionQualityInvocation {
  mode: 'session-quality'
  profile: string
  session: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Delete one durable session through the existing persistence service. */
interface SessionDeleteInvocation {
  mode: 'session-delete'
  profile: string
  session: string
  /** Require an explicit non-interactive confirmation for deletion. */
  yes: boolean
  /** Validate that the session exists without deleting it. */
  dryRun?: boolean
  /** Refuse any future interactive confirmation attempt. */
  noInput?: boolean
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Export one durable session's existing backend artifact. */
interface SessionExportInvocation {
  mode: 'session-export'
  profile: string
  session: string
  /** Output mode; safe is the default and never includes event payloads. */
  exportFormat?: 'safe' | 'diagnostic' | 'raw'
  /** Explicit acknowledgement required before a raw transcript can be emitted. */
  acknowledgeRaw?: boolean
  /** Emit a stable machine-readable report instead of terminal text. */
  json: boolean
}

/** Verify one durable session through the existing non-mutating inspector. */
interface SessionVerifyInvocation {
  mode: 'session-verify'
  profile: string
  session: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Render one durable session's event timeline without resuming it. */
interface SessionTimelineInvocation {
  mode: 'session-timeline'
  profile: string
  session: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Refuse a session fork until a safe generic driver exists. */
interface SessionForkInvocation {
  mode: 'session-fork'
  profile: string
  session: string
  /** Emit a stable machine-readable refusal instead of terminal prose. */
  json: boolean
}

/** Refuse a session resume until a safe generic driver exists. */
interface SessionResumeInvocation {
  mode: 'session-resume'
  profile: string
  session: string
  /** Emit a stable machine-readable refusal instead of terminal prose. */
  json: boolean
}

/** List durable workflow records projected from existing session logs. */
interface WorkflowListInvocation {
  mode: 'workflow-list'
  profile: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Inspect one durable workflow record, optionally narrowing to one session. */
interface WorkflowInspectInvocation {
  mode: 'workflow-inspect'
  profile: string
  run: string
  session?: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Validate one durable workflow record, optionally narrowing to one session. */
interface WorkflowValidateInvocation {
  mode: 'workflow-validate'
  profile: string
  run: string
  session?: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Inspect one workflow's live durable-control state alongside its session projection. */
interface WorkflowStatusInvocation {
  mode: 'workflow-status'
  profile: string
  run: string
  session?: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Request cancellation of one workflow through its durable owner-control record. */
interface WorkflowCancelInvocation {
  mode: 'workflow-cancel'
  profile: string
  run: string
  session?: string
  /** Optional operator-visible reason stored by the live owner. */
  reason?: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Refuse a standalone workflow run without a live parent agent and model. */
interface WorkflowRunInvocation {
  mode: 'workflow-run'
  profile: string
  session?: string
  /** Arguments are retained for an actionable refusal and future driver compatibility. */
  args: string[]
  /** Emit a stable machine-readable refusal instead of terminal prose. */
  json: boolean
}

/** List the existing profile's agent-preset roster through its service. */
interface AgentListInvocation {
  mode: 'agent-list'
  profile: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Inspect one agent preset's metadata and stored composition. */
interface AgentInspectInvocation {
  mode: 'agent-inspect'
  profile: string
  preset: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Validate one agent preset using the existing roster discovery health. */
interface AgentValidateInvocation {
  mode: 'agent-validate'
  profile: string
  preset: string
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** Create a user agent preset by copying an existing preset. */
interface AgentCreateInvocation {
  mode: 'agent-create'
  profile: string
  preset: string
  source?: string
  name?: string
  dryRun: boolean
  yes: boolean
  noInput: boolean
  json: boolean
}

/** Clone a user agent preset through the existing copy-only authoring API. */
interface AgentCloneInvocation {
  mode: 'agent-clone'
  profile: string
  source: string
  preset: string
  name?: string
  dryRun: boolean
  yes: boolean
  noInput: boolean
  json: boolean
}

/** Fail closed because the existing preset API has no in-place edit operation. */
interface AgentEditInvocation {
  mode: 'agent-edit'
  profile: string
  preset: string
  dryRun: boolean
  yes: boolean
  noInput: boolean
  json: boolean
}

/** Run the existing headless agent driver through a real profile boot. */
interface AgentRunInvocation {
  mode: 'agent-run'
  profile: string
  /** Arguments for the profile's existing agent driver. */
  args: string[]
  /** Emit a stable machine-readable refusal when no driver is present. */
  json: boolean
}

/** Fail closed for the absence of a generic CLI resume driver. */
interface AgentResumeInvocation {
  mode: 'agent-resume'
  profile: string
  session: string
  /** Emit a stable machine-readable unsupported-operation report. */
  json: boolean
}

/** Remove one locally authored agent preset after explicit confirmation. */
interface AgentRemoveInvocation {
  mode: 'agent-remove'
  profile: string
  preset: string
  /** Require an explicit non-interactive confirmation for deletion. */
  yes: boolean
  /** Validate the target without deleting it. */
  dryRun?: boolean
  /** Refuse any future interactive confirmation attempt. */
  noInput?: boolean
  /** Emit a stable machine-readable report instead of terminal prose. */
  json: boolean
}

/** The resolved `dsh` invocation. Help, version, and errors exit inside {@link parseDshArgs}. */
export type DshInvocation = ProfileInvocation | DumpConfigInvocation | PluginInvocation | PluginListInvocation
  | PluginInspectInvocation | PluginValidateInvocation | PluginUnsupportedInvocation | DoctorInvocation
  | StatusInvocation | VersionInvocation | ReadinessInvocation | UpdateV2Invocation
  | ProfileListInvocation | ProfileInspectInvocation
  | SkillListInvocation | SkillInspectInvocation | SkillValidateInvocation | SkillCreateInvocation
  | SkillUnsupportedInvocation
  | SessionListInvocation | SessionInspectInvocation | SessionQualityInvocation | SessionDeleteInvocation | SessionExportInvocation
  | SessionVerifyInvocation | SessionTimelineInvocation | SessionForkInvocation | SessionResumeInvocation
  | WorkflowListInvocation | WorkflowInspectInvocation | WorkflowValidateInvocation
  | WorkflowStatusInvocation | WorkflowCancelInvocation | WorkflowRunInvocation
  | AgentListInvocation | AgentInspectInvocation
  | AgentValidateInvocation | AgentCreateInvocation | AgentCloneInvocation | AgentEditInvocation
  | AgentRunInvocation | AgentResumeInvocation | AgentRemoveInvocation

/** Launcher flags shared by the default command and the `web` alias. */
interface BootOptions {
  patch?: string[]
  dumpConfig?: boolean
  dumpDefaultConfig?: boolean
}

/**
 * Repeatable single-value collector: `--patch a.yml --patch b.yml`. Never
 * variadic — a variadic `--patch` would swallow the inner arguments.
 */
const collect = (value: string, previous: string[] = []): string[] => [...previous, value]

/** The launcher's own help text; each app prints its own. */
const HELP_EXAMPLES = `
Examples:
  dsh --profile web                          boot the web profile (same as: dsh web)
  dsh --profile headless "run the tests"     answer one task, print the result, and exit
  dsh --profile tui --patch ./extra.yml      boot a custom profile with one extra overlay
  dsh --profile tui --resume <session>       arguments after the launcher flags reach the app
  dsh --profile web --help                   the web app's own flags and help
  dsh plugin --profile tui add <package> --yes  install a trusted plugin into the tui profile
  dsh plugin --profile tui list              inspect declared plugins without booting
  dsh doctor                                 check the local runtime without booting a profile
  dsh status --json                           inspect the local runtime without booting a profile
  dsh version --json                          print the installed CLI version as JSON
  dsh readiness --json                        inspect Linux and universal readiness evidence
  dsh update-v2 --status --json                inspect upstream reconciliation state without booting
  dsh profile list                            discover local profiles without booting
  dsh profile inspect web                     diagnose one profile without booting
  dsh skill list --json                       list local skills without a model request
  dsh session list --profile web              list durable sessions without a model request
  dsh agent list --profile web                list the profile's agent presets without a model request
`

/**
 * Resolve a boot or dump invocation from the launcher flags and the leftover
 * inner arguments.
 * @param program - the command whose options were parsed (the root, or the `web` alias).
 * @param profile - the profile these flags boot.
 * @param options - the launcher flags commander collected.
 * @param args - the leftover arguments, in argv order.
 * @returns the resolved invocation.
 */
function resolveBoot(program: Command, profile: string, options: BootOptions, args: string[]): DshInvocation {
  const patches = options.patch ?? []
  if (patches.includes('')) program.error('error: --patch needs a path')
  if (options.dumpConfig !== true && options.dumpDefaultConfig !== true) {
    return { mode: 'profile', profile, patches, args }
  }
  if (options.dumpConfig === true && options.dumpDefaultConfig === true) {
    program.error('error: --dump-config and --dump-default-config are mutually exclusive')
  }
  // The dump is boot-free: it never runs app command-line providers, so it
  // cannot show what those flags would decide, and printing a tree that differs
  // from the same invocation's boot would mislead.
  if (args.length > 0) {
    program.error(`error: config dumps take no app arguments, got ${args.map(argument => JSON.stringify(argument)).join(' ')}`)
  }
  const defaultOnly = options.dumpDefaultConfig === true
  if (defaultOnly && patches.length > 0) {
    program.error('error: --dump-default-config prints the bundle layers and takes no --patch')
  }
  return { mode: 'dump-config', profile, defaultOnly, patches }
}

/**
 * Resolve argv into one invocation, or print and exit for help, version, or an
 * error.
 * @param argv - arguments after the Node binary and script.
 * @param version - version string printed by `--version`.
 * @returns the resolved invocation.
 */
export function parseDshArgs(argv: readonly string[], version: string): DshInvocation {
  let resolved: DshInvocation | undefined
  // Annotated, not inferred: the actions below call back into `program`, and an
  // inferred type would be circular through its own chain.
  const program: Command = new Command()
  program
    .name('dsh')
    .version(version, '-V, --version', 'output the version number')
    .description('dsh: boot a DeepSeek Harness profile — an ordered stack of plugin-bundle patch layers under your own overrides.')
    .addHelpText('after', HELP_EXAMPLES)
    .exitOverride()
    // The launcher's flags come first and end at the first token it does not
    // know; everything from there on belongs to the booted app, including
    // its -h. `dsh -h` with no profile still prints this help, below.
    .helpOption(false)
    .allowUnknownOption()
    .passThroughOptions()
    .enablePositionalOptions()
    .argument('[args...]', 'arguments for the booted profile\'s app (see: dsh --profile <name> --help)')
    .option('--profile <name>', 'the profile under $DSH_HOME/profiles to boot')
    .option('--patch <path>', 'extra patch-list overlay applied after the profile layer (repeatable)', collect)
    .option('--dump-config', 'print the composed profile tree and exit')
    .option('--dump-default-config', 'print the profile tree without its user layer or --patch overlays and exit')
    .action((args: string[], options: BootOptions & { profile?: string }) => {
      // With the app owning -h, the launcher's own help is what a bare
      // `dsh -h` (no profile to hand it to) must print.
      if (options.profile === undefined) {
        if (args.some(argument => argument === '-h' || argument === '--help')) program.help()
        program.error('error: --profile <name> is required')
      }
      const profile = options.profile
      if (profile === '') program.error('error: --profile needs a name')
      resolved = resolveBoot(program, profile, options, args)
    })

  /** Reject parent options supplied before a subcommand. */
  const rejectParentOptions = (command: string): void => {
    const parent = program.opts<BootOptions & { profile?: string }>()
    if (parent.profile !== undefined || parent.patch !== undefined
      || parent.dumpConfig !== undefined || parent.dumpDefaultConfig !== undefined) {
      program.error(`error: ${command} takes none of parent --profile, --patch, --dump-config, or --dump-default-config`)
    }
  }

  const web = program.command('web').description('boot the web profile (alias of --profile web); the web app\'s own flags follow')
  web
    .helpOption(false)
    .allowUnknownOption()
    .passThroughOptions()
    .enablePositionalOptions()
    .argument('[args...]', 'arguments for the web app (see: dsh web --help)')
    .option('--patch <path>', 'extra patch-list overlay applied after the profile layer (repeatable)', collect)
    .option('--dump-config', 'print the composed web-profile tree (with the user layer and any --patch) and exit')
    .option('--dump-default-config', 'print the web profile\'s bundle layers (no user layer) and exit')
    .action((args: string[], options: BootOptions) => {
      rejectParentOptions('web')
      resolved = resolveBoot(web, 'web', options, args)
    })

  const plugin = program.command('plugin').description('inspect declared plugins, or use the legacy profile package-manager forwarder')
  plugin
    .requiredOption('--profile <name>', 'the profile whose plugins to manage (initialized on first use)')
    .allowUnknownOption()
    .argument('[args...]', 'pnpm arguments, forwarded verbatim (add <pkg>, remove <pkg>, why <pkg>, ...)')
    .action((args: string[], options: { profile: string }) => {
      rejectParentOptions('plugin')
      if (options.profile === '') program.error('error: --profile needs a name')
      if (args.length === 0) program.error('error: plugin needs pnpm arguments to forward (e.g. add <package>)')
      const operation = args.find(argument => (
        argument === 'list' || argument === 'inspect' || argument === 'validate'
        || argument === 'install' || argument === 'enable' || argument === 'disable'
      ))
      const operationIndex = operation === undefined ? -1 : args.indexOf(operation)
      if (operation === undefined || !args.slice(0, operationIndex).every(argument => argument === '--json')) {
        resolved = { mode: 'plugin', profile: options.profile, args }
        return
      }
      const rest = [...args.slice(0, operationIndex), ...args.slice(operationIndex + 1)]
      const json = rest.includes('--json')
      const positional = rest.filter(argument => argument !== '--json')
      if (operation === 'list') {
        if (positional.length > 0) program.error('error: plugin list accepts only --json')
        resolved = { mode: 'plugin-list', profile: options.profile, json }
      } else if (operation === 'inspect') {
        if (positional.length !== 1 || positional[0] === undefined || positional[0] === '') {
          program.error('error: plugin inspect needs exactly one package name and accepts --json')
        }
        resolved = { mode: 'plugin-inspect', profile: options.profile, plugin: positional[0], json }
      } else if (operation === 'validate') {
        if (positional.length > 1) program.error('error: plugin validate accepts at most one package name and --json')
        resolved = {
          mode: 'plugin-validate',
          profile: options.profile,
          ...(positional[0] === undefined ? {} : { plugin: positional[0] }),
          json,
        }
      } else {
        // These lifecycle verbs have no signed/allowlisted service behind
        // them. Keep their arguments as data for a refusal; never pass them
        // to pnpm or npm.
        resolved = { mode: 'plugin-unsupported', profile: options.profile, action: operation, args: positional, json }
      }
    })

  const doctor = program.command('doctor').description('inspect the dsh runtime and an optional profile without booting or mutating it')
  doctor
    .option('--json', 'print a stable machine-readable report')
    .option('--strict', 'return nonzero when a diagnostic warning is present')
    .option('--profile <name>', 'inspect this profile without initializing it')
    .action((options: { json?: boolean; strict?: boolean; profile?: string }) => {
      rejectParentOptions('doctor')
      if (options.profile === '') program.error('error: doctor --profile needs a name')
      resolved = {
        mode: 'doctor',
        json: options.json === true,
        strict: options.strict === true,
        ...(options.profile === undefined ? {} : { profile: options.profile }),
      }
    })

  for (const operation of ['status', 'health'] as const) {
    const command = program.command(operation)
      .description(`report ${operation === 'status' ? 'runtime status' : 'boot-free health'} without starting a profile`)
    command
      .option('--json', 'print a stable machine-readable report')
      .option('--strict', 'return nonzero when a diagnostic warning is present')
      .option('--profile <name>', 'inspect this profile without initializing it')
      .option('--format <format>', 'render an inspected profile as human or json')
      .action((options: { json?: boolean; strict?: boolean; profile?: string; format?: string }) => {
        rejectParentOptions(operation)
        if (options.profile === '') program.error(`error: ${operation} --profile needs a name`)
        if (options.format !== undefined && options.format !== 'human' && options.format !== 'json') {
          program.error(`error: ${operation} --format must be human or json, got ${JSON.stringify(options.format)}`)
        }
        resolved = {
          mode: 'status',
          operation,
          json: options.json === true,
          strict: options.strict === true,
          ...(options.profile === undefined ? {} : { profile: options.profile }),
          ...(options.format === undefined ? {} : { format: options.format }),
        }
      })
  }

  program.command('version')
    .description('print the installed dsh version without loading a profile')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { json?: boolean }) => {
      rejectParentOptions('version')
      resolved = { mode: 'version', json: options.json === true }
    })

  program.command('readiness')
    .description('inspect the target-scoped Phase 5 readiness record without booting a profile')
    .option('--json', 'print a stable machine-readable report')
    .option('--scope <scope>', 'render linux, universal, or both', 'both')
    .option('--artifact <path>', 'read a repository-relative readiness artifact')
    .action((options: { json?: boolean; scope?: string; artifact?: string }) => {
      rejectParentOptions('readiness')
      const scope = options.scope ?? 'both'
      if (scope !== 'linux' && scope !== 'universal' && scope !== 'both') {
        program.error(`error: readiness --scope must be linux, universal, or both, got ${JSON.stringify(scope)}`)
      }
      if (options.artifact === '') program.error('error: readiness --artifact needs a path')
      resolved = {
        mode: 'readiness',
        json: options.json === true,
        scope,
        ...(options.artifact === undefined ? {} : { artifact: options.artifact }),
      }
    })

  interface UpdateV2Options {
    status?: boolean
    check?: boolean
    dryRun?: boolean
    report?: boolean
    promote?: boolean
    abort?: boolean
    rollback?: string
    initialize?: boolean
    resume?: string | boolean
    verifyCandidate?: string | boolean
    root?: string
    upstream?: string
    ref?: string
    yes?: boolean
    input?: boolean
    json?: boolean
  }

  const updateV2 = program.command('update-v2')
    .description('inspect or reconcile upstream state without booting a profile')
    .allowUnknownOption(false)
  updateV2
    .option('--status', 'inspect the local reconciliation state')
    .option('--check', 'fetch and analyze the upstream target')
    .option('--dry-run', 'analyze the target without creating a candidate')
    .option('--report', 'render the latest persisted analysis report')
    .option('--promote', 'promote a verified candidate')
    .option('--abort', 'remove candidate resources while preserving evidence')
    .option('--rollback [ref]', 'create a new revert commit from the generated anchor or supplied ref')
    .option('--initialize', 'accept the proposed integrated upstream base')
    .option('--resume [id]', 'resume an existing integration, optionally selecting its id')
    .option('--verify-candidate [id]', 'verify an existing candidate, optionally selecting its id')
    .option('--root <path>', 'repository root (defaults to the current directory)')
    .option('--upstream <url>', 'upstream remote URL override')
    .option('--ref <ref>', 'upstream ref override')
    .option('--yes', 'authorize a mutating operation')
    .option('--no-input', 'refuse any interactive confirmation attempt')
    .option('--json', 'print one machine-readable JSON object')
    .action((options: UpdateV2Options) => {
      rejectParentOptions('update-v2')

      const selected: Array<{ operation: UpdateV2Operation; value?: string }> = []
      if (options.status === true) selected.push({ operation: 'status' })
      if (options.check === true) selected.push({ operation: 'check' })
      if (options.dryRun === true) selected.push({ operation: 'dry-run' })
      if (options.report === true) selected.push({ operation: 'report' })
      if (options.promote === true) selected.push({ operation: 'promote' })
      if (options.abort === true) selected.push({ operation: 'abort' })
      if (options.rollback !== undefined) {
        const rollbackRef = typeof options.rollback === 'string' && options.rollback !== '' ? options.rollback : undefined
        selected.push({ operation: 'rollback', ...(rollbackRef === undefined ? {} : { value: rollbackRef }) })
      }
      if (options.initialize === true) selected.push({ operation: 'initialize' })
      if (options.resume !== undefined) {
        const id = typeof options.resume === 'string' ? options.resume : undefined
        if (id === '') program.error('error: update-v2 --resume needs a non-empty id when supplied')
        selected.push({ operation: 'resume', ...(id === undefined ? {} : { value: id }) })
      }
      if (options.verifyCandidate !== undefined) {
        const id = typeof options.verifyCandidate === 'string' ? options.verifyCandidate : undefined
        if (id === '') program.error('error: update-v2 --verify-candidate needs a non-empty id when supplied')
        selected.push({ operation: 'verify-candidate', ...(id === undefined ? {} : { value: id }) })
      }
      if (selected.length > 1) program.error('error: update-v2 operation flags are mutually exclusive')

      if (options.root === '') program.error('error: update-v2 --root needs a path')
      if (options.upstream === '') program.error('error: update-v2 --upstream needs a URL')
      if (options.ref === '') program.error('error: update-v2 --ref needs a ref')

      const choice = selected[0]
      const operation = choice?.operation ?? 'run'
      const value = choice?.value
      resolved = {
        mode: 'update-v2',
        operation,
        ...(options.root === undefined ? {} : { root: options.root }),
        ...(options.upstream === undefined ? {} : { upstreamUrl: options.upstream }),
        ...(options.ref === undefined ? {} : { upstreamRef: options.ref }),
        ...(operation === 'resume' || operation === 'verify-candidate') && value !== undefined
          ? { integrationId: value }
          : {},
        ...(operation === 'rollback' && value !== undefined ? { rollbackRef: value } : {}),
        yes: options.yes === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })

  const skillCommand = program.command('skill').description('inspect local skills or create a local scaffold without remote installation')
  skillCommand
    .command('list')
    .option('--cwd <path>', 'workspace whose project skill roots are included (defaults to the invoking directory)')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { cwd?: string; json?: boolean }) => {
      rejectParentOptions('skill list')
      resolved = { mode: 'skill-list', cwd: resolve(options.cwd ?? process.cwd()), json: options.json === true }
    })
  skillCommand
    .command('inspect <name>')
    .option('--cwd <path>', 'workspace whose project skill roots are included (defaults to the invoking directory)')
    .option('--json', 'print a stable machine-readable report')
    .action((name: string, options: { cwd?: string; json?: boolean }) => {
      rejectParentOptions('skill inspect')
      if (name === '') program.error('error: skill inspect needs a name')
      resolved = {
        mode: 'skill-inspect',
        name,
        cwd: resolve(options.cwd ?? process.cwd()),
        json: options.json === true,
      }
    })
  skillCommand
    .command('validate [name]')
    .option('--cwd <path>', 'workspace whose project skill roots are included (defaults to the invoking directory)')
    .option('--json', 'print a stable machine-readable report')
    .action((name: string | undefined, options: { cwd?: string; json?: boolean }) => {
      rejectParentOptions('skill validate')
      if (name === '') program.error('error: skill validate needs a non-empty name')
      resolved = {
        mode: 'skill-validate',
        ...(name === undefined ? {} : { name }),
        cwd: resolve(options.cwd ?? process.cwd()),
        json: options.json === true,
      }
    })
  skillCommand
    .command('create <name>')
    .option('--description <text>', 'short routing description for the generated skill')
    .option('--yes', 'confirm creation of the local scaffold')
    .option('--dry-run', 'validate and print the planned scaffold without writing')
    .option('--no-input', 'refuse to prompt; --yes is still required for a write')
    .option('--json', 'print a stable machine-readable report')
    .action((name: string, options: { description?: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean }) => {
      rejectParentOptions('skill create')
      if (name === '') program.error('error: skill create needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: skill create cannot combine --yes and --dry-run')
      resolved = {
        mode: 'skill-create',
        name,
        ...(options.description === undefined ? {} : { description: options.description }),
        dryRun: options.dryRun === true,
        yes: options.yes === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })
  for (const action of ['install', 'enable', 'disable', 'remove'] as const) {
    skillCommand
      .command(`${action} [name]`)
      .option('--json', 'print a stable machine-readable refusal')
      .action((name: string | undefined, options: { json?: boolean }) => {
        rejectParentOptions(`skill ${action}`)
        if (name === '') program.error(`error: skill ${action} needs a non-empty name when supplied`)
        resolved = {
          mode: 'skill-unsupported',
          action,
          ...(name === undefined ? {} : { target: name }),
          json: options.json === true,
        }
      })
  }

  const profileCommand = program.command('profile').description('discover and diagnose profiles without initializing or booting them')
  profileCommand
    .command('list')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { json?: boolean }) => {
      rejectParentOptions('profile list')
      resolved = { mode: 'profile-list', json: options.json === true }
    })
  for (const operation of ['inspect', 'validate'] as const) {
    profileCommand
      .command(`${operation} <name>`)
      .option('--json', 'print a stable machine-readable report')
      .action((name: string, options: { json?: boolean }) => {
        rejectParentOptions(`profile ${operation}`)
        if (name === '') program.error(`error: profile ${operation} needs a name`)
        resolved = { mode: 'profile-inspect', profile: name, operation, json: options.json === true }
      })
  }

  const sessionCommand = program.command('session').description('read durable session metadata through a selected profile without starting a model')
  sessionCommand
    .command('list')
    .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the sessions')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { profile: string; json?: boolean }) => {
      rejectParentOptions('session list')
      if (options.profile === '') program.error('error: session list --profile needs a name')
      resolved = { mode: 'session-list', profile: options.profile, json: options.json === true }
    })
  sessionCommand
    .command('inspect <id>')
    .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the session')
    .option('--json', 'print a stable machine-readable report')
    .action((id: string, options: { profile: string; json?: boolean }) => {
      rejectParentOptions('session inspect')
      if (id === '') program.error('error: session inspect needs an id')
      if (options.profile === '') program.error('error: session inspect --profile needs a name')
      resolved = { mode: 'session-inspect', profile: options.profile, session: id, json: options.json === true }
    })
  sessionCommand
    .command('quality <id>')
    .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the session')
    .option('--json', 'print a stable machine-readable report')
    .action((id: string, options: { profile: string; json?: boolean }) => {
      rejectParentOptions('session quality')
      if (id === '') program.error('error: session quality needs an id')
      if (options.profile === '') program.error('error: session quality --profile needs a name')
      resolved = { mode: 'session-quality', profile: options.profile, session: id, json: options.json === true }
    })
  sessionCommand
    .command('delete <id>')
    .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the session')
    .option('--yes', 'confirm deletion of this durable session')
    .option('--dry-run', 'validate the session and report what would be deleted without writing')
    .option('--no-input', 'refuse to prompt; --yes is still required for a write')
    .option('--json', 'print a stable machine-readable report')
    .action((id: string, options: { profile: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean }) => {
      rejectParentOptions('session delete')
      if (id === '') program.error('error: session delete needs an id')
      if (options.profile === '') program.error('error: session delete --profile needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: session delete cannot combine --yes and --dry-run')
      resolved = {
        mode: 'session-delete',
        profile: options.profile,
        session: id,
        yes: options.yes === true,
        dryRun: options.dryRun === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })
  sessionCommand
    .command('export <id>')
    .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the session')
    .option('--format <format>', 'safe (default), diagnostic, or raw')
    .option('--raw', 'shortcut for --format raw; requires --ack-raw')
    .option('--diagnostic', 'shortcut for --format diagnostic')
    .option('--ack-raw', 'acknowledge that raw mode emits the complete sensitive transcript')
    .option('--json', 'print a stable machine-readable report')
    .action((id: string, options: {
      profile: string
      format?: string
      raw?: boolean
      diagnostic?: boolean
      ackRaw?: boolean
      json?: boolean
    }) => {
      rejectParentOptions('session export')
      if (id === '') program.error('error: session export needs an id')
      if (options.profile === '') program.error('error: session export --profile needs a name')
      if (options.raw === true && options.diagnostic === true) program.error('error: session export cannot combine --raw and --diagnostic')
      if (options.raw === true && options.format !== undefined) program.error('error: session export cannot combine --raw and --format')
      if (options.diagnostic === true && options.format !== undefined) program.error('error: session export cannot combine --diagnostic and --format')
      const format = options.raw === true ? 'raw' : options.diagnostic === true ? 'diagnostic' : options.format ?? 'safe'
      if (format !== 'safe' && format !== 'diagnostic' && format !== 'raw') {
        program.error('error: session export --format must be safe, diagnostic, or raw')
      }
      if (format === 'raw' && options.ackRaw !== true) program.error('error: raw session export requires --ack-raw')
      if (format !== 'raw' && options.ackRaw === true) program.error('error: --ack-raw is valid only with raw session export')
      resolved = {
        mode: 'session-export',
        profile: options.profile,
        session: id,
        exportFormat: format,
        acknowledgeRaw: options.ackRaw === true,
        json: options.json === true,
      }
    })
  for (const operation of ['verify', 'timeline'] as const) {
    sessionCommand
      .command(`${operation} <id>`)
      .requiredOption('--profile <name>', 'the existing profile whose persistence service owns the session')
      .option('--json', 'print a stable machine-readable report')
      .action((id: string, options: { profile: string; json?: boolean }) => {
        rejectParentOptions(`session ${operation}`)
        if (id === '') program.error(`error: session ${operation} needs an id`)
        if (options.profile === '') program.error(`error: session ${operation} --profile needs a name`)
        resolved = {
          mode: `session-${operation}`,
          profile: options.profile,
          session: id,
          json: options.json === true,
        }
      })
  }
  for (const operation of ['fork', 'resume'] as const) {
    sessionCommand
      .command(`${operation} <id>`)
      .requiredOption('--profile <name>', 'the existing profile that would own the lifecycle operation')
      .option('--json', 'print a stable machine-readable refusal')
      .action((id: string, options: { profile: string; json?: boolean }) => {
        rejectParentOptions(`session ${operation}`)
        if (id === '') program.error(`error: session ${operation} needs an id`)
        if (options.profile === '') program.error(`error: session ${operation} --profile needs a name`)
        resolved = {
          mode: `session-${operation}`,
          profile: options.profile,
          session: id,
          json: options.json === true,
        }
      })
  }

  const agentCommand = program.command('agent').description('inspect agent presets or use an existing profile agent driver')
  agentCommand
    .command('list')
    .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { profile: string; json?: boolean }) => {
      rejectParentOptions('agent list')
      if (options.profile === '') program.error('error: agent list --profile needs a name')
      resolved = { mode: 'agent-list', profile: options.profile, json: options.json === true }
    })
  for (const operation of ['inspect', 'validate'] as const) {
    agentCommand
      .command(`${operation} <name>`)
      .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
      .option('--json', 'print a stable machine-readable report')
      .action((name: string, options: { profile: string; json?: boolean }) => {
        rejectParentOptions(`agent ${operation}`)
        if (name === '') program.error(`error: agent ${operation} needs a name`)
        if (options.profile === '') program.error(`error: agent ${operation} --profile needs a name`)
        resolved = {
          mode: operation === 'inspect' ? 'agent-inspect' : 'agent-validate',
          profile: options.profile,
          preset: name,
          json: options.json === true,
        }
      })
  }
  agentCommand
    .command('create <name>')
    .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
    .option('--from <preset>', 'source preset to copy; defaults to the roster default')
    .option('--name <displayName>', 'display name written to the copied preset metadata')
    .option('--yes', 'confirm creation of the copied preset')
    .option('--dry-run', 'validate and print the planned copy without writing')
    .option('--no-input', 'refuse to prompt; --yes is still required for a write')
    .option('--json', 'print a stable machine-readable report')
    .action((
      name: string,
      options: { profile: string; from?: string; name?: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean },
    ) => {
      rejectParentOptions('agent create')
      if (name === '') program.error('error: agent create needs a name')
      if (options.profile === '') program.error('error: agent create --profile needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: agent create cannot combine --yes and --dry-run')
      resolved = {
        mode: 'agent-create',
        profile: options.profile,
        preset: name,
        ...(options.from === undefined ? {} : { source: options.from }),
        ...(options.name === undefined ? {} : { name: options.name }),
        dryRun: options.dryRun === true,
        yes: options.yes === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })
  agentCommand
    .command('clone <source> <name>')
    .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
    .option('--name <displayName>', 'display name written to the copied preset metadata')
    .option('--yes', 'confirm creation of the copied preset')
    .option('--dry-run', 'validate and print the planned copy without writing')
    .option('--no-input', 'refuse to prompt; --yes is still required for a write')
    .option('--json', 'print a stable machine-readable report')
    .action((
      source: string,
      name: string,
      options: { profile: string; name?: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean },
    ) => {
      rejectParentOptions('agent clone')
      if (source === '' || name === '') program.error('error: agent clone needs source and name')
      if (options.profile === '') program.error('error: agent clone --profile needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: agent clone cannot combine --yes and --dry-run')
      resolved = {
        mode: 'agent-clone',
        profile: options.profile,
        source,
        preset: name,
        ...(options.name === undefined ? {} : { name: options.name }),
        dryRun: options.dryRun === true,
        yes: options.yes === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })
  agentCommand
    .command('edit <name>')
    .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
    .option('--yes', 'reserved for a future edit service; never enables an unsafe write')
    .option('--dry-run', 'report the unsupported edit without writing')
    .option('--no-input', 'refuse to prompt')
    .option('--json', 'print a stable machine-readable refusal')
    .action((name: string, options: { profile: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean }) => {
      rejectParentOptions('agent edit')
      if (name === '') program.error('error: agent edit needs a name')
      if (options.profile === '') program.error('error: agent edit --profile needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: agent edit cannot combine --yes and --dry-run')
      resolved = {
        mode: 'agent-edit',
        profile: options.profile,
        preset: name,
        dryRun: options.dryRun === true,
        yes: options.yes === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })
  agentCommand
    .command('run')
    .requiredOption('--profile <name>', 'the existing profile containing the supported agent driver')
    .option('--json', 'print a stable machine-readable refusal when no driver is present')
    .allowUnknownOption()
    .passThroughOptions()
    .enablePositionalOptions()
    .argument('[args...]', 'arguments for the existing profile agent driver')
    .action((args: string[], options: { profile: string; json?: boolean }) => {
      rejectParentOptions('agent run')
      if (options.profile === '') program.error('error: agent run --profile needs a name')
      if (args.length === 0) program.error('error: agent run needs a task or profile argument')
      resolved = { mode: 'agent-run', profile: options.profile, args, json: options.json === true }
    })
  agentCommand
    .command('resume <id>')
    .requiredOption('--profile <name>', 'the existing profile that would own the resume operation')
    .option('--json', 'print a stable machine-readable unsupported-operation report')
    .action((id: string, options: { profile: string; json?: boolean }) => {
      rejectParentOptions('agent resume')
      if (id === '') program.error('error: agent resume needs an id')
      if (options.profile === '') program.error('error: agent resume --profile needs a name')
      resolved = { mode: 'agent-resume', profile: options.profile, session: id, json: options.json === true }
    })
  agentCommand
    .command('remove <name>')
    .requiredOption('--profile <name>', 'the existing profile whose agent-presets service owns the roster')
    .option('--yes', 'confirm deletion of this locally authored preset')
    .option('--dry-run', 'validate the target without deleting it')
    .option('--no-input', 'refuse to prompt; --yes is still required for a write')
    .option('--json', 'print a stable machine-readable report')
    .action((name: string, options: { profile: string; yes?: boolean; dryRun?: boolean; input?: boolean; json?: boolean }) => {
      rejectParentOptions('agent remove')
      if (name === '') program.error('error: agent remove needs a name')
      if (options.profile === '') program.error('error: agent remove --profile needs a name')
      if (options.yes === true && options.dryRun === true) program.error('error: agent remove cannot combine --yes and --dry-run')
      resolved = {
        mode: 'agent-remove',
        profile: options.profile,
        preset: name,
        yes: options.yes === true,
        dryRun: options.dryRun === true,
        noInput: options.input === false,
        json: options.json === true,
      }
    })

  const workflowCommand = program.command('workflow').description('inspect durable workflow records or report whether a live workflow driver is available')
  workflowCommand
    .command('list')
    .requiredOption('--profile <name>', 'the existing profile whose session persistence service owns workflow records')
    .option('--json', 'print a stable machine-readable report')
    .action((options: { profile: string; json?: boolean }) => {
      rejectParentOptions('workflow list')
      if (options.profile === '') program.error('error: workflow list --profile needs a name')
      resolved = { mode: 'workflow-list', profile: options.profile, json: options.json === true }
    })
  for (const operation of ['inspect', 'validate', 'status', 'cancel'] as const) {
    const command = workflowCommand
      .command(`${operation} <runId>`)
      .requiredOption('--profile <name>', 'the existing profile whose session persistence service owns workflow records')
      .option('--session <id>', 'inspect only this durable session')
      .option('--json', 'print a stable machine-readable report')
    if (operation === 'cancel') command.option('--reason <text>', 'durable operator cancellation reason')
    command.action((runId: string, options: { profile: string; session?: string; reason?: string; json?: boolean }) => {
      rejectParentOptions(`workflow ${operation}`)
      if (runId === '') program.error(`error: workflow ${operation} needs a run id`)
      if (options.profile === '') program.error(`error: workflow ${operation} --profile needs a name`)
      if (options.session === '') program.error(`error: workflow ${operation} --session needs an id`)
      if (options.reason === '') program.error('error: workflow cancel --reason needs text')
      resolved = {
        mode: `workflow-${operation}`,
        profile: options.profile,
        run: runId,
        ...(options.session === undefined ? {} : { session: options.session }),
        ...(options.reason === undefined ? {} : { reason: options.reason }),
        json: options.json === true,
      }
    })
  }
  workflowCommand
    .command('run')
    .requiredOption('--profile <name>', 'the profile that would provide a live workflow driver')
    .option('--session <id>', 'the parent session, when a future live driver supports it')
    .option('--json', 'print a stable machine-readable refusal')
    .allowUnknownOption()
    .passThroughOptions()
    .enablePositionalOptions()
    .argument('[args...]', 'workflow script or driver arguments')
    .action((args: string[], options: { profile: string; session?: string; json?: boolean }) => {
      rejectParentOptions('workflow run')
      if (options.profile === '') program.error('error: workflow run --profile needs a name')
      if (options.session === '') program.error('error: workflow run --session needs an id')
      resolved = {
        mode: 'workflow-run',
        profile: options.profile,
        ...(options.session === undefined ? {} : { session: options.session }),
        args,
        json: options.json === true,
      }
    })

  try {
    program.parse(argv, { from: 'user' })
  } catch (error) {
    if (error instanceof CommanderError) {
      return process.exit(error.exitCode === CLI_EXIT_CODES.success ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.usage)
    }
    return process.exit(CLI_EXIT_CODES.runtime)
  }
  /* v8 ignore next -- an action resolves or Commander throws */
  if (resolved === undefined) throw new Error('dsh: no invocation resolved')
  return resolved
}
