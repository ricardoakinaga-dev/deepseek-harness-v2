# Agent Note: Gauntlet Loop skill adaptation

Status: implemented

English | [中文](2026-08-29-gauntlet-loop-skill-adaptation.zh.md)

## Problem

The Gauntlet Loop source repository is a portable skill bundle, but its frontmatter targets Codex invocation and omits the explicit invocation booleans required by this repository. DeepSeek Harness intentionally does not provide an arbitrary remote `skill install` command: local filesystem bundles are discovered from configured project and user roots. Copying only `SKILL.md` would also break the protocol, quality-bar, role-packet, and continuity-template links.

## Decision

Keep the reviewed, versioned adaptation at `.agents/skills/gauntlet-loop/` and install an identical operational copy at `$DSH_HOME/skills/gauntlet-loop/`. The repository copy is the canonical review surface and wins discovery in this checkout; the user-root copy makes `/gauntlet-loop` available in other workspaces. The complete source tree is preserved, including `references/`, `assets/`, and the Codex-specific `agents/openai.yaml` compatibility metadata.

The adapted `SKILL.md` sets `disable-model-invocation: false` and `user-invocable: true`, records the upstream repository and exact revision in metadata, and describes the DeepSeek Harness slash gesture without assuming a specific model or provider. Its capability boundary requires live tool discovery, prefers a newly spawned context over a transcript-inheriting fork for blind criticism, and distinguishes prompt-level read-only guidance from technically enforced write isolation. When the runtime cannot enforce immutability, the procedure requires workspace snapshots, disclosure, and a verdict cap instead of claiming unconditional independence.

The Harness filesystem provider remains unchanged. The public `dsh skill list`, `dsh skill inspect`, and `dsh skill validate` operations are the authoritative installation and load checks. The generic Skill Creator validator is not authoritative for the adapted copy because its frontmatter schema rejects the two Harness-specific invocation keys; the unmodified upstream revision passes that validator.

## Alternatives considered

**Add an unrestricted remote installer.** Rejected because it would expand the trust and supply-chain surface beyond this adaptation, bypassing the existing signed and allowlisted remote-source boundary.

**Add a dedicated provider or modify discovery.** Rejected because the filesystem provider already supports complete local skill directories, project precedence, invocation metadata, and resource bases.

**Install only under `.codex/skills` or only in the user root.** Rejected because `.codex/skills` is not a Harness discovery root, while an unversioned user-only copy would leave no repository-reviewed canonical artifact and could drift silently.

**Copy only `SKILL.md`.** Rejected because the operating protocol depends on linked reference and asset files.

## Consequences

Standard and code-capable Harness sessions can discover the skill for model and user invocation; the minimal preset still does not expose skills. Discovery classifies the bundle as untrusted, data-only instructions with no permissions. The repository and user-root copies must remain byte-identical when installed. Upstream revision `1122176db6375e3000db015495fec05377f5e792` does not declare a license, so this adaptation records provenance and does not make a separate third-party licensing claim.

## Verification

- `pnpm --silent dsh skill list --cwd <workspace> --json`
- `pnpm --silent dsh skill inspect gauntlet-loop --cwd <workspace> --json`
- `pnpm --silent dsh skill validate gauntlet-loop --cwd <workspace> --json`
- `pnpm run verify-skill-invocation-metadata`
- focused skill, CLI, snapshot, documentation, lint, and diff-integrity gates recorded in the implementation handoff
