# Agent Note: Versioned production-boundary evidence baseline

Status: implemented

English | [中文](2026-08-28-production-boundary-evidence-baseline.zh.md)

## Problem

The Phase 3 program needs to distinguish a passed local check from an unavailable provider, native host, signing identity, or production policy. The existing State-of-the-Art ledger binds documents and artifacts to a checkout, but it does not validate the six Phase 3 workstreams, process measurements, host identity, or sanitized environment metadata as one operational baseline.

## Decision

`pnpm run production-boundary:check` owns a versioned `baseline.json` under `artifacts/engineering/production-boundary/` plus a `production-readiness.json` companion. The schema requires every `P3.1` through `P3.6` workstream, records each command's status, timestamps, duration, exit code, peak RSS, test or gate-assertion counts, skips, warnings, text evidence references, checksum-bound regular evidence files, and sanitized environment metadata, and binds the result to the full commit, non-ignored worktree fingerprint, fingerprint algorithm, and host. `passed` requires exit code `0`, at least one successful assertion, zero failed and skipped tests, no skip reasons, and a generated `test-log` or `report` under the production-boundary artifact directory containing a command/status/count marker; an existing source file cannot be relabeled as proof. `failed` requires a non-zero exit code; unavailable and non-executed states require a reason. Evidence files are checked for repository containment, existence, regular-file status, byte count, and SHA-256. Sensitive environment keys and credential-looking text are rejected. The writer refuses accidental overwrite, stages both records through a recoverable pair transaction, and the checker never promotes readiness beyond the classification recorded in the baseline; it verifies the companion's bytes, capture timestamp, identity, host, and workstream counts.

The Phase 3 baseline remains a separate gate from the State-of-the-Art document ledger. The document ledger owns program references and artifact checksums; the production-boundary gate owns the operational result schema, evidence-file freshness, and the baseline-bound readiness summary.

## Alternatives considered

**Add the fields to the State-of-the-Art ledger.** Rejected because the older ledger serves nine general readiness categories and has different command and artifact semantics; merging the schemas would make both gates harder to use and evolve.

**Keep the baseline as Markdown.** Rejected because completeness, duplicate workstream coverage, exit-code rules, secret rejection, and freshness need executable validation.

**Commit host-specific generated results.** Rejected because generated measurements and ignored artifacts are local evidence, not a portable source contract; the record must be recreated for each checkout and host.

## Consequences

Local Phase 3 runs now have a machine-readable evidence boundary that cannot silently treat missing external authority as a pass. The record is intentionally not a signature, provider qualification, native-platform result, or production approval. Pair writes recover a prepared transaction before the next read; a future schema change requires a new baseline version and validator support.

## Verification

- `pnpm exec vitest run scripts/engineering/production-boundary-check.spec.ts scripts/engineering/state-of-the-art-check.spec.ts`
- `pnpm run verify-translation-pairing --write scripts/engineering/README.md`
