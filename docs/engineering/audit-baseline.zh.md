# 生产就绪审计基线

[English](audit-baseline.md) | 中文

本基线于 2026-08-25 在 `/home/ricardo/deepseek-harness` 中从提交 `b150a551b8` 采集，并保留了开始时已有的四个未跟踪审计文件。主机默认 Node 为 18；仓库要求的隔离工具链是 Node 22.19.0 与 pnpm 11.7.0，运行于 Linux x86_64、4 个 CPU 和约 15 GiB 内存。环境中没有 `DEEPSEEK_API_KEY`，因此真实提供方测试遵循文档规定的无密钥跳过策略。

| 命令 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 通过 | 2.65 秒；x64 上出现 arm64 可选包警告 |
| `pnpm run doc-sync` | 通过 | 28/28；6:02.92 |
| `pnpm run typecheck` | 通过 | 0:57.69 |
| `pnpm run lint` | 通过 | 2:56.79 |
| `pnpm run build` | 带 chunk 警告通过 | 1:33.84；`vendor` 744.87 KB、`cpp` 637.59 KB |
| `pnpm run hygiene` | 失败 | 12/13；两个过时的 `rescope-vendor` 精确编辑 |
| `pnpm run test` | 失败 | 862 个文件通过、1 个失败；14,592 个测试通过、114 个跳过 |
| `pnpm run test:e2e` | 失败 | 31 个文件通过、1 个失败；headless 双中断测试退出 124 |
| `pnpm run test:snapshot` | 失败 | 122 个通过、4 个失败；SQLite 警告泄漏及一个 loader-smoke 超时 |
| `DSH_COVERAGE_PARTITIONS=4 pnpm run test:coverage:partitioned` | 采集时仍在运行 | 并发分片暴露了独立失败，且协调器没有截止期限 |

原始命令输出和 `/usr/bin/time -v` 记录位于被忽略的 `artifacts/engineering/baseline/` 目录。基线是证据，不是发布声明。通过命令中观察到的警告类别包括 SQLite 实验性警告、`vite-tsconfig-paths` 警告、重复的进程监听器警告和 Vite chunk 大小警告；发布前必须消除或分类每一类警告。

第一批实现优先处理 fail-closed HTTP 出口、受限的进程和测试生命周期、确定性的 coverage 所有权，以及 rescope hygiene 不变式的修复。CLI inventory 和可观测性工作随后进行。
