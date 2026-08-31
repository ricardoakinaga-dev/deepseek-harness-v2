# Upstream reconciliation final audit

English | [中文](final-audit.zh.md)

This reference is the final local audit of the `dsh update-v2` reconciliation machinery and its first real non-promoting analysis. It separates implementation evidence from first-integration eligibility.

## EXECUTIVE SUMMARY

The repository-local engine is implemented and its focused lifecycle, evidence, security, recovery, CLI, wave-planning, cache, and large-history tests pass. The first real relationship is not promotable: the integrated base is absent, the analyzed delta is critical, and the checkout contains unrelated SAT-003 changes.

The local verdict is `CONDITIONAL PASS`. The first large reconciliation verdict is `BLOCKED`, with no candidate or promotion. No acceptance in this audit authorizes base initialization, provider traffic, production execution, signing, publication, deployment, or destructive retention.

## ARCHITECTURE

The boot-free package [`@deepseek-ai/dsh-upstream-reconciliation`](../../../packages/runtime-diagnostics/upstream-reconciliation/README.md) owns typed configuration, Git identity, analysis, evidence, locks, candidate state, validation, promotion, abort, and rollback. `apps/cli` owns argument parsing, presentation, and exit-code mapping for `dsh update-v2`.

The control plane is stored under `.upstream/`. Analysis is read-only with respect to custom Git refs; candidate mutation occurs in an owned branch and worktree; promotion uses a clean-root compare-and-swap and writes the accepted base only after the candidate is verified.

## FIRST UPSTREAM BASE

The configured original upstream target is `0a53fb55bea101816fa226bb964ae2bed71c343b`; the analytical common ancestor is `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`; `.upstream/base.json` has no integrated commit.

The common ancestor is not an accepted base. Initialization remains an explicit operation requiring confirmation and a source tuple that remains unchanged through the operation.

## CUSTOM PATCH LEDGER

The patch ledger records custom-only commits, their categories, protected intent, and review status for future reconciliation. The analyzer reports 10 custom-only commits for the current comparison but does not claim that every custom commit is safely portable.

The ledger, configuration, migration manifest, invariant manifest, and protected-path policy are custom-owned inputs. An upstream change that replaces these records is classified as critical and rejected before candidate construction.

## CUSTOM INVARIANTS

The configured custom gates cover repository integrity, static type checking, focused tests, the full suite, and the Linux-primary lane. Critical invariant files, control-plane files, and generated evidence are protected from upstream replacement.

The repository custom-invariant check has eight passing entries and one failure: `READINESS-001` exceeds the existing SAT-003 readiness-test timeout in the dirty checkout. This failure remains a blocker for a fully passing repository readiness claim.

## DELTA ANALYSIS

The exact report contains 1,313 upstream-only commits, 7,202 upstream changed files, 1,124 custom changed files, and 563 overlapping paths. It also records package impact, public API paths, durable-schema paths, migration indicators, focused test selectors, per-path classifications, deterministic integration waves, and the analysis cache identity.

The generated [`delta.md`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/delta.md) is the human-readable delta artifact; [`current-divergence.md`](current-divergence.md) is the generated repository-level summary.

## RISK ENGINE

Risk combines protected-path findings, custom/upstream overlap, deletions and renames, semantic categories, package and schema indicators, and the explicit-base requirement. The current aggregate is `CRITICAL`, so the result is fail-closed and non-promoting.

Risk is a review signal, not behavioral proof. The engine does not downgrade a critical finding because a textual merge is clean.

## MERGE MODEL

The analyzer uses non-mutating `merge-tree` simulation before candidate mutation. Candidate creation uses an owned branch and worktree, an ordinary controlled merge, and a candidate commit containing the prospective base metadata.

Textual conflicts, missing gates, stale identities, dirty protected state, moved refs, and critical policy overlap stop the lifecycle. There is no automatic `ours`, `theirs`, or strategy override.

## SEMANTIC CONFLICTS

Semantic overlap includes changes to session or durable data, security or isolation, providers, workflow, public API, migration paths, control-plane documents, and critical invariant tests. These findings require human review even when Git can produce a text result.

The current report contains broad overlapping paths and critical control-plane and durable-data classifications. No semantic conflict has been approved for integration.

## VALIDATION PIPELINE

Candidate validation binds the exact candidate commit and runs the configured gate layers with bounded argv-only processes, a temporary credential-free home, scrubbed credential variables, disabled package-manager install scripts, and fresh evidence hashes. The full profile records repository, static, affected, regression, coverage, snapshot, E2E, build, hygiene, documentation, artifact, Linux, security, readiness, recovery, isolation, data-security, and release results individually; absent commands are `MISSING` and cannot pass.

The local tests cover missing gates, expanded full-profile gate selection, tampered evidence, stale candidates, lock contention, protected-path replacement, candidate abort, promotion refusal, successful promotion, rollback, and a 1,001-commit history. Host-level validation is not an operating-system sandbox.

## EVIDENCE

Each analysis directory contains `delta.json`, `delta.md`, `risk.json`, `impact.json`, `report.md`, and `manifest.json`; candidate validation adds `gates.json`. The manifest binds configuration, policy, source objects, candidate identities, toolchain data, and validation data.

The current report directory is [`upstream-20260831022802-0a53fb55-d7c35178`](../../../.upstream/evidence/upstream-20260831022802-0a53fb55-d7c35178/). Durable runtime state is [`state.json`](../../../.upstream/state.json), and the first-attempt summary is [`first-reconciliation.md`](first-reconciliation.md).

## PROMOTION

Promotion requires a verified candidate, unchanged custom HEAD, unchanged upstream target, clean custom worktree, fresh validation evidence, the exact candidate commit, and a generated rollback anchor. It fast-forwards the configured custom branch only after those checks pass.

No promotion occurred in the first real attempt. The current state contains no candidate branch, candidate worktree, promotion ref, or rollback anchor.

## ROLLBACK

Rollback verifies the generated pre-promotion anchor and exact two-parent merge, then creates ordinary revert commits. It never resets, force-moves, or overwrites the custom branch.

Rollback behavior is covered by temporary-repository tests, but this real checkout has no promoted candidate to roll back.

## SECURITY

The updater treats upstream source, candidate files, package scripts, subprocess output, and mutable evidence as untrusted. It protects path ownership, exact object identity, credentials in gate environments, lock ownership, stale state, and rollback ancestry.

Candidate validation remains host-process execution. Filesystem, network, process, kernel, package-manager, and source-authenticity controls required for hostile upstream code require a separately approved operating-system or remote sandbox; see the [threat model](../../security/upstream-reconciliation-threat-model.md).

## PERFORMANCE

Commit counts use bounded Git history queries rather than a per-commit tree scan, and the test suite exercises 1,001 commits. Deterministic subsystem waves and a cache keyed by exact commits, policy documents, and simulation mode avoid repeating identical analysis. Analysis still scales with changed paths and workspace package discovery, so large deltas require bounded output and review of generated evidence.

No production latency, memory, cross-platform, or long-duration qualification claim is made by this local audit.

## TEST RESULTS

The focused reconciliation and CLI matrix passed 27 tests; package and CLI type checks passed; focused lint passed; direct host artifact build passed; built-package invariant, export-JSDoc, package README, Markdown-wrap, Agent Note, and documentation-budget checks passed. The full hygiene gate failed on an unrelated client-package peer-dependency declaration, and the full documentation gate failed on pre-existing session type-equivalence, Cordis/config/persistence catalog, doc-typecheck, and SAT-003 translation-pairing drift.

The custom-invariant check reports eight passes and the existing `READINESS-001` timeout failure. The full host library build retains unrelated SAT-003 failures, while the direct host artifact build passes. Credentialed provider, native non-Linux, deployment, signing, publication, and complete production gates were not run.

## KNOWN LIMITATIONS

The accepted base is uninitialized; the real delta is critical; the checkout is dirty with SAT-003 work; the readiness timeout remains; and no external authority is available for provider, platform, sandbox, signing, publication, deployment, retention, or production key-management evidence.

The analyzer cannot prove behavioral equivalence from paths or merge-tree output. Evidence integrity is local hash binding, not external attestation or source authenticity.

## FIRST LARGE RECONCILIATION READINESS

The machinery is ready to support a first large reconciliation after an explicit base decision and a clean authorized source are supplied. The current repository is not ready to create that candidate because its base is uninitialized, its risk is critical, and its unrelated dirty changes must remain untouched.

The first real action therefore remains analysis-only and non-promoting. A readiness claim for integrated code requires a new evidence set after the base decision and all required candidate gates.

## FUTURE UPDATE FLOW

An operator reviews `status`, `check`, `dry-run`, the delta and risk artifacts, and the proposed base; explicitly initializes the accepted base; runs the candidate in its owned worktree; resolves conflicts manually; verifies fresh gates; promotes only with explicit confirmation; and retains the rollback anchor.

Later updates compare the accepted base to one exact fetched target, preserve the same evidence and ownership checks, reject stale or moved identities, and advance the base only after verified promotion. Interrupted operations use `status`, `resume`, `verify-candidate`, `abort`, or `rollback` according to the recorded state.

## FINAL ASSESSMENT

`dsh update-v2` meets the repository-local implementation bar for typed analysis, evidence, candidate isolation, lifecycle fencing, recovery, and adversarial temporary-Git coverage. It does not meet the bar for a promoted first real upstream integration, and this audit does not claim that it does.

Final verdict: `CONDITIONAL PASS` for local reconciliation machinery; `BLOCKED` for first real candidate creation and promotion. The custom `master` ref and the separate SAT-003 changes remain preserved.
