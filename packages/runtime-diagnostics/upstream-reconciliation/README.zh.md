# @deepseek-ai/dsh-upstream-reconciliation

[English](README.md) | 中文

面向自定义 DeepSeek Harness 仓库的无 boot、绑定证据的 Git reconciliation。此包将 upstream 视为输入，显式记录已集成基线，在不改变 worktree 的情况下分析 delta 和风险，并且只在受管理的 Git worktree 中构建 candidate。

## 接口面

```ts
import { runUpdateV2 } from '@deepseek-ai/dsh-upstream-reconciliation'

const result = await runUpdateV2({ operation: 'dry-run', root: '/work/deepseek-harness-v2' })
```

`status` 只读取本地状态。`check` 获取配置的完整 ref，并记录精确分析但不 merge。`dry-run` 还会执行不改变状态的 merge-tree 模拟。`initialize` 提议 common ancestor，只有显式确认后才接受。`run`、`resume`、`verify-candidate`、`promote`、`abort` 和 `rollback` 使用持久化状态机、所有权检查、protected-path policy 和 evidence hash。将状态记录复制到另一个 worktree 后，只有当 integration identifier 能识别出配置目录时，系统才会把受管理的 evidence 和 candidate path 重新锚定到当前 checkout；无关的绝对路径仍然无效。

分析会为大型 delta 生成确定性的 subsystem wave，并按精确 SHA-256 identity 缓存相同的 commit/policy 比较。full validation profile 会记录 repository、static、affected、invariant、regression、coverage、snapshot、E2E、build、hygiene、documentation、artifact、Linux、security、readiness、recovery、isolation、data-security 和 release gate；不可用的 gate 会记录为 `MISSING`。

Git 命令始终使用无 shell 的 argv、有限输出、超时、清理后的 Git 环境和精确 object ID。Custom-owned control-plane files 和 critical invariant tests 不能被 upstream 替换。custom worktree 脏、基线缺失、critical protected path、semantic overlap、evidence 过期、gate 缺失或 ref 移动都会停止操作。Rollback 创建普通 revert commit，绝不重置 custom branch。

Conflict evidence 同时保留 Git conflict path 和配置的 merge driver 发出的 diagnostics。

仓库级命令是 `dsh update-v2`；CLI 负责展示和退出码映射，而此包负责 domain result 和 mutation 规则。

## 模型体验

无，因为这是宿主侧维护服务，不会进入模型 request、session transcript 或 prompt 前缀。

#### KV Cache 影响

无；不会生成面向模型的数据。

## 已知限制与暂缓事项

- Candidate validation 使用可信的 custom gate definitions、临时的无 credential home 和禁用的 package-manager install scripts，但 candidate code 仍可访问 host process 获准访问的 filesystem 与 network resource。生产 validation 需要 operating-system 或 remote sandbox；详细威胁模型见 [upstream-reconciliation-threat-model.zh.md](../../../docs/security/upstream-reconciliation-threat-model.zh.md)。
- Evidence hash 证明本地输入的完整性和新鲜度，但不提供加密的来源真实性或签名 attestation。
- 不提供自动 conflict resolution。所有 merge conflict，包括配置为低风险类别的 conflict，都必须人工 reconciliation。
- 首次仓库 bootstrap 需要显式执行 `--initialize`；引擎绝不声称现有 custom history 全部来自 upstream。
