# Agent Note: Boot-free doctor command

Status: implemented

English | [中文](2026-08-27-boot-free-doctor-command.zh.md)

## Problem

The launcher exposed profile boot and plugin forwarding, but operators had no read-only way to determine whether the Node runtime, harness home, or a profile manifest was usable. Config preparation can initialize or heal files, so using it as a diagnostic would make an inspection command mutate user state.

## Decision

`dsh doctor` is a launcher-owned, boot-free diagnostic mode implemented in [`apps/cli/src/doctor.ts`](../../../../apps/cli/src/doctor.ts). It reads only host facts, the symbolic home selection, and an explicitly requested profile's directory and manifest files. It never calls profile initialization, loads Cordis configuration, evaluates plugin code, probes a provider, or reads an API-key value.

The report has a versioned JSON form with stable check ids, severity, safe detail, remediation, host facts, optional profile facts, and summary counts. Human output is derived from the same report. Errors return exit code 1; warnings return 0 unless `--strict` is supplied. A missing shipped-template profile is a warning because a normal profile command can initialize it, while a missing custom profile is an error.

## Alternatives considered

**Boot the selected profile and inspect live services.** This would expose provider availability, but it would execute arbitrary configuration and inherit profile side effects. It was rejected for a diagnostic path whose first guarantee is non-mutation.

**Reuse `--dump-config`.** Config dumping already shares composition code, but profile preparation writes the loader anchor and heals the module fallback. It cannot satisfy a read-only diagnostic contract without changing the dump's existing boot contract.

**Put diagnostics in a new central runtime service.** A service would require booting the tree and would create a privileged cross-package control plane. The launcher-owned report keeps the read-only filesystem checks local and leaves runtime introspection to existing plugin consumers.

## Consequences

The command can report runtime and profile file health before a profile can boot, including when the profile is malformed. It intentionally cannot certify live provider credentials, plugin behavior, sandbox enforcement, or cross-platform support; those require their own explicit execution lanes. The report omits absolute home paths but includes an explicitly inspected profile path for actionable local repair.

## Testing

Argument tests cover routing, JSON/strict/profile options, and parent-option rejection. Doctor tests cover absent homes, existing profiles without initialization, malformed names, malformed manifests, and the warning/error classification. The source and built launcher paths remain covered by the existing CLI gates.
