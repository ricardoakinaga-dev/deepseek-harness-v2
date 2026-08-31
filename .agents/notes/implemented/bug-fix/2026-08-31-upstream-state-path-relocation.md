# Agent Note: Re-anchor owned reconciliation state paths to the active worktree

Status: implemented

English | [中文](2026-08-31-upstream-state-path-relocation.zh.md)

## Problem

Reconciliation state records store absolute paths for evidence and candidate worktrees. A record copied through a Git worktree or checkout can retain the path of its source checkout, even though the controlled directories belong to the active repository root.

## Decision

State loading accepts the exact paths generated for the active repository. It also accepts an absolute path from another checkout when the normalized path ends in the configured owned directory name and the current integration identifier. The loaded state is rewritten in memory to the active repository paths before any evidence or candidate operation uses it. Paths that do not identify the configured owned directory and integration identifier are rejected.

## Consequences

Checked-in state can be inspected from a relocated worktree without losing ownership checks. The updater still never follows an arbitrary persisted evidence or candidate path: accepted relocated values are replaced with paths below the current configured directories, and unrelated absolute paths fail validation. State writers continue to emit absolute paths for the active checkout.

## Alternatives considered

**Require an exact absolute path.** This preserves a narrow validation rule but makes valid state unusable after a checkout or worktree moves.

**Trust every absolute path.** This would permit persisted state to direct reads and cleanup outside the configured updater directories.

**Change the persisted format to repository-relative paths.** This would require a format migration and would not address existing records without a compatibility reader.
