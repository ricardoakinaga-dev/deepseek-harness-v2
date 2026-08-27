# Agent Note: 无启动的 CLI doctor

Status: implemented

[English](2026-08-26-cli-doctor.md) | 中文

## 问题

启动器已经提供 profile status，但没有一个安全命令可以同时检查运行时前置条件、产物准备情况和 profile 组合错误。为了得到这些信息而启动 profile，可能会在真正失败之前创建文件或激活 provider。

## 决策

`dsh doctor` 运行在无需启动的启动器平面。它检查受支持的 Node 运行时、pnpm 可用性、符号化 Harness home、构建后的启动器产物，以及通过现有 status 投影检查可选的 profile。它不会创建 home、初始化 profile、修复模块链接、求值 `!!js`、加载 Cordis 或启动 provider。

报告包含 `schemaVersion: 1`、稳定的 check id、`pass`／`warn`／`fail` 状态、安全消息和可选修复说明。警告仅供参考；不受支持的 Node 版本和 profile 组合失败会返回退出码 1。人类输出与 JSON 使用相同的稳定字段，home 使用符号表示，从而避免在报告中不必要地暴露机器路径。

## 曾考虑的替代方案

**启动临时 profile 并检查 live service：** 拒绝，因为激活 provider 会产生副作用，不能保证诊断是只读的。

**将所有缺失前置条件都视为 fatal：** 拒绝，因为首次使用时尚不存在的 home 和源码开发时缺失的生产产物属于可操作警告，而不受支持的运行时属于硬失败。

**返回原始命令和文件系统错误：** 拒绝，因为诊断应保持稳定，且不应将任意配置值或机器路径回显到机器可读报告中。

## 后果

运维人员可以在启动前运行 `dsh doctor --profile <name> --format json`，区分提示性的设置工作与组合失败。该命令不检查正在运行的进程、持久 session 记录、provider 凭据或实时 Fiber 阶段；这些内容需要另一个有明确所有权模型的运行时 inventory surface。

确定性验证覆盖参数路由、check 收集、人类／JSON 渲染、源码 CLI 执行和 CLI 项目 typecheck。
