# State-of-the-art 进展

[English](state-of-the-art-progress.md) | 中文

预发布树现在具备共享的 hardened egress transport、用于持久化 projection 和 telemetry 的集中式 redaction、fail-closed 的 bundle 与 skill admission metadata、有阶段限制的 gate 进程、确定性 snapshot harness，以及无需 boot 的 CLI status、doctor 和只读 inventory command。

Coverage gate 已对其配置选定的每个 instrumented source file 达到 100%；heavy compiler 和 subprocess suite 在单独的非 instrumented correctness lane 中运行。最终命令矩阵、测量、安全残余项和迁移要求记录在[final-audit.md](final-audit.zh.md)中。

仍需明确处理的 release 项包括 credentialed provider call、Windows 和 Wine 验证、面向不可信 plugin 的真实 process sandbox、由应用拥有的 live 和 mutating operation，以及 client chunk splitting；这些不在无 key 的 Linux 证据中。
