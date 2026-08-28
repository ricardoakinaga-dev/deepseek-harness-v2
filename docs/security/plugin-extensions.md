# Plugin and skill admission

English | [中文](plugin-extensions.zh.md)

The harness treats plugin and skill metadata as an admission decision, not as a sandbox. A loaded in-process plugin can still call whatever the host process can call, so only trusted code belongs in an in-process bundle; the manifest parser rejects `untrusted` executable extensions that request `in-process` isolation.

## Bundle metadata

Every workspace bundle declares `dsh.bundle.security` with schema `1`, a `sha256` `package-tree` integrity scope, source trust, `in-process` isolation, capabilities, permissions, and conflicts. `verify-cordis-config` rejects a missing or malformed envelope. Profile loading repeats validation, derives `system` or `user` trust from the resolved installation source, rejects trust mismatches, rejects unsupported isolation modes, checks patch paths against the package root, and rejects declared package conflicts.

The default profile policy admits installation-owned system bundles. A profile that sets `default: deny`, or any profile-local bundle, must allow the declared trust, isolation, capabilities, and permissions and must pin the exact package digest externally as `sha256:<hex>`. The digest covers sorted regular files and exact bytes below the package root, excluding `node_modules`; symbolic links and special files are rejected.

## Skill metadata

Filesystem skills are instruction data, not executable plugins. Their envelope uses `skill-directory` integrity, `data-only` isolation, only the `instructions` capability, and no host permissions. Bundled skills must declare `system` trust and are hashed at discovery and rechecked before load. Local skills default to `untrusted` and user-only invocation; `disable-model-invocation: off` is an explicit opt-in to the model catalog. Invalid metadata is skipped fail-closed.

## Residual authority

The admission layer does not create process isolation for JavaScript already running in the host. `process` and other stronger isolation declarations are rejected until an implementation can enforce them. A deployment that accepts a system bundle is accepting its code authority; digest pins detect replacement but do not make the code less powerful. Skills are restricted to instruction data, but their text remains untrusted model input and must not grant permissions through prose.
