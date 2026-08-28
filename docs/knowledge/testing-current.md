# Current testing

English | [中文](testing-current.zh.md)

The repository separates source-plane checks from artifact-plane checks and matches evidence to the changed surface. The testing policy in [testing](../testing.md) requires assembled keyless snapshots for model- or product-visible behavior, while package tests cover focused contracts and lifecycle paths.

Real provider suites require both a non-blank `DEEPSEEK_API_KEY` and `DSH_REAL_PROVIDER_TESTS=1`; the local Phase 3 run intentionally makes no paid calls. Native Windows and macOS evidence is collected by their platform workflows and is unavailable on this Linux host unless a workflow result is supplied.

The current local controls include the `production-boundary:check` record validator, `quality:web-assets` raw/gzip/Brotli budgets for initial Web entries, focused workflow projection coverage, and the state-of-the-art freshness gate. These controls validate supplied evidence; they do not manufacture provider, native, signing, soak, or production evidence.
