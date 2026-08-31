# Upstream reconciliation 威胁模型

[English](upstream-reconciliation-threat-model.md) | 中文

本文档限定 `dsh update-v2` 的安全声明范围。Updater 将 upstream content 视为不可信 source code，不把 upstream commit 视为 custom policy、持久记录或 promotion 决策的权威。

## 范围与信任假设

受保护资产包括 custom branch、已接受的 upstream base、reconciliation 配置和 policy、custom invariant tests、candidate worktree 和 branch、evidence、host 可用的 credentials，以及用于 promotion 和 rollback 的 Git history。

Git executable、host kernel、已认证的 operator 和 operator 选择的 repository root 是启动 updater 所需的可信前提。Upstream commits、fetched refs、candidate source files、package scripts、test configuration、subprocess output 和可变 evidence files 都不可信。Git worktree、Node process、temporary home 或 environment scrub 都不是操作系统安全边界。

## 威胁与控制

| 威胁 | 控制 | 剩余风险 | 证据 |
| --- | --- | --- | --- |
| Source URL 或 ref 选择了意外 history。 | 配置只接受允许的 URL protocol 和完整 heads/tags ref；每次 fetch 记录精确 object ID；初始化后的 base 绑定配置 source tuple，且必须是两侧比较 head 的 ancestor。 | 可信 operator 仍可能批准不需要的 source 或 repository。 | Source validation、exact fetch、ancestry 和 changed-source tests。 |
| Upstream 替换 updater control plane 或削弱 invariant。 | `.upstream` 和 generated divergence records 是 protected paths；candidate checks 对比 custom-owned manifests 与 critical invariant tests 的 byte；受保护变更在 candidate 创建前停止。 | 未被配置 document set 覆盖的新 policy file 仍需 policy review。 | Control-plane replacement 和 missing-invariant tests。 |
| Textual 或 semantic overlap 静默改变 custom behavior。 | `merge-tree` simulation、package 和 durable-schema impact、protected-path risk、semantic-overlap classification 以及手动 conflict handling 会停止 critical changes。 | 静态 path analysis 不能证明 behavioral equivalence。 | Merge simulation 和 protected session-overlap tests。 |
| Upstream 削弱 validation 或触发意外 install action。 | Gate command definitions 来自 custom manifest；package metadata、lockfiles、security paths、critical invariant tests 和 canonical control files 受保护；updater 不安装 dependencies，也不运行 package lifecycle installation。 | Validation 会执行 candidate source 和现有 package scripts；它不是完整的 hostile-code sandbox。 | Gate evidence、control-plane comparison 和 package-risk classification。 |
| Candidate 或 evidence record 变成 stale 或被替换。 | Evidence 绑定 custom/base/upstream/candidate IDs、policy digests、analysis 和 validation digests、toolchain identity、branch/worktree identity 及 clean state；verification 会重新计算这些事实。 | 控制 repository 和 evidence 的 operator 仍能同时替换两类 records。 | Stale candidate、tampered gates 和 exact-candidate tests。 |
| Concurrent 或 suspended operation 删除或覆盖另一 operation 的 resources。 | Exclusive nonce-bearing lock 在 durable mutation 前检查；promotion 只 fast-forward exact candidate；candidate branch deletion 使用 expected-object compare；rollback 拒绝 branch movement。 | 没有 `openat` 风格事务时，filesystem lock check 与 write 之间仍有小范围 race。 | Lock contention、candidate ownership 和 rollback movement tests。 |
| Rollback 丢弃无关 custom work 或 revert 错误 merge。 | Rollback 要求 generated anchor、exact promoted candidate、exact metadata parent，以及 first parent 是记录 custom head 的 two-parent merge；它创建 revert commit，绝不 reset branch。 | Runtime 或外部 durable data migrations 需要独立 rollback procedure。 | Full promotion/rollback lifecycle 和 arbitrary-anchor refusal tests。 |
| 配置路径逃出 repository 或通过 symlink 重定向写入。 | Relative-path validation 拒绝 traversal 和 Git metadata paths；使用前检查现有 root、parent、leaf、state、evidence、history、worktree 和 candidate components 是否为 symlink。 | 在没有 no-follow descriptor API 的平台上，check 后到 filesystem operation 前仍可能插入 symlink。 | Path traversal、worktree symlink 和 candidate path checks。 |
| Validation 向 candidate code 暴露 host credentials 或 user configuration。 | Gate process 使用 argv-only execution、有界 output 与 time、temporary home、清理 credential-shaped variables、隔离 package-manager configuration、禁用 install scripts 以及禁用 Git prompt/config injection。 | Candidate code 仍可访问 process 获准访问的 host filesystem 或 network resource；OS-level confinement 仍是 deployment 要求。 | Environment-scrubbing 和 bounded-process tests；Linux sandbox gates 保持独立 evidence。 |

## Operator 规则

缺少 base 时必须显式提出并确认 initialization proposal。`check` 和 `dry-run` 只 fetch 与 analysis，不创建 candidate。Candidate creation 要求 custom worktree clean、base 已接受、target SHA 固定且 risk 符合 policy。Promotion 要求显式确认和 passing validation record。第一次真实 reconciliation 会记录 divergence evidence，并在 base 初始化前保持 blocked；它不会 promotion custom branch。

Updater 不会添加或重写配置的 `origin` remote，不执行 implicit pull、reset、rebase、stash、force-push、`ours`/`theirs` resolution 或 merge strategy override。Conflict 或缺少 required gate 都是 durable stop，需要 operator review。

## 安全边界

此模型支持 evidence-scoped repository reconciliation，不支持让 hostile upstream code 对可信 host 任意执行。Candidate validation 用于生产时，需要限制 filesystem、network、process 和 credential access 的 operating-system 或 remote sandbox。Updater 记录 repository gates 是否通过，但不会把 passing candidate 变成 signed release，也不会建立 upstream authenticity。
