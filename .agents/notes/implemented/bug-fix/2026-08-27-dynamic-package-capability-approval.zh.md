# Agent Note: Gate dynamic package capabilities and host invocation ownership

Status: implemented

[English](2026-08-27-dynamic-package-capability-approval.md) | 中文

## 问题

动态 Cordis 代码可以在 Host 进程中执行模型编写的 JavaScript，也可以请求浏览器页面加载 Client 半。此前只有 Host 半的定义会绕过请求与批准流程；而 Client 的 `host.call` 只标识 Plugin 和 activation，因此只要取得这些不透明标识，另一个 Agent 作用域的调用者就可能访问存活的 handler。

## 决策

模型发起的仅 Host activation 使用与带 Client 半 activation 相同的批准请求。`allowUnapprovedHostRuns` 默认值为 `false`，仅用于明确配置的可信兼容路径或确定性 fixture。请求携带 `hasClientHalf`，所以浏览器页面可以批准仅 Host activation，而不会获取不存在的 Client 源码；直接用户 run 本身仍是授权。

`invoke` Remote 方法按 Agent 作用域执行。浏览器 runner 转发加载半所属的 Agent 身份，Host 在比较 activation id 或分发 handler 前检查 registry ownership。跨 Agent 调用返回类型化的 `not-owned` 拒绝，绝不执行 handler。动态 Host 和 Client guard 还会拒绝对未声明敏感 harness 服务的访问；普通可选服务读取保留原有的教学行为。

## 曾考虑的替代方案

**仅在存在 Client 半时要求批准。** 否决，因为 Host 代码即使没有浏览器贡献也会使用进程能力；没有 Client 半并不代表更低风险的执行模式。

**只用 Plugin 和 run 标识授权 invocation。** 否决，因为这些标识只能定位进程内记录，不能证明请求 Agent 拥有该记录。

**移除所有可信的仅 Host 启动路径。** 否决，因为明确组合的本地 fixture 和非模型兼容调用者需要可见的 opt-in，而模型默认路径仍保持 fail-closed。

## 后果

动态包 activation 现在可以一直等待用户决定；既有可信示例必须声明兼容 opt-in。浏览器侧 host call 会通过 Remote API 携带一个额外的作用域身份。Ownership 失败可见，并向包作者说明被拒绝的内容，不会泄露其他 Agent 的 handler 结果。这仍是进程内能力中介；`node:vm` 与 Cordis 作用域系统都不是独立的操作系统安全边界。

VM 同时禁用了字符串和 WebAssembly 代码生成，并使用 sandbox realm 的 membrane 保护 host 可调用对象、服务代理和返回对象。这会关闭从 VM 全局变量、harness helper、context façade 以及注入服务方法经过普通 `constructor` 逃逸的路径，但不会把进程内 VM 执行变成进程或操作系统隔离。

## 验证

Host 与 Client runner 的 focused suite 覆盖仅 Host 包的批准、无 Client 的批准路径、未声明敏感服务的拒绝、跨 Agent invocation 拒绝、stale run、handler 失败，以及既有加载和 teardown 生命周期。签名变更后必须重新生成 Remote 与 inspection catalog。
