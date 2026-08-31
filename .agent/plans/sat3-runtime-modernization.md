# ExecPlan: Runtime quality and execution modernization

Status: in progress for the authorized repository-local implementation and verification scope.

## Purpose

Implement the structural runtime kernel requested by the supplied state-of-the-art brief. The kernel makes execution outcomes, capability availability, quality criteria, evidence, conflicts, arbitration, artifact references, context pressure, convergence, and recovery explicit data rather than prompt-only conventions. It integrates with the existing session, tool, shell, subprocess, job, goal, and compaction seams without replacing their ownership or changing the Cordis composition model.

## Authority

`AUTH-SAT-003-LOCAL` authorizes repository-local source changes, tests, documentation, Agent Notes, generated evidence, and non-destructive diagnostics for this plan. It does not authorize credentialed or paid provider traffic, native Windows or macOS qualification, signing or attestation identity use, publication, deployment, irreversible retention or deletion, or a production security-policy decision.

## Frozen quality bar

- `RTM-EXEC`: every completed tool/process execution can be represented by an `ExecutionResult` whose timeout, cancellation, signal, exit code, transport, semantic status, retryability, output, and failure category remain independent. Timeout or cancellation can never be reported as semantic success, and classification never inspects output text.
- `RTM-CAP`: capability discovery is a timestamped, reasoned, verified snapshot. Planning can distinguish unavailable capabilities from failed execution and can avoid retrying a known unavailable capability without a new verification request.
- `RTM-QUAL`: quality criteria, evidence records, conflicts, artifact references, and operational events are typed, append-only, provenance-bound, and replayable from the session log. Evidence from another workspace/artifact revision becomes stale.
- `RTM-ARB`: the final arbiter, not a caller-supplied claim, derives `PASS`, `CONDITIONAL_PASS`, `FAIL`, `BLOCKED`, or `INCONCLUSIVE`; required non-pass criteria, stale evidence, blocking conflicts, missing provenance, and an unreviewed final artifact forbid `PASS`. A completion attestation cites the exact revision, criteria, evidence, conflicts, critics, and arbiter decision.
- `RTM-SCORE`: correctness, reliability, performance, maintainability, security, usability, accessibility, product coherence, visual quality, polish, and completeness are scoreable; the priority formula, perceptual delta, local-optimum, plateau, regression, oscillation, and runaway signals are executable and influence the next-action projection.
- `RTM-ORCH`: job completion is awaitable through the existing event-backed wait path; orchestration records role, scope, tools, write permission, criteria, timeout, and evidence. No new completion path depends on polling or an unbounded retry loop.
- `RTM-EDIT`: guarded edits validate a fresh read, exact old content, changed replacement, and revision token; stale writes return a rebase-required result rather than silently overwriting a newer file.
- `RTM-CONTEXT`: heavy artifacts are externalized as hash-bound references with semantic summaries, input pressure is budgeted, tool results preserve the original artifact and structured index, and multimodal compaction has a bounded fallback/restart path instead of repeating an unsupported deadlock.
- `RTM-RECOVERY`: interrupted execution, evidence publication, compaction, arbitration, and orchestration recover from append-only checkpoints without duplicate mutations; replay reconstructs the same effective quality state and leaves unknown side effects blocked.
- `RTM-REG`: focused positive and hostile tests cover the changed acceptance paths, public exports have JSDoc, docs and Agent Notes accompany the implementation, and source/build/type/lint/hygiene/documentation checks pass on the available Linux host.

## Explicit limits

The local task may prove deterministic and keyless behavior only. It must preserve explicit `UNAVAILABLE`, `PARTIAL`, or `BLOCKED` classifications for live provider behavior, native non-Linux execution, OS-level hostile-code isolation, long-duration qualification, production key custody, signing, publication, deployment, and irreversible retention policy.

## Workstreams and ownership

| Workstream | Owner | Write scope | Required output |
| --- | --- | --- | --- |
| Execution normalization | lead | `packages/util/execution-result/`, shell/subprocess/tool adapters | Contract, classifier, adapters, hostile tests |
| Quality and evidence kernel | lead | `packages/runtime-diagnostics/quality/`, `quality-local/` | Types, append-only session projection, arbiter, score, convergence |
| Guarded edits and context | lead | `packages/util/guarded-edit/`, context/compaction integration | Fresh-read validator, artifact/budget helpers, fallback tests |
| Runtime consumers | lead | goal driver/tool, bundle wiring, session catalog | Optional quality enforcement and event-backed planning/recovery |
| Verification and documentation | delegated critics plus lead | focused tests, README/docs, Agent Note, evidence | Independent findings, regression fixes, final attestation |

## Milestones

### M1 — contracts and state

1. Add the zero-dependency execution and guarded-edit primitives.
2. Add the quality service definition, local provider, session event vocabulary, and pure arbiter/scoring functions.
3. Add package manifests, TypeScript references, generated event catalog updates, and package-level documentation.

### M2 — integration

1. Attach execution results to tool and shell/process completion paths without changing model-visible result text.
2. Add optional quality enforcement to goal completion and a planner-facing next-action projection.
3. Add artifact references/context pressure and a safe multimodal compaction fallback while retaining existing durable image references.
4. Use the existing job wait/event path and session append ordering for checkpoints and replay.

### M3 — adversarial verification

1. Test timeout-vs-exit races, signals, cancellation, transport errors, stale evidence, contradictory evidence, missing provenance, false arbiter claims, revision changes, duplicate recovery, stale edits, context pressure, and unsupported multimodal compaction.
2. Obtain fresh architecture, evidence-integrity, long-horizon/recovery, and product-quality criticism from separate read-only contexts.
3. Fix the highest-impact findings, invalidate affected evidence, rerun focused and integrated checks, and record the remaining limits.

## Completion rule

This plan closes only when the frozen bar is evaluated by fresh evidence on the final worktree revision and the completion attestation says `PASS` or an explicitly justified `CONDITIONAL_PASS` for the local scope. Any required criterion left unverified, stale, blocked, or failed keeps the task open; unavailable external lanes remain limitations rather than invented passes.
