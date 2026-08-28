# Cross-Platform Gap Analysis

English | [中文](cross-platform-gap-analysis.zh.md)

The repository contains platform-specific providers and CI lanes, but the available evidence is asymmetric. Platform support must be claimed per executed lane and per artifact.

## Current coverage

Sandbox and shell providers select Linux, macOS, Windows, Wine, and fallback mechanisms in [`packages/sandbox`](../../../packages/sandbox/README.md) and [`packages/shell`](../../../packages/shell/README.md). Native Windows checks are defined in [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml); Wine checks are selected by [`scripts/run-gates.ts`](../../../scripts/run-gates.ts). Python runtime artifacts declare their matrix in [`python/sdk-runtime/platforms.json`](../../../python/sdk-runtime/platforms.json).

The current host is Linux x64 with the verified temporary Node 22.19.0/pnpm 11.7.0 toolchain. No native Windows or macOS execution occurred in this run. The macOS serial CI lane is disabled, and the Windows-native lane is separate from the required aggregate according to the independent CI audit.

## Boundary risks

Path normalization, environment scrubbing, signal delivery, process-tree termination, file permissions, temporary directories, executable resolution, and line endings have platform-specific failure modes. Wine is not evidence for native Windows ACL, job objects, console signals, or executable behavior. A Linux build is not evidence for a macOS deployment target or notarization path.

[`apps/cli/src/doctor.ts`](../../../apps/cli/src/doctor.ts) now provides a boot-free doctor report for host/runtime facts, writable Harness home, profile files, manifest health, patch/workspace presence, and credential-free provider availability warnings. It does not execute a provider request, inspect secret values, or certify a platform lane; the report is therefore a local diagnostic rather than cross-platform proof.

## Acceptance criteria

Each supported platform needs a runnable smoke path for profile boot, session persistence, shell/subprocess cancellation, filesystem policy, worker teardown, SDK transport, and built artifact launch. The report must include OS version, architecture, Node/Python versions, selected backend, test commit, and skipped conditions.

Unsupported combinations must fail loudly at configuration or doctor time. CI release evidence must distinguish native lanes from emulation and must not publish a platform artifact without its required lane and checksum.
