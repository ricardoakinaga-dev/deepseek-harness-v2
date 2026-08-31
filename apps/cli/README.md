# `@deepseek-ai/dsh`

English | [中文](README.zh.md)

The `dsh` command is the product launcher for profiles: ordered stacks of plugin-bundle patch layers under the user's own overrides. [`src/args.ts`](src/args.ts) owns the command grammar, and [`src/bin.ts`](src/bin.ts) loads only the selected runner. Invalid commands, options from another mode, configuration errors, and boot failures exit nonzero.

## Entry modes

| Command | Purpose |
|---|---|
| `dsh --profile <name>` | Boot the named profile under `$DSH_HOME/profiles/<name>`. |
| `dsh --profile headless "job"` | Run one fresh persisted session, print the final answer, and exit. |
| `dsh web` | Alias of `--profile web`. |
| `dsh plugin list|inspect|validate --profile <name> [--json]` | Inspect declared profile packages and bundle patch files without booting or initializing the profile. |
| `dsh plugin --profile <name> <pnpm args>` | Use the guarded profile package-manager escape hatch; read-only verbs (`why`, `list`, `outdated`, `view`, `info`, `which`, `licenses`, `root`) are allowlisted and mutations require `--yes`. |
| `dsh doctor [--profile <name>] [--json]` | Inspect runtime and profile files without booting or initializing them. |
| `dsh status|health [--profile <name>] [--json]` | Report the same boot-free diagnostics under an operational status name; `health` is an alias. |
| `dsh version --json` | Print the installed CLI version without loading a profile. |
| `dsh profile list [--json]` | Discover existing profile directories without booting or initializing them. |
| `dsh profile inspect|validate <name> [--json]` | Inspect one profile's existing metadata and file state without booting it. |
| `dsh skill list|inspect|validate [name] [--json]` | Discover, inspect, and validate local filesystem skills without a model request. |
| `dsh skill create <name> --yes|--dry-run [--json]` | Create or preview a local `$DSH_HOME/skills/<name>` scaffold; no remote installation is attempted. |
| `dsh agent list|inspect|validate --profile <name> [--json]` | Discover an existing profile's agent-preset registry; validation is discovery health only. |
| `dsh agent create|clone <name> --profile <name> [--yes|--dry-run] [--json]` | Copy an existing preset through the service's safe authoring API. |
| `dsh agent edit <name> --profile <name> [--json]` | Refuse in-place editing because no safe editor API exists; it never invokes an arbitrary editor. |
| `dsh agent run --profile <name> <task>` | Run only a profile's existing headless driver, with a real profile boot and its normal model requirements. |
| `dsh agent resume|remove ...` | Refuse unsupported resume or require `--yes` for service-owned removal; neither operation fakes success. |
| `dsh workflow list|inspect|validate --profile <name> ... [--json]` | Project durable workflow records from existing session logs without running a workflow. |
| `dsh workflow run --profile <name> ...` | Fail closed because the existing workflow engine requires a live parent agent. |
| `dsh session list --profile <name> [--json]` | List durable sessions through the profile's existing JSONL persistence service. |
| `dsh session inspect <id> --profile <name> [--json]` | Read one durable session's header and event summary without repair or resume. |
| `dsh session quality <id> --profile <name> [--json]` | Project durable quality runs and their fail-closed scorecard status without repair or resume. |
| `dsh session delete|export|verify|timeline ...` | Use the existing persistence service for deletion, raw export, logical verification, or event identity projection. |
| `dsh session fork|resume ...` | Fail closed because the CLI has no generic parent-agent lifecycle driver. |

The invoking directory is the default workspace root. The `web` and `headless` profiles auto-initialize on first use from shipped templates; any other profile must be created through `dsh plugin`.

## App arguments

The launcher parses only its own flags and hands everything after them to the booted profile, where any injected app plugin may parse the shared immutable snapshot ([`dsh-cmdline`](../../packages/boot/cmdline/README.md)). Launcher flags therefore come first, and the first token the launcher does not recognize starts the app's arguments:

```sh
dsh --profile web --port 8080       # --port belongs to the web app
dsh --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
dsh --profile headless "run the tests"
dsh --profile web --help            # the web app's flags, not the launcher's
dsh --help                          # the launcher's own help
dsh doctor --profile web --json     # inspect without starting or mutating the web profile
```

`dsh doctor` never reads API-key values, makes provider requests, evaluates profile code, or creates missing files. It reports host facts, the symbolic harness home, optional profile manifest and file presence, and a credential-free provider-probe warning. `--strict` returns the validation exit code for warnings; without it, only errors return nonzero.

`dsh status` and `dsh health` reuse the same report and checks without booting a profile; `status` identifies the operation in JSON and `health` is an equivalent alias. `dsh version --json` reads only the CLI manifest and returns `{schemaVersion, version}`.

The operational profile commands are read-only. `profile list` only discovers existing directories; `profile inspect` and `profile validate` reuse the same profile checks as `doctor` and never initialize a missing profile. Read-only reports and refusal-capable operations support `--json`; JSON stdout contains only the versioned report, while diagnostics go to stderr. A supported `agent run` hands its output to the selected real driver.

Session commands require an explicit existing profile because persistence is supplied by the profile composition. They boot a temporary storage-only Loader tree containing the existing Typert registry, SessionStore, and JSONL persistence provider. No agent, model, Web server, or profile app rows are started; the temporary root is removed after the command. If the profile is missing, the storage provider is not exactly the supported JSONL provider, or the storage graph cannot boot, the command exits nonzero with the reason instead of reporting an empty list. `session inspect`, `quality`, `verify`, and `timeline` use non-mutating service reads; `quality` folds the durable quality events through the local provider's verifier and reports `not-run`, `incomplete`, `inconclusive`, or `complete`, so an invalid attestation cannot appear as success. `export` returns a safe projection by default and only reads the backend-owned raw artifact after acknowledgement; `delete --dry-run` validates without writing, while actual JSONL deletion is refused because this isolated CLI context cannot fence a live writer in another process. `fork` and `resume` are explicit machine-readable refusals because the CLI does not assemble a generic live agent owner.

Agent commands require a profile that already exposes `ctx.agentPresets`; they use that registry's list, resolve, read, copy, and remove methods and never create an Agent. `agent create <name>` copies the roster default unless `--from <preset>` is supplied; `agent clone <source> <name>` is the explicit alias. Both validate the source and target before writing, require `--yes` for a write, support `--dry-run`, and delegate the atomic, owner-only copy to `AgentPresets.copy`. `agent edit` is an explicit refusal because the service has no in-place edit API; the CLI does not invoke an editor or accept unchecked composition text. `agent validate` checks the registry's existing discovery health, not whether every plugin row can be mounted in a live agent. `agent run` is forwarded only when the profile contains the shipped headless driver, so it performs a real boot and may require credentials; `agent resume` is fail-closed. Workflow list, inspect, and validate project the existing `tool-workflow/*` records from durable session logs; each run summary has a derived `status`: an explicit `run-end` reports its terminal `stopReason`, an incomplete run is `running` only while the turn or step that was open at `run-start` remains open, and a missing `run-end` after that owner closes is `interrupted`. Cold persistence inspection uses the existing restart-repair closers only in memory, so an incomplete prefix is not presented as live after restart. This status is observational and adds no control or resume behavior. Malformed records that cannot be owned by a run are reported as session-level `issues`, and list/validate return the validation exit code. Workflow run is fail-closed because `ctx.workflowEngine.start()` requires a live parent Agent and model route. Unsupported and destructive operations accept `--json` where applicable and return `supported:false` or a confirmation refusal with an actionable `next` field.

Skill commands use the existing local `ctx.skills` registry and filesystem provider in a temporary boot-free tree. `skill list`, `inspect`, and `validate` read project `.dsh/skills`/`.agents/skills` roots plus the configured user roots; they do not load a profile or make a model request. `skill create` writes only `$DSH_HOME/skills/<name>`, generates `SKILL.md`, `README.md`, and `.validation/fixture.yml`, refuses an occupied target, and requires `--yes` unless `--dry-run` is selected. `skill install`, `enable`, `disable`, and `remove` return a structured security refusal because no signed local lifecycle or remote source service exists; they never call npm or pnpm.

CLI-owned operational reports use stable exit codes: `0` success, `2` usage, `3` configuration, `4` validation or missing mutation confirmation, `5` permission, `6` provider, `7` unexpected runtime, `8` security-policy refusal, and `9` not found. With `--json`, supported operational failures emit one versioned error report containing the category, numeric code, and sanitized message; lifecycle refusals and confirmation responses also include their actionable `next` field. Without `--json`, the same diagnostic is written to stderr. The guarded plugin escape hatch returns a security refusal before unsafe verbs run. Profile boot and app-specific model drivers retain their existing runtime-owned codes.

## Profiles

A profile directory holds a `package.json` (out-of-tree plugin dependencies plus the profile manifest `dsh.profile` with its ordered `bundles` list) and a `cordis.patch.yml` (the user's own patch layer).

The tree composes over an empty root:
- each bundle's patch in `dsh.profile.bundles` order
- then the profile's `cordis.patch.yml`, then the home-level `$DSH_HOME/cordis.patch.yml`
- then `--patch` overlays

Bundles named in `dsh.profile.bundles` resolve from the dsh installation first (`@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, `@deepseek-ai/dsh-headless`), then from the profile's own `node_modules`, where pnpm installs out-of-tree plugins.

Use `--dump-default-config` and `--dump-config` to inspect the composed tree without booting it.

The [CLI behavior reference](reference/README.md) owns exact layer precedence, flags, shutdown behavior, deployment defaults, and source execution.

## Development

Production runs require built package and frontend artifacts. From the repository root, run `pnpm run build` separately, then use `pnpm dsh <args...>` to run the TypeScript entry and forward every argument; the [source-execution reference](reference/README.md#source-execution) owns the module-resolution contract.
