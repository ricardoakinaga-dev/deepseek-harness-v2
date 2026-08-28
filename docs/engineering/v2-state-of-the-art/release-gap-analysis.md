# Release Gap Analysis

English | [中文](release-gap-analysis.zh.md)

Release automation produces artifacts, but the current workflow does not require a complete, commit-bound readiness record before publication.

## Current automation

The release workflows are listed under [`.github/workflows`](../../../.github/workflows). [`release-publish.yml`](../../../.github/workflows/release-publish.yml) publishes packed artifacts. Python packaging and executable construction have separate workflows. Release scripts verify package metadata and checksums in [`scripts/release`](../../../scripts/release), and third-party notices document dependency licenses.

## Evidence gaps

The publish dependency is not a single readiness job consuming Linux static/unit results, credentialed provider results, native Windows, macOS, SDK, ACP, and hook evidence. The required aggregate excludes the native Windows lane, the macOS serial lane is disabled, and real DeepSeek web search is skipped. These facts come from the current workflow and provider tests and are not release approval.

The release workflows now generate and verify a machine-readable artifact evidence manifest plus a CycloneDX 1.5 SBOM and release provenance record through [`scripts/release/evidence.ts`](../../../scripts/release/evidence.ts) and [`scripts/release/supply-chain.ts`](../../../scripts/release/supply-chain.ts). The records bind package bytes, family, commit, lockfile digest, toolchain, and artifact digests. They are not cryptographic signatures: no signing key, Sigstore identity, Rekor record, or complete SLSA/in-toto attestation is configured, and the SBOM is a repository-generated inventory rather than an independently attested build.

The repository still has no complete `release-readiness` job that consumes Linux static/unit results, credentialed provider results, native platform lanes, SDK/ACP/hook evidence, and the keyless long-run reports while rejecting stale or unavailable categories. The State-of-the-Art checker provides a local commit/worktree-bound ledger for this program, but it is not yet a publish authorization aggregate. Artifact retention is also a workflow policy and must be long enough for the evidence record to remain auditable.

## Acceptance criteria

Create a release-readiness job keyed to the exact commit or tag. It must consume named workflow results, reject missing or stale run IDs, record environment and artifact digests, attach the SBOM and provenance/signature outputs, and fail closed when a required platform or provider lane is unavailable. Publish workflows must require this job and must not be triggerable by a package step alone.

The evidence manifest and supply-chain pair are machine-readable, generated beside the packed artifacts, and verified before the publish job uploads bytes. The provenance explicitly records that signing is not configured. A final audit must classify every requested criterion as proven, failed, unavailable, or intentionally out of scope; it must not use “production ready” as a synonym for a green package build.
