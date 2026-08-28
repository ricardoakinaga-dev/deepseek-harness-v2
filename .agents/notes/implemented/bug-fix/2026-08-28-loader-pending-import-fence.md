# Agent Note: Fence loader entries across pending imports

Status: implemented

English | [中文](2026-08-28-loader-pending-import-fence.zh.md)

## Problem

Loader entry creation can await a module's top-level import. Disposing the tree while that import is pending previously left the entry without a fiber but allowed the import continuation to register and start the plugin after disposal.

## Decision

Each loader entry carries a lifecycle generation. `init()` captures the generation before importing; disposal advances it, and the import continuation checks the generation before context patching and again before registry mounting. A stale continuation returns without starting the plugin, while the owning tree reports the removed entry through its existing admission error. Entry disposal also stops its nested tree before releasing the carrier fiber.

## Verification

The loader suite holds a real top-level-await plugin import, stops the loader root before releasing it, and asserts that the creation rejects, the plugin is never applied, and no late registration remains. The surrounding loader lifecycle suite passes as well.

## Alternatives considered

**Cancel the module import.** Rejected because ECMAScript module evaluation has no general cancellation primitive and the loader must not invent one for arbitrary packages.

**Check only for an existing fiber after import.** Rejected because a new entry can be disposed before its fiber is assigned; generation records the disposal event even when there is no fiber to inspect.

**Leave pending imports to finish and dispose afterward.** Rejected because an entry removed from the tree must not acquire services or run plugin effects after its owner has stopped.

## Consequences

Pending imports may still consume module-loader work until the host resolves them, but their stale continuations cannot mount a plugin or reintroduce a disposed entry. The fence is lifecycle ownership protection, not cancellation of arbitrary user module evaluation.
