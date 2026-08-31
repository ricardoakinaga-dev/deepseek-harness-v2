# Agent Note: Orchestrate skill adaptation

Status: implemented

English | [中文](2026-08-29-orchestrate-skill-adaptation.zh.md)

## Problem

The Orchestrate source repository is a complete Codex skill bundle, but its `SKILL.md` omits the explicit invocation booleans required for model discovery by local DeepSeek Harness providers. Its workflow also depends on six linked references, while the Codex metadata alone cannot express Harness subagent availability, spawn and fork context differences, or technically enforced write isolation.

## Decision

Keep the reviewed, versioned adaptation at `.agents/skills/orchestrate/` and install an identical operational copy at `$DSH_HOME/skills/orchestrate/`. The repository copy is the canonical review location and wins discovery in this checkout; the user-root copy makes `/orchestrate` available in other workspaces. The complete eight-file skill remains together, including all references and `agents/openai.yaml`.

The seven non-entrypoint files remain byte-identical to upstream revision `848640d04a8ca973a8d9dff16602152e3e49b31b`. The adapted `SKILL.md` sets `disable-model-invocation: false` and `user-invocable: true`, records provenance in metadata, and adds the DeepSeek Harness capability rules. Those rules require live preset, tool, authorization, and capacity discovery; distinguish a fresh spawn from a transcript-inheriting fork; and do not treat a read-only prompt as enforced isolation. Delegation remains conditional on complexity, specificability, and verifiability.

The Harness filesystem provider remains unchanged. The public `dsh skill list`, `dsh skill inspect`, and `dsh skill validate` operations are the authoritative installation and load checks. The generic Skill Creator validator remains applicable to the unmodified upstream revision; the adapted root uses two Harness invocation fields outside that validator's schema. The existing Codex skill link remains untouched.

## Alternatives considered

**Add an unrestricted remote installer.** Rejected because it would expand supply-chain policy beyond this installation instead of using the existing local filesystem provider.

**Add a dedicated provider or modify discovery.** Rejected because the filesystem provider already supports complete local skill directories, project precedence, invocation metadata, and linked resource roots.

**Install only in one discovery root.** Rejected because a user-only copy could drift without a repository-reviewed artifact, while a project-only copy would not make `/orchestrate` available in other workspaces.

**Copy only `SKILL.md`.** Rejected because delegation, task graph, recovery, verification, and agent-brief behavior live in the linked references.

## Consequences

Standard and code-capable Harness sessions can discover Orchestrate for model and user invocation; the minimal preset still does not expose skills or subagents. Discovery classifies the bundle as untrusted, data-only instructions with no permissions, and the available subagent provider still determines whether delegation is possible. Repository and user-root copies must remain byte-identical after installation. The upstream revision declares no license, so this adaptation records provenance without making a separate licensing claim.

## Verification

- `pnpm --silent dsh skill list --cwd <workspace> --json`
- `pnpm --silent dsh skill inspect orchestrate --cwd <workspace> --json`
- `pnpm --silent dsh skill validate orchestrate --cwd <workspace> --json`
- `pnpm run verify-skill-invocation-metadata`
- focused skill, CLI, snapshot, documentation, lint, link, and file-integrity checks recorded in the implementation handoff
