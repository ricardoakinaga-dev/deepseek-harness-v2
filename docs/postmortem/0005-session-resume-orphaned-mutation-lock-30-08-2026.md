# Post-mortem 0005: Session resume blocked by an orphaned mutation lock — 30-08-2026

English | [中文](0005-session-resume-orphaned-mutation-lock-30-08-2026.zh.md)

Status: Mitigated; permanent remediation planned

## Executive summary

On 30 August 2026, the Web UI could not resume session `session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd` because the JSONL persistence writer lock remained after its owner process had terminated. `withFileLock` correctly refused to take over an existing lock without proof that its owner was dead, but the API surfaced the timeout as a generic `internal` error, leaving the UI without a recovery action. The session transcript was valid; an operator verified that no process owned the lock, moved the lock file into a recovery directory, and confirmed that model loading and goal resume worked again. The durable lesson is that conservative lock ownership needs an explicit, identity-checked recovery path and an actionable error at the UI.

## Incident scope

- Affected session: `session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd`.
- Affected path: Web resume and the model listing request that precedes it.
- User-visible symptom: `resume failed for session "session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd"`.
- The session lived at `/home/ricardo/.dsh/sessions/--home-ricardo-~00C1rea~0020de~0020trabalho-mario-kart-dsh--/session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd/session.jsonl.zstd`.
- No transcript corruption was found, and no source code was changed during recovery.

## Evidence

- The real Web server on `127.0.0.1:3080` returned HTTP 500 for `session.models` with `atomic-write: timed out waiting for the writer lock`.
- The blocking sentinel was `/home/ricardo/.dsh/sessions/.session-mutation-locks/session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd.lock`.
- The sentinel recorded PID `2392311`, but `/proc/2392311` was absent and `lslocks` showed no active kernel lock for the file.
- `dsh session verify ... --profile web --json` reported a valid session before recovery with 255,640 events and sequence 255,639.
- After the sentinel was quarantined, `session.models` returned HTTP 200, `goal.resume` returned HTTP 200, and the session advanced to 255,736 events with sequence 255,735 while remaining marked as running.

## Timeline

- Around 08:14 BRT, the orphaned lock file was last modified and recorded PID `2392311`.
- The Web UI attempted to resume the long-running goal; the API tried to perform a session mutation and waited two seconds for the writer lock.
- The owner process was checked and found absent, and no active file lock was present.
- At 08:41:52 BRT, the lock was moved, rather than deleted, to `/home/ricardo/.dsh/recovery/orphaned-session-locks-20260830-084152/` for inspection and rollback.
- Model loading and goal resume then succeeded; the resumed goal received revision 7 and the session continued writing events.
- A second session verification confirmed a valid, advancing transcript and an empty active mutation-lock directory.

## Root cause

The session persistence provider uses `withFileLock` from `packages/util/atomic-write`. It creates an exclusive `<target>.lock` sentinel and waits for the existing sentinel to disappear. The default two-second timeout fails closed and does not remove the existing file because file age alone cannot prove that its owner stopped. An abrupt process termination therefore leaves a durable sentinel with no owner, and any later operation that must mutate the session fails until an operator intervenes.

## Why the failure escaped

- The lock protects against concurrent writers, but the current sentinel does not carry enough owner identity to distinguish a live owner from an orphaned file safely.
- The recovery action exists only as an operator procedure; the Web API has no typed recovery-required response or guided UI action.
- The resume path maps the lock timeout to a generic `internal` error, so the user sees a failed resume instead of the cause and next safe step.
- Existing contention and timeout checks did not exercise a real owner crash, process restart, stale-lock inspection, or a complete Web retry flow.
- An earlier cleanup of seven completed or diagnostic Codex subagents addressed separate `.codex` locks. That condition was not the cause of this incident; this failure came from the `.dsh` session mutation lock.

## Recovery performed

- The session log was verified before changing the lock directory.
- The stale sentinel was moved to `/home/ricardo/.dsh/recovery/orphaned-session-locks-20260830-084152/session-d0e8c360-53d0-4ea6-b7e8-dd0520f9aecd.lock`, preserving the recorded PID and file mode for later investigation.
- The owner process and active kernel locks were checked before the move; no live owner was found.
- `session.models`, `goal.resume`, session listing, and post-recovery session verification were run against the real Web server.
- The service was left running after recovery, and no automatic stale-lock deletion was introduced.

## Remediation plan

1. Reproduce the failure deterministically with a persistence test fixture that terminates a writer after creating the sentinel, then restarts the service and attempts resume. Include active-owner, dead-owner, PID-reuse, concurrent-writer, and repeated-retry cases.
2. Define an ownership and recovery protocol. Record a process identity stronger than PID alone, validate that identity before recovery, quarantine stale sentinels instead of silently deleting them, and expose an explicit recovery command or authorized service operation.
3. Add typed error reporting from persistence through the API to the Web UI. A lock timeout should identify the session, distinguish active contention from recovery-required state, and provide a safe retry or operator-action message without exposing filesystem secrets.
4. Harden lifecycle cleanup and supervision around session writers, including normal shutdown, signal handling, worker termination, and restart behavior. The design must still recover safely when cleanup cannot run.
5. Add coverage at each affected layer: atomic-write ownership, JSONL persistence, session resume, API error mapping, browser recovery flow, and keyless snapshot output where the user-visible transcript changes.
6. Add operational safeguards: structured lock events, metrics for timeout and quarantine, bounded retention for recovered sentinels, a documented runbook, and a health check that reports blocked sessions without mutating them.
7. Roll out behind explicit acceptance gates: no active owner may be stolen, dead owners must be recoverable with evidence, successful recovery must preserve event order, and the UI must present a specific next action.

## Acceptance criteria

- A live writer remains protected and is never mistaken for an orphan.
- A terminated writer can be recovered without deleting the session log or creating duplicate session events.
- A recovered session passes verification, resumes through the Web API, and continues with a strictly increasing sequence.
- The Web UI distinguishes lock contention, recovery-required state, and unrelated resume failures.
- Crash, restart, PID-reuse, API, and browser-flow tests run in CI with deterministic results.
- The runbook and observability identify the affected session and recovery artifact without logging credentials or transcript contents.

## Residual risk

Until the ownership protocol and user-facing recovery path are implemented, an abrupt termination can still require the documented manual quarantine procedure. PID checks alone are insufficient because operating systems can reuse PIDs; recovery must verify a stronger process identity and preserve the original sentinel. The current mitigation restored this session, but it does not prevent the same failure from recurring in another session.
