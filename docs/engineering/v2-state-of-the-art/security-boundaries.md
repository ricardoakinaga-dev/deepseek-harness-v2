# Security Boundaries

English | [中文](security-boundaries.zh.md)

This is the current security reconnaissance, not a threat-model approval. The canonical assumptions and residual-risk register are in the [threat model](../../security/threat-model.md); this page records enforcement locations and proof gaps.

## Trust zones

The launcher and profile loader process user-controlled profile patches, package metadata, command-line arguments, and environment values. Model output and tool arguments cross a separate untrusted data path. External plugins, workflow scripts, child agents, subprocesses, web destinations, credential providers, and export files each require their own boundary rather than inheriting trust from the host process.

Relevant controls are distributed across [`packages/sandbox`](../../../packages/sandbox/README.md), [`packages/fs`](../../../packages/fs/README.md), [`packages/subprocess`](../../../packages/subprocess/README.md), [`packages/web`](../../../packages/web/README.md), [`packages/credentials`](../../../packages/credentials/README.md), and [`packages/extensions`](../../../packages/extensions/README.md). Workflow workers scrub ambient environment variables and impose resource limits, but the workflow documentation states that worker threads are not a security boundary.

## Existing protections

Filesystem and subprocess providers apply policy before execution. Sandbox providers cover platform-specific mechanisms where available. Credential storage keeps references and separates authorization from model-visible values. Telemetry has redaction tests. Workflow and worker tests cover cancellation, worker death, child reaping, result serialization, and ambient credential scrubbing.

Web search tests reject redirects in the DeepSeek web provider. The LLM chat and Files API paths require a separate audit for redirect, destination, timeout, and response-size policy. A passing unit test at one provider does not establish an egress policy for every provider.

## Critical proof gaps

Cordis `isolate` scopes and worker threads do not prove process or operating-system isolation for arbitrary plugins. A production claim needs an explicit execution mechanism, admission policy, crash containment test, resource limits, and evidence that secrets and host files are unavailable.

Prompt-injection resistance, self-modification authorization, secret projection/export/delete policy, encrypted durable storage, and backup confidentiality need end-to-end tests at the model, file, process, and wire boundaries. The [threat model](../../security/threat-model.md) records these residual risks and the [final audit](../state-of-the-art-final-audit.md) records their evidence status.

No credentialed provider or cross-platform claim is made by this document. Such evidence requires the explicit live-test switch and the corresponding operator or platform authority.
