# Agent Note: Boot-free doctor command

Status: implemented

[English](2026-08-27-boot-free-doctor-command.md) | 中文

## Problem

启动器提供 profile boot 和插件转发，但操作员没有只读方式判断 Node runtime、harness home 或 profile manifest 是否可用。配置 preparation 可能初始化或修复文件，因此不能把它作为诊断来使用，否则检查会修改用户状态。

## Decision

`dsh doctor` 是启动器拥有的、无需 boot 的诊断模式，实现位于 [`apps/cli/src/doctor.ts`](../../../../apps/cli/src/doctor.ts)。它只读取主机事实、符号化 home 选择以及明确请求的 profile 目录和 manifest 文件。它不调用 profile initialization，不加载 Cordis 配置，不执行插件代码，不探测 provider，也不读取 API key 值。

报告有版本化 JSON 形式，包含稳定 check id、severity、安全 detail、remediation、主机事实、可选 profile 事实和 summary count。人类输出由同一报告生成。错误返回退出码 1；warning 返回 0，除非提供 `--strict`。缺失的 shipped-template profile 是 warning，因为普通 profile 命令可以初始化它；缺失的 custom profile 是 error。

## Alternatives considered

**启动选定 profile 并检查实时服务。** 这可以暴露 provider 可用性，但会执行任意配置并继承 profile 副作用。对于首要保证是不变更的诊断路径，该方案被拒绝。

**复用 `--dump-config`。** Config dump 已经共享组合代码，但 profile preparation 会写入 loader anchor 并修复 module fallback。除非改变 dump 的既有 boot 契约，否则它不能满足只读诊断契约。

**放入新的中心 runtime service。** Service 需要启动 tree，并会建立一个跨包的特权控制面。启动器拥有的报告把只读文件检查保持在本地，并将 runtime introspection 留给现有插件消费者。

## Consequences

该命令可以在 profile 启动前报告 runtime 和 profile 文件健康状况，包括 profile 已损坏的情况。它有意不能认证实时 provider 凭据、插件行为、sandbox enforcement 或跨平台支持；这些需要各自明确的执行 lane。报告省略绝对 home 路径，但保留明确检查的 profile 路径以便本地修复。

## Testing

Argument 测试覆盖 routing、JSON/strict/profile 选项和 parent-option rejection。Doctor 测试覆盖缺失 home、无需初始化的现有 profile、错误名称、错误 manifest 以及 warning/error 分类。Source 和 built launcher 路径仍由现有 CLI gate 覆盖。
