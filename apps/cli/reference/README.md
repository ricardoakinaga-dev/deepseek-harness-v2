# `dsh` CLI behavior reference

English | [中文](README.zh.md)

This reference defines the profile, session, status, version, agent, skill, workflow, doctor, web-alias, plugin-management, and config-dump command modes. Argv is parsed once through [`src/args.ts`](../src/args.ts), and [`src/bin.ts`](../src/bin.ts) dynamically imports only the selected runner.

## Operational discovery

The operational commands are intentionally narrow: discovery and verification are read-only, while deletion delegates to an existing service and lifecycle gaps fail closed:

```sh
dsh profile list
dsh profile inspect web
dsh profile validate web --json
dsh status --profile web --json
dsh session list --profile web
dsh session inspect <session-id> --profile web --json
dsh session quality <session-id> --profile web --json
dsh plugin list --profile web --json
dsh plugin validate --profile web --json
dsh skill list --json
dsh skill validate --json
dsh agent list --profile web --json
dsh agent create coding --profile web --from standard --dry-run --json
dsh workflow list --profile web --json
```

`dsh profile list` discovers only existing directories under `$DSH_HOME/profiles`; it does not create the home, initialize a shipped template, heal module links, or parse patch files. `dsh profile inspect` and `dsh profile validate` inspect the selected profile's existing manifest and file presence through the same checks exposed by `dsh doctor --profile <name>`. A missing profile remains an error for inspection; no command in this group silently initializes it. `validate` returns nonzero when a profile check is an error, while warnings remain visible in the report.

`dsh status` and `dsh health` are boot-free aliases over the doctor checks; `--strict` makes the deliberate unprobed-provider warning fail. `dsh version --json` reads the CLI package manifest only and returns a versioned object, so none of these commands reads an API key or starts a model.

Read-only reports and refusal-capable operations accept `--json`. Their JSON stdout is one versioned report with no human prose; failures and other diagnostics go to stderr. A supported `agent run` passes output through to its selected driver. Reports are metadata-only: profile listing does not evaluate `!!js`, and profile inspection does not boot plugin code.

`dsh session list --profile <name>` and `dsh session inspect <id> --profile <name>` use the existing `ctx.sessionPersistence` service rather than a second filesystem reader. Because persistence is selected by the profile composition, the profile must already exist and the command must be told which profile owns it. The CLI builds a temporary root and boots only the composed Typert registry, SessionStore, and supported JSONL persistence provider. It excludes the agent, LLM, Web server, and all other profile rows, so it does not require an API key or issue a model request. The temporary root is removed after the command.

`dsh session quality <id> --profile <name> [--json]` folds the inspected quality events with the same deterministic local provider rules and verifies strict artifact bytes relative to the session's recorded cwd. It returns one compact projection per quality run: `not-run` when no run exists, `incomplete` while the run has no valid terminal attestation, `inconclusive` for a stopped or tampered run that cannot be certified, and `complete` only for a valid attestation and completable stop. A changed artifact, stale arbitration, or invalid attestation is an error or non-complete status; it is never normalized into a green result.

The remaining session operations use the same service: `session delete <id> --profile <name> --dry-run` checks existence without changing storage; an actual JSONL delete is refused because this isolated CLI context cannot fence a live writer in another process. `session verify` and `session timeline` call non-mutating `inspect()` and never commit recovery. `session export <id> --profile <name>` is safe by default: it reports metadata, event counts, and no payloads. `--format diagnostic` adds sequence, timestamp, and event-type identity without payloads. `--format raw --ack-raw` is the only mode that reads the backend's complete JSONL artifact, and JSON mode marks the output as acknowledged; the terminal raw mode writes the artifact to stdout and warns on stderr. `session fork` and `session resume` return a versioned `supported:false` refusal because the CLI has no generic parent-agent driver and never copies event files or starts a partial profile.

### Local skills

`dsh skill list [--cwd <path>] [--json]`, `dsh skill inspect <name> [--cwd <path>] [--json]`, and `dsh skill validate [name] [--cwd <path>] [--json]` use the existing `ctx.skills` registry and filesystem provider in a temporary root. They scan the selected project roots, `$DSH_HOME/skills`, and `$DSH_AGENTS_HOME/skills` without loading a profile, evaluating an agent preset, or making a model request. A provider discovery failure is reported as incomplete and exits with the provider code; a missing named skill exits with the not-found code.

`dsh skill create <name> --yes [--description <text>] [--no-input] [--json]` writes only a new directory under `$DSH_HOME/skills`. It generates `SKILL.md`, `README.md`, and `.validation/fixture.yml`; the generated capability and permission metadata is descriptive and does not grant runtime access. `--dry-run` performs name and target checks and prints a versioned plan without writing. An occupied target, invalid kebab-case name, or missing `--yes` returns a non-success result, and the writer never overwrites an existing path. `skill install`, `enable`, `disable`, and `remove` are explicit security refusals: no signed lifecycle or remote source service exists, so the CLI never invokes npm, pnpm, or an editor for these verbs.

Agent operations require a profile that exposes the existing `ctx.agentPresets` registry: `agent list`, `agent inspect <name>`, and `agent validate <name>` use its discovery/list/resolve/read methods. `agent create <name> --profile <profile> [--from <source>] [--yes|--dry-run] [--name <display-name>] [--no-input] [--json]` copies the roster default or the selected source through `AgentPresets.copy`; `agent clone <source> <name>` is the explicit source-first form. Both re-check source, target occupancy, writable-root availability, and confirmation inside the service operation; the service performs the whole-directory copy through its atomic authoring path and never overwrites a target. `agent edit <name>` returns `supported:false` because the service has no in-place editor API, and the CLI will not invoke an arbitrary editor or accept unchecked composition text. `agent remove <name> --yes` uses service-owned deletion and refuses shipped presets; `--dry-run` resolves the target and reports `changed:false` without deleting it. Validation is the registry's discovery health check; it does not mount executable preset rows. `agent run --profile <name> <task>` is composable only for a profile that declares the shipped `headless-runner`, and then performs the normal real boot with normal model and credential requirements. `agent resume` returns `supported:false` because no generic CLI resume driver exists.

Workflow discovery is a projection of existing `tool-workflow/*` events in durable session logs: `workflow list` scans sessions, and `workflow inspect <run-id>` and `workflow validate <run-id>` can accept `--session <id>` to avoid an all-session scan. An open run whose owning durable Turn or Step has closed without `run-end` is reported as `interrupted`, not `running`; inspection does not repair or resume it. They do not execute scripts. `workflow run` returns `supported:false`; the existing `ctx.workflowEngine.start()` contract requires a live parent Agent, and the CLI does not invent one or claim a model-free run.

The session commands currently accept exactly `@deepseek-ai/dsh-session-persistence-jsonl`. A missing provider, multiple providers, another backend, unresolved package, or failed storage-only boot is a clear nonzero error; the CLI never turns that condition into an empty session list. `list()` reads lightweight durable headers. `inspect`, `verify`, and `timeline` use the persistence service's non-mutating `inspect()` method, report logical state, and do not commit crash repair, resume a Session, or create an Agent. Machine-readable refusals and destructive confirmation failures use a nonzero exit code and an actionable `next` field.

### CLI-owned exit codes

The boot-free operational commands, plugin inventory, skill commands, and agent-preset authoring use this stable mapping:

| Code | Category | Meaning |
|---:|---|---|
| `0` | success | The requested operation completed, or a dry run completed. |
| `2` | usage | Commander rejected the command grammar or option combination. |
| `3` | configuration | A local profile or configuration document cannot be used. |
| `4` | validation | Input or discovered data is invalid, including an unconfirmed supported mutation. |
| `5` | permission | The current user cannot perform the requested filesystem operation. |
| `6` | provider | A required provider could not be loaded or completed discovery. |
| `7` | runtime | An unexpected operational failure occurred. |
| `8` | security | The command is refused by a capability or supply-chain policy. |
| `9` | not-found | The selected profile, plugin, skill, preset, or session is absent. |

`--json` reports keep `schemaVersion`, operation, and an actionable reason stable; unsupported lifecycle commands always return a nonzero code. The legacy `dsh plugin --profile <name> <pnpm args>` forwarder is deliberately outside this table and preserves pnpm's exit code. Profile boot and app-specific model drivers retain their existing runtime-owned codes.

## Profile boot

`dsh --profile <name>` boots the profile at `$DSH_HOME/profiles/<name>`. The effective tree is composed over an empty root by applying, in order: each bundle patch named in the profile manifest's `dsh.profile.bundles` list, the profile's own `cordis.patch.yml`, the home-level `$DSH_HOME/cordis.patch.yml` (machine-local preferences shared by every profile, so it outranks the per-profile layer), and each `--patch <path>` overlay in argv order. Later layers win per row; a patch replaces the targeted row's complete `config` value rather than deep-merging keys, and may insert new rows. A parse, schema, resolution, or plugin boot failure is reported and exits nonzero. SIGINT and SIGTERM dispose the mounted root before exit.

Bundle names resolve from the dsh installation first, then from the profile directory. In-box bundles (`@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, `@deepseek-ai/dsh-headless`) therefore always come from the same installation as the running `dsh`; out-of-tree bundles come from the profile's pnpm-managed `node_modules`. A bare plugin `name` in any patch row resolves through the profile directory's Node parent-walk, which reaches the maintained installation fallback `$DSH_HOME/profiles/node_modules` (one symlink per package the installation's app and bundles depend on, healed on every launch).

The `web` and `headless` profiles auto-initialize from shipped templates on first use (`web`: base + web-app; `headless`: base + headless). Any other missing profile fails loud with a hint to review a package and run `dsh plugin --profile <name> add <package> --yes`.

### App arguments

The launcher's flags come first and end at the first token it does not recognize; everything from there on is handed to the booted profile verbatim through `ctx.cmdlineArgs`, where any injected app plugin may parse it ([`dsh-cmdline`](../../../packages/boot/cmdline/README.md)). `dsh --profile web --port 8080` therefore reaches the web app's `--port`, `dsh --profile web --help` prints that app's help and boots nothing, and `dsh --help` (no profile to hand it to) prints the launcher's own. `-V`/`--version` prints the launcher's version when it appears before the app-argument boundary.

A composition mounts once. An ordinary plugin injects `cmdlineArgs`, parses this app's arguments, and provides what it resolved as a service; each row configured from flags injects that service, and Loader waits for it before evaluating the row's config (`port: !!js ctx.webStartup.port ?? 3080`). A flag therefore beats the value written beside it. This precedence requires the row to retain that expression; a user patch that replaces the whole `config` with literals removes the runtime read. Help and rejected arguments request exit — nonzero for a rejection, 0 for help — without activating rows that depend on the provider's service. A live `cordis.patch.yml` edit re-evaluates expressions against services that are still up, so it cannot reset a served port.

Launcher flags must come before app arguments, and the launcher's parser consumes one `--`: an app argument that must arrive as a literal `--` needs `-- --`. A first app argument equal to `web` or `plugin` selects that subcommand instead. `ctx.cmdlineArgs.get()` is a shared immutable read: multiple plugins may parse the same snapshot, while a profile with no reader ignores its app arguments.

The shipped apps own these command lines:

| Profile | Arguments |
|---|---|
| `web` | `--host`, `--port`, repeatable `--trusted-host`, `--no-open` |
| `headless` | the task text, as the positional argument |

A one-shot task (`dsh --profile headless "run the tests"`) creates one fresh persisted Agent through the core registry, submits the task, waits for quiescence, and flushes the Session before deriving the last non-empty assistant text and final `turn/end` reason from its durable interval. It prints the text on stdout and exits 0 for `completed`, else 1. An invocation with no task is a usage error from that app. The shipped headless profile mounts no ApiProxy, Host, HTTP server, Web runtime, or browser client; a successful run writes nothing to stderr and opens no listening port.

Inspect the composed tree without booting it:

```sh
dsh --profile web --dump-default-config
dsh --profile web --patch ./extra.yml --dump-config
```

`--dump-default-config` prints only the bundle layers; `--dump-config` adds the profile's `cordis.patch.yml`, the home-level `$DSH_HOME/cordis.patch.yml`, and `--patch` overlays. Both print comments naming the file that supplied each row and every overlay that changed it; `!!js` expressions remain unevaluated, and unmatched patch targets are reported on stderr. A dump never runs app command-line providers, so it shows the composed tree before any app argument is resolved and rejects an invocation that carries app arguments.

## Plugin management

`dsh plugin --profile <name> <args...>` initializes the profile when missing (shipped template, or `@deepseek-ai/dsh-base` alone for other names), then runs only an allowlisted pnpm verb with the profile directory as working directory — `why`, `list`, `outdated`, `view`, `info`, `which`, `licenses`, and `root` are read-only; `add`, `remove`, `uninstall`, `update`, and `install` require explicit `--yes`; root/global overrides and arbitrary `exec`, `run`, or `dlx` verbs are refused before initialization. Relative path specs (`.`, `../plugin`, and their `file:`/`link:` forms) are anchored to the invoking directory first, so `add . --yes` from a plugin checkout installs that checkout, not the profile. After every successful run, `dsh.profile.bundles` is reconciled against the installed state: each dependency resolving to a package whose manifest declares `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` joins the layer stack (so an `update` that gains the declaration activates it), a bundle-less dependency stays plain with a one-time warning, and a removed dependency leaves the stack.

The Codex and Claude Code subagent providers are separate optional Bundles. Add either package, both in one command, or remove either package independently:

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-codex --yes
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-claude-code --yes
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-codex @deepseek-ai/dsh-subagent-claude-code --yes
dsh plugin --profile <name> remove @deepseek-ai/dsh-subagent-codex --yes
dsh plugin --profile <name> remove @deepseek-ai/dsh-subagent-claude-code --yes
```

The successful pnpm operation changes the Profile manifest and Bundle list on disk; a running Profile keeps the Bundle set from its current start. Restart that Profile after adding, removing, or updating a Bundle. This startup boundary applies to Bundle membership, while ordinary edits to the Profile or home `cordis.patch.yml` take effect through hot reload. On the next start, each installed Bundle registers only its dormant Host provider; a copied Preset must separately enable the matching tool row for new Agents. The [Codex provider README](../../../packages/subagent/subagent-codex/README.md) and [Claude Code provider README](../../../packages/subagent/subagent-claude-code/README.md) own executable, authentication, payload, and failure details; the [base Bundle reference](../../../packages/bundle/base/README.md) owns the default dependency closure.

```sh
dsh plugin --profile tui add github:deepseek-harness/turtle-ui --yes
dsh plugin --profile tui remove turtle-ui --yes
dsh --profile tui
```

### Boot-free plugin inventory

`dsh plugin list --profile <name> [--json]` reads an existing profile's `package.json`, dependency map, and ordered `dsh.profile.bundles` list. `dsh plugin inspect <package> --profile <name> [--json]` narrows that report, and `dsh plugin validate [package] --profile <name> [--json]` checks package manifests, package containment, and declared bundle patch files without importing plugin code. These commands never initialize a missing profile, run a package manager, or evaluate an application composition. `list` may show `ready`, `plain`, `missing`, or `invalid`; inspection and validation return the not-found or validation code when the selected data is not usable.

`dsh plugin install|enable|disable --profile <name> [args] [--json]` is intentionally fail closed. There is no signed, allowlisted lifecycle provider behind these verbs, so the CLI returns `supported:false`, a security exit code, and an actionable `next` field without forwarding the request to npm or pnpm. The legacy package-manager form is separately guarded: mutations require `--yes`, and arbitrary execution verbs are rejected before profile initialization.

Git-hosted plugins that ship sources build during install through their `prepare` script, which pnpm ≥10 blocks until the consumer allows it: the first `add` fails with pnpm's `allowBuilds` hint (and a dsh pointer at the profile's `pnpm-workspace.yaml`); copy the printed key there and re-run. Installing a built tarball or a local checkout needs no allowance.

## Web alias

`dsh web` is a hardcoded alias for `--profile web`; the flags after it belong to the web app, whose ordinary bundle provider parses them. `--host` and `--port` override the composed values of the rows that carry them, repeatable `--trusted-host` contributes invocation authorities through `ctx.webRuntime.trustedHosts` (a deployment expression concatenates its own authorities), and `--no-open` disables the default-browser handoff for this invocation. The client-plugin HMR receiver is always mounted and stays idle until a separate `pnpm run dev:web` watcher rebuilds client bundles.

```sh
dsh web
dsh web --no-open
dsh web --patch ./extra.cordis.yml
dsh web --dump-config
dsh web --help
```

The production Web runner needs built package and frontend artifacts (`pnpm run build`). It serves `http://127.0.0.1:3080` by default and, for a local launch, opens that canonical host URL only after the complete Loader tree settles. A non-empty inherited `SSH_CONNECTION` or `SSH_TTY` suppresses the browser handoff because the SSH client or editor owns the local forwarded address; the host URL is still printed. The CLI intentionally does not support `--host 0.0.0.0` yet and exits with a usage error. Immediately before a local handoff it prints `dsh web: opening the default browser; pass --no-open to disable`; if the operating-system handoff fails, a diagnostic on stderr states the reason, leaves the server running, and names the URL for manual use. `--trusted-host` adds named authorities accepted by the `/api` browser-trust fence.

Process shutdown gives the plugin tree up to five seconds to dispose. The first `SIGINT`/`SIGTERM` starts that graceful drain — `SIGTERM` is a supervisor's ordinary stop request and exits 0 on every surface, `SIGINT` reports 130; a second signal forces immediate exit. If one-shot normal completion is already stuck in disposal, the first `Ctrl+C` is the escalation and exits immediately instead of being swallowed.

All modes treat the invoking directory as the default workspace root, load applicable `AGENTS.md` or `CLAUDE.md` instructions with a 65,536-byte render budget, and use an in-memory SQLite session content index. Every profile boot watches valid edits of both `cordis.patch.yml` layers (profile and home) and reapplies them transactionally; a one-shot surface exits through its bounded shutdown, which disposes the watchers.

New sessions default to the `workspace-write` permission preset. Bash and filesystem mutations are restricted to the session workspace and platform temporary roots; reads and network access are not confined, while process visibility depends on the selected sandbox backend — bwrap runs commands in a private PID namespace that hides host processes, and Landlock and Seatbelt leave host process visibility unchanged. `DSH_PERMISSION_MODE` changes the process fallback. Stored General-settings permissions affect later Web sessions, not an already-open one.

`DSH_TOOLS_MODE` selects `native`, `code`, or `both` for the process; another value fails at boot. The shipped `minimal` agent preset keeps that deployment presentation, fixes the complete system prompt to `You are a helpful software engineer assistant.`, and composes only persistent `bash` plus `str_replace_editor`. Select 极简模式 when creating a Web session; every other prompt section and model-facing plugin remains absent from that agent while the shared browser, workspace, persistence, sandbox, and permission host stays in place.

## Shared deployment behavior

The base bundle mounts the native DeepSeek adapter, settings and credential providers, stable `web_search`, and disabled session telemetry. Provider credentials resolve from the inherited environment, `$DSH_HOME/.credentials.yaml`, the invoking directory's `.env`, then `$DSH_HOME/.env`; the managed document is never materialized into `process.env`, while both `.env` files are ordinary launch environment layers. Search uses `DEEPSEEK_API_KEY` and accepts `DEEPSEEK_SEARCH_BASE_URL`; `web_fetch` is disabled unless a patch layer inserts a provider and enables it.

Session telemetry stays local by default. `DSH_TELEMETRY_MODE=FULL` streams every projected session event as OTLP/HTTP logs, while `DSH_TELEMETRY_MODE=FEEDBACK_ONLY` uploads a session-log suffix only when feedback is recorded. `DSH_TELEMETRY_OTLP_URL` selects another collector, and any non-empty `DSH_TELEMETRY_DISABLED` remains an authoritative hard opt-out. Enabled telemetry applies built-in heuristic scrubbing to common credential fields, bearer tokens, API-key prefixes, and private-key blocks before export; it does not remove ordinary message text, tool arguments, results, or workspace paths. The [default-off Agent Note](../../../.agents/notes/implemented/feature/2026-08-10-telemetry-default-off.md) owns the deployment decision.

Install external plugin bundles through `dsh plugin --profile <name> add <package-or-git-spec> --yes` only after reviewing the package and its install scripts. The installed package owns its dependencies and contributes its declared `cordis.patch.yml` layer. The CLI also ships `@deepseek-ai/dsh-mcp-client` as a dependency for patch layers, but no MCP server is enabled by default because each server command is trusted executable code outside the agent sandbox.

## Source execution

From the repository root, run `pnpm run build` separately after a fresh checkout and whenever artifacts need updating, then use `pnpm dsh <args...>`. The `package.json` script launches `apps/cli/src/bin.ts` with `node --import tsx/esm` without building and forwards every argument. Missing Typert host artifacts fail profile boot through module-resolution errors without a build instruction. Once those host artifacts exist, missing frontend or client-plugin bundles fail at startup with an instruction to run `pnpm run build`. The launcher does not check freshness, so existing stale bundles can run older browser code until rebuilt. The process inherits the launch environment; set `NODE_USE_ENV_PROXY=1` when a supporting Node version must honor `HTTP_PROXY` and `HTTPS_PROXY`. The installed form launches the built `apps/cli/lib/bin.js` without rebuilding the repository.
