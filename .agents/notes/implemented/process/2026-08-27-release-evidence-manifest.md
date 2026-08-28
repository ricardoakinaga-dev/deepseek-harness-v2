# Agent Note: Release evidence manifest

Status: implemented

English | [中文](2026-08-27-release-evidence-manifest.zh.md)

## Problem

The release pack job produces tarballs and a publish-order file, then transfers that directory to a separate publication job. The existing workflow checks the files before upload but does not carry a machine-readable record of the producing commit, the complete file set, or the checks that preceded publication. A later job could therefore consume an incomplete or modified directory without a repository-owned verification step.

## Decision

The release scripts provide `release:evidence write` and `release:evidence verify` for each npm artifact directory. The writer records the release family, the full checked-out Git commit, every regular file except `evidence-manifest.json`, its byte count, its SHA-256 digest, and the named checks completed before packing. The writer requires a clean tracked checkout and at least one check and artifact.

The verifier requires the manifest, matches its family and commit to the current checkout, requires every recorded check to have status `passed`, re-hashes every recorded file, rejects missing and unexpected files, and rejects byte-count or digest differences. The dsh and vendor pack workflows generate and verify the manifest before uploading it; their publication workflows verify the downloaded directory before publishing.

The manifest is an integrity record, not a signed attestation. The workflow artifact transport and the GitHub checkout remain the trust sources for the manifest's authenticity.

## Alternatives considered

**Keep `SHA256SUMS` only.** A checksum list covers bytes but does not bind the set to a release family, commit, or completed checks, so it cannot verify the whole hand-off.

**Add Sigstore or SLSA now.** Signed attestations would strengthen external authenticity, but they require identity, permissions, and a larger workflow integration. The local manifest establishes the missing deterministic hand-off without introducing those external dependencies.

**Make `release:pack` run every check.** That would couple artifact production to the repository's complete gate graph and duplicate workflow scheduling. The workflow records the checks at the existing release boundary instead.

## Consequences

Release directories now contain one additional JSON file, and publication fails closed when the uploaded directory differs from the pack job's evidence. The writer executes each declared workflow check in the clean checkout before hashing the artifact directory; the verifier validates the recorded status and command metadata but does not re-run checks in the publication job. Future schema changes require a new manifest version and verifier support.

## Testing

`scripts/release/evidence.spec.ts` covers canonical generation, unchanged verification, missing and unexpected files, changed bytes, commit and family mismatch, check execution, failed checks, and empty directories.
