# Phase 5 Linux baseline

English | [中文](baseline.zh.md)

This record is the reproducible starting point for the authorized Phase 5 Linux work. It is generated from [`baseline.json`](../../../artifacts/engineering/phase5/baseline.json) by `pnpm run phase5:baseline -- --output artifacts/engineering/phase5/baseline.json`.

## Host

The captured host is Linux x64 with kernel `7.0.0-30-generic`, Node `v22.19.0`, pnpm `11.7.0`, four available CPUs, and 16,494,395,392 reported memory bytes on an ext4 root filesystem. Bubblewrap `0.9.0` is available, the Landlock LSM is listed, unprivileged user namespaces are enabled, and `musl-gcc` is unavailable.

The baseline process reported zero effective capabilities and `NoNewPrivs=0`. These facts describe the runner and do not prove that an extension policy is enforced.

## Checkout and commands

The record binds the exact commit and non-ignored worktree fingerprint captured in `baseline.json`, a configuration fingerprint, UTC timestamps, monotonic command durations, exit status, output digest, warnings, test counters, skips, and the command environment after credential-variable scrubbing.

The Node, pnpm, and Git status probes passed. The Phase 4 candidate and State-of-the-Art freshness probes failed because their generated records describe an older checkout; those records remain historical and are not used as Phase 5 proof.

Each command records the baseline process RSS. Child-process RSS is not sampled by this baseline runner and remains an explicit limitation until the relevant workstream harness supplies it.

## Scope limits

This baseline does not execute a provider request, native Windows or macOS lane, signing or attestation, publication, deployment, destructive retention, or a production key-management operation. The supplied Phase 5 brief is truncated after section 52 begins its `LEAK CRITERIA` text; the missing tail is not inferred here.

Regenerate this record after every non-ignored source, documentation, control-plane, or configuration change. A readiness record whose commit or worktree fingerprint differs from this record is stale.

## Related records

- [Phase 5 execution plan](../../../.agent/plans/phase5-linux-production-completion.md)
- [Phase 5 readiness record](../../../artifacts/engineering/phase5/readiness.json)
- [Phase 4 final audit](../phase4/final-audit.md)
