# 跨平台缺口分析

[English](cross-platform-gap-analysis.md) | 中文

仓库包含平台专用 provider 和 CI lane，但可用证据并不对称。平台支持必须按实际执行的 lane 和 artifact 分别声明。

## 当前覆盖

Sandbox 和 shell provider 在 [`packages/sandbox`](../../../packages/sandbox/README.zh.md) 与 [`packages/shell`](../../../packages/shell/README.zh.md) 中选择 Linux、macOS、Windows、Wine 和 fallback 机制。原生 Windows 检查定义在 [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)，Wine 检查由 [`scripts/run-gates.ts`](../../../scripts/run-gates.ts) 选择。Python runtime artifact 在 [`python/sdk-runtime/platforms.json`](../../../python/sdk-runtime/platforms.json) 声明其矩阵。

当前主机是 Linux x64，使用经过验证的临时 Node 22.19.0/pnpm 11.7.0 工具链。本次运行没有原生 Windows 或 macOS 执行。根据独立 CI 审计，macOS serial lane 已禁用，Windows-native lane 独立于必需 aggregate。

## 边界风险

路径规范化、环境清理、信号传递、进程树终止、文件权限、临时目录、可执行文件解析和换行符都有平台特定故障。Wine 不能证明原生 Windows ACL、job object、控制台信号或可执行行为。Linux build 不能证明 macOS 部署目标或 notarization 路径。

[`apps/cli/src/doctor.ts`](../../../apps/cli/src/doctor.ts) 现在提供无启动的 doctor 报告，检查主机/运行时事实、可写 Harness home、profile 文件、manifest 健康、patch/workspace 存在性和不读取凭据的 provider 可用性警告。它不会执行 provider 请求、检查秘密值或认证平台 lane，因此该报告是本地诊断，不是跨平台证明。

## 验收标准

每个支持的平台都需要可运行的 smoke 路径，覆盖 profile boot、session persistence、shell/subprocess 取消、文件系统策略、worker teardown、SDK transport 和 built artifact 启动。报告必须包括 OS 版本、架构、Node/Python 版本、选定 backend、测试 commit 和跳过条件。

不支持的组合必须在配置或 doctor 阶段大声失败。CI release evidence 必须区分原生 lane 和仿真，并且没有对应 lane 和 checksum 时不能发布平台 artifact。
