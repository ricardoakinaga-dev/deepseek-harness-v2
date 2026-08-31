# Agent Note: Runtime quality kernel and structured execution facts

Status: implemented

English | [中文](2026-08-30-runtime-quality-kernel.zh.md)

## Problem

An autonomous improvement loop needs to distinguish execution transport from command semantics, preserve evidence after context compaction, and refuse completion when required proof is missing or stale. Tool results, background jobs, and session recovery previously had separate outcome vocabularies, while quality claims, artifact reviews, convergence signals, and final decisions had no shared durable service.

## Decision

`@deepseek-ai/dsh-execution-result` owns the immutable `ExecutionResult` algebra. It captures an opaque execution id, timestamps, output retention, process facts, transport status, lifecycle status, semantic status, retryability, and a closed failure taxonomy. Classification consumes explicit fields and never searches output text. The tool registry attaches one validated result to every finalized tool outcome, including nested `tool/code-dispatch` records and crash-repair results; shell providers publish richer process facts at their execution boundary, and shell and job consumers retain those facts in the top-level `tool/result.execution`, compatibility `tool/result.meta.execution`, or terminal snapshots while preserving their existing model-facing text.

`@deepseek-ai/dsh-quality` owns the pure quality vocabulary and deterministic rules. A run requires a complete capability snapshot and a revision-bound quality contract. Claims, observations, evidence, conflicts, artifact reviews, independent critics, rounds, convergence, arbitration, operational events, stop reasons, and completion attestations remain distinct records. Artifact arbitration combines the technical score with supplied first-impression and delight scores when present, and visual profiles require both perceptual reviews. `FinalArbiter` is the only verdict authority, and `verifyCompletionAttestation()` recomputes the decision from the current folded state and source hash.

`@deepseek-ai/dsh-quality-local` is the event-sourced provider for `ctx.quality`. It appends quality mutations to the session log, replays them after restart, invalidates derived decisions after quality mutations, excludes operational diagnostics from the quality-fact hash, and rejects tampered arbitration or attestation records. A completion attestation carries a formal stop reason and cannot be issued for a blocked or incomplete run.

Read-only consumers use `projectQualityEvents()` followed by `projectQualitySnapshot()` to expose `not-run`, `incomplete`, `inconclusive`, or `complete` status without granting callers verdict authority. The TypeScript and Python SDKs project the same session events into `RunResult.quality`, and the CLI exposes the scorecard through `dsh session quality <id>`.

Execution waiting uses settlement promises: `awaitJob()` and `awaitAgent()` install one deadline and one result subscription, so timeout and caller cancellation affect the wait without polling or cancelling the owned work. Multimodal compaction preserves original image blocks for routes that may carry them and rejects an explicitly text-only summarizer instead of replacing visual content with an unverifiable placeholder.

## Alternatives considered

- **One outcome type inside the agent loop** — capability packages own execution meaning, so the shared algebra stays in `util` and consumers attach it at their existing projections without importing quality policy into the loop.
- **Classify stdout and stderr by keywords** — words do not prove lifecycle or semantic state; producers provide explicit exit, timeout, cancellation, transport, and category facts.
- **Keep quality state in memory or a separate hidden store** — append-only session events make the state replayable with the session and keep model-visible consequences subject to the existing log rule.
- **Poll jobs and subagents** — settlement promises and event subscriptions provide bounded waiting without repeated reads, duplicate notifications, or hidden work after timeout.
- **Reject every multimodal compaction request** — rejecting an explicitly text-only route preserves visual semantics and makes the unsupported capability visible; routes that advertise image support retain the original blocks, while checkpoint/restart remains an explicit fallback.

## Consequences

Tool dispatch success and command semantic success are separate axes. A timeout or non-zero command result remains machine-readable even where the outer tool result intentionally presents the command output as a normal command response; infrastructure and protocol failures still use the tool failure path. Quality consumers must supply real observations and artifact references, and artifact retention remains the owning provider's responsibility.

The session event vocabulary grows with quality records, so persistence catalogs, SDK projections, and the CLI scorecard must stay generated and tested with the assembled application. Terminal local jobs always carry an immutable structured execution result: real producer facts are validated, while omitted or malformed facts become an explicit synthesized completion, cancellation, semantic-failure, or protocol-failure result. The deterministic arbiter is versioned; changing its rules requires a new version and a new attestation. Convergence limits are validated and surfaced as planner actions, while enforcing them at every scheduler remains a consumer responsibility. The local provider is session-scoped and process-local apart from the session persistence implementation.

## Verification

Focused normal and hostile tests cover execution classification, shell and job projections, quality replay, missing provenance, stale evidence, contradictory decisions, tampered durable records, blocker changes, incomplete artifacts, one-shot waits, and image compaction. TypeScript project builds, Cordis and persistence catalogs, type-equivalence blocks, bilingual pairing, package README contracts, and the relevant package tests are the release evidence for this change.
