# Agent Note: Engineering Framework Harness adapter

Status: implemented

English | [中文](2026-08-29-engineering-framework-harness-adapter.zh.md)

## Problem

The published `engineering-framework` package targets Codex discovery and binds its release evidence to exact source hashes. DeepSeek Harness can discover the existing user copy under `$HOME/.agents/skills`, but it treats an untrusted filesystem skill without explicit invocation frontmatter as unavailable for model invocation. Editing the published package in place would also invalidate its SHA-bound review records and make its own doctor report stale release evidence.

## Decision

The repository keeps a Harness adapter at `.agents/skills/engineering-framework/` and installs an identical operational copy at `$DSH_HOME/skills/engineering-framework/`. The adapter root contains the Harness-facing `SKILL.md` and the upstream `agents/openai.yaml`; `upstream/` contains all 112 files from repository revision `bb4b5a345f605ed00a29a7b2177b1bdac80f9e69` without Git metadata or runtime caches.

The adapter `SKILL.md` sets `disable-model-invocation: false` and `user-invocable: true`, records the upstream repository, revision, and nested source root, and redirects every runtime reference to `upstream/`. Its capability section exposes `/engineering-framework`, treats the upstream Codex instruction model as conditional research rather than a Harness contract, requires live capability and authorization discovery, distinguishes a fresh spawn from a transcript-inheriting fork, and does not equate a read-only prompt with technically enforced write isolation.

The pristine nested package remains the authority for framework contracts, scripts, templates, tests, evals, examples, and historical review records. Its doctor runs with `upstream/` as the root. The Harness public `skill list`, `skill inspect`, and `skill validate` operations validate the adapter root. The existing `$HOME/.agents/skills/engineering-framework` installation remains untouched for Codex; Harness selects the higher-priority `$DSH_HOME/skills` copy outside this repository.

The repository Markdown-link check continues to inspect every skill document except files under the exact `tests/fixtures/links/known-bad/` path. Those files intentionally contain missing targets to prove that the upstream checker rejects them; treating them as repository documentation would make the global check reject its own negative fixture. Focused tests pin both the exclusion and nearby paths that remain checked.

## Alternatives considered

**Patch the published package in place.** Rejected because invocation and capability edits change `SKILL.md`, which invalidates the package's exact review hashes while leaving historical records that claim currency.

**Overwrite the existing user Agent skill.** Rejected because the user already has a valid Codex installation at `$HOME/.agents/skills/engineering-framework`; changing it would couple two runtimes and overwrite unrelated generated caches.

**Change the Harness filesystem provider or add an unrestricted remote installer.** Rejected because the provider already supports complete local directories, project precedence, resource roots, and explicit invocation metadata. A general remote installer would expand supply-chain policy beyond this adaptation.

**Keep only a user-level copy.** Rejected because an unversioned operational copy would provide no repository-reviewed adapter source and could drift silently.

## Consequences

Standard and code-capable Harness sessions can select the skill implicitly or invoke `/engineering-framework`; the minimal preset still does not expose skills. The runtime classifies the adapter as untrusted, data-only instructions with no permissions. Repository and `$DSH_HOME` copies must remain byte-identical, while the nested upstream copy must remain byte-identical to its pinned revision. Upstream declares no license. The generic Skill Creator validator remains applicable to `upstream/`; the Harness validator is authoritative for the adapter root because its two invocation keys extend the generic frontmatter schema.

## Verification

- `python3 <adapter>/upstream/scripts/doctor.py --root <adapter>/upstream`
- `python3 -m unittest discover -s <adapter>/upstream/tests -p 'test_*.py'`
- `python3 <adapter>/upstream/scripts/run_evals.py <adapter>/upstream`
- `dsh skill list`, `dsh skill inspect`, and `dsh skill validate` from repository and external working directories
- skill subsystem, invocation metadata, documentation, lint, and file-integrity checks
