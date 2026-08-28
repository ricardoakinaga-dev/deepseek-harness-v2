# Agent Note: Query active Agent Notes without a generated index

Status: implemented

English | [中文](2026-08-28-ephemeral-agent-note-query.zh.md)

## Problem

The lifecycle and class tree prevents structural discovery from depending on a generated index, but a large active corpus still makes semantic discovery slow for maintainers and agents. Plain repository search does not provide bounded metadata, deterministic ordering, or an explicit indication that archived notes are excluded.

## Decision

`pnpm run knowledge:notes` provides a read-only, ephemeral query over active notes discovered by `scripts/agent-note-tree.ts`. Literal case-insensitive search, lifecycle and class filters, a positive result limit, and human or bounded JSON output are supported. Each result includes its repository-relative path, lifecycle, class, filename date, title, and status; note bodies are used for matching but never emitted by the command. The query reads the current tree on every invocation, excludes the frozen archive, and does not write an index or alter note authority. This complements the [no-generated-index decision](2026-07-19-remove-generated-agent-note-index.md) without reviving a committed or generated corpus-wide list.

## Alternatives considered

**Commit a generated chronological index.** Rejected by the [no-generated-index decision](2026-07-19-remove-generated-agent-note-index.md) because every note move or addition creates a shared merge hotspot and duplicates path-encoded facts.

**Generate an uncommitted full index on demand.** Rejected because it still maintains a second renderer and presents more material than a bounded query needs; this command returns discoverable metadata and links instead of another document.

**Build a persistent search database.** Rejected because it adds derived state and freshness repair for a corpus whose source of truth is already the active note files; a future need for structured owner or package queries should first establish those fields as a documented note format.

## Consequences

Maintainers can search current decisions with deterministic, bounded output while the lifecycle/class filesystem remains authoritative and the archive stays out of current-state results. Every query rereads active note files, so it has no stale index to repair but scales linearly with the active corpus. Search is literal and metadata fields are inferred from existing filenames and headers; owner and package facets remain free-text until their schemas are deliberately introduced.

## Verification

`scripts/knowledge/agent-note-query.spec.ts` covers literal filtering, lifecycle/class narrowing, stable ordering, truncation, body omission, and invalid limits. The command and its documentation are covered by the repository TypeScript, lint, documentation, and translation-pairing gates.
