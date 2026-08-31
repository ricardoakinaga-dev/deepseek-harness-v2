# U2 upstream reconciliation final audit

English | [中文](u2-final-audit.zh.md)

This reference is the final local audit for U2, from preserved dirty-state isolation through base initialization, fresh analysis, deterministic wave review, candidate rejection, and recovery evidence.

## FINAL VERDICT

The U2 verdict is `BLOCKED` and the source is `NOT_ELIGIBLE_FOR_PROMOTION`. The accepted analytical base is recorded, but the real candidate operation is fail-closed `REJECTED`; no candidate branch, candidate worktree, candidate merge commit, verification result, or promotion exists.

The machine-readable final record is [`u2-final-manifest.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/u2-final-manifest.json). The wave record is [`u2-wave-review.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/u2-wave-review.json).

No U2 evidence authorizes provider traffic, production execution, native-platform qualification, signing, publication, deployment, retention deletion, or promotion.

## ISOLATION AND SOURCE

The original checkout at `/home/ricardo/Área de trabalho/deepseek-harness-v2` remains on `master` at `3a7f0ca778b606b484fe2961d2a6ff764d17d201` with tree `d9f68b27aa7d4c53aaf5167c5a74f0e29dfc1d70`. The baseline snapshot contained 236 dirty paths, classified as 187 SAT-003 scoped paths and 49 generated paths; no U2 path was classified as part of that dirty set.

The isolated source is `/tmp/dsh-u2-20260831-clean` on `u2/foundation`. The candidate-attempt source tuple is custom HEAD `0851a74eaf93b4499a528af941497882b2bd0a71`, tree `5a986db7e4df869437cfcbaf4f5d1ce7d462c491`, integrated base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`, and upstream target `0a53fb55bea101816fa226bb964ae2bed71c343b`.

The original checkout was not reset, stashed, cleaned, checked out, or otherwise modified. The final master observation remains branch `master`, HEAD `3a7f0ca778b606b484fe2961d2a6ff764d17d201`, with 240 dirty paths at the observation time; the count can change when independent SAT-003 activity changes the preserved checkout, but the master object identity did not.

The baseline closure is [`u2-baseline-closure.md`](u2-baseline-closure.md). It records the clean control results and keeps SAT-003 build, hygiene, documentation, and dirty-readiness findings attached to their owner instead of treating them as candidate passes.

## BASE ACCEPTANCE

The configured upstream is [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness) at `refs/heads/master`, fetched as `0a53fb55bea101816fa226bb964ae2bed71c343b`. The semantic base audit is [`u2-base-audit.md`](u2-base-audit.md).

The accepted base `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e` is the exact common ancestor of the isolated custom source and fetched target. It is a full commit with no replace-ref or shallow-history condition; its tree is `53915efe4e2126cc7779b73dfc8a3bcec5318c44`, equal to its second-parent tree, while its first-parent tree is `250af22971bc6d02926eb549f3c22adb9aa2fb11`.

Custom-origin review found 18 custom-only commits in the candidate-attempt source, 13 non-merge custom commits, 1,313 upstream-only commits, and 953 upstream non-merge commits after the base. Git patch equivalence marked zero non-merge patches as equivalent. The refined ledger contains eight active custom entries covering compaction, security, session, workflow, release evidence, credentials, persistent bash, and updater control-plane decisions.

Initialization was explicit with `pnpm exec tsx apps/cli/src/bin.ts update-v2 --initialize --yes --json --root /tmp/dsh-u2-20260831-clean`. [`base.json`](../../../.upstream/base.json) records the accepted base and the source HEAD used for initialization; it creates no candidate.

## FRESH ANALYSIS

The post-initialization dry-run is recorded under integration `upstream-20260831142353-0a53fb55-b1b3456b`. It binds the integrated base and exact target and reports 17 custom-only commits, 1,313 upstream-only commits, 7,202 upstream changed files, 743 overlapping paths, 1,102 durable-schema paths, 407 public API paths, and 232 affected packages.

The candidate-attempt analysis is under integration `upstream-20260831142752-0a53fb55-f83d0bd2`. Its aggregate risk is `CRITICAL`, with 1,780 critical paths, 746 high-risk paths, and 506 paths requiring semantic review. Merge simulation is non-clean because the translation-pairing command reports 57 conflict paths; Git reports zero unresolved index paths because no candidate merge was attempted.

The analysis artifacts are [`delta.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/delta.json), [`risk.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/risk.json), [`impact.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/impact.json), and [`conflicts.json`](../../../.upstream/evidence/upstream-20260831142752-0a53fb55-f83d0bd2/conflicts/conflicts.json).

## DETERMINISTIC WAVES

The analyzer assigns all 6,942 path entries to the deterministic order W1 through W9. The wave record binds the source tuple, category counts, custom-overlap counts, protected-path counts, conflict paths, planned tests, evidence locations, dependency edges, and a blocked decision for every wave.

| Wave | Scope | Path entries | Custom overlap | Critical | Status |
|---|---|---:|---:|---:|---|
| W1 | tooling, build, dependencies | 412 | 69 | 58 | `BLOCKED` |
| W2 | types, contracts, schema | 221 | 32 | 72 | `BLOCKED` |
| W3 | providers, LLM | 58 | 7 | 52 | `BLOCKED` |
| W4 | session, persistence | 1,057 | 184 | 1,000 | `BLOCKED` |
| W5 | agent, tool runtime, security | 169 | 26 | 157 | `BLOCKED` |
| W6 | compaction | 46 | 19 | 46 | `BLOCKED` |
| W7 | workflow, subagents | 54 | 13 | 27 | `BLOCKED` |
| W8 | CLI, web | 1,529 | 102 | 161 | `BLOCKED` |
| W9 | docs, tests, release, other | 3,396 | 291 | 207 | `BLOCKED` |

No wave received an implicit `ours`, `theirs`, strategy override, semantic approval, or verification result. W4, W5, W6, W7, W8, and W9 contain the reported translation-pair conflict paths; the remaining waves are blocked by protected or high-risk findings before candidate construction.

## CANDIDATE RESULT

The real candidate command was `pnpm exec tsx apps/cli/src/bin.ts update-v2 --json --root /tmp/dsh-u2-20260831-clean`, where the default `update-v2` operation is `run`. Its CLI exit code is 8 and its durable status is `REJECTED` with message `critical or above-policy risk prevents automatic candidate creation`.

The rejected integration is `upstream-20260831142752-0a53fb55-f83d0bd2`. [`state.json`](../../../.upstream/state.json) has `status: REJECTED`, null candidate branch, null candidate worktree, null candidate merge commit, and null candidate commit. No candidate resources were created, and `master` was not touched.

The updater therefore stopped before candidate verification. The configured full profile contains 22 gates; none is represented as a candidate pass. The real source controls that did pass are separate: the focused updater and lifecycle matrix passed 17 tests, the post-init lifecycle run passed 6 tests, the clean control source passed 9 of 9 custom invariants, and the clean readiness control passed 5 of 5 tests.

The SAT-003 build, hygiene, doc-sync, missing-artifact, translation-pairing, and dirty-readiness findings remain scoped blockers. Their classification does not invalidate the base object or clean UPR control evidence, and it does prevent any claim that the candidate profile is green.

## RECOVERY AND ROLLBACK

The temporary-repository lifecycle run passes 6 tests. It exercises verified candidate promotion and exact rollback, failed-gate evidence retention and abort, lock ownership, control-plane replacement rejection, configured-source reinitialization, and large-history counting.

No real candidate was created, so a real U2 rollback is not applicable. The rollback drill proves the local recovery mechanism in a temporary repository; it does not prove a promoted U2 integration.

## ADVERSARIAL REVIEW

An independent read-only review was requested against the U2 specification and final evidence. Its findings and disposition are recorded in the final manifest before closure. Any Critical or High finding remains a blocker; a review cannot convert the rejected candidate into an eligible one.

## PROMOTION FENCE

Promotion was not attempted. No `--promote` operation, provider call, signing step, publication step, deployment step, or destructive cleanup was performed. The source branch `u2/foundation` is separate from the preserved `master` checkout.

`ELIGIBLE_FOR_PROMOTION` is intentionally absent. The durable decision is `NOT_ELIGIBLE_FOR_PROMOTION`, with `noPromotion: true` and explicit blockers in the final manifest.

## REQUIRED NEXT ACTION

An authorized follow-up must resolve the 57 translation-pair conflicts and the SAT-003 findings, review protected session, security, workflow, credential, provider, and control-plane changes wave by wave, rerun fresh analysis from the resulting clean source, construct a candidate in its owned worktree, run all 22 validation gates, and obtain a new adversarial review.

Until that evidence exists, retain the accepted base as local control-plane state, preserve the original dirty `master` checkout, and do not promote.
