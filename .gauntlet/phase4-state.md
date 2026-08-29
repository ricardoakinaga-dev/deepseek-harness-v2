# Phase 4 Gauntlet State

## Goal

Advance DeepSeek Harness V2 toward a production candidate by closing locally provable security, durable lifecycle, data, release-evidence, and long-run boundaries while preserving its Cordis plugin architecture. External evidence remains separate from local implementation.

## Frozen quality bar

Version: P4-v1.

The bar is frozen before implementation. A higher readiness class requires fresh evidence for every required category; a checksum, worker thread, VM, mock provider, emulated platform, or unsigned provenance record cannot substitute for the named proof.

## Required dimensions

| Dimension | Required local proof | External proof still required |
| --- | --- | --- |
| Baseline | Current commit, worktree, host, toolchain, configuration, timestamp, and artifact-bound Phase 4 records | None for the local record |
| Extension isolation | Real OS process, bounded IPC, filtered environment, timeout/cancel/crash/tree cleanup, and fail-closed admission | Native enforcement for each release platform |
| Provider | Dual opt-in guard, redaction, conformance result taxonomy, and no accidental calls | Valid DeepSeek credentials and authorized live traffic |
| Platforms | Independent status records and no emulation substitution | Native Windows, macOS Arm64, and macOS x64 runners |
| Workflow/session lifecycle | Owner lease, generation fencing, heartbeat, cancellation, bounded retry, idempotency, checkpoint, and safe-resume refusal | Live assembled restart and provider qualification |
| Endurance/performance | Configurable staged runner, time-series metrics, slopes, fault injection, and artifact freshness | 4h, 8h, and 24h qualification runs |
| Data | Secret-free staged backup, schema/integrity validation, dry-run, atomic publication, and no automatic deletion | Operator keystore/encryption policy and production restore drill |
| Release | Established-tool verification path and unsigned failure | Signing identity, attestation, Rekor/SLSA or equivalent release evidence |

## Stop decision

The local loop is `COMPLETE`, readiness is `MVP`, and residual risk is `HIGH`. Repository-local reversible paths are verified. The affected lane is stopped whenever credentials, native runners, signing identity, publication, deployment, or destructive retention is required; those lanes need new authority and independent evidence.
