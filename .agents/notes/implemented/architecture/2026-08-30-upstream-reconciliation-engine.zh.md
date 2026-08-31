# Agent Note: Evidence-bound upstream reconciliation engine

Status: implemented

[English](2026-08-30-upstream-reconciliation-engine.md) | 中文

## Problem

自定义仓库与原始 upstream 拥有长期独立演化的历史，因此普通 pull 或直接 merge 无法确定哪些 custom behavior 仍具权威性、哪些持久化记录需要迁移，或 candidate 是否仍是经过审查的那个版本。

## Decision

宿主侧包 [`@deepseek-ai/dsh-upstream-reconciliation`](../../../../packages/runtime-diagnostics/upstream-reconciliation/README.zh.md) 负责无 boot 的 reconciliation service，`dsh update-v2` 命令将其类型化结果适配给操作员和自动化程序。

Upstream 仅作为输入。checked-in configuration 绑定 repository、branch、source URL 和完整 ref；每次 fetch 都记录精确的 target object ID 和 source tuple。custom branch 仍然是本地 policy、protected paths、invariants 和 patch ledger 的权威来源。

Integrated base 必须显式记录。缺少 base 时会阻止 candidate creation；初始化只在显式确认后记录经过审查的 common ancestor。分析得到的 common ancestor 不会被静默当作 integrated base。

分析使用仅传递 argv 的 Git process、清理后的 Git environment、有限输出、超时、NUL-delimited path parsing、精确 commit ID、package-impact discovery、protected-path classification、semantic-overlap detection、risk categories、migration impact 和不改变状态的 `merge-tree` simulation。

大型 delta 会被分组为确定性的 subsystem wave；相同比较使用由精确 custom head、integrated base、upstream target、simulation mode 和 policy documents 生成的 cache key。完整 candidate validation 会分别记录 repository、static、affected、regression、coverage、snapshot、E2E、build、hygiene、documentation、artifact、Linux、security、readiness、recovery、isolation、data-security 和 release check；不可用的 check 保持为 `MISSING`。

Candidate creation 记录持久化 state transition，获取 exclusive nonce-bearing lock，创建由系统拥有的 branch 和 worktree，执行普通的 controlled merge，在 candidate 中提交 prospective base metadata，并保留 conflict 供检查。Merge conflict 永远不会自动 resolution，包括配置为低风险类别的 conflict。

Evidence 绑定 custom head、accepted base、upstream source 和 target、configuration 和 policy documents、analysis digest、toolchain identity、candidate merge 和 final commits、validation digest 以及 owned paths。verification 和 promotion 前都会重新计算 freshness；ref 移动、输入改变、worktree 脏、candidate commit 改变或 evidence 缺失都会 fail closed。

Promotion 要求显式确认的 `VERIFIED` candidate、干净的 custom checkout、未改变的 target 和 candidate refs、rollback anchor、passing validation manifest 以及 ref compare-and-swap。Candidate 包含新的 base metadata，因此 promotion 后 custom checkout 保持 clean。Rollback 验证精确的 two-parent merge 和 metadata parent，创建普通 revert commit，不会 reset 或改写 custom branch。

## Alternatives considered

**直接 merge 到 custom branch** 会失去 candidate boundary，并可能把 upstream 变更与未经审查的 custom work 混合，因此 engine 使用独立且由系统拥有的 worktree 和 branch。

**以命名的 upstream remote 作为权威** 会让 remote configuration 和可变 tracking refs 参与决策，因此每次 operation 都绑定配置的 URL、ref、fetched object ID 和本地 evidence，而不改变 `origin`。

**隐式推断 base** 可能重新解释现有 custom history，因此 engine 报告 common ancestor，但要求显式 initialization 后才能创建 candidate。

**自动 conflict resolution** 可能把 textual 或 semantic conflict 变成未经审查的 policy change，因此每个 merge conflict 都停止并要求人工 reconciliation。

**基于 reset 的 rollback** 可能丢弃其间的 custom commit，因此 rollback 使用以精确 promotion 前 ref 为锚点的普通 revert commit。

## Consequences

第一次真实 reconciliation 将精确关系记录在 [`current-divergence.md`](../../../../docs/engineering/upstream-reconciliation/current-divergence.zh.md)，并停留在 initialization 阶段；它不会 promote `master`。

仓库包含有版本的 `.upstream/` configuration、base、invariant、patch-ledger、protected-path、migration、state、history 和 evidence documents。每个 analysis evidence directory 都在 risk、impact、report 和 manifest records 之外包含机器可读的 `delta.json` 与人类可读的 `delta.md`。生成的 state 和 report 是 owned outputs；configuration 和 policy documents 仍然是显式 inputs。

Candidate validation 使用 custom-owned gate definitions、protected control-plane files 和 critical invariant tests、临时的 credential-free home、禁用 package-manager installation scripts、有限的 argv-only process 以及精确 evidence hash。Candidate worktree 不是 operating-system sandbox：candidate code 仍可访问 process 获准访问的 host filesystem 和 network resource，evidence 也不证明 source authenticity 或 signatures。详细威胁模型见 [`upstream-reconciliation-threat-model.zh.md`](../../../../docs/security/upstream-reconciliation-threat-model.zh.md)。

验证包括临时 Git repository，用于检查 exact identity、argv safety、credential scrubbing、missing-gate refusal、control-plane replacement、source/base binding、semantic overlap、merge simulation、candidate abort、stale-candidate refusal、promotion refusal、successful promotion and rollback、tampered validation evidence、lock contention 和 1,001-commit history。repository custom-invariant check 报告八个 entry 通过，以及 `READINESS-001` 失败，因为当前 dirty tree 使现有五秒 readiness test timeout 超时；该失败保持可见。Provider、native、deployment、signature 以及第一次真实 promotion 成功行为不属于第一次 reconciliation evidence。
