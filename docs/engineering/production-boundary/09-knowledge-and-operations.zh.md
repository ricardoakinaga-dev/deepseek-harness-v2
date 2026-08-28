# Phase 3 知识、可观测性与运营控制

[English](09-knowledge-and-operations.md) | 中文

生产运营需要可发现的决策、可关联的诊断和明确的 trust 传播。仓库的 Agent Note 是决策记录；生成的导航不能成为第二个 authority，也不能替代 note tree。

## 知识提炼

每个非简单决策都保留 Agent Note，包含问题、决策或提案、备选方案、后果或风险以及验证缺口。生成的或临时的 query 可以按 lifecycle、class、package、owner、topic、日期和新鲜度聚合 active note，但必须回链到 note，并保留不建立中央 index 的决策。Archived note 保持冻结，绝不能作为当前 authority。

## 可观测性

运营记录使用 correlation id，将 session、turn、tool call、workflow run、child run、process、worker 和 provider request 关联起来，同时不暴露 secret。Log 区分用户可见 transcript、canonical event log、诊断细节和 metrics。CLI、SDK、provider、workflow 和 wire surface 使用稳定的 error taxonomy；timeout、取消、provider refusal、protocol violation 和 child crash 必须保持可区分。

## Trust 传播

Model output、tool argument、dynamic package source、workflow script、remote message 和导入的 file 都是不可信数据。Prompt injection 字符串不能授予 authority、放宽 sandbox policy、选择未声明的 service、批准插件或修改持久数据。Self-modification 遵循单调原则：inspect 和 proposal 可以较宽，而激活、权限提升、release、retention 和 publication 各自需要明确授权。

## Operator 控制

Command 以诚实的只读或 mutation 标记提供 status、inspect、timeline、export、verify、delete 和 workflow view。Live stop、resume、fork、retry 和 repair 需要 owner-aware controller、幂等、fencing 以及持久审计事实。未知状态必须显示为未知；CLI 不能猜测操作已经完成。

## 证据新鲜度

Readiness record 包含 commit、worktree、host 和 capture timestamp。production-boundary baseline 另外记录带 checksum 的 evidence-file 路径、字节数和 digest；State-of-the-Art ledger 自己记录 platform 与 artifact inventory。production-boundary checker 还会根据 baseline 字节验证 readiness companion；CI 或 release controller 在 promotion 前拒绝陈旧证据。当前实现不能证明声明时，operator 会得到有界的下一步，而分类保持不变。
