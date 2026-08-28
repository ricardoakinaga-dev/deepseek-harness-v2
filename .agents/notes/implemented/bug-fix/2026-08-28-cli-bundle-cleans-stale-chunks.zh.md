# Agent Note：清理 CLI bundle 的过期 chunk，同时保留编译输入

Status: implemented

[English](2026-08-28-cli-bundle-cleans-stale-chunks.md) | 中文

## 问题

CLI package 从 `lib/types` 读取入口图，并直接从 `lib` 发布 JavaScript。禁用 `tsdown` 清理会让旧构建的带哈希 chunk 留在发布目录中。

## 决策

将 CLI 的 `tsdown` 入口配置为在写入新 bundle 前只清理 `lib/*.js` 和 `lib/*.map`。保留编译器生成的 `lib/types` 图和 TypeScript 构建元数据，同时移除过期的发布 chunk。

## 验证

CLI bundle 构建报告在移除 37 个过期文件后留下预期的 11 个当前 JavaScript 文件；构建产物测试仍是该 package payload 的发布冒烟测试。

## 影响

CLI package 不会再在多次构建之间积累过期的 JavaScript 或 source map。若未来修改编译器输出目录，必须同时更新清理 glob 和 `tsdown` 入口。

## 曾考虑的替代方案

- **清理整个 `lib` 目录**：否决，因为 TypeScript 构建会在 `tsdown` 运行前把 `lib/types` 入口图和构建元数据写入该目录。
- **保留过期 chunk，交给 package 使用方选择当前入口**：否决，因为过期发布文件仍属于 package payload，可能被过时或含义不明确的导入加载。
