# Agent Note: Keyless agent lifecycle soak

Status: implemented

English | [中文](2026-08-27-keyless-agent-soak.zh.md)

## Problem

The latency benchmark measures one session at several event cardinalities. It does not prove that repeated session ownership, deletion, and provider teardown release resources.

## Decision

The repository now exposes `pnpm run quality:agent-soak` as a keyless long-run check for the real JSONL session provider. Its default workload cycles 100 independent sessions through create, append, load, artifact inspection, and deletion, with 500 balanced turns per session. It records operation counts, duration, RSS and heap deltas, event-loop p95 delay, active resources, and explicit retention or budget failures.

## Consequences

The soak keeps lifecycle operations in one reproducible workload and fails when a session remains after its durable deletion or when operator-supplied resource limits are exceeded. It is provider-specific and does not measure model or operating-system isolation.

## Alternatives considered

**Repeat the latency benchmark only.** Repeating cardinality measurements would not exercise deletion and teardown retention, so it was insufficient.

**Use a long-lived production session.** That would depend on provider behavior and external state, so the keyless JSONL workload was selected.

**Treat an empty store as proof of zero resources.** File deletion cannot prove that every runtime resource is gone, so the soak reports active resources and memory deltas separately.

## Verification

- `pnpm run quality:agent-soak -- --sessions=100 --turns=500 --json`

The check is keyless and provider-specific. It does not establish model-provider, cross-platform, workflow-worker, browser-bundle, or operating-system isolation readiness.
