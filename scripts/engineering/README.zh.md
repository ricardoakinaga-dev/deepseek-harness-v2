# 工程证据脚本

[English](README.md) | 中文

此目录存放不启动产品的仓库本地工程控制脚本。

## State-of-the-Art 证据门

运行 `pnpm run state-of-the-art:check`，验证十三份双语 Phase-0 文档、十一份双语 Phase 3 生产边界文档、双语 Phase 3 final audit、五份双语 current-state knowledge 文档、顶层双语 final audit、`artifacts/engineering/evidence.json` 和 `artifacts/engineering/readiness.json`。

检查会把两个 JSON 记录以及每个记录的 artifact 绑定到当前 Git commit 和未被忽略的 worktree 内容指纹。它报告 lead 提供的 readiness 分类和命令状态；不会计算分数，也不会自行运行测试、构建、provider、benchmark 或 release 命令。

使用 `pnpm run state-of-the-art:check -- write --input <results.json>` 创建新的一对记录。输入必须包含明确的命令结果、时间戳、已清理的证据引用、artifact 路径、跳过类别的原因，以及每个 readiness 类别的一条 claim。只有在收集了新结果并有意替换记录时才使用 `--force`。

使用 `pnpm run state-of-the-art:check -- update --input <update.json>`，可以按 id 替换命令记录、添加 artifact 路径、替换跳过类别记录，或替换当前记录的 readiness claim。更新会拒绝过期记录；checkout 变化后，使用 `write --force` 重新记录完整的一对结果。

生成的记录位于被忽略的 `artifacts/engineering/` 目录中，可以安全重建。输入文件不会被复制到生成记录中，包含凭据特征的命令或证据文本会被拒绝。

## Phase 3 生产边界基线

运行 `pnpm run production-boundary:check`，验证 `artifacts/engineering/production-boundary/baseline.json` 及其 `production-readiness.json` companion。检查要求六个 Phase 3 工作流全部有记录，把记录绑定到当前 commit、未被忽略的 worktree 内容指纹和主机，验证带 checksum 的 regular evidence file，并拒绝过期记录、无效命令状态、重复 ID 以及敏感环境变量名称。

基线写入器通过 `pnpm run production-boundary:check -- write --input <results.json>` 接受明确且已清理的 JSON 输入。每条结果记录命令、时间戳、持续时间、退出码、峰值 RSS、测试或 gate assertion 计数、跳过项、警告、文本证据引用、带 checksum 的 evidence file 和已清理的环境元数据。`passed` 结果至少需要一个成功 assertion，以及位于 `artifacts/engineering/production-boundary/` 下、包含自身 command marker 的 generated `test-log` 或 `report`；现有 source file 不能被重新标记为 proof。`write` 会把 baseline 与 readiness companion 作为一个可恢复的 pair 暂存，`--json` 会输出结构化的成功和失败结果。在 provider、原生平台、签名、生产环境以及其他需要外部授权的证据不可用时，`MVP` 是本地能诚实声明的最高分类。

## Phase 4 production-candidate 证据

运行 `pnpm run production-candidate:check`，验证 `artifacts/engineering/phase4/baseline.json` 和 `readiness.json`。该检查是只读的：它验证 Phase 4 类别矩阵、commit 和 worktree fingerprint、configuration fingerprint、主机／toolchain identity、配对记录 checksum 以及每个带 checksum 的 evidence file。它不会重新运行 endurance、provider、native、signing 或 release command。

使用 `pnpm run production-candidate:check -- write --input <results.json>` 时，只能提供明确且已清理的 category matrix。每个类别必须恰好出现一次。`PROVEN` 要求当前 Phase 4 的相应类型执行证据；`PARTIAL`、`UNAVAILABLE`、`FAILED`、`STALE` 和 `NOT_RUN` 都要求 reason。已有记录绝不会被覆盖。Writer 会校验提交的 evidence 和 binding，但不会独立重新运行 provider、native host、signer 或 release service；在接入可信的 signed release receipt 前，promotion 硬性限制为 `MVP`。`scripts/engineering/phase4-qualification-evidence.ts` 会验证 provider 与 native qualification record，而不保存 credential value；`scripts/engineering/phase4-data-evidence.ts` 提供非破坏性的 backup、restore、完整性和 retention report-only 证据。

主机构建完成后运行 `pnpm run production-candidate:package-smoke`，通过 Node 的 package export map 导入公开的 `@deepseek-ai/dsh-workflow/control` 子路径和 `@deepseek-ai/dsh-workflow-control-file` provider。这是 artifact plane 检查；它不替代 source plane 测试，也不证明 registry 中已发布的 package。

## Active Agent Note 查询

运行 `pnpm run knowledge:notes`，对 active Agent Note 执行只读、临时查询。使用 `--query <text>`、`--lifecycle`、`--class` 和 `--limit` 缩小结果；`--json` 输出带仓库相对路径的有限元数据记录，不包含 note 正文。命令直接读取生命周期／类别目录树，排除冻结的 archive，绝不会写入索引或修改 note。
