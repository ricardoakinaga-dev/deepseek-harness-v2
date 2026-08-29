# Threat Model

English | [中文](threat-model.zh.md)

This reference defines the security assumptions, protected assets, attacker-controlled inputs, enforced controls, and residual risks for the DeepSeek Harness pre-release. It is an evidence-scoped model; the listed controls do not establish operating-system isolation or production readiness by themselves.

## Trust assumptions

The launcher host, its authenticated operator, and the filesystem location containing a selected profile are trusted to the extent required to start the product. Model output, tool arguments, web destinations, plugin packages, workflow inputs, subprocess output, persisted records, and HTTP requests are untrusted until the owning capability validates them. A worker thread, Cordis isolation scope, VM context, or package boundary is not treated as a process or operating-system security boundary.

## Assets and controls

| Asset | Attacker-controlled entry | Enforced control | Residual risk | Evidence |
| --- | --- | --- | --- | --- |
| Host process and plugin capabilities | Dynamic plugin code, VM callbacks, reflected values | The host runner disables VM string and WebAssembly code generation, uses VM-realm value shadows, protects callback arguments, and applies capability approval | `node:vm` is cooperative and does not contain native escape, denial of service, or host-process compromise | Host-runner sandbox and callback tests; operating-system isolation is not proven |
| Model and tool execution | Model-generated tool names, arguments, and dynamic tool definitions | Tool schemas, capability consumers, approval policy, resource limits, and session events constrain execution | Prompt injection can still request an allowed action; policy quality and operator decisions remain in scope | Tool, approval, and agent-loop tests |
| Network and internal services | User/model URLs, redirects, DNS answers, response bodies | HTTP(S)-only requests, public-address filtering, DNS answer validation, same-origin redirects, byte/time limits, and no URL credentials | DNS rebinding, classifier omissions, provider paths outside this policy, and platform resolver behavior require additional evidence | Web fetch policy tests; live network lane is not run without authorization |
| Credentials | Environment, credential provider, plugin and model requests | Credential references are separated from model-visible values; approval and telemetry scrubbing protect common secret forms | Durable storage is not encrypted; provider-specific leakage, backups, and custom payload formats need end-to-end review | Credential and telemetry tests |
| Session history and exports | HTTP export requests, CLI paths, raw persisted files | Export requires an agent/session match and trusted local carrier; deletion coordinates retirement and durable deletion; JSONL and SQLite use backend-specific atomic mechanisms | Raw files are not encrypted; same-process callers and cross-process JSONL writers need operational controls; raw export is sensitive | Session export/deletion focused tests |
| Telemetry | Arbitrary event fields and nested values | Recursive cycle-safe redaction runs before telemetry events are logged | Heuristic redaction cannot guarantee removal of novel encodings or secrets in arbitrary binary/text fields | Session telemetry redaction tests |
| Plugin supply chain | Package metadata, install sources, lifecycle scripts | Manifest dependency checks, package validation, checksum evidence, CycloneDX inventory, commit-bound provenance, and explicit unsupported-operation refusals | Release records are not cryptographic signatures; no signing identity, Rekor record, complete SLSA/in-toto attestation, or independent trust-root verification is configured | Release evidence and supply-chain tests and workflow checks |
| Approval decisions | Pending requests, browser/API callers, operator responses | Approval is required for configured host execution and requests are single-use within the owning runtime | Approval identity must be bound to the authenticated connection/page before hostile multi-page use can be claimed safe | Runner approval tests; connection-identity coverage remains a required gap |
| Workflow and subprocess resources | Workflow graphs, commands, environment values, child-process behavior | Worker limits, environment scrubbing, cancellation, child reaping, and bounded teardown | Worker threads are not security boundaries; resource exhaustion and platform-specific enforcement require host evidence | Workflow, jobs, and subprocess tests |

## Security readiness

The strongest current claims are Linux-host correctness for the exercised tests, default network and telemetry controls, bounded in-process lifecycle operations, commit-bound artifact/SBOM/provenance records, and explicit refusal where a safe implementation is unavailable. The remaining risks are release-blocking for a production claim: cooperative VM isolation, same-origin page race in approval ownership, unencrypted durable data, cross-platform enforcement, credentialed provider behavior, and unsigned supply-chain evidence.

Phase 4 adds a tested real-process supervisor with explicit argv, environment scrubbing, bounded JSON IPC, cancellation, timeout, and process-tree cleanup. It is not yet the dynamic extension consumer and does not enforce filesystem, network, or memory policy, so hostile extension isolation remains `PARTIAL`. The workflow control seam now models leases, generation fencing, checkpoints, bounded retries, and unsafe-resume refusal, but its persistence adapter must supply atomic conditional replacement before multi-process ownership can be claimed. The data-evidence utility validates secret-free archives, integrity, staged restore, and report-only retention; it does not provide encryption, key storage, or deletion authority.

The [State-of-the-Art final audit](../engineering/state-of-the-art-final-audit.md) records command results, skipped categories, and the readiness classification. Update both documents when a control or evidence status changes.
