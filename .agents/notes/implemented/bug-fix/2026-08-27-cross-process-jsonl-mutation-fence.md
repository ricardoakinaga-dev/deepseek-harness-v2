# Agent Note: Fence cross-process JSONL mutations by session

Status: implemented

English | [中文](2026-08-27-cross-process-jsonl-mutation-fence.zh.md)

## Problem

The JSONL coordinator serialized mutations only inside one backend instance. A second process could delete, append, or repair the same session after the first process inspected it; rollback by a stale byte offset could then remove newer data or an append could recreate a deleted transcript.

## Decision

The JSONL provider acquires a per-session lock under `<root>/.session-mutation-locks/` through `@deepseek-ai/dsh-atomic-write` before materialization, append, repair, or deletion. Each mutating operation rediscovers the unique configured transcript and rechecks its header, revision, torn-tail state, and contiguous sequence while holding the lock. Appends open an existing file without creation, and deletion completes its namespace durability step before releasing the lock. `mutationLockWaitMs` is validated configuration; timeout fails closed without changing the transcript.

The lock is shared across project directories and configured encodings by deriving its name from the escaped session id. Deletion forwards its cancellation signal into lock acquisition, so a queued delete can stop waiting without touching the holder's lock. Existing lock files are never removed automatically because lock age cannot prove that another process has stopped.

## Verification

The JSONL suite covers independent backend races for first publication, append sequence recheck, append versus deletion, revision-bound repair, and lock timeout. The shared atomic-write suite covers the file-lock primitive. These tests run on Linux with Node 22; they do not claim native Windows, macOS, or separate operating-system process evidence.

## Alternatives considered

**Keep one live writer per backend instance.** Rejected because a process-local coordinator cannot enforce ownership when another process shares the configured root.

**Rely only on collision-safe publication and O_APPEND.** Rejected because those filesystem operations do not protect repair, deletion, or stale rollback, and they do not make the inspected logical state authoritative.

**Move this provider to a database with transactional row locks.** Rejected because it changes the JSONL backend's storage format and deployment requirements; a small lockfile mechanism covers the existing append-only provider without introducing a second persistence engine.

## Consequences

Multiple backend instances can coordinate mutations for one session when the filesystem honors exclusive `wx` creation. A crashed owner can leave a lock that requires operator recovery after confirming no process still holds it. The fence prevents stale transcript mutation; it does not supply retention policy, process identity authentication, or proof of provider behavior on filesystems that do not implement exclusive creation correctly.
