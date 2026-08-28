# Production-readiness audit baseline

English | [中文](audit-baseline.zh.md)

This baseline was captured on 2026-08-25 in `/home/ricardo/deepseek-harness` from commit `b150a551b8`, with the four pre-existing untracked audit files preserved. The host default Node was 18; the repository-required isolated toolchain was Node 22.19.0 with pnpm 11.7.0 on Linux x86_64, 4 CPUs, and approximately 15 GiB RAM. No `DEEPSEEK_API_KEY` was present, so real-provider suites followed their documented keyless skip policy.

| Command | Result | Evidence |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | pass | 2.65 s; arm64 optional-package warning on x64 |
| `pnpm run doc-sync` | pass | 28/28; 6:02.92 |
| `pnpm run typecheck` | pass | 0:57.69 |
| `pnpm run lint` | pass | 2:56.79 |
| `pnpm run build` | pass with chunk warning | 1:33.84; `vendor` 744.87 KB and `cpp` 637.59 KB |
| `pnpm run hygiene` | fail | 12/13; two stale `rescope-vendor` exact edits |
| `pnpm run test` | fail | 862 files pass, 1 fails; 14,592 tests pass, 114 skipped |
| `pnpm run test:e2e` | fail | 31 files pass, 1 fails; headless second-interrupt test exits 124 |
| `pnpm run test:snapshot` | fail | 122 pass, 4 fail; SQLite warning leakage and one loader-smoke timeout |
| `DSH_COVERAGE_PARTITIONS=4 pnpm run test:coverage:partitioned` | running at capture | concurrent shards exposed independent failures and had no coordinator deadline |

The raw command output and `/usr/bin/time -v` records are under the ignored `artifacts/engineering/baseline/` directory. The baseline is evidence, not a release claim. Warning classes observed in passing commands include SQLite experimental warnings, `vite-tsconfig-paths` warnings, repeated process listener warnings, and a Vite chunk-size warning; each must either be eliminated or classified before release.

The first implementation priorities are fail-closed HTTP egress, bounded process and test lifecycle phases, deterministic coverage ownership, and repair of the rescope hygiene invariant. CLI inventory and observability work follows those integrity fixes.
