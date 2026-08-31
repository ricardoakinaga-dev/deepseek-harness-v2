# Codex Research Baseline

Status: `CONFIRMED` for the public contracts identified below. Research date: 2026-08-21.

This record freezes the Codex facts used to design `engineering-framework` 1.0.0. Public documentation is authoritative for product behavior. Source-code observations corroborate it but are not promoted to stable contracts unless the public documentation says so.

## Sources and precedence

The research used the following order:

1. current public OpenAI documentation;
2. the current official `openai/codex` repository;
3. current OpenAI skill/plugin examples;
4. the OpenAI Cookbook;
5. legacy repositories only as compatibility evidence.

Official documentation inspected:

- [Build skills](https://learn.chatgpt.com/docs/build-skills)
- [Custom instructions with AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Best practices](https://learn.chatgpt.com/guides/best-practices)
- [Long-running work](https://learn.chatgpt.com/docs/long-running-work)
- [Sandbox](https://learn.chatgpt.com/docs/sandboxing)
- [Code review](https://learn.chatgpt.com/docs/code-review)
- [Using PLANS.md for multi-hour problem solving](https://developers.openai.com/cookbook/articles/codex_exec_plans)
- [Shell tool](https://developers.openai.com/api/docs/guides/tools-shell)
- [Apply patch](https://developers.openai.com/api/docs/guides/tools-apply-patch)

Official repository inspected:

- Repository: [`openai/codex`](https://github.com/openai/codex)
- Branch: `main`
- Commit: [`ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3`](https://github.com/openai/codex/commit/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3)
- Commit time: `2026-08-21T12:08:02Z`

## Confirmed public contracts

### Repository guidance

`CONFIRMED`: Codex builds an instruction chain once per run/session. At global scope it selects the first non-empty `AGENTS.override.md` or `AGENTS.md`. At project scope it walks from the project root to the current working directory and selects at most one file per directory in this order: `AGENTS.override.md`, `AGENTS.md`, then configured fallback names. Files are concatenated root to CWD, so closer guidance appears later. Empty files are ignored and the default aggregate limit is 32 KiB.

Design consequence: the framework never invents a competing instruction hierarchy. It inspects the chain relevant to the working directory and, before editing outside that scope, checks nested guidance along the target path or changes to the appropriate working directory. An override replaces the choice in its own directory; it does not erase ancestor instructions.

### Skills and discovery

`CONFIRMED`: a skill is a directory with `SKILL.md`; the public contract requires `name` and `description`. Skills may be invoked explicitly or selected implicitly from their description.

`CONFIRMED`: current discovery locations are repository `.agents/skills` directories from CWD to repository root, `$HOME/.agents/skills`, `/etc/codex/skills`, and system skills. Same-named skills are not merged and symlinked skill directories are followed.

`CONFIRMED`: `.codex/skills` and `$CODEX_HOME/skills` still appear in the source for backward compatibility, but the current public documentation uses `.agents/skills`. Version 1.0.0 therefore documents and tests `.agents/skills`; it does not establish a new dependency on the legacy locations.

### Progressive disclosure and package anatomy

`CONFIRMED`: Codex initially exposes skill name, description, and path. The initial list is budgeted to at most 2% of the context window, or 8,000 characters when the window is unknown. Descriptions may be shortened and skills omitted when the catalog is large. Selecting a skill loads its complete `SKILL.md`.

`CONFIRMED`: `references/` contains conditional policies, schemas, examples, or procedures; `scripts/` contains deterministic automation; `assets/` contains material copied or adapted into output; `agents/openai.yaml` contains UI metadata, invocation policy, and tool dependencies.

Design consequence: `SKILL.md` is a short routing kernel. Output templates live under `assets/templates/`, not in a monolithic instruction reference. Each reference declares why and when to load it.

### Planning and long-running work

`CONFIRMED`: Plan mode is a client experience recommended for ambiguous or complex work. It is not the same as an ExecPlan.

`CONFIRMED`: the OpenAI Cookbook presents `ExecPlan` as an arbitrary, customizable term rather than a native Codex primitive. The useful contract is a living, self-contained, novice-readable, outcome-driven document with progress, discoveries, decisions, validation, and recovery information.

`CONFIRMED`: Goal mode uses outcome, constraints, and verification as completion criteria and does not expand sandbox or approval boundaries. Compaction may occur automatically and can be requested, but its thresholds and internal summary format are not a public contract.

Design consequence: persistent repository state is authoritative for recovery. The framework separates conversational Plan mode, persistent ExecPlan, and ephemeral task/checklist state.

### Subagents and orchestration

`CONFIRMED`: local Codex may delegate after a direct request or applicable project/skill instruction. Subagents are useful for independent, bounded work such as exploration, tests, triage, and synthesis; they consume more tokens. Concurrent writers can conflict. Subagents inherit the effective sandbox/runtime boundaries.

`CONFIRMED`: `agents/openai.yaml` inside a skill is not a custom-subagent definition. Custom agent configuration currently lives elsewhere and is documented as evolving.

Design consequence: single-agent execution is complete. Multi-agent work is an optional accelerator with disjoint ownership, stable contracts, main-agent integration, and independent read-only criticism. The skill does not hard-code current internal agent schemas or names.

### Tools, testing, review, Git, and permissions

`CONFIRMED`: shell and patch capabilities exist as documented tools, but exact names and signatures vary by surface. Commands and scripts remain constrained by sandbox and approval policies. Network access is a separate control.

`CONFIRMED`: OpenAI best practices recommend discovering project-specific build/test/lint commands, running relevant checks, observing behavior, and reviewing the result. `/review` can inspect a base branch, working tree, or commit, but the skill must have a fallback when that UI command is unavailable.

`CONFIRMED`: worktrees are recommended to isolate concurrent mutable work. `UNKNOWN`: there is no public universal contract that says when every project must create a branch, commit, or push.

Design consequence: the framework specifies capabilities and evidence rather than fixed tool namespaces or universal commands. It inspects Git state, preserves unrelated work, avoids overlapping writers, and treats commit/push as authorization- and workflow-dependent.

## Repository corroboration and implementation details

These sources corroborate public behavior but are not stable API contracts:

- [`agents_md.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/core/src/agents_md.rs) and [`instructions/mod.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/codex-home/src/instructions/mod.rs) implement instruction discovery.
- [`host_roots.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/ext/skills/src/host_roots.rs) shows current and compatibility skill roots.
- [`parser.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/skills/src/parser.rs) is more tolerant than the public skill contract; that tolerance is not used by this project.
- [`render.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/ext/skills/src/render.rs) corroborates progressive-disclosure budgeting.
- [`plan.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/core/src/tools/handlers/plan.rs) shows that current internal `update_plan` behavior is not the ExecPlan contract.
- [`compact.rs`](https://github.com/openai/codex/blob/ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3/codex-rs/core/src/compact.rs) illustrates current compaction internals, which this framework deliberately does not model.

## Explicit unknowns

- `UNKNOWN`: exact tool names and argument schemas across every Codex surface.
- `UNKNOWN`: stable compaction threshold, summary schema, or reinjection format.
- `UNKNOWN`: future custom-agent schema, built-in role names, and default concurrency limits.
- `UNKNOWN`: a universal branch/commit/push policy independent of repository guidance.
- `UNKNOWN`: a universal build/test/lint sequence independent of the project.
- `UNKNOWN`: formal conflict resolution beyond the documented instruction discovery and concatenation order.

These unknowns become feature-detection or project-policy decisions. They are not filled with assumptions.
