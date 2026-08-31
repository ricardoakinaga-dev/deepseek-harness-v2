# Agent Note：Gauntlet Loop skill 适配

Status: implemented

[English](2026-08-29-gauntlet-loop-skill-adaptation.md) | 中文

## Problem

Gauntlet Loop 源代码仓库是一个可移植的 skill bundle，但其 frontmatter 面向 Codex 调用，并且缺少本仓库要求的显式调用布尔值。DeepSeek Harness 有意不提供任意远程 `skill install` 命令：本地 filesystem bundle 由配置的项目和用户根目录发现。仅复制 `SKILL.md` 还会破坏 protocol、quality bar、role packet 和 continuity template 链接。

## Decision

把经过审查且版本化的适配保存在 `.agents/skills/gauntlet-loop/`，并在 `$DSH_HOME/skills/gauntlet-loop/` 安装内容相同的运行副本。仓库副本是规范的审查面，并在当前 checkout 中赢得 discovery；用户根目录副本使其他 workspace 也能使用 `/gauntlet-loop`。完整源代码树保持不变，包括 `references/`、`assets/` 和用于 Codex 兼容性的 `agents/openai.yaml` 元数据。

适配后的 `SKILL.md` 设置 `disable-model-invocation: false` 和 `user-invocable: true`，在 metadata 中记录上游仓库和精确 revision，并描述 DeepSeek Harness slash gesture，而不假设特定 model 或 provider。其 capability boundary 要求发现实时工具，进行盲审时优先使用新 spawn 的 context，而不是继承 transcript 的 fork，并区分 prompt 层面的只读指导与技术强制的写入隔离。当 runtime 无法强制 artifact 不可变时，该流程要求 workspace snapshot、披露限制并限制 verdict，而不是声称无条件独立。

Harness filesystem provider 保持不变。公共 `dsh skill list`、`dsh skill inspect` 和 `dsh skill validate` 操作是权威的安装和加载检查。通用 Skill Creator validator 不适用于适配副本，因为它的 frontmatter schema 会拒绝两个 Harness 专用调用键；未经修改的上游 revision 可以通过该 validator。

## Alternatives considered

**添加不受限制的远程 installer。** 否决，因为这会把 trust 和供应链范围扩大到本次适配之外，并绕过现有的签名与 allowlist 远程来源边界。

**添加专用 provider 或修改 discovery。** 否决，因为 filesystem provider 已经支持完整的本地 skill 目录、项目优先级、调用元数据和 resource base。

**只安装到 `.codex/skills` 或只安装到用户根目录。** 否决，因为 `.codex/skills` 不是 Harness discovery root，而未版本化的纯用户副本没有经过仓库审查的规范 artifact，并可能静默漂移。

**只复制 `SKILL.md`。** 否决，因为运行 protocol 依赖链接的 reference 和 asset 文件。

## Consequences

标准和支持代码的 Harness session 可以发现该 skill，并用于 model 和用户调用；minimal preset 仍不公开 skill。Discovery 把该 bundle 分类为不受信任、仅数据的指令，且没有权限。安装时仓库和用户根目录副本必须保持逐字节一致。上游 revision `1122176db6375e3000db015495fec05377f5e792` 未声明 license，因此本适配记录 provenance，且不作单独的第三方许可声明。

## Verification

- `pnpm --silent dsh skill list --cwd <workspace> --json`
- `pnpm --silent dsh skill inspect gauntlet-loop --cwd <workspace> --json`
- `pnpm --silent dsh skill validate gauntlet-loop --cwd <workspace> --json`
- `pnpm run verify-skill-invocation-metadata`
- 实现 handoff 中记录的 focused skill、CLI、snapshot、documentation、lint 和 diff integrity gate
