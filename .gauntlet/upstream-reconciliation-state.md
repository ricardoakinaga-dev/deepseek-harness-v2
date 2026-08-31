# UPR-001 Gauntlet state

Quality bar: `.agent/plans/upstream-reconciliation.md` (UPR-BASE through UPR-REG).

Current phase: UNDERSTAND/LOCATE, PLAN, BUILD, VERIFY, and FINAL_GAUNTLET are complete at the repository-local scope; STOP is blocked on base review and a clean authorized checkout, so the first real reconciliation remains intentionally non-promoting.

Artifact scope: upstream reconciliation package, `.upstream/` state/evidence, `dsh update-v2` CLI, focused tests, docs, and Agent Note. SAT-003 files and evidence are out of scope and must remain intact.

Independent criticism: three initial read-only scouts and a fresh adversarial reviewer completed for CLI integration, Git/worktree/evidence patterns, security, architecture, promotion, rollback, and candidate validation. The material findings were fixed or recorded as explicit residual limits, then retested; the subsequent audit added status facts, full-profile gate selection, deterministic waves, and cache binding.

First real reconciliation: the configured upstream URL/ref resolved to `0a53fb55bea101816fa226bb964ae2bed71c343b` from `https://github.com/ricardoakinaga-dev/deepseek-harness.git`; custom HEAD is `0031f8902e21fa8cca8ff2b63c4aed44a7ee730a`, the analytical common ancestor is `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`, and the relationship is 10 custom-only versus 1,313 upstream-only commits with 563 overlapping paths. The integrated base remains null, risk is CRITICAL, and no candidate or promotion was created.

Current known gate result: `pnpm run custom-invariants:check` has eight passing entries and a visible `READINESS-001` failure because the existing readiness test exceeds its internal five-second timeout in the dirty checkout.

Final verification: the focused 27-test matrix, package and CLI typecheck, focused lint, host artifact build, built-package invariant smoke, export JSDoc, package README, Markdown wrapping, Agent Note, document-budget, and named changed-pair translation checks passed. The full `hygiene` gate failed on an unrelated client-package peer-dependency declaration. The full documentation gate retains pre-existing session type-equivalence, catalog, doc-typecheck, and SAT-003 translation-pairing failures; the full `build:lib:host` path still has the unrelated SAT-003 quality test type error, while the direct host artifact build passes.

Required reconciliation reports are [`first-reconciliation.md`](../docs/engineering/upstream-reconciliation/first-reconciliation.md), [`final-audit.md`](../docs/engineering/upstream-reconciliation/final-audit.md), and the operator references under [`docs/upstream-integration/`](../docs/upstream-integration/README.md). The current evidence directory is `upstream-20260831022802-0a53fb55-d7c35178` and includes `delta.md`.

Stop conditions: dirty-worktree mutation, guessed base, implicit `master` update, shell-interpolated Git input, critical protected-path auto-resolution, unbound/stale evidence, missing gate treated as pass, or promotion without explicit confirmation.
