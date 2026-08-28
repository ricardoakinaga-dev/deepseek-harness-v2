# Agent Note: Bounded PTY budget for headless shutdown regression

Status: implemented

English | [中文](2026-08-26-headless-shutdown-pty-budget.zh.md)

## Problem

The real headless shutdown regression runs the complete source-mode Loader tree inside a POSIX PTY and must observe two ordered signal actions before asserting exit 130. A 30-second driver budget was sufficient in isolated runs but could expire while a contended host was booting the profile, making the release e2e lane intermittently fail before exercising the second-signal escalation.

## Decision

The PTY driver now has a fixed 60-second budget, and the Vitest case has an additional 15 seconds for the Python driver and child-process cleanup. The release orchestrator runs the independent e2e files with one worker so this process-level case does not compete with other real-process fixtures for host resources. The test still requires both ready and started markers, sends both `Ctrl+C` actions, and requires exit 130; only the bounded observation window and release scheduling changed.

## Consequences

The regression remains finite and still fails when the real process does not reach either shutdown marker or does not escalate. A slower or wedged Loader boot may consume more time before the test reports failure, while normal runs retain the same signal and exit-code assertions. Serial release e2e execution takes longer than the default worker pool but makes resource-sensitive process tests reproducible.

## Alternatives considered

**Remove the PTY case from the release lane.** Rejected because this is the only assembled-process regression for repeated `Ctrl+C` during a hanging disposer.

**Wait without a deadline.** Rejected because a process-shutdown test must not turn a stuck child into a stuck test runner.

**Loosen the exit assertion.** Rejected because exit 130 is the user-visible escalation guarantee under test.
