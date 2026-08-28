# Agent Note: Keep CLI operational errors machine-readable

Status: implemented

English | [中文](2026-08-27-structured-operational-errors.zh.md)

## Problem

CLI-owned commands accepted `--json` for their successful and refusal reports, but several operational failures wrote only a human diagnostic to stderr. Automation could receive a nonzero exit code with no parseable result, and the documented JSON behavior differed between commands.

## Decision

Operational failures emit one versioned JSON error report when the invocation requests JSON. The report contains the operation name, `valid: false`, the stable category and numeric exit code, and the sanitized error message. Human invocations retain the existing stderr diagnostic. Lifecycle refusals and confirmation responses keep their richer `reason` and `next` fields. Session verification retains its session-specific invalid report and adds the same stable error fields.

## Verification

The CLI operational suite asserts structured not-found reports for missing profiles, sessions, and workflows, including the category, code, and message. It also covers the existing session verification invalid report. Successful reports and non-JSON diagnostics remain covered by the surrounding operational tests.

## Alternatives considered

**Continue omitting JSON on operational failures.** Rejected because callers cannot reliably consume a command family that emits JSON only on selected branches.

**Use a different error schema for every command.** Rejected because category and code need to be handled uniformly across profile, session, workflow, and agent commands.

**Replace lifecycle refusal reports with the generic error schema.** Rejected because refusals have additional capability and remediation fields that generic execution failures do not provide.

## Consequences

JSON consumers can parse one line from stdout for both successful operational reports and ordinary operational failures. The error message is intended for diagnostics and is not a stable programmatic identifier; consumers must branch on the category and numeric code. Non-JSON stderr output and profile-driver exit behavior are unchanged.
