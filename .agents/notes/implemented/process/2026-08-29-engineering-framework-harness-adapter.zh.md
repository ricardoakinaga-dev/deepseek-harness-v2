# Agent Note: Engineering Framework Harness 适配器

Status: implemented

[English](2026-08-29-engineering-framework-harness-adapter.md) | 中文

## Problem

已发布的 `engineering-framework` 包面向 Codex discovery，并把 release evidence 绑定到精确的 source hash。DeepSeek Harness 可以发现 `$HOME/.agents/skills` 下现有的用户副本，但会把缺少显式调用 frontmatter 的不受信任 filesystem skill 视为不可供 model 调用。直接修改已发布包还会使其 SHA-bound review record 失效，并让其 doctor 报告陈旧的 release evidence。

## Decision

仓库在 `.agents/skills/engineering-framework/` 保存 Harness 适配器，并在 `$DSH_HOME/skills/engineering-framework/` 安装内容相同的运行副本。适配器根目录包含面向 Harness 的 `SKILL.md` 和上游 `agents/openai.yaml`；`upstream/` 包含 repository revision `bb4b5a345f605ed00a29a7b2177b1bdac80f9e69` 的全部 112 个文件，不含 Git metadata 或 runtime cache。

适配器 `SKILL.md` 设置 `disable-model-invocation: false` 和 `user-invocable: true`，记录上游仓库、revision 和嵌套 source root，并把每个 runtime reference 重定向到 `upstream/`。其 capability section 公开 `/engineering-framework`，把上游 Codex instruction model 视为条件性研究而非 Harness contract，要求发现实时 capability 和 authorization，区分新的 spawn 与继承 transcript 的 fork，并且不会把 read-only prompt 等同于技术强制的写入隔离。

保持原样的嵌套包继续作为 framework contract、script、template、test、eval、example 和历史 review record 的权威。其 doctor 以 `upstream/` 为根目录运行。Harness 公共 `skill list`、`skill inspect` 和 `skill validate` 操作验证适配器根目录。现有 `$HOME/.agents/skills/engineering-framework` 安装为 Codex 保持不变；在本仓库外，Harness 选择优先级更高的 `$DSH_HOME/skills` 副本。

仓库 Markdown link 检查继续检查每个 skill document，但精确 `tests/fixtures/links/known-bad/` 路径下的文件除外。这些文件有意包含缺失 target，用于证明上游 checker 会拒绝它们；把它们当作仓库 documentation 会让全局检查拒绝自身的 negative fixture。Focused test 固定该排除项以及仍然接受检查的相邻路径。

## Alternatives considered

**直接修改已发布包。** 否决，因为调用和 capability 修改会改变 `SKILL.md`，从而使包的精确 review hash 失效，同时留下声称仍然有效的历史 record。

**覆盖现有用户 Agent skill。** 否决，因为用户已经在 `$HOME/.agents/skills/engineering-framework` 拥有有效的 Codex 安装；修改它会耦合两个 runtime，并覆盖不相关的 generated cache。

**修改 Harness filesystem provider 或添加不受限制的远程 installer。** 否决，因为该 provider 已经支持完整的本地目录、项目优先级、resource root 和显式调用 metadata。通用远程 installer 会把供应链 policy 扩大到本次适配之外。

**只保留用户级副本。** 否决，因为未版本化的运行副本没有经过仓库审查的 adapter source，并且可能静默漂移。

## Consequences

标准和支持代码的 Harness session 可以隐式选择该 skill 或调用 `/engineering-framework`；minimal preset 仍不公开 skill。Runtime 把适配器分类为不受信任、仅数据的指令，且没有权限。仓库副本和 `$DSH_HOME` 副本必须保持逐字节一致，而嵌套 upstream 副本必须与固定 revision 保持逐字节一致。上游未声明 license。通用 Skill Creator validator 继续适用于 `upstream/`；Harness validator 对适配器根目录具有权威性，因为它的两个调用键扩展了通用 frontmatter schema。

## Verification

- `python3 <adapter>/upstream/scripts/doctor.py --root <adapter>/upstream`
- `python3 -m unittest discover -s <adapter>/upstream/tests -p 'test_*.py'`
- `python3 <adapter>/upstream/scripts/run_evals.py <adapter>/upstream`
- 从仓库和外部工作目录执行 `dsh skill list`、`dsh skill inspect` 和 `dsh skill validate`
- skill subsystem、调用 metadata、documentation、lint 和文件完整性检查
