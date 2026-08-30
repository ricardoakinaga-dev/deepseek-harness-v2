# Agent Note: Admit and reduce oversized model requests before dispatch

Status: implemented

English | [中文](2026-08-30-oversized-compaction-recovery.zh.md)

## Problem

Long-running turns could reach a model with a request larger than the model's usable context after output and provider reserves. A failed request then entered recovery without a reliable admission point, and compaction could repeatedly attempt an auxiliary summary that was itself too large. The resulting turn could stop making durable progress while subagents and their parent work appeared hung.

## Decision

The loop prepares the exact adapter call after `agent/request`, then emits serial `agent/request-preflight` before `request/header` logging. The basic compaction backend prices the complete exact-target envelope with the prepared config and capacity, reserves output, provider overhead, and estimator drift, and rebuilds messages after each durable surface replacement while retaining the prepared call. Overflow recovery can prune tool results without a model, remeasure the exact target after a known-capacity prune, choose balanced history ranges by exact tool-call identifiers, and authorize retry only when the surface replacement generation advances. Text-only auxiliary summaries use bounded hierarchical chunks, depth, fan-in, source-chunk count, and local-call count when one-shot input cannot fit; image-bearing hierarchy input fails with a structured code. Summarizer capacity is resolved immediately before each call, and a route mutation can be re-prepared once before dispatch. Compaction lifecycle events carry metadata-only budgets, strategy, retries, duration, and failure codes. The pruning companion preserves nested rich blocks, accepts cancellation, and its invariant companion verifies marker/replacement pairing and source provenance. Replay requires the matching start event immediately before a completed summary.

## Alternatives considered

**Retry only after the provider reports overflow.** Rejected: the first unsafe request can already consume a turn, and a route transition can send a request sized for the previous model.

**Truncate the summary input until one-shot generation fits.** Rejected: arbitrary truncation loses durable history and can still leave the fixed instruction or output reservation without room; bounded hierarchy preserves ordered source coverage and has explicit convergence limits.

**Store raw request content in recovery telemetry.** Rejected: telemetry is durable metadata and must not duplicate conversation or private model output; source events and the session surface remain the reconstruction authority.

## Consequences

Requests for registered targets fail before dispatch when capacity is unavailable or no safe reduction remains, with a stable diagnostic rather than a repeat loop. A middleware-owned unregistered `llm/stream` route keeps admission responsibility in that middleware. The estimator remains conservative and configurable because provider framing and tokenization vary. A single indivisible message or envelope that cannot be reduced still requires a larger target or a provider-specific policy; the runtime reports that limitation instead of fabricating a successful retry.
