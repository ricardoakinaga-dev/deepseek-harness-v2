# 当前测试状态

[English](testing-current.md) | 中文

仓库区分 source-plane check 和 artifact-plane check，并让 evidence 与变更 surface 对应。[testing](../testing.zh.md) 中的 testing policy 要求 model-visible 或 product-visible behavior 使用 assembled keyless snapshot；package test 覆盖 focused contract 和 lifecycle path。

real provider suite 同时要求非空 `DEEPSEEK_API_KEY` 与 `DSH_REAL_PROVIDER_TESTS=1`；当前本地 Phase 3 run 有意不进行付费调用。Native Windows 和 macOS evidence 由各自 platform workflow 收集；在 Linux host 上没有 workflow result 时不可用。

当前本地 control 包括 `production-boundary:check` record validator、针对 Web initial entry 的 raw/gzip/Brotli budget 的 `quality:web-assets`、focused workflow projection coverage 和 state-of-the-art freshness gate。这些 control 验证已提供的 evidence，不会生成 provider、native、signing、soak 或 production evidence。
