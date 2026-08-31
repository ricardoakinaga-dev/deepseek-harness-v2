# @deepseek-ai/dsh-jobs-local

English | [中文](README.zh.md)

Process-local implementation of the [`@deepseek-ai/dsh-jobs`](../jobs/README.md) registry contract: `LocalJobRegistry` keeps every record in memory, issues per-kind `<kind>-N` ids, and hands out fresh snapshots, never live state. Load it as a plugin and it registers as `ctx.jobs`.

## Admission

`maxConcurrentJobsPerOwner` is a positive safe integer and defaults to `10`. Before invoking a producer, `start()` counts the exact owner's `running` and `stopping` records; all unowned jobs share one separate service bucket. Terminal history does not occupy capacity, and only producer `done` settlement or a teardown force-settlement releases a stopping job's place.

At capacity, `start()` fails before producer execution and id allocation with an error that names the limit and tells the model to use `job_kill`, wait for the job to finish stopping, and retry. The registry does not queue, preempt, or maintain a second mutable counter.

## Lifecycle

Jobs belong to their owner and backend, not the producer tool fiber, so producer and controller reloads do not stop them. The first job for an owner attaches one awaited effect to the exact `Agent` scope. Owner disposal cancels that object's jobs, awaits producer quiescence, and removes their snapshots; reused agent or session ids cannot redirect an old cleanup.

Service disposal closes listeners, cancels all live jobs, waits up to `teardownTimeoutMs` for their records, and detaches effects from surviving owner scopes. If teardown cancellation throws or `done` remains pending until that bound, the provider force-fails the record, warns that work may be orphaned, and continues teardown. The record is removed after the forced settlement; the provider cannot release an underlying resource whose producer ignored cancellation.

Settlement is first-wins: the earliest terminal outcome — producer settlement, a rejected `done` contained as `failed`, or a teardown force-failure — records once, releases waiters, and notifies listeners once with per-listener containment. Pending waits mark the job reported before listeners run so completion reporters do not duplicate notices, and a teardown cancel marks it for the same reason: nothing will read a notice addressed to an owner being destroyed. Completion is the last thing a settlement announces, after the record is committed and the visible-set change is published, because a reporter may open a model turn synchronously and every other observer must already have seen the settled record.

Terminal snapshots always contain an immutable `ExecutionResult`. The provider stores a producer's validated result, and synthesizes explicit completion, cancellation, or semantic-failure facts when a producer omits it; malformed producer facts become a protocol failure. Command semantic failures such as timeout or non-zero exit therefore remain machine-readable even when the generic job status is `completed` for a command that ran to its process boundary.

Controllers and listeners are layered by the scope that registered them, in the tools-registry shape: a registration files into its registering context's scope, and a read unions the global layer with the owner's scope chain. One process-wide registry therefore answers per-owner questions per owner — `start()` refuses `background jobs unavailable: no job controller serves this agent (load @deepseek-ai/dsh-tool-jobs in its composition)` for an owner whose own composition attaches none, however many other compositions attach theirs, and a settlement reaches only the listeners its owner's composition registered.

## Config

| Key | Default | Meaning |
|---|---:|---|
| `maxConcurrentJobsPerOwner` | `10` | Active `running` plus `stopping` jobs admitted for one exact owner or the shared unowned bucket. |
| `teardownTimeoutMs` | `5000` | Milliseconds owner or service teardown waits after cancellation before force-failing a non-settling record. Must be a positive integer no greater than Node's timer limit. |

## Model Experience

Indirectly, through producer plugins and [`dsh-tool-jobs`](../tool-jobs/README.md), which render job ids, output, status, cancellation, and completion notices.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

- **Jobs are process-local** — records die with the harness process; durable or cross-restart execution needs a separate backend implementing the seam.
- **A silently ineffective cancel can orphan producer-owned resources** — if `cancel` returns without settling `done`, the provider force-fails and removes the registry record after `teardownTimeoutMs`, but it cannot stop a resource whose producer ignores the cancellation request.
