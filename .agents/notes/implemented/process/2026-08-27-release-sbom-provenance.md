# Agent Note: Release SBOM and provenance evidence

Status: implemented

English | [中文](2026-08-27-release-sbom-provenance.zh.md)

## Problem

Release artifacts had checksum evidence but no generated component inventory or provenance record binding the packed files to the source revision and release family.

## Decision

Release workflows now generate and verify a CycloneDX 1.5 SBOM and a versioned provenance record after the artifact evidence manifest. The record binds the release family and commit to `pnpm-lock.yaml`, the exact artifact manifest, generated SBOM bytes, Node and pnpm versions, platform, architecture, and every packed artifact digest. The records are uploaded separately from npm tarballs and are verified again in publish jobs.

## Consequences

The provenance record explicitly reports `signing.status: not-configured`. Checksums and provenance are integrity evidence, not cryptographic signatures. The repository does not invent signing; a future release environment may add a maintained Sigstore or platform signing action and retain this verification step.

## Alternatives considered

**Treat checksums as signatures.** A checksum does not authenticate its producer, so the release path reports the limitation instead of making that claim.

**Generate an inventory from the working tree.** The release evidence must describe packed artifacts and their lockfile, so the SBOM is derived from the selected release-family manifest.

**Add an unmaintained signing implementation.** Signing without managed keys or verification integration would create false assurance, so cryptographic signing remains an explicit release-environment capability.

## Verification

- `pnpm exec vitest run scripts/release/supply-chain.spec.ts`
- `pnpm run release:supply-chain -- write --family <dsh|vendor> --root <packed-artifacts> --out <evidence-dir>`
- `pnpm run release:supply-chain -- verify --family <dsh|vendor> --root <packed-artifacts> --out <evidence-dir>`

The SBOM is derived from release-family manifests and the pinned pnpm lockfile. It records component inventory and identity; it does not certify that an unsigned package is safe or that a build is reproducible across hosts.
