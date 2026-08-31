# U2 baseline closure

English | [中文](u2-baseline-closure.zh.md)

This reference records the first real upstream-reconciliation baseline for the isolated U2 source. It binds the source identities, policy documents, dirty-checkout classification, and clean control results before base initialization.

## RESULT

The baseline is `BASELINE_CLOSED_WITH_SCOPED_FINDINGS`. The original `master` checkout remains untouched with 236 dirty paths; 187 paths are SAT-003 scoped and 49 are generated outputs. The isolated branch `u2/foundation` is clean at custom commit `5aa0da8cceab0548f245408a9f31806a9bf40674`.

The classification closes every observed U2 baseline result. It does not declare SAT-003 complete, does not make the full candidate profile green, and does not authorize promotion.

The machine-readable record is [`u2-baseline-closure.json`](../../../.upstream/evidence/u2-baseline-closure.json).

## ISOLATION

The original checkout is `/home/ricardo/Área de trabalho/deepseek-harness-v2` on `master` at `3a7f0ca778b606b484fe2961d2a6ff764d17d201`, with tree `d9f68b27aa7d4c53aaf5167c5a74f0e29dfc1d70` and status hash `aa1ee9d525807e6f3da255429242e50508fa8280df5afd1fdf3f32ea181d42a2`. No reset, stash, cleanup, or source mutation was applied to that checkout.

The U2 source is `/tmp/dsh-u2-20260831-clean` on `u2/foundation` at `5aa0da8cceab0548f245408a9f31806a9bf40674`, with tree `60644938320f18438befeeea0ae17ed71fbdb9bc` and an empty-status hash. The branch contains the updater state-path relocation fix and its focused tests; it does not contain the dirty SAT-003 work.

## SOURCE TUPLE

The configured upstream is [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness) at `refs/heads/master`. A live ref query returned target `0a53fb55bea101816fa226bb964ae2bed71c343b`. The proposed analytical base is `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`; `.upstream/base.json` has no integrated commit at this stage.

The evidence binds the configuration, patch ledger, custom invariants, migrations, and protected-path policy by SHA-256. Their digests are recorded in the JSON artifact and must be re-recorded if any policy document changes.

## CLASSIFICATION

The dirty master findings are `SAT003_SCOPED` because their paths and signatures belong to the separately preserved SAT-003 work. They remain visible blockers for candidate verification. They are not silently accepted as candidate results, and no U2 evidence depends on mutating or importing them.

The updater path-portability defect is classified `FIX_REQUIRED` and is fixed on the isolated branch. Stale absolute paths are accepted only when they retain the configured integration identity and are normalized to the active checkout; unrelated absolute paths remain invalid. The focused updater suite passes 11 tests.

## CONTROL RESULTS

The clean isolated source passes `pnpm run custom-invariants:check` with all 9 configured invariants and passes `pnpm exec vitest run scripts/engineering/phase5-readiness.spec.ts` with 5 of 5 tests. These are control-plane results, not candidate verification.

The original dirty source reproduces the SAT-003 readiness timeout signature. The canonical build fails the client bundle-purity check for `@deepseek-ai/dsh-execution-result`; hygiene reports 12 of 13 checks passed with publint failing; and doc-sync reports missing artifacts, stale generated catalogs, translation pairing drift, and a README model-experience violation. The phase5 baseline command captures host facts but reports missing phase4 and state-of-art evidence.

## ADMISSION

The baseline is sufficient to audit the proposed base from the isolated source. It is not sufficient to claim a verified candidate. Every SAT-003 finding remains attached to its owner and candidate impact in the machine record.

The next record is the semantic base audit at [`u2-base-audit.md`](u2-base-audit.md). No integrated base is written by this baseline closure.
