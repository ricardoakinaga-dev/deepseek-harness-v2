# Phase 3 原生平台资格验证

[English](05-cross-platform-qualification.md) | 中文

平台支持是由已执行的原生 lane 组成的矩阵，不能从 TypeScript 分支或 Wine 推断。当前仓库包含 Linux、Wine Windows、原生 Windows 和 macOS sandbox workflow，但证据必须按 lane、架构、runner image 和 commit 分别记录。

## 所需 lane

| Lane | 所需证明 | 当前本地状态 |
|---|---|---|
| Linux x64 | Build、sandbox、subprocess tree、session 持久化、workflow teardown、packed launch 和 hostile fixture | 当前主机可用，但仍须执行新鲜运行。 |
| Linux arm64 | 在发布目标上进行原生 build 和 packed smoke | 这台主机不可用。 |
| Windows x64 | 原生 Node、ACL runner、进程树、路径与换行行为以及 packed launch | 这台主机不可用；Wine 仅用于诊断。 |
| macOS arm64 | 原生 Node、Seatbelt、subprocess、PTY、持久化、packed launch 和 UI smoke | 这台主机不可用。 |
| macOS x64 | 发布支持范围内的原生兼容性和包／运行时 smoke | 这台主机不可用。 |

## 平台证据

每个 lane 记录 OS build、架构、Node 和 pnpm 版本、runner image、选定的 sandbox 机制、原生 binary checksum、命令结果、资源限制和跳过的测试。原生 lane 缺少隔离机制或拒绝 profile 时必须快速失败。通过 Linux 运行不能解除 Windows ACL、macOS Seatbelt、签名或 notarization 要求。

## CI 职责

CI 负责矩阵和发布 artifact 的关联。Pull request job 可以提供快速兼容性信号，而 release job 必须保留完整的原生 inventory。仿真和诊断 lane 必须单独标记，不能满足原生就绪声明。增加平台时，必须在同一改动中提供 builder of record、support-matrix 条目和 hostile 行为证据。
