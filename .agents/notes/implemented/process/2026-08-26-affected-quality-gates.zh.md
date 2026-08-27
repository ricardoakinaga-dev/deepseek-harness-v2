# Agent Note: 确定性的受影响检查与发布编排

Status: implemented

[English](2026-08-26-affected-quality-gates.md) | 中文

## 问题

仓库需要对包级编辑快速反馈，同时不能削弱合并和发布所需的完整验证。仓库还需要命名明确的安全、性能和发布检查，使这些结果可以独立于具体实现包运行和评审。

## 决策

仓库提供 `test:affected`、`lint:affected` 和 `typecheck:affected` 作为本地快速路径。选择器读取工作树中已跟踪和未跟踪的路径，通过反向 workspace 依赖把变更映射到受影响的包，然后选择包内测试和 TypeScript project；它不会改变完整 CI 门禁。根编译配置、锁文件、vendor 代码或测试配置发生变化时，选择器会选择完整验证面。

`security:check` 运行高置信度仓库 secret 扫描、定向 redaction、extension admission、skill 和 HTTP policy 测试、配置归属检查、包 invariant 检查以及生产依赖审计。`perf:check` 将确定性的 redaction、URL policy 和 extension manifest 微基准记录到 `artifacts/engineering/performance/latest.json`。`release:check` 编排 release family 验证、安全、性能、CI primary、packed-artifact consumer、原生 Landlock rebuild、launcher 测试、要求 enforcing kernel 的 native packed-install confinement proof 以及 e2e 检查，但不会发布。其 consumer graph 会在 Node compatibility lane 之后重新构建 official artifact，因此 client build record 与所有 consumer 描述同一棵最终目录。packed-install 步骤使用原生 `pack-release.mjs --current-platform-only` 路径并保持 npm optional dependencies 启用，使 packed consumer 选择主机的预构建 `koffi` 与 Landlock 包。

## 后果

受影响选择器会缩短范围明确的本地反馈时间，同时通过保守的根目录变更规则避免把部分结果呈现为完整验证。具名的安全和性能命令会留下可评审产物，发布命令则提供一个不发布的发布前置条件组合。最终 consumer rebuild 增加一个有界的串行阶段，但避免 compatibility check 为后续检查留下过时或混合的 artifact。

完整 CI、coverage、平台门禁和 release workflow 仍然决定合并和发布。`release:check` 有意包含 CI primary 路径，因此运行成本较高；它不替代 provider 专项或平台专项发布 job。

## 曾考虑的替代方案

**每次本地编辑都运行完整套件。** 不予采用，因为包级反馈会等待无关包；完整套件仍可通过普通命令运行，并继续作为权威验证。

**只根据 staged 文件推断受影响范围。** 不予采用，因为本地开发经常包含未暂存和未跟踪文件；选择器读取完整工作树状态，根级变更则回退到完整验证面。

**让受影响检查成为权威 CI 门禁。** 不予采用，因为反向依赖选择不能替代平台、coverage、集成或 release family 验证；受影响命令明确是开发快速路径。

**让 `release:check` 执行发布。** 不予采用，因为检查必须能在评审期间安全重复运行，并且不能修改 registry 或发布状态。
