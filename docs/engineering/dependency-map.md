# Dependency map

English | [中文](dependency-map.zh.md)

The repository is a pnpm workspace. Harness packages use the `@deepseek-ai/dsh-*` scope and declare `@deepseek-ai/cordis` as a peer and development dependency. Vendored Cordis sources are pinned under `vendor/` and are updated only through the documented sync procedure.

| Layer | Main groups | Responsibility |
| --- | --- | --- |
| Product spine | `core`, `session`, `system-prompt`, `agent`, `agent-loop` | session, prompt, tools, execution, and lifecycle |
| Capability providers | `llm`, `shell`, `subprocess`, `terminal`, `fs`, `lsp`, `web`, `e2b`, `compaction`, `subagent`, `workflow`, `skill` | provider definitions and Consumers |
| Composition and policy | `preset`, `context`, `guard`, `interaction`, `settings`, `credentials`, `identity`, `plan`, `todo` | per-session composition, policy, and durable state |
| Host and transport | `api`, `host`, `boot`, `acp`, `sdk`, `hooks` | bins, RPC, automation, and external projections |
| Support | `test-support`, `support`, `util`, `typert` | test harnesses, generators, and zero-dependency utilities |

Static programs use explicit compiler faces. Built subprocesses and package consumers must remain ESM and resolve emitted artifacts. The source/artifact split is a release invariant; a test that passes only because it reaches an undeclared source path is not evidence for a published package.
