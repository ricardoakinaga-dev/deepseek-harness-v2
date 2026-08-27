# `@deepseek-ai/dsh`

English | [中文](README.zh.md)

The `dsh` command is the product launcher for profiles: ordered stacks of plugin-bundle patch layers under the user's own overrides. [`src/args.ts`](src/args.ts) owns the command grammar, and [`src/bin.ts`](src/bin.ts) loads only the selected runner. Invalid commands, options from another mode, configuration errors, and boot failures exit nonzero.

## Entry modes

| Command | Purpose |
|---|---|
| `dsh --profile <name>` | Boot the named profile under `$DSH_HOME/profiles/<name>`. |
| `dsh --profile headless "job"` | Run one fresh persisted session, print the final answer, and exit. |
| `dsh web` | Alias of `--profile web`. |
| `dsh plugin --profile <name> <pnpm args>` | Manage a profile's plugins by forwarding to pnpm in the profile directory. |
| `dsh plugin --profile <name> list|inspect|validate` | Inspect configured plugin rows without booting the profile. |
| `dsh agent list|inspect <id>` | List or inspect persisted agent sessions without executing them. |
| `dsh session list|inspect|export|replay <id>` | Read persisted session headers or event projections. |
| `dsh skill list|inspect|validate <id>` | Inspect local and shipped skills without executing them. |
| `dsh workflow list|inspect [--profile <name>]` | Inspect workflow capability rows without running scripts. |
| `dsh status --profile <name> [--format json|--json]` | Read a profile's configured plugin inventory without booting it. |
| `dsh doctor [--profile <name>] [--format json|--json]` | Check launcher prerequisites and optional profile composition without booting it. |

The invoking directory is the default workspace root. The `web` and `headless` profiles auto-initialize on first use from shipped templates; any other profile must be created through `dsh plugin`.

## App arguments

The launcher parses only its own flags and hands everything after them to the booted profile, where any injected app plugin may parse the shared immutable snapshot ([`dsh-cmdline`](../../packages/boot/cmdline/README.md)). Launcher flags therefore come first, and the first token the launcher does not recognize starts the app's arguments:

```sh
dsh --profile web --port 8080       # --port belongs to the web app
dsh --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
dsh --profile headless "run the tests"
dsh --profile web --help            # the web app's flags, not the launcher's
dsh --help                          # the launcher's own help
```

## Profiles

A profile directory holds a `package.json` (out-of-tree plugin dependencies plus the profile manifest `dsh.profile` with its ordered `bundles` list) and a `cordis.patch.yml` (the user's own patch layer).

The tree composes over an empty root:
- each bundle's patch in `dsh.profile.bundles` order
- then the profile's `cordis.patch.yml`, then the home-level `$DSH_HOME/cordis.patch.yml`
- then `--patch` overlays

Bundles named in `dsh.profile.bundles` resolve from the dsh installation first (`@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, `@deepseek-ai/dsh-headless`), then from the profile's own `node_modules`, where pnpm installs out-of-tree plugins.

Use `--dump-default-config` and `--dump-config` to inspect the composed tree without booting it.

`dsh status --profile <name>` is a read-only profile diagnostic. It resolves the selected profile's bundle layers, profile patch, and home patch, then prints the effective non-group plugin inventory; `--format json` and `--json` emit the stable versioned payload used by scripts. The command does not boot plugins, initialize a shipped template, rewrite a manifest or patch, create `cordis.yml`, or heal the profile module fallback. Inspection failures return 1 and write a stable safe diagnostic to stderr without exposing loader details. See the [CLI behavior reference](reference/README.md#profile-status) for the output fields and JSON schema.

`dsh doctor` is a read-only launcher diagnostic. It checks the supported Node runtime, optional pnpm availability, the symbolic Harness home, the built launcher artifact, and — when `--profile` is supplied — the same profile composition used by `status`. Warnings do not fail the command; composition and runtime incompatibilities do. `--format json` and `--json` emit a versioned report with stable check ids and safe remediation text. Doctor never creates a directory, writes a profile, evaluates `!!js`, boots Cordis, or starts a provider.

The operational inventory commands are read-only projections. `agent` and `session` use durable JSONL storage; `session export` and `session replay` inspect the record without re-running model or tool effects. `skill` uses the existing registry and filesystem provider with watching and execution disabled. `plugin` and `workflow` inspect static profile composition; `workflow` reports an engine only when an enabled workflow engine row exists. Human output is stable for operators, and `--format json` or `--json` emits a versioned payload. Missing identifiers return a nonzero status. These commands do not report live Fiber state or replace application-owned mutating controls.

The [CLI behavior reference](reference/README.md) owns exact layer precedence, flags, shutdown behavior, deployment defaults, and source execution.

## Development

Production runs require built package and frontend artifacts. From the repository root, run `pnpm run build` separately, then use `pnpm dsh <args...>` to run the TypeScript entry and forward every argument; the [source-execution reference](reference/README.md#source-execution) owns the module-resolution contract.
