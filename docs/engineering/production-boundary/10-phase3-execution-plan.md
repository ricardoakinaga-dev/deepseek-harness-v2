# Phase 3 execution plan

English | [中文](10-phase3-execution-plan.zh.md)

This reference turns the production-boundary brief into an ordered local execution plan. It authorizes repository-local design, implementation, tests, documentation, and evidence updates. It does not authorize paid traffic, signing, publication, irreversible retention, destructive migration, or remote mutation.

## Workstreams

| Id | Workstream | First verifiable slice | Dependency |
|---|---|---|---|
| `P3.1` | Plugin and extension isolation | Trust-level vocabulary, fail-closed admission, process/OS runner probe, IPC protocol and hostile fixtures | Native runner availability and security review. |
| `P3.2` | Real DeepSeek provider | Credential-gated generic conformance lane and sanitized report | Explicit provider authority and disposable key. |
| `P3.3` | Native platforms | Native matrix artifacts for Linux, Windows, and macOS | Native CI or physical hosts. |
| `P3.4` | Workflow and session operations | Durable run state, ownership fencing, inspect/status/cancel, and safe resume proof | Event vocabulary and live controller owner. |
| `P3.5` | Long-run reliability | Time-series multi-agent workload and fault-injection report | Real child/provider composition and runner capacity. |
| `P3.6` | Release, data, performance, knowledge | Freshness-bound evidence, release promotion check, data inventory, performance baseline, decision query | Approved policy for signing, retention, backup, and budgets. |

## Reference-name mapping

The supplied brief's numbered analysis filenames are intentionally normalized to the canonical `00`–`10` set below so the baseline, quality vocabulary, runtime map, and execution plan have stable homes. This is the recorded substitution, not a missing analysis document.

| Brief analysis name | Canonical Phase 3 document |
|---|---|
| `01-plugin-isolation-analysis.md` | `03-plugin-isolation.md` |
| `02-provider-qualification-analysis.md` | `04-provider-qualification.md` |
| `03-native-platforms-analysis.md` | `05-cross-platform-qualification.md` |
| `04-workflow-session-lifecycle-analysis.md` | `06-workflow-and-session-lifecycle.md` |
| `05-long-run-reliability-analysis.md` | `07-long-run-reliability.md` |
| `06-release-data-security-analysis.md` | `08-release-data-and-performance.md` |
| `07-knowledge-distillation-analysis.md` | `09-knowledge-and-operations.md` |
| `08-phase3-execution-plan.md` | `10-phase3-execution-plan.md` |

## Ordered gates

1. Reconcile instructions, current commit, worktree, generated artifacts, existing audits, and authority scope.
2. Create and pair the Phase 3 references; record `baseline.json` with command, duration, exit, RSS, tests, skips, warnings, sanitized environment, checksum-bound evidence files, commit, and host, then write its `production-readiness.json` companion.
3. Implement the smallest local foundation that improves a real acceptance path, starting with evidence freshness and trust-level admission.
4. Run focused unit and integration tests, then the assembled keyless path, build, typecheck, lint, hygiene, doc-sync, and evidence checks affected by the change.
5. Obtain independent criticism, fix the largest supported gap, rerun regression checks, and append the round to the execution state without rewriting history.
6. Run credentialed and native lanes only under their explicit authority; record unavailable lanes rather than substituting mocks or emulation.
7. Recompute the readiness matrix. Promote only when every required category has current evidence and no classification rule is violated.

## Stop and handoff rules

The local run stops at a real external boundary and records the blocker: missing provider authority, unavailable native host, signing identity, production policy, destructive migration, publication, or a major architectural fork. A blocker is not a failure of the local work. The next task must name the authority, environment, exact acceptance evidence, and rollback or recovery path before resuming.

## Completion definition

Phase 3 is complete only when the six workstreams have current evidence or explicit external blockers, all changed paths pass their relevant gates, every bilingual pair is synchronized, the final audit and scorecard agree, and the declared readiness classification is supported without inference.
