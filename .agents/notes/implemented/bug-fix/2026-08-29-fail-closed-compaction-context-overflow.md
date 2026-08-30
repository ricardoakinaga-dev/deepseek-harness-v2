# Agent Note: Fail closed when proactive compaction exceeds model context

Status: implemented

English | [中文](2026-08-29-fail-closed-compaction-context-overflow.zh.md)

## Problem

An auxiliary compaction request can exceed the context window of the routed model. The automatic pre-step listener treated that classified failure as an ordinary operational warning and allowed the turn to derive another request from the same over-budget surface. The provider then received a request that could not fit, leaving a long-running task waiting at a step boundary instead of producing a durable turn error.

## Decision

`BasicCompactionEngine` reads the stable failure code from a failed pressure-compaction operation. When it is `CONTEXT_WINDOW_EXCEEDED`, the automatic listener records a diagnostic and propagates an `LlmError` rather than continuing. The agent loop closes the current step and turn with the structured context-overflow reason, and no subsequent step request is derived. The compaction transaction still closes its own marker with the error, so the session surface remains unchanged and its durable log records the failed attempt.

Failures without that code retain the operational-pressure behavior: the listener warns and continues from the latest durable surface. Existing provider-confirmed overflow recovery remains handled by `agent/request-error` and is unaffected.

## Alternatives considered

**Continue after every pressure failure.** Rejected because a context-window failure proves that the next request cannot be sent safely; continuing converts a recoverable provider error into an apparently stalled turn.

**Return a blocked pre-step decision.** Rejected because it would discard the explicit structured failure and make the user-facing cause indistinguishable from an intentional policy block.

**Retry the same auxiliary or conversation request.** Rejected because neither retry changes the routed model capacity or the durable surface, so it cannot make the request fit.

## Consequences

An automatic compaction context failure ends only the current turn, preserves the latest durable conversation surface, and leaves the agent idle for a user- or configuration-directed retry. Transient and configuration failures that do not carry the canonical context code continue to use the existing warning path. The fail-safe adds no new loop primitive or persistence format.

## Testing

The compaction listener test verifies that a canonical context failure is propagated while ordinary failures still warn and continue. The assembled real-loop regression verifies that a failed pressure compaction closes the turn and that no later `step/start` or model request is emitted.
