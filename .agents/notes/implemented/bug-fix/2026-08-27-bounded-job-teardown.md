# Agent Note: Bound local job teardown when producer completion never settles

Status: implemented

English | [中文](2026-08-27-bounded-job-teardown.zh.md)

## Problem

`LocalJobRegistry` owns owner and service teardown, but a producer can return from `cancel()` while leaving `JobHooks.done` pending forever. Waiting for that promise makes the disposing fiber retain the job record, its owner cleanup, and the registry's lifecycle indefinitely. A late producer outcome also needs to lose to the teardown decision rather than recreate a removed record.

## Decision

`LocalJobRegistry` exposes `Config.teardownTimeoutMs`, a positive integer bounded by `MAX_TIMER_DELAY_MS`, defaulting to `5000`. Owner and service teardown cancel live jobs, wait for compliant `done` promises, and force-fail remaining records at that bound with a diagnostic that work may be orphaned. The record is settled before the teardown removes it, so waiters and visible-set observers see a terminal state and the store does not retain the job.

The `done` continuation uses weak references to both the registry and the task record. A producer promise that remains pending therefore cannot retain the registry after teardown removes the record; a later fulfillment or rejection is ignored when either object is gone, and first-wins settlement still suppresses late outcomes while both remain reachable.

The timeout applies to provider teardown, not ordinary `kill()`. `kill()` remains a synchronous cancellation request whose `stopping` record stays observable until the producer settles; only a lifecycle owner that can no longer wait indefinitely invokes the bounded force-failure path.

## Verification

The `jobs-local` regression suite covers invalid timeout values, owner teardown with a cancel that never settles `done`, service teardown with the same violation, record removal, warning diagnostics, and harmless late completion. Existing compliant cancellation, throwing cancellation, settlement ordering, capacity, owner isolation, and HMR cleanup tests remain in the same suite.

## Alternatives considered

**Continue awaiting `done` without a bound.** Rejected because one producer contract violation can wedge an owner or service fiber and retain every object reachable from the registry's pending cleanup.

**Return after the timeout without settling the record.** Rejected because waiters and observers would retain a live `stopping` record, and a later producer outcome could compete with a teardown that already abandoned the lifecycle.

**Apply the timeout to ordinary `kill()`.** Rejected because `kill()` is a synchronous request and its public contract keeps a slow stop visible until the producer confirms quiescence. The provider-specific bound belongs to owner and service teardown, where indefinite waiting is itself the failure.

## Consequences

Teardown is bounded and the local registry no longer retains records or owner cleanup work after the bound. A forced failure is an accounting decision, not proof that producer-owned processes, sockets, or other resources stopped; producers must still implement idempotent cancellation and settle `done` after releasing them. The timeout is provider configuration, so deployments can choose an operational bound without changing the job seam.
