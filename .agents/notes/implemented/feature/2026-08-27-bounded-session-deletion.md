# Agent Note: Bounded session deletion

Status: implemented

English | [中文](2026-08-27-bounded-session-deletion.zh.md)

## Problem

The persistence seam could append, inspect, load, and list session logs, but it had no durable operation for removing one stored session. The product's existing archive action is intentionally non-destructive ([session archive](2026-07-31-session-archive-global-set.md)); physical deletion needs a separate ownership and durability rule.

## Decision

`SessionPersistence.delete(id, signal?)` is the additive async operation. It returns `true` when a materialized id was removed and `false` when the id is missing or only has an unmaterialized create intent. `PersistenceCoordinator` serializes deletion with same-id writes and retirement, rejects a live owner and an exclusive unpublished preparation, and invalidates its cached state only after the backend reports its durable commit. This extends the ownership and sequencing rules in the [shared persistence write coordinator](../architecture/2026-06-18-shared-persistence-write-coordinator.md) without changing the existing [session persistence seam](../architecture/2026-06-14-session-persistence.md). Cancellation rejects while queued and before the backend commit; a commit that has started completes so callers never receive cancellation as proof that a partially applied deletion is safe.

The `PersistenceBackend.deleteStored(id, signal?)` hook keeps storage-specific mechanics out of the coordinator. JSONL removes only the configured transcript: POSIX unlinks it and fsyncs the parent directory, while Windows uses a unique same-directory tombstone and `MoveFileExW(..., MOVEFILE_WRITE_THROUGH)`. The session directory remains available for other session-owned artifacts. SQLite deletes the `sessions` row inside `BEGIN IMMEDIATE`; the schema foreign key cascades to its event rows, and cancellation before commit rolls the transaction back.

## Alternatives considered

**Expose deletion as an uncoordinated backend method.** Rejected: a caller could race a live write, retirement drain, or unpublished resume preparation and remove an identity still owned by the process.

**Delete the JSONL session directory recursively.** Rejected: the directory is reserved for additional session-owned artifacts, and a bounded transcript operation must not erase unrelated entries it does not understand.

**Treat cancellation after namespace or database mutation as a rollback request.** Rejected: neither JSONL unlink nor a committed SQLite transaction has a portable rollback after the durability point; the API completes a started commit and makes the cutoff explicit.

## Consequences

Deletion is available to direct persistence consumers without adding an app, CLI, or remote endpoint. Reopening either first-party backend no longer lists a deleted id, and repeating deletion is an idempotent `false`. Retention policy, scheduling, and bulk cleanup remain caller-owned; JSONL auxiliary files, if any, are not implicitly removed.

## Testing

The shared persistence contract covers successful deletion, missing ids, cancellation without mutation, and listing absence for both first-party backends. The shared coordinator contract covers rejection while a live Session owns the id and while an unpublished preparation is reserved. JSONL tests verify transcript removal and absence after reopening. SQLite tests verify the session row and cascaded event rows are removed in one transaction, cancellation after the row mutation rolls back, and the id remains absent after reopening.
