# Agent Note: Make MPA raw-Markdown emission idempotent

Status: implemented

English | [中文](2026-08-28-idempotent-mpa-raw-markdown.zh.md)

## Problem

VitePress MPA invokes the site build hook more than once in one process. The first invocation emits the raw-Markdown twins, so a second invocation saw those projector-owned files as unrelated build output and failed before the documentation build completed.

## Decision

Track the exact output paths emitted by `emitRawMarkdownPages` for each output root in a validated disposable manifest containing SHA-256 and byte-count identities, with an in-memory cache for repeated calls in one process. A later invocation may replace only an unchanged path whose content matches that identity; a changed or unmarked file fails the collision check. A route removed from the current manifest is deleted only when its prior bytes still match the recorded identity, and the manifest itself is replaced through a temporary file, fsync, and rename.

## Verification

The projector tests invoke raw-Markdown emission twice against one output root, inspect the content-bound manifest, reject a changed owned file and a legacy path-only manifest, remove an unchanged withdrawn route, and refuse to remove a changed stale file. `RepositoryCleaner` removes the generated website cache and MPA output, and its test covers both paths. The MPA documentation build passes from that cleaned output directory and emits the ownership manifest.

## Alternatives considered

- **Delete every expected raw-Markdown path before each emission**: rejected because a public file or a file from another build producer could share that path and must remain protected.
- **Disable the collision check for all Markdown outputs**: rejected because the check prevents the projector from overwriting VitePress or public assets silently.
- **Record only paths**: rejected because a later producer could change a previously owned path and the projector would have no evidence that replacement or stale deletion was safe.

## Consequences

Repeated MPA build hooks can refresh projector-owned twins without weakening protection for files owned by another producer. A stale output is replaceable or removable only when its validated projector manifest identifies the exact path and unchanged bytes; an unmarked, legacy, or externally modified output fails closed and requires `pnpm run clean` before rebuilding. The repository cleaner now owns the generated website cache and `.dist` directory as explicit disposable outputs. The manifest write is crash-consistent at the file replacement step, but this does not add a cross-process build lock or claim durability for a host filesystem that violates rename/fsync semantics.
