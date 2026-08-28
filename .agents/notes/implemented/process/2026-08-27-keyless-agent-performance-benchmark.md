# Agent Note: Keyless agent performance benchmark

Status: implemented

English | [中文](2026-08-27-keyless-agent-performance-benchmark.zh.md)

## Problem

The normal unit suite proves behavior but does not provide a repeatable operational signal for startup, persistence cardinality, or resource retention. A checked-in fixed latency threshold would conflate host speed with product behavior.

## Decision

The repository now exposes `pnpm run quality:agent-benchmark` as an opt-in, keyless benchmark for fresh processes of the published `apps/cli/lib/bin.js` and the real JSONL session-persistence provider. The versioned report records the launcher, p50, p95, p99, minimum, mean, maximum, RSS/heap deltas, event-loop delay, and active resource names for 10, 100, 1,000, 10,000, and 100,000-event sessions. `--write-baseline` writes an explicit machine-local report; `--baseline` requires `--max-regression-percent` and fails only when a measured numeric field exceeds that operator-supplied allowance.

## Consequences

The benchmark keeps the workload deterministic, omits provider calls, measures the built artifact rather than the TypeScript source launcher, reports distributions, and makes comparison policy an explicit invocation choice. Its measurements remain host-specific and are evidence for investigation or an operator-supplied comparison, not a universal performance guarantee.

## Alternatives considered

**Commit fixed latency thresholds.** Host speed and scheduler conditions vary, so fixed thresholds would create false failures and were rejected.

**Use provider calls.** Credentialed calls would add network and service variance and make the check non-reproducible without a key, so provider calls were excluded.

**Measure only one session size.** A single cardinality would hide scaling behavior, so the benchmark retains the five explicit event sizes.

## Verification

- `pnpm exec vitest run scripts/quality/agent-benchmark.spec.ts`
- `pnpm run quality:agent-benchmark -- --iterations=1 --warmups=0` (after `pnpm run build`, which supplies the published CLI artifact)

The benchmark does not establish cross-platform or real-provider readiness by itself.
