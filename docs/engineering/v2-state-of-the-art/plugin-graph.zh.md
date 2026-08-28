# 插件图

[English](plugin-graph.md) | 中文

本文档映射仓库中可见的插件和 bundle 角色。不根据包名或配置行推断信任或隔离。

## 节点与边

Cordis 提供上下文、生命周期、事件和 effect 边。[`packages/boot/app-boot`](../../../packages/boot/app-boot/README.zh.md) 解析 profile 元数据并挂载有序补丁层。[`packages/bundle/base`](../../../packages/bundle/base/README.zh.md) 是共享组合层；[`packages/bundle/web-app`](../../../packages/bundle/web-app/README.zh.md) 和 [`packages/bundle/headless`](../../../packages/bundle/headless/README.zh.md) 添加应用消费者。

核心节点提供 session、system prompt、tools、agent 和 agent-loop 服务。能力节点提供 LLM、文件系统、子进程、shell、terminal、LSP、Web、credentials、approval、sandbox、workflow、jobs 和 subagent 接缝。包组权威清单位于 [`packages/README.zh.md`](../../../packages/README.zh.md)。

Profile bundle 是配置行和代码的分发单元。profile 自己的补丁、home 补丁和命令行覆盖层仍是更高层。Agent preset 组合会话级 provider 集合，与 profile 不同，通过 [`packages/preset/agent-presets`](../../../packages/preset/agent-presets/README.zh.md) 解析。

## 生命周期规则

每次注册都使用 `ctx.effect()` 或 `ctx.on()` 并返回 disposer。Fiber 释放必须移除该 fiber 所拥有的服务、事件监听器、工具、提示词部分和 worker 资源。不拒绝或替换请求的 waterfall listener 必须调用 `next()`。

preset 行上的 `isolate` realm 控制 Cordis 注册范围，不代表操作系统隔离。[`packages/workflow/workflow/README.zh.md`](../../../packages/workflow/workflow/README.zh.md) 明确说明 worker thread 不是安全边界。

## 具体缺口

仓库没有记录外部插件受信范围、运行进程或可访问资源的图。Profile 插件管理有受保护的 pnpm escape hatch，但包安装仍由操作员信任；因此包安装策略和运行时准入需要分开的 supply-chain 与审计证据。

重复 preset generation、动态插件重载、worker 崩溃和部分启动需要生命周期测试，证明 disposer 归属以及没有残留注册。包存在或 Cordis 配置行本身不足以证明这些关系。
