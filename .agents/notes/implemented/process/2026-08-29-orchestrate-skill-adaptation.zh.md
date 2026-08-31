# Agent Note: Orchestrate skill 适配

Status: implemented

[English](2026-08-29-orchestrate-skill-adaptation.md) | 中文

## Problem

Orchestrate 源代码仓库是完整的 Codex skill bundle，但其 `SKILL.md` 缺少本地 DeepSeek Harness provider 进行 model discovery 所需的显式调用布尔值。其 workflow 还依赖六个链接的 reference，而仅有 Codex metadata 无法表达 Harness subagent 可用性、spawn 与 fork 的 context 差异，也无法表达技术强制的写入隔离。

## Decision

把经过审查且版本化的适配保存在 `.agents/skills/orchestrate/`，并在 `$DSH_HOME/skills/orchestrate/` 安装内容相同的运行副本。仓库副本是规范的审查位置，并在当前 checkout 中赢得 discovery；用户根目录副本使其他 workspace 也能使用 `/orchestrate`。完整的八文件 skill 保持在一起，包括所有 reference 和 `agents/openai.yaml`。

除入口之外的七个文件与上游 revision `848640d04a8ca973a8d9dff16602152e3e49b31b` 保持逐字节一致。适配后的 `SKILL.md` 设置 `disable-model-invocation: false` 和 `user-invocable: true`，在 metadata 中记录 provenance，并添加 DeepSeek Harness capability 规则。这些规则要求发现实时 preset、tool、authorization 和 capacity；区分新 spawn 与继承 transcript 的 fork；不把只读 prompt 当作已强制的隔离。委派仍取决于 complexity、specificability 和 verifiability。

Harness filesystem provider 保持不变。公共 `dsh skill list`、`dsh skill inspect` 和 `dsh skill validate` 操作是权威的安装与加载检查。通用 Skill Creator validator 仍适用于未修改的上游 revision；适配根目录使用了两个超出该 validator schema 的 Harness 调用字段。现有 Codex skill 链接保持不变。

## Alternatives considered

**添加不受限制的远程 installer。** 否决，因为这会将供应链策略扩展到本次安装之外，而不是使用现有本地 filesystem provider。

**添加专用 provider 或修改 discovery。** 否决，因为 filesystem provider 已支持完整的本地 skill 目录、项目优先级、调用元数据和链接的 resource root。

**仅安装到一个 discovery root。** 否决，因为只有用户副本可能在没有仓库审查 artifact 的情况下漂移，而只有项目副本无法让其他 workspace 使用 `/orchestrate`。

**仅复制 `SKILL.md`。** 否决，因为委派、task graph、recovery、verification 和 agent brief 行为位于链接的 reference 中。

## Consequences

标准和支持代码的 Harness session 可以发现 Orchestrate，并用于 model 和用户调用；minimal preset 仍不公开 skill 或 subagent。Discovery 把该 bundle 分类为不受信任、仅数据的指令，且没有权限；可用 subagent provider 仍决定委派是否可行。安装后，仓库副本和用户根目录副本必须保持逐字节一致。上游 revision 未声明 license，因此本适配记录 provenance，不作单独的许可声明。

## Verification

- `pnpm --silent dsh skill list --cwd <workspace> --json`
- `pnpm --silent dsh skill inspect orchestrate --cwd <workspace> --json`
- `pnpm --silent dsh skill validate orchestrate --cwd <workspace> --json`
- `pnpm run verify-skill-invocation-metadata`
- 实现 handoff 中记录的 focused skill、CLI、snapshot、documentation、lint、link 和 file integrity 检查
