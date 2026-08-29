# Agent Note: Extension and skill admission metadata

Status: implemented

English | [中文](2026-08-26-extension-admission.zh.md)

## Problem

Profile bundles and local skills had no common declaration for trust, capabilities, integrity, isolation, or conflicts. A package could be selected by a profile without an external integrity decision, and local instruction files could enter model catalogs by default.

## Decision

`@deepseek-ai/dsh-extension-security` owns the closed schema, policy parser, deterministic SHA-256 directory digest, path containment check, and external pin comparison. Workspace bundles declare `dsh.bundle.security`; the static config gate and profile loader both require it. Installation-owned bundles must claim `system` trust and use supported `in-process` isolation. Profile-local bundles claim `user` trust and require policy allow-lists plus an exact package digest pin. The profile loader still rejects declared process isolation because it has no profile process provider; the direct Linux host-runner consumer is documented in the [Phase 5 Linux evidence note](2026-08-29-phase5-linux-evidence.md).

Filesystem skills carry the same schema vocabulary with `skill-directory` integrity, `data-only` isolation, only `instructions`, and no host permissions. Bundled skills claim `system` trust and recheck their directory digest before load. Local skills default to `untrusted` and user-only invocation; explicit frontmatter is required to expose them to the model.

## Alternatives considered

**Treat a package's physical location as sufficient trust.** Rejected because profile-local and installation-owned resolution can use symlinks and package-manager layouts; the resolved source and declared trust must agree, and an external pin is still required for user sources.

**Accept `process` metadata without an enforcing runtime.** Rejected because a label cannot isolate JavaScript. Admission fails until worker or subprocess execution owns the permission boundary.

**Allow local skills in model catalogs by default.** Rejected because Markdown is untrusted instruction input even when it cannot execute host operations; explicit opt-in keeps prompt injection out of the default model surface.

## Consequences

New bundles must carry security metadata and user profile bundles must be pinned. The admission layer detects replacement and declared incompatibilities but does not reduce the authority of admitted in-process code. Skills are data-only, and bundled skill mutation is detected between discovery and load.
