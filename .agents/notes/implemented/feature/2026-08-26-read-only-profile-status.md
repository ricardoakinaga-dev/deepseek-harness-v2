# Agent Note: Read-only profile status command

Status: implemented

English | [中文](2026-08-26-read-only-profile-status.zh.md)

## Problem

The profile launcher has a composed plugin tree and profile manifest, but the CLI has no machine-readable way to inspect that composition without starting an application surface. Reusing profile startup for a diagnostic can initialize shipped profiles, rewrite the root configuration, heal module links, and activate unrelated providers.

## Decision

`dsh status --profile <name>` is a boot-free, read-only diagnostic. It resolves the profile directory, manifest, bundle patch layers, profile patch, and home patch through the existing app-boot helpers, then projects the effective non-group rows from `composeEntries`.

An absent shipped `web` or `headless` profile is inspected from its template without creating the profile directory. An absent custom profile fails with the existing `dsh plugin` creation hint. The command never calls `prepareProfile`, boots the Loader, writes `cordis.yml`, changes a manifest or patch, or heals the module fallback.

Human output uses stable labels and composition order. JSON output has `schemaVersion: 1` and exposes the profile location, initialization source, manifest and patch presence, Bundle names, and entries with `id`, `module`, and `enabled` fields. The entries describe configured composition at read time; live Fiber phases and runtime service state remain outside this slice.

## Alternatives considered

**Booting a temporary profile tree:** rejected because plugin activation can execute provider effects and does not provide a stronger read-only guarantee for a status command.

**Returning the existing configuration dump:** rejected because the dump is YAML-oriented, includes implementation details and evaluated-state caveats, and has no stable versioned JSON projection for scripts.

## Consequences

The command provides a deterministic configuration diagnostic that is safe to run before profile creation and suitable for automation. It does not answer whether a currently running process has active or failed Fibers; a later runtime inspection surface can consume the existing Host inventory service without changing this static schema.

Focused verification covers argument routing, human and JSON rendering, template inspection without directory creation, configured profile and home patch composition, missing custom profiles, and the CLI project typecheck.
