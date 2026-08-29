# Agent Note: 扩展与 skill 的准入元数据

Status: implemented

[English](2026-08-26-extension-admission.md) | 中文

## Problem

Profile bundle 和本地 skill 没有共同的信任、能力、完整性、隔离或冲突声明。Profile 可以选择一个没有外部完整性决策的包，本地 instruction 文件也可以默认进入模型目录。

## Decision

`@deepseek-ai/dsh-extension-security` 负责封闭 schema、策略解析器、确定性的 SHA-256 目录摘要、路径包含检查和外部 pin 比较。Workspace bundle 声明 `dsh.bundle.security`；静态 config gate 和 profile loader 都必须要求它。安装所有者的 bundle 必须声明 `system` 信任并使用受支持的 `in-process` 隔离。Profile-local bundle 声明 `user` 信任，并要求策略 allow-list 与精确的包摘要 pin。Profile loader 仍拒绝声明的 process 隔离，因为它没有 profile process provider；direct Linux host-runner consumer 记录在[Phase 5 Linux evidence note](2026-08-29-phase5-linux-evidence.zh.md)中。

文件系统 skill 使用相同的 schema 词汇，并声明 `skill-directory` 完整性、`data-only` 隔离、仅有 `instructions` 能力和无宿主权限。Bundled skill 声明 `system` 信任，并在加载前再次校验目录摘要。本地 skill 默认是不可信且仅供用户调用；必须显式设置 frontmatter 才能向模型暴露。

## Alternatives considered

**把包的物理位置当作充分信任。** 拒绝，因为 profile-local 与 installation-owned 的解析可能经过 symlink 和包管理器布局；解析来源必须与声明的信任一致，user 来源仍需要外部 pin。

**在没有执行运行时的情况下接受 `process` 元数据。** 拒绝，因为标签不能隔离 JavaScript。在 worker 或 subprocess 执行拥有权限范围前，准入必须失败。

**默认允许本地 skill 进入模型目录。** 拒绝，因为 Markdown 即使不能执行宿主操作，仍是不可信指令输入；显式选择加入可以让默认模型界面避开 prompt injection。

## Consequences

新 bundle 必须携带安全元数据，user profile bundle 必须固定摘要。准入层可以检测替换和声明的兼容性冲突，但不会降低已准入 in-process 代码的权限。Skill 是 data-only，bundled skill 在发现和加载之间发生变化时会被检测。
