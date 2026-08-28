# Agent Note: CLI read-only operational inventory

Status: implemented

English | [中文](2026-08-26-cli-read-only-operational-inventory.zh.md)

## Problem

The launcher could inspect static profile composition and prerequisites, but operators still had no common command for persisted sessions, local skills, configured plugins, or workflow capability rows. Reusing a live profile for those observations would activate providers and make a diagnostic mutate or depend on runtime state.

## Decision

The launcher provides read-only `agent`, `session`, `skill`, `plugin`, and `workflow` inventory commands. Session and agent listings read durable JSONL headers; inspection, export, and replay read a safe event projection. Skill commands use the existing registry and filesystem provider without watch mode or execution. Plugin and workflow commands inspect the validated static profile composition; workflow reports an engine only when an enabled worker-thread engine row is present. Human and JSON output use versioned projections, and inspection payloads pass through shared sensitive-value redaction.

These commands do not boot a profile, execute a workflow or skill, install or remove a plugin, rewrite profile data, or claim live Fiber state. `session export` and `session replay` are read-only projections of the durable record; replay does not re-run model or tool effects. The canonical session record remains the source for faithful model replay and is not rewritten by this presentation redaction. This runtime inventory is separate from the package-layout discovery proposal, which concerns generated repository maintenance lists.

## Alternatives considered

**Boot a temporary profile and query live services:** rejected because provider startup has effects and cannot provide a reliable read-only guarantee.

**Duplicate each application's management commands in the launcher:** rejected because live agent control, workflow execution, and provider-specific skill policy belong to their owning application plugins; the launcher owns only stable durable and static projections.

**Print raw persistence or loader objects:** rejected because raw records can contain sensitive values and implementation details; projections make output versioned and permit safe diagnostics.

## Consequences

Operators can inspect the main durable and static operational surfaces before boot and use JSON output in scripts. Missing IDs return a nonzero status with a safe result or diagnostic. Live process state, mutating lifecycle actions, provider calls, and application-specific workflow definitions remain outside this command family and require an explicit owner.

Focused verification covers parser routing, invalid invocation rejection, profile-specific workflow-engine detection, stable human and JSON renderers, and missing-plugin failure behavior. The command remains read-only by construction because its providers are mounted only for observation and are disposed before exit.
