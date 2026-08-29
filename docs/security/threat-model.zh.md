# 威胁模型

[English](threat-model.md) | 中文

本文档定义 DeepSeek Harness 预发布版本的安全假设、受保护资产、攻击者控制的输入、已执行控制和剩余风险。它是限定于证据范围的模型；列出的控制本身不代表操作系统隔离或生产就绪。

## 信任假设

启动器主机、已认证的操作员以及选定 profile 所在的文件系统位置，在启动产品所需的范围内可信。模型输出、工具参数、Web 目标、插件包、工作流输入、子进程输出、持久化记录和 HTTP 请求在由所属能力验证前都不可信。Worker thread、Cordis 隔离作用域、VM 上下文或包边界都不被视为进程或操作系统安全边界。

## 资产与控制

| 资产 | 攻击者控制的入口 | 已执行控制 | 剩余风险 | 证据 |
| --- | --- | --- | --- | --- |
| 宿主进程和插件能力 | 动态插件代码、VM 回调、反射值 | Host runner 禁用 VM 字符串和 WebAssembly 代码生成，使用 VM realm 值的影子对象，保护回调参数，并应用能力审批 | `node:vm` 是协作式机制，不能阻止原生逃逸、拒绝服务或宿主进程受损 | Host-runner sandbox 和回调测试；未证明操作系统隔离 |
| 模型和工具执行 | 模型生成的工具名、参数和动态工具定义 | 工具 schema、能力 consumer、审批策略、资源限制和会话事件约束执行 | Prompt injection 仍可能请求允许的操作；策略质量和操作员决定仍在范围内 | 工具、审批和 agent-loop 测试 |
| 网络和内部服务 | 用户/模型 URL、重定向、DNS 响应 | 仅允许 HTTP(S)，过滤公共地址，验证 DNS 响应，同源重定向，并限制字节数和时间；URL 不得带凭据 | DNS rebinding、分类器遗漏、策略外 provider 路径和平台解析器行为仍需额外证据 | Web fetch 策略测试；未获授权时不运行实时网络 lane |
| 凭据 | 环境、凭据 provider、插件和模型请求 | 凭据引用与模型可见值分离；审批和 telemetry 脱敏保护常见秘密格式 | 持久化存储未加密；provider 特有泄漏、备份和自定义载荷格式需要端到端审查 | 凭据和 telemetry 测试 |
| 会话历史和导出 | HTTP 导出请求、CLI 路径、原始持久化文件 | 导出要求 agent/session 匹配并使用可信本地 carrier；删除协调退出和持久化删除；JSONL 与 SQLite 使用各自的原子机制 | 原始文件未加密；同进程 caller 和跨进程 JSONL writer 需要运维控制；原始导出属于敏感数据 | 会话导出/删除 focused 测试 |
| Telemetry | 任意事件字段和嵌套值 | telemetry 事件记录前执行递归、可处理循环的脱敏 | 启发式脱敏不能保证删除新型编码或任意二进制/文本字段中的秘密 | Session telemetry 脱敏测试 |
| 插件供应链 | 包元数据、安装来源、生命周期脚本 | manifest 依赖检查、包验证、checksum 证据、CycloneDX inventory、绑定 commit 的 provenance 和明确拒绝不安全操作 | Release record 不是加密签名；没有配置 signing identity、Rekor record、完整 SLSA/in-toto attestation 或独立 trust-root verification | Release evidence、supply-chain 测试和 workflow 检查 |
| 审批决定 | Pending request、浏览器/API caller、操作员响应 | 配置要求时 Host 执行必须审批，并在所属 runtime 内单次使用 request | 在声称可抵抗恶意多页面之前，审批身份必须绑定到已认证 connection/page | Runner 审批测试；connection 身份覆盖仍是缺口 |
| Workflow 和子进程资源 | Workflow 图、命令、环境值、子进程行为 | Worker 限制、环境清理、取消、子进程回收和有界 teardown | Worker thread 不是安全边界；资源耗尽和平台特有强制仍需主机证据 | Workflow、jobs 和 subprocess 测试 |

## 安全就绪

当前最强的声明是已执行测试在 Linux 主机上的正确性、默认网络和 telemetry 控制、有界的进程内生命周期操作、绑定 commit 的 artifact/SBOM/provenance record，以及在安全实现不可用时的明确拒绝。剩余风险阻止生产声明：协作式 VM 隔离、同源页面在审批 owner 上的竞争、未加密持久化数据、跨平台执行、带凭据 provider 行为和未签名供应链证据。

Phase 4 增加了经过测试的真实 process supervisor，具有显式 argv、environment 清理、有界 JSON IPC、cancellation、timeout 和 process-tree cleanup。它还不是 dynamic extension consumer，也不强制文件系统、网络或内存 policy，因此 hostile extension 隔离仍为 `PARTIAL`。Workflow control seam 现在建模 lease、generation fencing、checkpoint、有界 retry 和 unsafe-resume 拒绝，但在声称支持多进程 ownership 前，其 persistence adapter 必须提供原子条件替换。Data-evidence utility 会验证不含 secret 的 archive、完整性、staged restore 和 report-only retention；它不提供 encryption、key storage 或删除 authority。

[State-of-the-Art final audit](../engineering/state-of-the-art-final-audit.zh.md) 记录命令结果、跳过类别和 readiness 分类。控制或证据状态变化时必须同时更新这两个文档。
