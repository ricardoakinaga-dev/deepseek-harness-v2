# 工程证据脚本

[English](README.md) | 中文

此目录存放不启动产品的仓库本地工程控制脚本。

## State-of-the-Art 证据门

运行 `pnpm run state-of-the-art:check`，验证十三份双语 Phase-0 文档、双语 final audit、`artifacts/engineering/evidence.json` 和 `artifacts/engineering/readiness.json`。

检查会把两个 JSON 记录以及每个记录的 artifact 绑定到当前 Git commit 和未被忽略的 worktree 内容指纹。它报告 lead 提供的 readiness 分类和命令状态；不会计算分数，也不会自行运行测试、构建、provider、benchmark 或 release 命令。

使用 `pnpm run state-of-the-art:check -- write --input <results.json>` 创建新的一对记录。输入必须包含明确的命令结果、时间戳、已清理的证据引用、artifact 路径、跳过类别的原因，以及每个 readiness 类别的一条 claim。只有在收集了新结果并有意替换记录时才使用 `--force`。

使用 `pnpm run state-of-the-art:check -- update --input <update.json>`，可以按 id 替换命令记录、添加 artifact 路径、替换跳过类别记录，或替换当前记录的 readiness claim。更新会拒绝过期记录；checkout 变化后，使用 `write --force` 重新记录完整的一对结果。

生成的记录位于被忽略的 `artifacts/engineering/` 目录中，可以安全重建。输入文件不会被复制到生成记录中，包含凭据特征的命令或证据文本会被拒绝。
