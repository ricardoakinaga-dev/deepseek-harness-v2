# CLI Gap Analysis

English | [中文](cli-gap-analysis.zh.md)

The shipped launcher is deliberately small, and it now has a boot-free operational surface for the safe subset of the requested platform. This page distinguishes implemented commands from lifecycle operations that still require a live owner or a stronger trust service.

## Shipped commands

[`apps/cli/src/args.ts`](../../../apps/cli/src/args.ts) owns the launcher flags, version and doctor modes, profile/session/agent/workflow inventories, plugin and skill inspection, and explicit mutation/refusal modes. The `web` alias selects the web profile. The guarded `plugin` escape hatch allows only an explicit package-manager subset: read-only verbs are allowlisted, mutations require `--yes`, and root/global overrides plus arbitrary execution verbs are refused before profile initialization. All other arguments are handed to the mounted profile application through `ctx.cmdlineArgs`.

Profile boot and bounded shutdown live in [`apps/cli/src/profile-boot.ts`](../../../apps/cli/src/profile-boot.ts) and [`apps/cli/src/process-shutdown.ts`](../../../apps/cli/src/process-shutdown.ts). The headless bundle runs one task and exits; `agent run` exposes that driver explicitly, but it is not a persistent process supervisor.

## Exposed elsewhere

The API package exposes session operations and agent-preset operations, while model-facing tools expose workflows, jobs, subagents, skills, and profile capabilities. These consumers prove reusable services exist; they do not give shell operators a stable control plane with machine-readable exit semantics.

## Operational gaps

The CLI now has first-class `agent`, `session`, `workflow`, `skill`, `profile`, `doctor`, `status`, `version`, and plugin inventory commands with versioned JSON reports and stable operational exit categories. Session deletion through the isolated JSONL CLI context is intentionally refused because it cannot fence another process's writer; dry-run remains available. Residual gaps are generic live-agent resume/fork/follow/injection/stop, workflow execution, profile backup/restore and config explain/diff; these operations return explicit refusals where no safe owner exists.

`--dump-config` calls profile preparation and therefore can create or heal profile files before printing. A diagnostic read must be separated from a mutating initialization path, or the mutation must be explicit and recorded.

Plugin inventory validates manifests and bundle patch files without importing package code. Plugin install/enable/disable and skill install/enable/disable/remove remain refused because there is no signed, allowlisted lifecycle provider, lockfile review, rollback mechanism, or true process-isolation decision behind those mutations. The legacy pnpm escape hatch now allowlists read-only `why`, `list`, `outdated`, `view`, `info`, `which`, `licenses`, and `root`, requires explicit confirmation for mutations, rejects profile-root/global overrides and arbitrary execution verbs before initialization, and remains an operator-trusted installation path rather than a production supply-chain control.

## Implementation criteria

The implemented commands consume existing services and preserve profile composition: session operations use a storage-only Loader tree, agent preset copies/removals use the preset service, and workflow reports project durable events. Mutating operations require confirmation or provide `--dry-run`, use atomic service-owned writes where available, and derive human and JSON output from typed reports. Durable audit events for CLI-only administrative actions and a generic live-agent owner remain follow-up work.

The command parser needs a compatibility test for source and built bins, help, malformed input, signals, and exit codes. Cross-command state must use branded identifiers and the existing session/profile stores rather than parsing display text.
