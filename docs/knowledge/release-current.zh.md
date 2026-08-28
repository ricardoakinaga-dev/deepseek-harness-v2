# 当前发布状态

[English](release-current.md) | 中文

release tooling 负责 package version、packing、dependency notice、verification 和 packed-install check。state-of-the-art gate 把当前文档和被忽略的 evidence record 绑定到 checkout commit 与未忽略 worktree fingerprint；production-boundary baseline 还绑定到 measured host。

本地这次 run 没有已验证的 signing identity 或 production provenance attestation。SLSA 风格 provenance、artifact signature verification、backup 和 restore evidence、retention policy 以及 release promotion 仍不可用，直到对应的 external authority 和 implementation 被提供。

如果任意 required command 被 skipped、unavailable、stale 或 failed，诚实的本地分类仍保持为 `MVP`。有效的 evidence record 是 integrity 和 freshness control，不代表不可用的 platform 或 production environment 已通过。
