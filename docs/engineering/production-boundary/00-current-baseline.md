# Phase 3 production boundary: current baseline

English | [中文](00-current-baseline.zh.md)

This reference records the starting state for the Phase 3 production-boundary program. Detailed behavior remains owned by [architecture.md](../../architecture.md), package READMEs, the [threat model](../../security/threat-model.md), and the source files named by each workstream.

## Baseline facts

| Fact | Current evidence | Interpretation |
|---|---|---|
| Checkout | `87eae4ba4c71bd56c9f80c3608135c5ddc454401` on `master` | The baseline is tied to one full Git commit and worktree fingerprint. |
| Host | Linux `x64`, Node `22.19.0`, pnpm `11.7.0`, 4 CPUs | Local evidence is valid only for this host and toolchain. |
| Repository build | `pnpm run build` passed after the current artifact tree was regenerated | Host, Client, and Web outputs exist, with large Web vendor and C++ language chunks still reported by Vite. |
| Existing readiness | `MVP` | The baseline and its readiness companion explicitly leave provider, native platform, OS-hostile-code isolation, retention, live control, and signing incomplete. |
| External evidence | Not available in this checkout | No paid provider request, native macOS run, native Windows run, signing identity, publication, or production deployment is inferred. |

## Readiness decision

Phase 3 starts at `MVP`. A category is `proven` only when a current command result, its machine-readable artifact, and the relevant source or assembled path agree. `failed`, `unavailable`, `not-run`, and `stale` are separate states; none may be presented as a successful readiness claim.

An earlier State-of-the-Art ledger named a Web chunk that a later build no longer emitted. The current response is to regenerate evidence from the current build, not to relax checksum or freshness validation; the production-boundary writer applies the same rule to every evidence file.

## Evidence rules

- Every result records command, start and finish timestamps, exit status, duration, peak RSS when available, test or gate-assertion counts, skips, warnings, sanitized environment, text evidence, checksum-bound evidence files, commit, and host identity. A passed result also needs a generated marker-bearing test log or report under the production-boundary artifact directory.
- Every claim points to a command or artifact that can be located without credentials; secrets, authorization headers, and raw model transcripts never enter the evidence record.
- The ledger records what ran. The audit separately records what remains unavailable and why the missing evidence prevents a higher classification.

## Starting risks

The highest-risk local boundary is model-written dynamic extension code: the current `node:vm` runner is a cooperative in-process realm and can reach approved live services. The highest-risk external boundaries are credentialed provider behavior and native platform execution. Phase 3 therefore prioritizes explicit trust classification, fail-closed admission, and evidence freshness before any readiness promotion.
