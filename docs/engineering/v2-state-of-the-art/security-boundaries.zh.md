# 安全边界

[English](security-boundaries.md) | 中文

本文档是当前安全侦察，不是威胁模型批准。规范假设和剩余风险登记在[威胁模型](../../security/threat-model.zh.md)中；本文记录执行位置和证明缺口。

## 信任区域

启动器和 profile loader 处理用户控制的 profile 补丁、包元数据、命令行参数和环境值。模型输出与工具参数经过独立的不可信数据路径。外部插件、工作流脚本、子 agent、子进程、Web 目标、凭据 provider 和导出文件都需要各自的边界，不能继承宿主进程的信任。

相关控制分布在 [`packages/sandbox`](../../../packages/sandbox/README.zh.md)、[`packages/fs`](../../../packages/fs/README.zh.md)、[`packages/subprocess`](../../../packages/subprocess/README.zh.md)、[`packages/web`](../../../packages/web/README.zh.md)、[`packages/credentials`](../../../packages/credentials/README.zh.md) 和 [`packages/extensions`](../../../packages/extensions/README.zh.md)。Workflow worker 会清理环境变量并施加资源限制，但 workflow 文档明确说明 worker thread 不是安全边界。

## 已有保护

文件系统和子进程 provider 在执行前应用策略。Sandbox provider 在可用平台上覆盖平台机制。凭据存储保存引用，并把授权与模型可见值分开。Telemetry 有脱敏测试。Workflow 和 worker 测试覆盖取消、worker 死亡、子资源回收、结果序列化和环境凭据清理。

Web search 测试拒绝 DeepSeek Web provider 的重定向。LLM chat 和 Files API 路径仍需要单独审计重定向、目标、超时和响应大小策略。一个 provider 的单元测试通过，不代表所有 provider 都有 egress 策略。

## 关键证明缺口

Cordis `isolate` 作用域和 worker thread 不能证明任意插件具有进程或操作系统隔离。生产声明需要明确的执行机制、准入策略、崩溃隔离测试、资源限制，以及证明凭据和宿主文件不可访问。

Prompt injection 抵抗、自修改授权、秘密投影/导出/删除策略、持久化加密和备份机密性需要在模型、文件、进程和 wire 边界上的端到端测试。[威胁模型](../../security/threat-model.zh.md)记录这些剩余风险，[final audit](../state-of-the-art-final-audit.zh.md)记录其证据状态。

本文不作带凭据 provider 或跨平台声明。此类证据需要明确的实时测试开关以及相应操作员或平台授权。
