# Agent Note: Bound workflow list projection to summaries

Status: implemented

English | [中文](2026-08-28-bound-workflow-list-projection.zh.md)

## Problem

The operational workflow projector used one fold for listing, validation, and inspection. Listing only returns summaries and session-level issues, but the fold retained every normalized workflow event in every session state. The persistence `inspect()` call still materializes a complete event array, so this change can remove a second timeline copy but cannot by itself make the physical read memory-bounded.

## Decision

Workflow folding takes an explicit timeline-collection mode. `workflow list` folds durable sessions with timeline collection disabled and retains only the fields required for status, member counts, violations, and issues. Workflow inspection and the public projection path retain normalized events when their caller needs lifecycle records; the durable source remains unchanged.

## Alternatives considered

**Keep one full projection for every operation.** Rejected because list output never reads timeline payloads, so retaining them adds memory proportional to historical event count without adding observable behavior.

**Delete timeline records from the persistence service.** Rejected because inspection, export, replay, and future operators need the append-only records; the optimization belongs at the read projection that does not consume them.

**Add a global history limit.** Rejected because truncation would make an apparently valid workflow summary depend on an arbitrary limit and could hide an earlier lifecycle violation; list needs no timeline at all, while inspect must remain complete.

## Consequences

Workflow list no longer retains normalized timeline records after folding, while inspection continues to return the complete selected workflow timeline. The underlying persistence read remains proportional to the largest inspected session; a genuinely memory-bounded list requires a streaming or paged persistence seam. Status derivation is identical in both modes because timeline records are presentation data rather than lifecycle state.

## Verification

The CLI operational suite continues to exercise list and inspect through the real JSONL persistence service, including complete and interrupted runs. The projector's explicit mode keeps timeline events absent from the list-only fold while preserving them for inspect.
