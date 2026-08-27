# Agent Note: Read-only profile status command

Status: implemented

[English](2026-08-26-read-only-profile-status.md) | 中文

## Problem

Profile 启动器拥有组合后的插件树和 profile manifest，但 CLI 没有一种无需启动应用界面即可检查该组合的机器可读方式。将 profile 启动流程复用于诊断，可能初始化随附 profile、改写根配置、修复模块链接并激活无关的提供方。

## Decision

`dsh status --profile <name>` 是不启动配置树的只读诊断命令。它通过现有 app-boot 辅助函数解析 profile 目录、manifest、Bundle patch 层、profile patch 和 home patch，然后从 `composeEntries` 的结果投影生效的非 group 配置行。

缺失的随附 `web` 或 `headless` profile 会从其模板检查，但不会创建 profile 目录。缺失的自定义 profile 会使用现有的 `dsh plugin` 创建提示失败。该命令从不调用 `prepareProfile`、启动 Loader、写入 `cordis.yml`、修改 manifest 或 patch，或修复模块后备目录。

人类输出使用稳定标签并保留组合顺序。JSON 输出包含 `schemaVersion: 1`，并公开 profile 位置、初始化来源、manifest 与 patch 是否存在、Bundle 名称，以及带有 `id`、`module` 和 `enabled` 字段的条目。这些条目表示读取时的已配置组合；实时 Fiber 阶段和运行时服务状态不属于此 slice。

## Alternatives considered

**启动临时 profile 树：**拒绝，因为插件激活可能执行提供方 effect，并不能为 status 命令提供更强的只读保证。

**返回现有 configuration dump：**拒绝，因为 dump 面向 YAML，包含实现细节和求值状态注意事项，而且没有供脚本使用的稳定版本化 JSON 投影。

## Consequences

该命令提供确定性的配置诊断，可在创建 profile 前安全运行，也适合自动化。它不会回答当前运行进程是否拥有 active 或 failed Fiber；后续运行时检查界面可以消费现有 Host inventory service，而无需改变这个静态 schema。

Focused verification 覆盖参数路由、人类文本与 JSON 渲染、不创建目录的模板检查、已配置 profile 与 home patch 组合、缺失自定义 profile 以及 CLI project typecheck。
