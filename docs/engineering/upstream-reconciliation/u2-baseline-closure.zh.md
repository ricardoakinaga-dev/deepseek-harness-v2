# U2 baseline closure

[English](u2-baseline-closure.md) | 中文

此 reference 记录 isolated U2 source 的首次真实 upstream-reconciliation baseline。它在 base initialization 之前绑定 source identities、policy documents、dirty-checkout classification 和 clean control results。

## RESULT

Baseline 结果是 `BASELINE_CLOSED_WITH_SCOPED_FINDINGS`。原始 `master` checkout 保持不变，包含 236 个 dirty paths；其中 187 个属于 SAT-003 scoped，49 个是 generated outputs。isolated branch `u2/foundation` 在 custom commit `5aa0da8cceab0548f245408a9f31806a9bf40674` 上保持 clean。

该 classification 关闭所有已观察到的 U2 baseline results。它不表示 SAT-003 完成，不使完整 candidate profile 变绿，也不授权 promotion。

机器可读记录见 [`u2-baseline-closure.json`](../../../.upstream/evidence/u2-baseline-closure.json)。

## ISOLATION

原始 checkout 是 `/home/ricardo/Área de trabalho/deepseek-harness-v2` 的 `master`，位于 `3a7f0ca778b606b484fe2961d2a6ff764d17d201`，tree 为 `d9f68b27aa7d4c53aaf5167c5a74f0e29dfc1d70`，status hash 为 `aa1ee9d525807e6f3da255429242e50508fa8280df5afd1fdf3f32ea181d42a2`。没有对该 checkout 执行 reset、stash、cleanup 或 source mutation。

U2 source 是 `/tmp/dsh-u2-20260831-clean` 的 `u2/foundation`，位于 `5aa0da8cceab0548f245408a9f31806a9bf40674`，tree 为 `60644938320f18438befeeea0ae17ed71fbdb9bc`，status hash 为空。该 branch 包含 updater state-path relocation fix 及其 focused tests，不包含 dirty SAT-003 work。

## SOURCE TUPLE

配置的 upstream 是 [`ricardoakinaga-dev/deepseek-harness`](https://github.com/ricardoakinaga-dev/deepseek-harness) 的 `refs/heads/master`。live ref query 返回 target `0a53fb55bea101816fa226bb964ae2bed71c343b`。proposed analytical base 是 `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`；在此阶段 `.upstream/base.json` 没有 integrated commit。

Evidence 以 SHA-256 绑定 configuration、patch ledger、custom invariants、migrations 和 protected-path policy。其 digests 记录在 JSON artifact 中；任何 policy document 变化都必须重新记录。

## CLASSIFICATION

Dirty master findings 被分类为 `SAT003_SCOPED`，因为其 paths 和 signatures 属于单独保留的 SAT-003 work。它们仍然是 candidate verification 的可见 blockers。它们没有被静默当作 candidate results 接受，U2 evidence 也不依赖修改或导入这些 changes。

Updater path-portability defect 被分类为 `FIX_REQUIRED`，并已在 isolated branch 修复。只有在保留 configured integration identity 时，stale absolute paths 才会被接受并 normalized 到当前 checkout；无关的 absolute paths 仍然 invalid。Focused updater suite 通过 11 个 tests。

## CONTROL RESULTS

Clean isolated source 的 `pnpm run custom-invariants:check` 通过全部 9 个 configured invariants，`pnpm exec vitest run scripts/engineering/phase5-readiness.spec.ts` 通过 5 个 tests。这些是 control-plane results，不是 candidate verification。

Original dirty source 重现 SAT-003 readiness timeout signature。Canonical build 在 `@deepseek-ai/dsh-execution-result` 的 client bundle-purity check 失败；hygiene 通过 13 项中的 12 项并由 publint 失败；doc-sync 报告 missing artifacts、stale generated catalogs、translation pairing drift 和 README model-experience violation。Phase5 baseline command 捕获 host facts，但报告缺少 phase4 和 state-of-art evidence。

## ADMISSION

Baseline 足以从 isolated source 审计 proposed base，但不足以声称 verified candidate。每个 SAT-003 finding 及其 owner 和 candidate impact 都保留在 machine record 中。

下一份记录是 [`u2-base-audit.zh.md`](u2-base-audit.zh.md) 的 semantic base audit。该 baseline closure 不写入 integrated base。
