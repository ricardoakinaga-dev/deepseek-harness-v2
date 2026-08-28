# Agent Note：为 pending import 加入 loader entry 生命周期栅栏

Status: implemented

[English](2026-08-28-loader-pending-import-fence.md) | 中文

## 问题

Loader entry 的创建可能等待模块的 top-level import。如果 import 仍在等待时 tree 被 dispose，之前 entry 会没有 fiber，但 import continuation 仍可能在 dispose 之后注册并启动 plugin。

## 决定

每个 loader entry 持有一个 lifecycle generation。`init()` 在 import 前捕获 generation；dispose 会推进它，而 import continuation 会在 context patching 前以及 registry mounting 前检查 generation。过期 continuation 不启动 plugin，并由 owning tree 通过既有的 admission error 报告已删除的 entry。Entry disposal 还会在释放 carrier fiber 前停止其 nested tree。

## 验证

Loader suite 挂起一个真实的 top-level-await plugin import，在释放 import 前停止 loader root，并断言 creation reject、plugin 从未 apply 且没有 late registration。其余 loader lifecycle suite 也通过。

## 考虑过的替代方案

**取消 module import。** 否决：ECMAScript module evaluation 没有通用的 cancellation primitive，loader 不应为任意 package 伪造一个。

**只在 import 后检查 fiber 是否存在。** 否决：new entry 可能在分配 fiber 前就被 dispose；generation 即使没有 fiber 也能记录 dispose 事件。

**让 pending import 完成后再 dispose。** 否决：从 tree 移除的 entry 不得在 owner 停止后获得 service 或运行 plugin effect。

## 后果

Pending import 仍可能在 host resolve 它之前消耗 module-loader 工作，但过期 continuation 不能 mount plugin，也不能重新引入已 dispose 的 entry。该 fence 保护 lifecycle ownership，不取消任意用户 module evaluation。
