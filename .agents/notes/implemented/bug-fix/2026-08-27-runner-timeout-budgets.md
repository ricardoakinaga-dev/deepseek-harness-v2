# Agent Note: Budget real subprocess-heavy contract tests

Status: implemented

English | [中文](2026-08-27-runner-timeout-budgets.zh.md)

## Problem

The repository's Oxlint routing checks launch several real lint processes, and the deep descendant test constructs and folds a 10,000-node session chain. Their 20-second per-test limits expired on the supported Node 22 runner even when the operations completed successfully in isolation. The default unit command therefore reported timeout failures instead of a functional regression.

## Decision

The two Oxlint tests that exercise multiple process launches and the 10,000-node descendant test use a 60-second per-test bound. The remote-model, dsh-tools catalog, and two WorkspaceAnalyzer tests that construct large TypeScript programs use a 120-second bound under coverage instrumentation and shard contention. The real tsdown artifact handoff, ZIP compression, and Ralph worker-stack suites use the same finite ceiling because aggregate Vitest load can delay their process, artifact, and worker initialization beyond the five-second default. The terminal integration harness gives exact foreground readiness the shipped 150 ms probe window, so a loaded PTY cannot settle before a child marker has had a normal output turn. The SQLite busy-journal pacing check also uses a 500 ms database busy window and 51 attempts under coverage so instrumentation does not turn setup scheduling variance into a false failure. These are verification budgets; they do not change production timeouts or reduce the exercised workloads.

## Verification

The previously failing Oxlint contract suite passes with 13/13 tests, the deep descendant test passes in isolation with its full 10,000-node workload, and the four aggregate-load-sensitive suites pass together with 67/69 tests (the two PowerShell cases are skipped on this host). The generator tests now keep dependency-independent generated modules in the system temporary directory; fixture copies that need the workspace dependency tree remain checkout-local under explicit ignored test-residue patterns. This prevents the worktree fingerprint check from racing test cleanup while preserving detection of every non-ignored file. The full unit run is repeated after this budget change; coverage-shard diagnostics also identified the TypeScript generator tests whose finite budgets are now explicit.

## Alternatives considered

**Reduce the number of Oxlint probes or session nodes.** Rejected because those cardinalities are the behavior under test.

**Remove the per-test bound.** Rejected because a hung subprocess or traversal must still fail within a finite budget.

**Treat the default unit timeout as an environment failure.** Rejected because the supported runner is part of the repository's local verification surface and the test can be given an explicit finite budget.

## Consequences

The contract tests tolerate measured startup and CPU variance while retaining a hard upper bound and their original assertions. A slower host can still consume the larger budget; these limits are verification budgets, not performance claims.
