# Agent Note: Re-anchor owned reconciliation state paths to the active worktree

Status: implemented

[English](2026-08-31-upstream-state-path-relocation.md) | 中文

## Problem

Reconciliation state records store absolute paths for evidence and candidate worktrees. A record copied through a Git worktree or checkout can retain the path of its source checkout, even though the controlled directories belong to the active repository root.

## Decision

状态加载接受当前仓库生成的精确路径。如果来自另一个 checkout 的绝对路径经过规范化后以配置的受管理目录名和当前 integration identifier 结尾，也接受该路径。加载后的状态会在任何 evidence 或 candidate 操作使用前，在内存中改写为当前仓库路径。不符合配置的受管理目录名和 integration identifier 的路径会被拒绝。

## Consequences

复制到其他 worktree 的已提交状态可以被检查，同时保留所有权检查。Updater 仍不会跟随任意持久化的 evidence 或 candidate path：被接受的 relocated 值会替换为当前配置目录下的路径，无关的绝对路径会验证失败。状态写入器继续为当前 checkout 写入绝对路径。

## Alternatives considered

**要求精确的绝对路径。** 这会保留更窄的验证规则，但 checkout 或 worktree 移动后，有效状态将无法使用。

**信任所有绝对路径。** 这会允许持久化状态把读取和清理导向配置的 updater 目录之外。

**把持久化格式改为仓库相对路径。** 这需要格式迁移，而且没有兼容读取器就无法处理已有记录。
