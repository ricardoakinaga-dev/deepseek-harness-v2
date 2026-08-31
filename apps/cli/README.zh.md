# `@deepseek-ai/dsh`

[English](README.md) | 中文

`dsh` 是 DeepSeek Harness 中用于启动 profile 的命令；profile 由多个插件组合包 patch 层按顺序叠加而成，其上再应用用户自己的覆盖配置。[`src/args.ts`](src/args.ts) 负责命令语法，[`src/bin.ts`](src/bin.ts) 只加载选中的运行器。无效命令、来自其他模式的选项、配置错误和启动失败都会以非零状态退出。

## 入口模式

| 命令 | 用途 |
|---|---|
| `dsh --profile <name>` | 启动位于 `$DSH_HOME/profiles/<name>` 的指定 profile。 |
| `dsh --profile headless "job"` | 运行一个全新的持久化会话，打印最终答案并退出。 |
| `dsh web` | `--profile web` 的别名。 |
| `dsh plugin list|inspect|validate --profile <name> [--json]` | 不启动或初始化 profile，检查已声明的包和组合包 patch 文件。 |
| `dsh plugin --profile <name> <pnpm args>` | 使用受保护的 profile 包管理器 escape hatch；只读动词（`why`、`list`、`outdated`、`view`、`info`、`which`、`licenses`、`root`）在 allowlist 中，修改必须带 `--yes`。 |
| `dsh doctor [--profile <name>] [--json]` | 不启动或初始化 profile，检查运行时和 profile 文件。 |
| `dsh status|health [--profile <name>] [--json]` | 使用相同的无启动诊断报告；`health` 是别名。 |
| `dsh version --json` | 不加载 profile，打印已安装 CLI 版本。 |
| `dsh profile list [--json]` | 不启动或初始化 profile，发现已有的 profile 目录。 |
| `dsh profile inspect|validate <name> [--json]` | 不启动 profile，检查一个 profile 已有的元数据和文件状态。 |
| `dsh skill list|inspect|validate [name] [--json]` | 不发起模型请求，通过本地文件系统发现、检查和验证 skill。 |
| `dsh skill create <name> --yes|--dry-run [--json]` | 创建或预览本地 `$DSH_HOME/skills/<name>` scaffold；不执行远程安装。 |
| `dsh agent list|inspect|validate --profile <name> [--json]` | 通过已有的 agent-preset 注册表进行发现；validate 只检查发现状态。 |
| `dsh agent create|clone <name> --profile <name> [--yes|--dry-run] [--json]` | 通过服务已有的安全 authoring API 复制 preset。 |
| `dsh agent edit <name> --profile <name> [--json]` | 因没有安全 editor API 而明确拒绝；不会调用任意编辑器。 |
| `dsh agent run --profile <name> <task>` | 仅运行 profile 已有的 headless 驱动，并执行真实启动及其正常模型要求。 |
| `dsh agent resume|remove ...` | resume 不支持时明确拒绝；remove 需要 `--yes` 并由已有服务执行。 |
| `dsh workflow list|inspect|validate --profile <name> ... [--json]` | 从已有 session 日志投影持久化 workflow 记录，不运行 workflow。 |
| `dsh workflow run --profile <name> ...` | 因已有 workflow engine 需要活动 parent agent 而明确拒绝。 |
| `dsh session list --profile <name> [--json]` | 通过该 profile 已有的 JSONL 持久化服务列出持久化会话。 |
| `dsh session inspect <id> --profile <name> [--json]` | 不修复或恢复会话，读取一个持久化会话的 header 和事件摘要。 |
| `dsh session quality <id> --profile <name> [--json]` | 不修复或恢复会话，投影持久化质量运行及其 fail-closed 评分卡状态。 |
| `dsh session delete|export|verify|timeline ...` | 通过已有持久化服务删除、导出原始 artifact、逻辑验证或投影事件身份。 |
| `dsh session fork|resume ...` | 因 CLI 没有通用 parent-agent 生命周期驱动而明确拒绝。 |

运行命令时所在的目录将作为默认 workspace 根目录。`web` 和 `headless` profile 在首次使用时会从随附模板自动初始化；其他任何 profile 都必须通过 `dsh plugin` 创建。

## 应用参数

启动器只解析自身的 flag，并将其后的所有内容交给已启动的 profile；注入该 profile 的任意应用插件都可以解析这份共享的不可变快照（[`dsh-cmdline`](../../packages/boot/cmdline/README.zh.md)）。因此，启动器的 flag 必须写在最前面；启动器无法识别的第一个 token 标志着应用参数的开始：

```sh
dsh --profile web --port 8080       # --port belongs to the web app
dsh --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
dsh --profile headless "run the tests"
dsh --profile web --help            # the web app's flags, not the launcher's
dsh --help                          # the launcher's own help
dsh doctor --profile web --json     # inspect without starting or mutating the web profile
```

`dsh doctor` 不读取 API key 值，不发起 provider 请求，不执行 profile 代码，也不创建缺失文件。它报告主机事实、符号化 harness home、可选的 profile manifest 和文件存在性，并报告不含凭据的 provider probe warning。不带 `--strict` 时只有错误返回非零；`--strict` 会让 warning 返回 validation 退出码。

`dsh status` 和 `dsh health` 复用同一组无启动检查；`--strict` 会让有意不执行 provider probe 的 warning 导致失败。`dsh version --json` 只读取 CLI package manifest，返回 `{schemaVersion, version}`。

profile 操作命令都是只读的。`profile list` 只发现已经存在的目录；`profile inspect` 和 `profile validate` 复用 `doctor` 的 profile 检查，并且不会初始化缺失的 profile。只读报告和可拒绝的操作支持 `--json`；JSON stdout 只包含带版本的报告，诊断信息写入 stderr。支持的 `agent run` 会把输出交给所选真实驱动。

会话命令必须显式指定已有的 profile，因为持久化服务由 profile 组合提供。命令会在临时根文件上启动一个只包含现有 Typert 注册表、SessionStore 和 JSONL 持久化提供方的 Loader 树；不会启动 agent、模型、Web 服务器或 profile 应用行，命令结束后会删除临时根。如果 profile 缺失、持久化提供方不是唯一且受支持的 JSONL 提供方，或存储树无法启动，命令会带原因以非零状态退出，而不会把空列表当作成功。`session inspect`、`quality`、`verify` 和 `timeline` 使用持久化服务的非修改读取；`quality` 通过本地 provider 的 verifier fold 持久化质量事件，并报告 `not-run`、`incomplete`、`inconclusive` 或 `complete`，因此无效 attestation 不能显示为成功。`export` 默认返回安全投影，只有确认后才读取 provider 自己的 raw artifact；`delete --dry-run` 只验证而不写入，实际 JSONL 删除会被拒绝，因为隔离的 CLI 上下文无法阻止另一个进程继续写入。`fork` 和 `resume` 返回带版本的 `supported:false` 拒绝，因为 CLI 不会组装通用活动 agent owner。

Agent 命令要求 profile 已提供 `ctx.agentPresets`；它们使用该注册表的 list、resolve、read、copy 和 remove 方法，不创建 Agent。`agent create <name>` 默认复制 roster default，也可用 `--from <preset>` 指定来源；`agent clone <source> <name>` 是显式别名。两者都会先验证来源和目标，写入需要 `--yes`，支持 `--dry-run`，并将原子、仅 owner 可读写的复制委托给 `AgentPresets.copy`。`agent edit` 因服务没有就地编辑 API 而明确拒绝；CLI 不调用编辑器，也不接受未经检查的 composition 文本。`agent validate` 只检查注册表现有的 discovery health，不宣称所有 plugin 行都能在活动 Agent 中挂载。只有声明了随附 headless 驱动的 profile 才会执行 `agent run`，该操作会真实启动并可能需要凭据；`agent resume` 明确拒绝。Workflow list、inspect 和 validate 从持久化 session 日志投影已有的 `tool-workflow/*` 记录；每个 run 摘要都有派生的 `status`：明确的 `run-end` 报告其终止 `stopReason`，不完整的 run 只有在 `run-start` 时打开的所属 turn/step 仍然打开时才报告 `running`，所属 turn/step 被关闭后仍缺少 `run-end` 的 run 报告 `interrupted`。冷 persistence inspect 仅在内存中使用现有的 restart-repair closers，因此 restart 后不完整前缀不会呈现为 live。该 status 只用于观察，不增加 control 或 resume 行为。无法归属于某个 run 的损坏记录会作为 session 级 `issues` 报告，list 和 validate 会返回 validation 退出码。Workflow run 因需要活动 parent Agent 和模型路由而明确拒绝。适用的拒绝和破坏性确认错误支持 `--json`，返回 `supported:false` 或带有可执行 `next` 字段的确认拒绝。

Skill 命令在临时、无 profile 启动的树中使用已有的本地 `ctx.skills` 注册表和文件系统 provider。`skill list`、`inspect` 和 `validate` 读取项目 `.dsh/skills`/`.agents/skills` 以及配置的 user roots；不会加载 profile，也不会发起模型请求。`skill create` 只写 `$DSH_HOME/skills/<name>`，生成 `SKILL.md`、`README.md` 和 `.validation/fixture.yml`，拒绝已占用目标；除非使用 `--dry-run`，否则需要 `--yes`。`skill install`、`enable`、`disable` 和 `remove` 因不存在签名的本地生命周期或远程 source service 而返回结构化 security 拒绝；不会调用 npm 或 pnpm。

CLI 自有的 operational 报告使用稳定退出码：`0` 成功，`2` 用法，`3` 配置，`4` 验证或缺少修改确认，`5` 权限，`6` provider，`7` 未预期运行时错误，`8` security policy 拒绝，`9` 未找到。使用 `--json` 时，受支持的操作失败会输出一条带版本的错误报告，其中包含 category、数字 code 和已清理的 message；生命周期拒绝和确认响应还会包含可执行的 `next` 字段。不使用 `--json` 时，同一诊断会写入 stderr。受保护的 plugin escape hatch 会在不安全动词运行前返回 security 拒绝。Profile 启动和应用专属模型驱动保留其现有的运行时退出码。

<a id="profiles"></a>

## Profile

profile 目录包含一个 `package.json`，其中记录树外插件依赖，以及 profile manifest（元数据清单）`dsh.profile` 和其中按顺序排列的 `bundles` 列表；还包含一个 `cordis.patch.yml`，其中保存用户自己的 patch 层。

配置树以空根为起点，依次叠加以下配置层：
- `dsh.profile.bundles` 中各组合包的 patch
- profile 自身的 `cordis.patch.yml`，然后是 home 级的 `$DSH_HOME/cordis.patch.yml`
- `--patch` 指定的覆盖层

`dsh.profile.bundles` 中列出的组合包先从 dsh 安装目录解析（`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-headless`），再从 profile 自身的 `node_modules` 解析；pnpm 会将树外插件安装到该目录。

使用 `--dump-default-config` 和 `--dump-config` 可在不启动的情况下检查组合后的配置树。

层的确切优先级、flag、关闭行为、部署默认值和源码执行方式，以 [CLI（命令行界面）行为参考](reference/README.zh.md)为准。

## 开发

生产运行需要已构建的包与前端产物。请在仓库根目录单独运行 `pnpm run build`，然后使用 `pnpm dsh <args...>` 运行 TypeScript 入口并转发所有参数；模块解析约定以[源码执行参考](reference/README.zh.md#source-execution)为准。
