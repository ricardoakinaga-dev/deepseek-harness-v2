# Agent Note: Honest status for incomplete durable workflow prefixes

Status: implemented

English | [中文](2026-08-28-workflow-projection-interrupted-prefix.zh.md)

## Problem

The operational workflow projector treated every durable run without `run-end` as `running`, including a prefix left after its owning Turn or Step had closed. That status claimed live ownership after a restart even though the durable records only proved an incomplete operation.

## Decision

The projector captures whether the owning Turn and Step are open when `tool-workflow/run-start` is recorded. A run whose owner closes before a terminal workflow event is reported as `interrupted`; a run inside an open owner remains `running`. Terminal `completed`, `cancelled`, and `error` records keep their existing statuses. The CLI exposes the status in workflow list and inspect projections without appending repair events, resuming work, or inferring a side effect outcome. Session-level malformed and orphaned records remain governed by [the workflow projection issue note](2026-08-27-workflow-projection-issues.md).

## Alternatives considered

**Continue to report every open run as `running`.** Rejected because a durable prefix cannot prove that a process, worker, or child is still alive after its owner closed.

**Synthesize a terminal workflow event during inspection.** Rejected because inspection is read-only and a repair event would assert an outcome not present in the session log.

**Resume or retry the prefix automatically.** Rejected because ownership, checkpoints, idempotency, and side-effect commit state are not established by the existing event vocabulary.

## Consequences

Operators see an incomplete post-restart run as interrupted rather than live, while the original events and open member counts remain inspectable. A future controller still needs durable ownership, fencing, checkpoints, and an explicit resume policy before it can perform recovery.

## Verification

The CLI operational suite covers a run inside an open Turn as `running`, a durable prefix whose owner closes as `interrupted`, terminal status preservation, and JSON list and inspect output. The focused suite runs through the real JSONL persistence service for the command-level case.
