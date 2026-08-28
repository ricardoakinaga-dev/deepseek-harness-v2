# Agent Note: Keep harness timeout diagnostics stable under instrumentation

Status: implemented

English | [中文](2026-08-27-stable-harness-timeout-diagnostics.zh.md)

## Problem

Vitest can replace a callback's diagnostic error with its generic `Timed out in waitFor!` message when the callback waits under coverage instrumentation. That hides the event name, session id, and sequence number needed to diagnose a stalled snapshot. The SQLite differential property also needs a test bound that covers instrumented execution without changing its randomized workload.

## Decision

The ACP snapshot harness normalizes the generic timeout from its event-wait helpers into the existing structured diagnostic, while preserving unrelated errors. The title wait keeps its equivalent behavior. The SQLite differential property retains its 100-operation randomized run and uses a 120-second test bound for instrumented execution. These are test-harness bounds, not production timeouts.

## Verification

The focused harness, differential, and state-of-art checker suites pass together under the 120-second Vitest bound. The source operational suite and the real headless snapshot examples continue to pass after the harness change.

## Alternatives considered

**Increase only the global Vitest timeout.** Rejected because it would leave event-wait failures without the diagnostic that identifies the missing event.

**Reduce the differential operation count.** Rejected because the randomized workload's coverage is part of the regression signal.

**Catch every wait error and replace it.** Rejected because assertion failures and unrelated infrastructure errors must retain their original cause.

## Consequences

Instrumented runs retain actionable event-wait diagnostics and have enough time for the existing differential workload. The bounds do not prove a production latency target; they only make the verification harness deterministic on the measured runner.
