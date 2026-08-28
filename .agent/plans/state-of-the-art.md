# DeepSeek Harness V2 State-of-the-Art Program — ExecPlan

## Purpose / Big Picture

Evolve the existing DeepSeek Harness V2 into a reference-grade agent platform through verified vertical slices. The work preserves Cordis composition, durable session events, provider seams, sandbox policy, source/artifact separation, strict typing, and the current release gates. Success is demonstrated by current evidence for each implemented slice, fresh independent criticism, integrated regression checks, and an honest readiness report that distinguishes unavailable environments from passing behavior.

## Progress

- [x] (2026-08-27T07:15:08-03:00) Inspected the clean `master` worktree, applicable instructions, architecture, manifests, tests, CI, and existing Agent Notes.
- [x] (2026-08-27T07:15:08-03:00) Read the complete user program from the attached text file and converted its broad request into a staged, evidence-driven program.
- [x] (2026-08-27T12:35:00-03:00) Finished the thirteen bilingual Phase-0 documents, final audit, and generated pairing records.
- [x] (2026-08-27T12:45:00-03:00) Implemented the highest-impact local security, lifecycle, CLI, session, performance, SDK, and release-evidence slices.
- [x] (2026-08-27T13:06:10-03:00) Completed independent criticism remediation and current verification across unit, E2E, snapshot, static, documentation, soak, benchmark, and release lanes.
- [x] (2026-08-27T13:06:22-03:00) Closed SAT-000 at MVP readiness with explicit provider/platform limitations and a bound verification gate.

## Surprises & Discoveries

- Observation: The requested `docs/security/threat-model.md` and `docs/engineering/final-audit.md` files are absent from the current checkout.
  Evidence: `test -f` checks during discovery and `rg --files docs`.
  Impact: The program must establish current security and final-audit source documents before claiming those evidence surfaces exist.
- Observation: The static CI gate is materially broader than the short baseline in the user program.
  Evidence: `pnpm run check:ci:static` completed with 37 passed, 0 failed, and 0 skipped.
  Impact: New changes must preserve this gate and its generated-document checks.
- Observation: The shipped CLI currently dispatches only profile boot, plugin forwarding, and config dump; agent/preset/session/workflow control is primarily exposed through Web/API or model-facing tools.
  Evidence: `apps/cli/src/bin.ts`, `apps/cli/src/args.ts`, `apps/cli/reference/README.md`, `packages/host/apiproxy/src/api/sessions.ts`, and `packages/preset/agent-presets/src/index.ts`.
  Impact: Operational CLI work must reuse existing services and avoid a parallel control plane.
- Observation: This environment initially provided Node 18 and no pnpm, below the repository engine requirement.
  Evidence: `node --version` returned `v18.19.1`; `pnpm` and `corepack` were absent.
  Impact: Baseline execution uses a temporary SHA-256-verified Node 22.19.0 and pnpm 11.7.0 toolchain; platform evidence remains scoped to this Linux host.
- Observation: The MPA documentation build can retain raw Markdown output from a previous generated site directory.
  Evidence: A clean generated output directory passed `pnpm run docs:build:mpa`; a reused directory triggered the projection collision guard.
  Impact: Final MPA evidence was collected from a clean generated directory; the residual generated directory is ignored and must be cleaned before repeated local MPA runs.

## Decision Log

- Decision: Start with reconnaissance, baseline evidence, and one vertical slice at a time rather than implementing the entire 246-item program as a horizontal batch.
  Context: The repository is already mature, the requested scope crosses security and durability boundaries, and the supplied program explicitly requires incremental verification.
  Alternatives: Rewrite broad platform layers immediately; add a monolithic platform service; or maintain a feature checklist without executable evidence.
  Reason: The repository architecture and the selected engineering, orchestration, and Gauntlet procedures require current behavior, disjoint ownership, public-boundary checks, and independent criticism before acceptance.
  Consequences: The program closes its local MVP milestone with a current evidence ledger; unavailable provider/platform evidence and production authority remain explicit follow-up gates.
  Date/Author: 2026-08-27 / lead

## Outcomes & Retrospective

The local implementation milestone is complete at MVP readiness. This section records observed outcomes, limitations, and the final stop decision; any provider, platform, signing, retention, or generic live-control work must open a new authorized task.

## Context and Orientation

The repository is a pnpm TypeScript monorepo with 246 workspace projects at commit `b150a551b8`. Cordis plugins provide services, events, and reversible effects; profiles compose ordered bundles; agent presets compose per-agent capabilities; sessions are event-sourced; persistence, telemetry, sandbox, workflows, jobs, subagents, skills, ACP, SDKs, and the Web client are separate packages. The shipped CLI entry is `apps/cli/src/bin.ts`; profile composition is consumed from `apps/cli/src/profile-boot.ts` and `packages/boot/app-boot/src/profile.ts`. Existing docs and Agent Notes are authoritative for current contracts and generated catalogs.

## Scope and Constraints

- In scope: the user-supplied state-of-the-art engineering program, starting with Phase 0 reconnaissance and then the highest-impact verified vertical slices.
- Out of scope: publishing, pushing, merging, deployment, real external messages, destructive data operations, unapproved credential use, and claims about Windows/macOS or live providers without current evidence.
- Applicable instructions: `AGENTS.md`, `packages/AGENTS.md`, `docs/AGENTS.md`, the applicable nested package instructions, `docs/architecture.md`, `docs/testing.md`, `docs/development.md`, `docs/defensive-patterns.md`, and relevant active Agent Notes.
- Requirements/decisions: the attached program at `/home/ricardo/.codex/attachments/47530576-cdb0-4caa-b1b0-3e78805a5111/pasted-text-1.txt`, existing architecture docs, current package READMEs, and current implemented Agent Notes.
- Tier/risk/blast radius: `T4_CRITICAL`, high risk, cross-system blast radius because the program includes security isolation, secrets, durable data, providers, platform execution, release evidence, and operational mutation.
- Authorization constraints: routine reversible local engineering is authorized; credentials, paid provider calls, cross-platform environments, release/publish actions, and irreversible or production changes require their respective external authority.

## Architecture and Interfaces

The current architecture has no privileged core beyond plugin contracts. New behavior must attach to documented services, events, tools, commands, profile layers, or host/client extension points. A new capability seam requires Service Definition, Provider, and Consumer roles. Model-visible input must be reconstructable from durable session events. Durable state must be emitted at commit points. Sandboxing, filesystem, subprocess, shell, web egress, credentials, approval, persistence, and worker/process lifecycle changes must follow `docs/defensive-patterns.md` and their owning package contracts. Source-plane tests resolve workspace imports to `src`; artifact-plane checks explicitly consume built `lib/`.

## Milestones

### Milestone 1 — Evidence-backed reconnaissance and baseline — COMPLETE

- Outcome: Thirteen paired documents describe the current architecture and prioritized gaps with concrete package/file references, while the baseline commands and limitations are recorded.
- Scope/dependencies: Repository inspection, current docs, CI/scripts, code entry points, and independent scouts; no runtime behavior changes.
- Demonstration: Read the documents, run the scoped documentation/static checks, inspect `git diff`, and compare the recorded baseline with current command output.
- Acceptance/evidence: All requested reconnaissance documents exist as complete bilingual pairs, links/wrap/pairing checks pass, and baseline limitations are explicit in the final audit and evidence ledger.

### Milestone 2 — Highest-impact operational or reliability slice — COMPLETE WITH LIMITATIONS

- Outcome: Selected after Milestone 1 and independent criticism; it must close one material user-facing or safety gap through an existing extension point.
- Scope/dependencies: A frozen implementation-ready task with disjoint ownership, a public boundary, tests, docs, Agent Note, and recovery behavior.
- Demonstration: Real source and built entry paths plus focused and integrated regression checks.
- Acceptance/evidence: Guarded CLI, bounded jobs, durable deletion, carrier-bound approval/export, Web egress, telemetry, and release evidence have focused tests, documentation, and independent-criticism records.

### Milestone 3 — Security, durability, provider, platform, and release waves — LOCAL SCOPE COMPLETE

- Outcome: Implement only the waves justified by current evidence; keep unimplemented or unavailable criteria explicit.
- Scope/dependencies: Each wave receives its own task, gate, evidence, and independent review; security and data decisions may reorder the roadmap.
- Demonstration: Real boundary tests, failure injection, credentialed or platform-specific execution only when authorized and available.
- Acceptance/evidence: Integrated readiness evidence is tied to the current commit and rejected when stale; provider and non-Linux lanes are recorded as unavailable rather than inferred.

## Plan of Work

The Phase 0 artifact, implementation slices, independent criticism, regression suite, performance artifacts, bilingual audit, and machine-readable ledger are complete for the local MVP scope. Shared contracts and control-plane files remained with the lead; disjoint implementation and read-only criticism were integrated only after evidence. Unsupported or unauthorized provider, platform, signing, retention, and generic live-control work remains explicitly routed rather than represented as simulated success.

## Concrete Steps

From `/home/ricardo/Área de trabalho/deepseek-harness-v2`:

1. Complete and pair the thirteen Phase-0 documents under `docs/engineering/v2-state-of-the-art/`.
2. Implement and test the guarded operational, security, lifecycle, performance, and release-evidence slices through their owning package seams.
3. Run unit, E2E, snapshot, build, type, lint, hygiene, documentation, static, soak, benchmark, and focused release checks with the verified Node 22/pnpm toolchain.
4. Obtain independent criticism, remediate material findings, and preserve residual limitations where authority or environments are unavailable.
5. Freeze the final bilingual audit, machine-readable evidence/readiness pair, backlog, verification log, gate, and runtime state; reopen only through a new authorized task.

## Validation and Acceptance

| Criterion | Required | Procedure/environment | Expected observation | Evidence destination |
| --- | --- | --- | --- | --- |
| `SAT-000-ARCH` | yes | Inspect thirteen reconnaissance documents and linked current sources | Every document names current packages/files and separates fact, gap, and unknown | `.agent/verification.jsonl#VER-SAT-000-FINAL` and Phase 0 docs |
| `SAT-000-DOC` | yes | `pnpm run doc-sync`, pairing, wrap, links, and `git diff --check` | All documentation gates pass with complete English/Chinese/sidecar pairs | `.agent/verification.jsonl#VER-SAT-000-FINAL` |
| `SAT-000-BASE` | yes | `pnpm run check:ci:static` and completed unit baseline under Node 22.19.0/pnpm 11.7.0 | No available-host regression; unavailable lanes are recorded explicitly | `.agent/verification.jsonl#VER-SAT-000-FINAL` |
| `SAT-000-PLAN` | yes | Review the living plan, backlog, ownership map, verification record, and gate | The milestone closes with a bound next trigger and no speculative success claim | `.agent/execution-log.jsonl#EVT-SAT-000-COMPLETE` and `.agent/backlog.json` |

## Risks and Human Decisions

| Risk/decision | Evidence/confidence | Controls | Residual/authority | Trigger |
| --- | --- | --- | --- | --- |
| Credentialed DeepSeek provider testing | No key was read or used; high confidence that live evidence is unavailable until explicitly supplied | Require `DSH_REAL_PROVIDER_TESTS=1`, minimize prompts, sanitize artifacts, never commit secrets | Pending operator authority and key | Request to run live provider lane |
| Plugin execution isolation | Current admission/trust metadata is not proof of runtime isolation | Threat model, benchmark candidate mechanisms, fail closed when isolation is requested, test crash containment | Unresolved until a platform-backed provider is selected and verified | Any change to arbitrary extension execution |
| Durable session secret handling | Canonical replay requires raw model-visible content while operations may need safer exports | Keep canonical event semantics separate from projections/export policy; never redact by convenience | Risk remains until policy/crypto decision is implemented and tested | Session export/storage change |
| Windows/macOS readiness | This run is Linux-only | Label platform results by actual execution; use CI or an available host for each supported platform | Not proven locally | Cross-platform execution requested |

## Idempotence and Recovery

All local inspection and documentation edits are reversible through the working tree and do not touch production data. Re-run `pnpm install --frozen-lockfile` with the same verified temporary toolchain if dependencies are absent. Before retrying any credentialed or external operation, inspect its authoritative state and require explicit idempotency. On continuation, read `.agent/state.json`, this plan, `.agent/backlog.json`, the latest execution/verification records, and `git status`; reconcile changed artifacts before advancing a task. Never treat a stale baseline as current after a mutation.

## Artifacts and Evidence

- `docs/engineering/v2-state-of-the-art/`: Phase 0 current-state and gap documents; paired English/Chinese Markdown plus consistency records.
- `.agent/state.json`: current classification, active plan/task, next gate/action, and blockers.
- `.agent/backlog.json`: one authoritative program backlog.
- `.agent/execution-log.jsonl`: append-only material actions and decisions.
- `.agent/verification.jsonl`: current typed procedures, results, artifacts, and limitations.
- `.agent/authority.jsonl`: the confirmed local authority scope for this verification gate.
- `.agent/gates/SAT-000-verified.json`: the bound VERIFIED gate with explicit residual risk and revalidation triggers.
- `.gauntlet/state.md`: frozen Quality Bar, workstreams, rounds, score, and stop decision for the completed quality loop.
- `artifacts/engineering/evidence.json` and `readiness.json`: current machine-readable records bind the final audit and artifacts to the complete non-ignored worktree.
- `pnpm run check:ci:static`: 37 passed, 0 failed, 0 skipped after implementation and documentation changes.
- `pnpm run doc-sync`: 28 passed, 0 failed, 0 skipped after the final bilingual audit update.
- `pnpm run test`: 871 files passed, 9 skipped; 14,704 tests passed, 114 skipped.
- `pnpm run test:e2e`: 32 files passed, 29 skipped; 132 tests passed, 73 skipped.
- `pnpm run test:snapshot`: 13 files passed, 2 skipped; 126 tests passed, 2 skipped.

Plan revision note, 2026-08-27T13:06:22-03:00: closed after local implementation, independent criticism, integrated verification, final audit, and evidence/control-plane binding. The next revision requires a new task for the listed residual gaps.
