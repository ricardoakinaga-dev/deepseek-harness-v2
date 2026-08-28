# Agent Note: Curated current-state summaries

Status: implemented

English | [中文](2026-08-28-curated-current-state-summaries.zh.md)

## Problem

Current behavior is distributed across subsystem documents, while Agent Notes intentionally preserve decision rationale rather than serving as current-state documentation. A large Phase 3 review needs a compact map of architecture, security, testing, and release facts without introducing a second detailed contract or a generated note index.

## Decision

`docs/knowledge/` contains a small curated entry point and four current-state summaries for architecture, security, testing, and release. Each summary states only bounded current facts and links to the authoritative subsystem or engineering document. The summaries remain separate from the Agent Note tree and do not turn note filenames or bodies into a generated index; the [ephemeral query decision](2026-08-28-ephemeral-agent-note-query.md) supplies bounded discovery of active notes.

## Alternatives considered

**Generate current summaries from Agent Notes.** Rejected because decision history does not reliably encode current behavior, package ownership, or present evidence; generation would make unsupported inference look authoritative.

**Put all summaries in the Phase 3 execution documents.** Rejected because operational current state would become coupled to one program plan and duplicate the owners' subsystem documentation.

**Create a central generated Agent Note index.** Rejected by the [no-generated-index decision](2026-07-19-remove-generated-agent-note-index.md); the summaries provide current-state orientation without duplicating the note inventory.

## Consequences

The knowledge layer gives maintainers and agents a short starting point while preserving one home for detailed facts. It is curated documentation and must be updated when a linked current contract changes; it intentionally does not classify all historical notes, infer readiness, or replace the evidence validators.
