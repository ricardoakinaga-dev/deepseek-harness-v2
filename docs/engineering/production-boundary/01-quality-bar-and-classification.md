# Phase 3 quality bar and readiness classification

English | [中文](01-quality-bar-and-classification.zh.md)

This reference defines the evidence vocabulary and the highest classification permitted by the Phase 3 record. It does not replace package-specific tests or the repository gates in [docs/testing.md](../../testing.md).

## Evidence states

| State | Meaning | Allowed use |
|---|---|---|
| `proven` | The required path ran successfully on the named host and its evidence is current. | A readiness claim may reference it. |
| `failed` | The path ran and exposed a defect or violated its quality bar. | The audit must retain the failure and its consequence. |
| `unavailable` | The path requires a missing credential, platform, identity, or external system. | The category remains unproven. |
| `not-run` | The path was defined but was not attempted. | The category remains unproven. |
| `stale` | Evidence was produced for another commit, worktree, platform, or artifact byte set. | The evidence cannot support a current claim. |

## Classification gate

| Classification | Required state |
|---|---|
| `MVP` | Local foundation is usable, and every missing or failed category is explicit. |
| `Release Candidate` | Every required scorecard category is proven on the release matrix, with no stale evidence. |
| `Production Candidate` | Release evidence is repeatable, external dependencies have current proof, and the operational recovery paths are exercised. |
| `Production Ready` | Security, provider, native platforms, long-run reliability, release provenance, durable-data handling, performance, and operations all meet their published bars with current independent evidence. |

## Non-negotiable rules

- A lucky run cannot promote a classification when the required matrix, fault case, or independent attestation is missing.
- A skipped or unavailable test is not a pass, and an emulated platform is not native platform proof.
- A command result is not independently attested merely because a JSON record says `passed`; the record must bind to the current worktree, host, and checksum-bound generated evidence marker, while semantic audit claims remain reviewable prose.
- Paid or destructive actions require explicit authority. The local program records them as unavailable when that authority is absent.

## Review output

Each Phase 3 round produces a scorecard with category state, evidence references, limitations, open risks, and the next smallest verifiable action. The scorecard never converts an unknown into a percentage or an aggregate quality number.
