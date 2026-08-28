# Agent Note: Preserve session-level workflow projection issues

Status: implemented

English | [中文](2026-08-27-workflow-projection-issues.zh.md)

## Problem

The operational workflow projector reads lifecycle records from durable session logs. A malformed record or a record whose `runId` has no preceding `run-start` cannot be attributed to one workflow run. Dropping it hides damaged session state, while copying one session-level violation into every run reports false ownership.

## Decision

The projector keeps run-owned violations on `WorkflowRunState` and records unowned malformed or orphaned records as `WorkflowSessionIssue` values containing the session id, event sequence, and deterministic detail. `workflow list` includes session issues in its JSON report and text output and returns the validation exit code when any issue exists. `workflow inspect` includes issues for the selected session. `workflow validate` includes them in the report and marks the selected run invalid without adding the issue to its run-owned violation list.

The projector continues to expose valid run summaries when a session also contains an unowned issue. This preserves discoverability while making the damaged session visible to automation and operators; it never treats an incomplete projection as a successful validation.

## Verification

The CLI operational suite covers valid workflow projection, unknown-run diagnostics, and an orphan agent-end record. The orphan case asserts the session issue, validation exit code, exact diagnostic, and absence of a fabricated workflow run.

## Alternatives considered

**Discard records without a matching run.** Rejected because durable data loss in an inspection command is silent and prevents operators from finding a corrupted session log.

**Append each unowned issue to every run in the session.** Rejected because the resulting reports claim that each run caused a record it does not own.

**Fail the entire projection before returning valid runs.** Rejected because it hides otherwise inspectable runs and prevents list output from identifying which session contains the damaged record. The issue remains validation-failing and is carried at session scope instead.

## Consequences

Workflow reports have an additive optional `issues` field for session-level projection problems. Consumers must treat a non-empty issue list or a validation exit code as evidence that the session log is not clean. Run-owned lifecycle violations remain attached to their run, while malformed and orphaned records retain their original session and event identity.
