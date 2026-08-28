# State-of-the-Art Final Audit

English | [中文](state-of-the-art-final-audit.zh.md)

This document is the current evidence ledger for the State-of-the-Art program. It records demonstrated behavior and explicit limits; it is not a production approval. The machine-readable records in [`artifacts/engineering/`](../../artifacts/engineering/) bind the result to one checkout and one execution host.

## Executive summary

The program delivers a verified Linux x64 MVP foundation for agentic operation: composed Cordis capabilities, guarded operational CLI paths, page-bound approval, loopback and identity-bound export, public-destination Web policy, deadline-bounded ownership release with safe-settlement semantics, durable deletion with a cross-process JSONL mutation fence, keyless persistence and real-AgentLoop soaks, benchmark evidence, executable release records, fail-closed admission for untrusted in-process extensions, honest interrupted workflow projection, reduced workflow-list timeline retention, explicit real-provider opt-in, Web entry budgets, and a checksum-bound production-boundary baseline plus readiness companion.

The evidence does not support an RC or production claim. Real provider traffic, Windows and macOS runs, OS-level plugin isolation, long-running model-backed workflows, retention policy, separate-OS-process race evidence, release signing, and full operational lifecycle control remain unavailable or incomplete. Five curated current-state knowledge summaries and a bounded active Agent Note query improve discovery without creating a second note index or authority. The Phase 3 production-boundary final audit records the owner, contract, evidence, limitation, and smallest extension for each workstream.

## Readiness decision

Current classification: `MVP`. The implemented slices are suitable for continued pre-release engineering, but this audit does not claim `Release Candidate`, `Production Candidate`, or `Production Ready`. Provider credentials, non-Linux platform runs, cryptographic release signing, and stronger isolation evidence remain unavailable or incomplete. The machine-readable production-boundary baseline and readiness companion record every workstream, but their validation does not execute the commands named in the record.

| Category | Status | Direct evidence | Remaining limit |
| --- | --- | --- | --- |
| Architecture | proven | Thirteen paired reconnaissance documents, generated graphs, strict package/build gates, and the Cordis composition tests pass. | The graph describes the current pre-release product; it is not a compatibility promise. |
| Security | proven | Page-bound WebSocket approval capabilities, loopback-only session export, agent-bound export authorization, public-destination web policy, credential scrubbing, and focused hostile-path tests pass. | Cordis scopes, worker threads, and `node:vm` remain cooperative isolation rather than operating-system containment; same-origin pages can race before an approval is claimed. |
| Reliability | proven | Bounded job teardown, durable deletion with a per-session cross-process mutation fence, lifecycle regression tests, and the persistence plus real-AgentLoop soaks pass with zero retained sessions. | Retention policy, separate OS-process race evidence, and long-running provider/workflow ownership still need coverage. |
| Performance | proven | Keyless benchmark records p50/p95/p99 for CLI startup and JSONL append/load at 10 through 100,000 events; the persistence and real-AgentLoop soaks record memory, event-loop delay, active resources, lifecycle counts, and durable outcomes. | No historical hardware-normalized baseline or full subagent/workflow resource profile is established. |
| Cross-platform | unavailable | The current host is Linux x64 only. | Windows and macOS execution evidence is required before those claims can advance. |
| Provider | unavailable | No `DEEPSEEK_API_KEY` was read and no paid provider call was made. | The explicit `DSH_REAL_PROVIDER_TESTS=1` lane still requires operator credentials and provider authority. |
| CLI | proven | Built `dsh` operational reports, stable exit categories, dry-run/confirmation behavior, guarded plugin forwarding, and the published-bin suite pass. | Generic live session resume/fork, workflow execution, and owner-aware multi-process session control remain fail-closed or unimplemented. |
| DX | proven | Typecheck, lint, hygiene, bilingual pairing, links, wrapping, generated catalogs, documentation build, and doc-sync pass. | Documentation still describes a pre-release surface and must be refreshed when unsupported paths gain implementations. |
| Release | proven | Release evidence manifests execute declared checks, bind commit and artifact bytes, and supply-chain tests cover CycloneDX SBOM and provenance records. | Signatures, Sigstore/Rekor, complete SLSA attestations, and a full release-readiness aggregation are not implemented. |

## Architecture and composition

The system remains a plugin-based Cordis composition. Service Definitions, Providers, Consumers, session events, profile bundles, agent presets, host/client projections, and generated catalogs remain separate. The Phase 0 set covers current architecture, runtime, plugin, capability, security, CLI, agent, workflow, cross-platform, performance, long-run, SDK, and release relationships. No monolithic privileged platform service was introduced.

The extension runner now requires an approval capability bound to its WebSocket connection and refuses HTTP dynamic evaluation. The approval lease is single-use and page-bound for the connected socket; a disconnected owner releases an unresolved request. This is an application-level capability, not process or user identity isolation.

## Security and data handling

Session export is loopback-only on the actual HTTP carrier, requires the requested agent identity, and resolves the canonical Agent/Session relationship before any raw or safe log read. Raw export remains an explicit format with acknowledgement rather than the default. Public HTTP fetch validates schemes, credentials, literal addresses, DNS answers, redirects, and special-use IPv4/IPv6 ranges, including mapped and compatible forms.

Telemetry scrubs common credential forms before the outbound copy reaches an extension waterfall. The canonical session log retains model-visible data needed for replay; export and telemetry projections apply their own policy. The extension manifest parser now rejects `trust: untrusted` with `isolation: in-process`, while the security model explicitly does not treat worker threads, Cordis realms, or `node:vm` as hostile-code containment.

## Reliability and lifecycle

Job teardown has a deadline-bounded ownership-release path; the underlying cleanup is allowed to settle safely rather than being abandoned at the reporting deadline. Session persistence exposes a durable deletion contract with JSONL parent-directory synchronization, a per-session cross-process mutation fence, and SQLite transactional deletion. The boot-free CLI lists, inspects, validates, exports, verifies, timelines, and deletes sessions where the available service can prove the operation; it refuses an actual isolated JSONL deletion when another process could recreate the file.

## Agents

Agent inventory and preset authoring reuse the existing `agentPresets` service. Create and clone validate sources and targets, require `--yes` for writes, and support `--dry-run`; edit, generic resume, and unsupported live control refuse explicitly.

## Plugins

Plugin composition remains explicit through Cordis manifests, Service Definitions, Providers, Consumers, profile bundles, and generated catalogs. Extension execution requires a connection-bound approval capability, while plugin forwarding and unsupported operational paths fail closed. Worker threads, Cordis realms, and `node:vm` are cooperative mechanisms, not hostile-code containment.

## Skills

The local skill registry supports discovery, inspection, validation, and checked scaffold creation. Remote installation and unchecked lifecycle mutation remain refused; skill manifests and catalog projections are covered by the documentation and package gates.

## Workflows

Durable workflow records can be listed, inspected, and validated from session logs; unowned malformed records are reported as session-level issues rather than being discarded or attached to every run. The CLI reports an open run as `running` only while its owning turn remains open and reports a prefix whose owner closes without a terminal event as `interrupted`; inspection does not append repair events or resume work. Workflow list folds retain summaries and issues without copying lifecycle timelines, while inspect retains the selected timeline. The persistence `inspect()` call still materializes the complete session event array, so the list optimization removes projection retention but does not provide a memory-bounded physical scan. A live workflow driver, durable retry/resume, and complete CLI lifecycle are not implemented, so the audit records workflow evidence as read-only inspection rather than execution readiness.

## Sessions

Safe, diagnostic, and acknowledged raw session export paths are distinct. Session fork/resume, lineage management, and retention remain explicit follow-up work. JSONL mutation ownership is fenced across backend instances and processes, but the test evidence uses independent backend instances rather than separate operating-system processes.

## Provider and cross-platform evidence

The keyless provider lane is green only for provider-independent assembly and replay. Live DeepSeek validation is unavailable because this run deliberately used no credential. The E2E and Web configurations remove provider credentials unless the explicit `DSH_REAL_PROVIDER_TESTS=1` flag and a non-blank whitespace-free key are present. The Web tests cover private-network refusal, redirect revalidation, size/time limits, content decoding, and local fixtures with an explicit private-network test configuration.

The TypeScript and Python SDK surfaces remain separate projections of the loop and no SDK contract change was introduced by this program. Linux x64 is the only platform executed for this audit; Windows, macOS, native ACL, and platform-specific provider behavior are not inferred.

## Web

The Web capability rejects private and special-use destinations, validates DNS answers and redirects, enforces response size and timing limits, and handles content decoding and cancellation. The focused suite uses deterministic local fixtures; no external Web or provider traffic is part of this evidence. `quality:web-assets` inventories the built output and applies raw, gzip, and Brotli budgets to the initial JavaScript and CSS entries; the current run reports 114 assets and passing configured budgets.

## SDK

The TypeScript and Python SDKs remain independent projections of the loop. No SDK event, lifecycle, or wire-format change was introduced by this program, so existing expected-output coverage remains the applicable evidence.

## Performance and memory

The fresh synthetic soak processed 100 sessions, 500 turns per session, 100,000 events, and deleted every session. It took 5,245.918 ms, observed RSS growth of 38.898 MiB, heap growth of 5.89 MiB, event-loop p95 of 26.87 ms, and no active-resource increase.

The fresh benchmark used five measured samples plus one warmup at 10, 100, 1,000, 10,000, and 100,000 events. It launched the published `apps/cli/lib/bin.js`; CLI startup p95 was 65.662 ms for help, 64.162 ms for doctor, 64.437 ms for status, and 66.991 ms for profile listing. At 100,000 events, JSONL append p95 was 669.604 ms and load p95 was 227.149 ms. The benchmark's process-level RSS/heap deltas were 233.68 MiB and 72.65 MiB, with event-loop p95 of 549.978 ms; these are observations of allocation retained by the host process, not a leak proof. The run emitted no regressions, but no historical hardware-normalized baseline was available for comparison.

A focused real-AgentLoop soak used ten create/resume lifecycle cycles with ten turns in each phase. It observed 200/200 completed turns, 200 deterministic model calls, 3,960 event records across 20 durable inspections, 2,640 records in the final snapshot observed for each cycle, 20 disposals, 10 deletions, zero retained sessions, and no reported failures. Its event-loop p95 was 28.328 ms and RSS growth was 28.023 MiB, with heap growth of 5.593 MiB, on the recorded host; this is a keyless lifecycle signal, not a multi-hour slope or provider benchmark.

Full model-backed agent-loop latency, workflow scheduler behavior, browser-bundle cost under realistic navigation, and long-running resource profiles remain unmeasured.

## Supply-chain and release

Release evidence now executes the declared check commands before writing its manifest, rejects a dirty checkout including untracked files, and verifies artifact bytes and hashes. Release workflows also generate CycloneDX 1.5 SBOM and commit-bound provenance records. The Phase 3 baseline and State-of-the-Art ledger add commit, worktree, host, document, evidence-file, and artifact freshness checks. Those records are integrity evidence, not signatures or a complete supply-chain attestation.

The final State-of-the-Art input enumerates every publishable file in the CLI `lib/*.js`, the trajectory package's declared runtime and TypeScript declaration files, and the Web application's `dist/` output excluding source maps excluded by its package manifest. The writer hashes that explicit inventory into the evidence record.

## Command evidence

All commands below ran with Node 22.19.0 and pnpm 11.7.0 from the checksum-verified temporary toolchain.

| Command | Result |
| --- | --- |
| `pnpm run build` | passed; Host, Client, and Web artifacts built; the published CLI contains 11 current JavaScript files after stale-chunk cleanup. |
| `pnpm run typecheck` | passed. |
| `pnpm run lint` | passed. |
| `pnpm run hygiene` | passed; 13/13 gates. |
| `pnpm run doc-sync` | passed after the final bilingual and generated-artifact refresh. |
| `pnpm run check:ci:static` | passed; 37/37 gates, 0 skipped. |
| `pnpm run test` | passed; 876 files passed, 9 skipped; 14,811 tests passed, 114 skipped. The final run completed in 696.14 s. |
| `pnpm run check:ci:coverage` | passed; 2/2 CI-like coverage gates, 0 failed, 0 skipped; the instrumented lane passed in 787.31 s and the heavy exempt lane passed in 244.39 s. |
| `pnpm run test:e2e` | passed; 32 files passed, 29 skipped; 133 tests passed, 73 skipped. |
| `pnpm run test:snapshot` | passed; 13 files passed, 2 skipped; 126 tests passed, 2 skipped. |
| `pnpm exec vitest run --config vitest.e2e.config.ts apps/cli/tests/built-bin.e2e.ts` | passed; 20/20 tests. |
| `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/skill-tool-row.e2e.ts` | passed; 2/2 tests after the official refresh. |
| `pnpm run quality:agent-soak -- --sessions=100 --turns=500 --json --write=artifacts/engineering/agent-soak.json` | passed; 100/100 sessions deleted, 100,000 events appended, zero retained sessions, and no failures. |
| `pnpm run quality:agent-loop-soak -- --json --write=artifacts/engineering/agent-loop-soak.json` | passed; 10/10 lifecycle cycles completed, 200/200 turns completed, 3,960 inspected event records, zero retained sessions, and no failures. |
| `pnpm run quality:agent-benchmark -- --json --write-baseline=artifacts/engineering/agent-benchmark.json` | passed; five measured samples plus one warmup used the published CLI artifact, no regressions emitted, and no historical comparison baseline was available. |
| `pnpm run verify-translation-pairing` | passed; 1,041 pairs checked. |
| `pnpm run gen-third-party-notices` and its focused test | passed; 26/26 tests. |
| `pnpm run state-of-the-art:check` | passed; the evidence/readiness pair validates the required documents, artifact bytes, category claims, and current worktree fingerprint. |

The complete unit run passed after the readiness-test isolation fix and generated third-party notices refresh. Its exact counts are recorded in the command table; the E2E and snapshot runs were then replayed after their fixture and harness fixes.

## Skipped and unavailable categories

The provider and cross-platform categories are recorded as `unavailable`, not as passes. No secret, paid API call, external publication, release upload, or irreversible data operation was authorized. Native Windows/macOS execution, real DeepSeek traffic, signing-service verification, and long-run agent/workflow workloads require external authority or execution environments not present here.

## Before and after

Before this program, the requested reconnaissance and readiness records were absent, the operational CLI had no coherent session/agent/workflow reporting surface, job teardown could remain pending indefinitely, session deletion had no durable coordinator contract, Web export and dynamic approval lacked complete carrier-bound checks, and release evidence did not execute its declared checks.

After the implemented slices, the repository has thirteen Phase-0 documents, eleven Phase 3 boundary documents, a Phase 3 final audit, five curated current-state knowledge documents, executable machine-readable readiness checks, guarded operational commands, bounded teardown and deletion contracts, page-bound dynamic approval, loopback and identity-bound session export, public-destination Web policy, keyless soak and benchmark artifacts, commit-bound release evidence, honest workflow interruption status, workflow-list projection without retained normalized timelines, explicit real-provider opt-in, and refreshed generated catalogs and notices. Unsupported capabilities are reported as refusals rather than simulated success.

## Final limitations

This audit is a high-confidence Linux pre-release assessment, not a universal production certification. The remaining limitations are material: cooperative rather than OS-level plugin isolation, same-origin page races before approval ownership, cross-process lock tests that do not use separate OS processes, no retention policy, no generic live resume/fork/workflow driver, unavailable provider and non-Linux evidence, allocation-heavy benchmark observations without a historical baseline, workflow list reads whose underlying persistence inspection still materializes a full session log, unsigned release provenance, a baseline validator that checks checksum-bound generated evidence markers but does not execute or independently attest its command records, and MPA output ownership that refuses legacy or externally modified files rather than guessing their origin.

The readiness pair must be regenerated whenever any non-ignored source, documentation, or control-plane file changes. The checker rejects stale hashes, missing bilingual documents, missing category evidence, and `Production Ready` claims with non-proven categories. It validates the supplied record and its digests; it does not execute the named commands or provide independent attestation, and it does not semantically compare this prose with the JSON input.
