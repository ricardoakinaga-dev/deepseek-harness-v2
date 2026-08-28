# Agent Note: Safe session export modes

Status: implemented

English | [中文](2026-08-27-session-export-safety.zh.md)

## Problem

The operational CLI exposed a complete JSONL session artifact from `session export` without distinguishing a metadata report from sensitive transcript output. Operators could also request destructive session deletion without a preview mode.

## Decision

`session export` defaults to `safe` and reads the existing persistence service's logical inspection, returning session metadata, event counts, and an explicit `payloads: omitted` marker. `diagnostic` adds event sequence, timestamp, and type identity while continuing to omit event data. `raw` is available only with `--ack-raw`; JSON output records `acknowledged: true`, and terminal output warns that stdout is sensitive before writing the backend-owned artifact. No mode reconstructs or repairs a session.

`session delete --dry-run` validates the selected session through `inspect()` and reports `changed: false`. A real deletion still requires `--yes`; both paths use the existing persistence coordinator, so the CLI does not copy files or bypass ownership and durability rules.

## Consequences

Routine automation can inspect session structure without placing prompts, tool arguments, or provider responses in its output. Raw export remains available for an explicit archival or incident workflow, but the acknowledgement is part of the command line and the machine-readable record. The CLI still supports the JSONL provider only and does not claim generic fork or resume support.

## Alternatives considered

**Keep raw JSONL as the default.** This preserves the existing operator workflow but makes an accidental transcript disclosure the normal result, so it was rejected.

**Add a warning without an acknowledgement.** A warning is easy to miss in automation and does not make sensitive output an intentional action, so it was rejected for raw export.

**Delete files directly from the CLI.** Direct file removal would bypass the persistence coordinator's ownership, serialization, and durability rules, so the command continues to call the existing service.

## Testing

CLI argument tests cover safe defaults, diagnostic and raw options, invalid combinations, and the raw acknowledgement requirement. Operational tests cover payload-free safe output, diagnostic event identity, acknowledged raw output, dry-run deletion, real deletion, and the existing persistence-service integration.
