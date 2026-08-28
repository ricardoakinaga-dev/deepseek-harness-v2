# Agent Note: Boot-free CLI doctor

Status: implemented

English | [中文](2026-08-26-cli-doctor.zh.md)

## Problem

The launcher exposed profile status but did not provide one safe command for runtime prerequisites, artifact readiness, and profile-composition failures. Asking users to boot a profile for those facts could create files or activate providers before the actual failure was known.

## Decision

`dsh doctor` runs on the boot-free launcher plane. It checks the supported Node runtime, pnpm availability, the symbolic Harness home, the built launcher artifact, and an optional profile through the existing status projection. It never creates a home, initializes a profile, heals module links, evaluates `!!js`, loads Cordis, or starts a provider.

The report has `schemaVersion: 1`, stable check ids, `pass`/`warn`/`fail` statuses, safe messages, and optional remediation text. Warnings are advisory; unsupported Node versions and profile composition failures return exit code 1. Human output uses the same stable fields as JSON, while the home is represented symbolically so the report does not expose machine paths unnecessarily.

## Alternatives considered

**Boot a temporary profile and inspect live services:** rejected because provider activation has effects and cannot guarantee a read-only diagnostic.

**Make every missing prerequisite fatal:** rejected because a first-use home and a missing production artifact are actionable warnings for source development, while an unsupported runtime is a hard failure.

**Return raw command and filesystem errors:** rejected because diagnostics should remain stable and must not echo arbitrary configuration values or machine paths into a machine-readable report.

## Consequences

Operators can run `dsh doctor --profile <name> --format json` before a boot and distinguish advisory setup work from a composition failure. The command does not inspect a running process, durable session records, provider credentials, or live Fiber phases; those require a separate runtime inventory surface with an explicit ownership model.

Focused verification covers argument routing, deterministic check collection, human/JSON rendering, source CLI execution, and the CLI project typecheck.
