# Current upstream divergence

English | [中文](current-divergence.zh.md)

- Generated at: 2026-08-31T02:28:04.315Z
- Custom HEAD: `0031f8902e21fa8cca8ff2b63c4aed44a7ee730a`
- Upstream target: `0a53fb55bea101816fa226bb964ae2bed71c343b` (https://github.com/ricardoakinaga-dev/deepseek-harness.git refs/heads/master)
- Comparison base: `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`
- Integrated base: not initialized

This file is generated from the exact Git objects recorded in the report. Upstream is input only; it is not an authority over custom code or policy.

## Delta

- Custom-only commits: 10
- Upstream-only commits: 1313
- Custom changed files: 1124
- Upstream changed files: 7202
- Overlapping paths: 563
- Upstream additions/deletions/modifications/renames: 2149/985/3537/260

## Impact and risk

- Aggregate risk: **CRITICAL**
- Affected packages: @deepseek-ai/dsh, @deepseek-ai/dsh-acp, @deepseek-ai/dsh-acp-demo, @deepseek-ai/dsh-acp-snapshot, @deepseek-ai/dsh-agent, @deepseek-ai/dsh-agent-default-model, @deepseek-ai/dsh-agent-instructions, @deepseek-ai/dsh-agent-loop, @deepseek-ai/dsh-agent-loop-testkit, @deepseek-ai/dsh-agent-presets, @deepseek-ai/dsh-agent-spine-demo, @deepseek-ai/dsh-agent-tool-presentation, @deepseek-ai/dsh-anonymous-user-id, @deepseek-ai/dsh-api-gateway, @deepseek-ai/dsh-api-remotes, @deepseek-ai/dsh-app-boot, @deepseek-ai/dsh-atomic-write, @deepseek-ai/dsh-attachment, @deepseek-ai/dsh-attachment-local, @deepseek-ai/dsh-authorization, @deepseek-ai/dsh-base, @deepseek-ai/dsh-bash-local, @deepseek-ai/dsh-bash-sandbox, @deepseek-ai/dsh-brand, @deepseek-ai/dsh-client-connection, @deepseek-ai/dsh-client-hmr, @deepseek-ai/dsh-client-locale, @deepseek-ai/dsh-client-modules, @deepseek-ai/dsh-client-runtime, @deepseek-ai/dsh-client-test-runtime, @deepseek-ai/dsh-client-ui-agent-preset, @deepseek-ai/dsh-client-ui-attachment, @deepseek-ai/dsh-client-ui-brand-official, @deepseek-ai/dsh-client-ui-commands, @deepseek-ai/dsh-client-ui-conversation, @deepseek-ai/dsh-client-ui-cordis, @deepseek-ai/dsh-client-ui-deliverables, @deepseek-ai/dsh-client-ui-directory-picker-browse, @deepseek-ai/dsh-client-ui-directory-picker-native, @deepseek-ai/dsh-client-ui-goal, @deepseek-ai/dsh-client-ui-input-trigger, @deepseek-ai/dsh-client-ui-jobs, @deepseek-ai/dsh-client-ui-layout, @deepseek-ai/dsh-client-ui-message-feedback, @deepseek-ai/dsh-client-ui-model-selection, @deepseek-ai/dsh-client-ui-permission-presets, @deepseek-ai/dsh-client-ui-plan, @deepseek-ai/dsh-client-ui-primitives, @deepseek-ai/dsh-client-ui-reference, @deepseek-ai/dsh-client-ui-renderer, @deepseek-ai/dsh-client-ui-settings, @deepseek-ai/dsh-client-ui-settings-general, @deepseek-ai/dsh-client-ui-settings-models, @deepseek-ai/dsh-client-ui-settings-plugin-inventory, @deepseek-ai/dsh-client-ui-settings-plugins, @deepseek-ai/dsh-client-ui-sidebar, @deepseek-ai/dsh-client-ui-skill, @deepseek-ai/dsh-client-ui-slots, @deepseek-ai/dsh-client-ui-subagent, @deepseek-ai/dsh-client-ui-theme, @deepseek-ai/dsh-client-ui-tool, @deepseek-ai/dsh-client-ui-trajectory, @deepseek-ai/dsh-client-ui-user-questions, @deepseek-ai/dsh-client-ui-workflow-run, @deepseek-ai/dsh-client-ui-workspace, @deepseek-ai/dsh-client-web, @deepseek-ai/dsh-cmdline, @deepseek-ai/dsh-code-runtime, @deepseek-ai/dsh-code-runtime-python, @deepseek-ai/dsh-code-runtime-worker-thread, @deepseek-ai/dsh-command-compact, @deepseek-ai/dsh-command-feedback, @deepseek-ai/dsh-command-goal, @deepseek-ai/dsh-commands, @deepseek-ai/dsh-compaction, @deepseek-ai/dsh-compaction-basic, @deepseek-ai/dsh-compaction-tool-result-pruner, @deepseek-ai/dsh-cordis-client-runner, @deepseek-ai/dsh-cordis-host-runner, @deepseek-ai/dsh-credentials, @deepseek-ai/dsh-credentials-local, @deepseek-ai/dsh-e2b, @deepseek-ai/dsh-experimental-agent-team, @deepseek-ai/dsh-experimental-tool-agent-team, @deepseek-ai/dsh-file-reference, @deepseek-ai/dsh-file-reference-local, @deepseek-ai/dsh-fs, @deepseek-ai/dsh-fs-e2b, @deepseek-ai/dsh-fs-local, @deepseek-ai/dsh-fs-observation-policy, @deepseek-ai/dsh-fs-sandbox, @deepseek-ai/dsh-goal, @deepseek-ai/dsh-goal-round-driver, @deepseek-ai/dsh-headless, @deepseek-ai/dsh-home-paths, @deepseek-ai/dsh-hook-protocol, @deepseek-ai/dsh-hooks-claude-code, @deepseek-ai/dsh-hooks-codex, @deepseek-ai/dsh-host-apiproxy, @deepseek-ai/dsh-host-directory-picker, @deepseek-ai/dsh-host-directory-picker-auto, @deepseek-ai/dsh-host-directory-picker-browse, @deepseek-ai/dsh-host-directory-picker-native, @deepseek-ai/dsh-host-frontend-static, @deepseek-ai/dsh-host-plugin-inventory, @deepseek-ai/dsh-host-webserver, @deepseek-ai/dsh-invariants, @deepseek-ai/dsh-jobs, @deepseek-ai/dsh-jobs-local, @deepseek-ai/dsh-launch-environment, @deepseek-ai/dsh-llm, @deepseek-ai/dsh-llm-deepseek, @deepseek-ai/dsh-llm-mock-server, @deepseek-ai/dsh-llm-pi-ai, @deepseek-ai/dsh-llm-replay, @deepseek-ai/dsh-llm-retry, @deepseek-ai/dsh-loader-smoke, @deepseek-ai/dsh-lsp, @deepseek-ai/dsh-lsp-stdio, @deepseek-ai/dsh-mcp-client, @deepseek-ai/dsh-message-feedback, @deepseek-ai/dsh-native-command, @deepseek-ai/dsh-output-retention, @deepseek-ai/dsh-permission-presets, @deepseek-ai/dsh-persona, @deepseek-ai/dsh-plan-mode, @deepseek-ai/dsh-pwsh-local, @deepseek-ai/dsh-pwsh-sandbox, @deepseek-ai/dsh-repeat-tool-reminder, @deepseek-ai/dsh-sandbox, @deepseek-ai/dsh-sandbox-local, @deepseek-ai/dsh-sandbox-policy, @deepseek-ai/dsh-sandbox-windows-acl, @deepseek-ai/dsh-schedule, @deepseek-ai/dsh-scope, @deepseek-ai/dsh-sdk-client, @deepseek-ai/dsh-sdk-jsonrpc-demo, @deepseek-ai/dsh-sdk-jsonrpc-server, @deepseek-ai/dsh-sdk-protocol, @deepseek-ai/dsh-session, @deepseek-ai/dsh-session-checkpoint-policy, @deepseek-ai/dsh-session-log-export, @deepseek-ai/dsh-session-persistence, @deepseek-ai/dsh-session-persistence-jsonl, @deepseek-ai/dsh-session-persistence-sqlite, @deepseek-ai/dsh-session-projection, @deepseek-ai/dsh-session-projection-cache, @deepseek-ai/dsh-session-query, @deepseek-ai/dsh-session-query-sqlite, @deepseek-ai/dsh-session-reference, @deepseek-ai/dsh-session-stats, @deepseek-ai/dsh-session-telemetry, @deepseek-ai/dsh-session-telemetry-otel, @deepseek-ai/dsh-session-title, @deepseek-ai/dsh-session-title-all-prompts-llm, @deepseek-ai/dsh-session-title-first-prompt-llm, @deepseek-ai/dsh-session-title-llm, @deepseek-ai/dsh-settings, @deepseek-ai/dsh-settings-file, @deepseek-ai/dsh-shell, @deepseek-ai/dsh-shell-env, @deepseek-ai/dsh-skill, @deepseek-ai/dsh-skill-badge, @deepseek-ai/dsh-skill-filesystem, @deepseek-ai/dsh-spill, @deepseek-ai/dsh-spill-local, @deepseek-ai/dsh-spill-policy, @deepseek-ai/dsh-storage, @deepseek-ai/dsh-storage-domain, @deepseek-ai/dsh-storage-json, @deepseek-ai/dsh-storage-sqlite, @deepseek-ai/dsh-subagent, @deepseek-ai/dsh-subagent-acp, @deepseek-ai/dsh-subagent-claude-code, @deepseek-ai/dsh-subagent-codex, @deepseek-ai/dsh-subagent-dsh-sdk, @deepseek-ai/dsh-subagent-fork-in-process, @deepseek-ai/dsh-subagent-in-process-driver, @deepseek-ai/dsh-subagent-spawn-in-process, @deepseek-ai/dsh-subprocess, @deepseek-ai/dsh-subprocess-e2b, @deepseek-ai/dsh-subprocess-local, @deepseek-ai/dsh-system-prompt, @deepseek-ai/dsh-terminal, @deepseek-ai/dsh-terminal-bash, @deepseek-ai/dsh-time-context, @deepseek-ai/dsh-timeout, @deepseek-ai/dsh-tmux-context, @deepseek-ai/dsh-token-meter, @deepseek-ai/dsh-tool-ask-user, @deepseek-ai/dsh-tool-bash, @deepseek-ai/dsh-tool-bash-persistent, @deepseek-ai/dsh-tool-call-timeout-policy, @deepseek-ai/dsh-tool-cordis, @deepseek-ai/dsh-tool-fs, @deepseek-ai/dsh-tool-fs-search, @deepseek-ai/dsh-tool-goal, @deepseek-ai/dsh-tool-jobs, @deepseek-ai/dsh-tool-lsp, @deepseek-ai/dsh-tool-pwsh, @deepseek-ai/dsh-tool-pwsh-persistent, @deepseek-ai/dsh-tool-ralph, @deepseek-ai/dsh-tool-session-query, @deepseek-ai/dsh-tool-skill, @deepseek-ai/dsh-tool-str-replace-editor, @deepseek-ai/dsh-tool-subagent, @deepseek-ai/dsh-tool-subagent-control, @deepseek-ai/dsh-tool-subagent-report, @deepseek-ai/dsh-tool-terminal, @deepseek-ai/dsh-tool-todo, @deepseek-ai/dsh-tool-web, @deepseek-ai/dsh-tool-workflow, @deepseek-ai/dsh-tools, @deepseek-ai/dsh-typert-generator, @deepseek-ai/dsh-typert-loader, @deepseek-ai/dsh-typert-protocol, @deepseek-ai/dsh-typert-registry, @deepseek-ai/dsh-user-approval, @deepseek-ai/dsh-user-questions, @deepseek-ai/dsh-web, @deepseek-ai/dsh-web-app, @deepseek-ai/dsh-web-fetch-http, @deepseek-ai/dsh-web-frontend, @deepseek-ai/dsh-web-search-deepseek, @deepseek-ai/dsh-web-search-exa, @deepseek-ai/dsh-web-search-perplexity, @deepseek-ai/dsh-workflow, @deepseek-ai/dsh-workflow-worker-thread, @deepseek-ai/dsh-workspace, acp-agent-example, headless-agent-example, jsonrpc-agent-example
- Downstream packages: @deepseek-ai/dsh-execution-result, @deepseek-ai/dsh-extension-security, @deepseek-ai/dsh-quality, @deepseek-ai/dsh-quality-local, @deepseek-ai/dsh-redaction, @deepseek-ai/dsh-upstream-reconciliation, @deepseek-ai/dsh-web-transport, @deepseek-ai/dsh-workflow-control-file
- Focused tests: 293
- Durable-schema migration required: yes
- Integration waves: 9

## Critical and high-risk paths

- `.agents/notes/archived/manifest.json` — CRITICAL; durable schema or migration behavior can change
- `.agents/notes/implemented/architecture/2026-06-18-shared-persistence-write-coordinator.i18n.yaml` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-06-18-shared-persistence-write-coordinator.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-06-18-shared-persistence-write-coordinator.zh.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-07-30-credential-boundaries-and-atomic-registration.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-07-30-credential-boundaries-and-atomic-registration.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-07-30-credential-boundaries-and-atomic-registration.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-04-draft-provider-endpoint-interrogation.i18n.yaml` — HIGH; classified as PROVIDER
- `.agents/notes/implemented/architecture/2026-08-04-websocket-downlink-carrier.i18n.yaml` — CRITICAL; custom/upstream overlap is semantic; the same path is changed by custom history; upstream deletes a path
- `.agents/notes/implemented/architecture/2026-08-04-websocket-downlink-carrier.md` — CRITICAL; custom/upstream overlap is semantic; the same path is changed by custom history; upstream deletes a path
- `.agents/notes/implemented/architecture/2026-08-04-websocket-downlink-carrier.zh.md` — CRITICAL; custom/upstream overlap is semantic; the same path is changed by custom history; upstream deletes a path
- `.agents/notes/implemented/architecture/2026-08-08-bounded-session-persistence-write-batching.i18n.yaml` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-08-08-bounded-session-persistence-write-batching.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-08-08-bounded-session-persistence-write-batching.zh.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-08-10-product-subagent-providers-in-shared-host.i18n.yaml` — HIGH; classified as PROVIDER
- `.agents/notes/implemented/architecture/2026-08-10-unary-apiproxy-remote-migration.i18n.yaml` — CRITICAL; durable schema or migration behavior can change
- `.agents/notes/implemented/architecture/2026-08-13-credential-records-and-authorization-flows.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-13-credential-records-and-authorization-flows.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-13-credential-records-and-authorization-flows.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-23-webworker-vfs-watch-and-landlock.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-23-webworker-vfs-watch-and-landlock.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-23-webworker-vfs-watch-and-landlock.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/architecture/2026-08-25-persistence-latency-and-page-size.i18n.yaml` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-08-25-persistence-latency-and-page-size.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/architecture/2026-08-25-persistence-latency-and-page-size.zh.md` — CRITICAL; durable session data can change
- `.agents/notes/implemented/bug-fix/2026-07-29-pnpm-setup-runner-isolation.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/bug-fix/2026-07-29-pnpm-setup-runner-isolation.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/bug-fix/2026-07-29-pnpm-setup-runner-isolation.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/bug-fix/2026-08-12-onboarding-reads-every-provider.i18n.yaml` — HIGH; classified as PROVIDER
- `.agents/notes/implemented/feature/2026-07-05-dynamic-workflows.i18n.yaml` — HIGH; classified as WORKFLOW
- `.agents/notes/implemented/feature/2026-07-05-dynamic-workflows.md` — HIGH; classified as WORKFLOW
- `.agents/notes/implemented/feature/2026-07-05-dynamic-workflows.zh.md` — HIGH; classified as WORKFLOW
- `.agents/notes/implemented/feature/2026-07-06-sandbox.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-06-sandbox.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-06-sandbox.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-14-cross-family-fs-sandbox.i18n.yaml` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-14-cross-family-fs-sandbox.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-14-cross-family-fs-sandbox.zh.md` — CRITICAL; security or isolation behavior can change
- `.agents/notes/implemented/feature/2026-07-19-fresh-agent-ralph-workflow-tool.i18n.yaml` — HIGH; classified as WORKFLOW
- `.agents/notes/implemented/feature/2026-07-19-fresh-agent-ralph-workflow-tool.md` — HIGH; classified as WORKFLOW

## Gate

Initialization is required. The comparison base above is an analytical common ancestor, not an accepted integrated base.
