# `dsh` CLI（命令行界面）行为参考

[English](README.md) | 中文

本参考定义 profile、session、status、version、agent、skill、workflow、doctor、web 别名、插件管理和配置 dump 等命令模式。argv 由 [`src/args.ts`](../src/args.ts) 统一解析一次，[`src/bin.ts`](../src/bin.ts) 只会动态导入选中的运行器。

## 操作发现

操作命令保持窄范围：发现和验证是只读的，删除委托给已有服务，无法安全组合的生命周期操作会明确拒绝：

```sh
dsh profile list
dsh profile inspect web
dsh profile validate web --json
dsh status --profile web --json
dsh session list --profile web
dsh session inspect <session-id> --profile web --json
dsh session quality <session-id> --profile web --json
dsh plugin list --profile web --json
dsh plugin validate --profile web --json
dsh skill list --json
dsh skill validate --json
dsh agent list --profile web --json
dsh agent create coding --profile web --from standard --dry-run --json
dsh workflow list --profile web --json
```

`dsh profile list` 只发现 `$DSH_HOME/profiles` 下已经存在的目录；不会创建 home、初始化随附模板、修复模块链接或解析 patch 文件。`dsh profile inspect` 和 `dsh profile validate` 通过与 `dsh doctor --profile <name>` 相同的检查来读取所选 profile 已有的 manifest 和文件状态。检查缺失 profile 仍然是错误；本组命令不会静默初始化它。`validate` 在 profile 检查出现错误时返回非零状态，warning 仍会保留在报告中。

`dsh status` 和 `dsh health` 是 doctor 检查的无启动别名；`--strict` 会让有意不执行的 provider probe warning 导致失败。`dsh version --json` 只读取 CLI package manifest 并返回带版本的对象，因此这些命令都不会读取 API key 或启动模型。

只读报告和可拒绝的操作接受 `--json`。其 JSON stdout 只有一个带版本的报告，不包含人类说明；失败和其他诊断信息写入 stderr。支持的 `agent run` 会把输出直接交给所选驱动。报告只包含元数据：profile 列表不会计算 `!!js`，profile 检查不会启动插件代码。

`dsh session list --profile <name>` 和 `dsh session inspect <id> --profile <name>` 使用已有的 `ctx.sessionPersistence` 服务，而不是另建文件扫描器。由于持久化服务由 profile 组合选择，profile 必须已经存在，命令也必须明确指定其所有者。CLI 会创建一个临时根，并且只启动组合出的 Typert 注册表、SessionStore 和受支持的 JSONL 持久化提供方；agent、LLM、Web 服务器和其他 profile 行都不会启动，因此不需要 API key，也不会发起模型请求。命令结束后会删除临时根。

`dsh session quality <id> --profile <name> [--json]` 使用相同的确定性本地 provider 规则 fold 检查到的质量事件，并根据 session 记录的 cwd 验证严格 artifact 字节。它为每个质量运行返回一个紧凑投影：没有运行时为 `not-run`，没有有效终止 attestation 时为 `incomplete`，无法认证的已停止或被篡改运行时为 `inconclusive`，只有有效 attestation 和可完成 stop 时为 `complete`。artifact 改变、arbitration 过期或 attestation 无效会产生错误或非完成状态，绝不会被规范化为绿色结果。

其余 session 操作也使用同一服务：`session delete <id> --profile <name> --dry-run` 只检查存在性而不改变存储；实际 JSONL 删除会被拒绝，因为隔离的 CLI 上下文无法阻止另一个进程继续写入。`session verify` 和 `session timeline` 调用非修改 `inspect()`，不提交恢复。`session export <id> --profile <name>` 默认是安全模式，只报告元数据、事件计数并省略 payload；`--format diagnostic` 增加序号、时间戳和事件类型，但仍不包含 payload；只有 `--format raw --ack-raw` 会读取完整 JSONL artifact，JSON 模式会标明已确认，终端 raw 模式会把 artifact 写入 stdout 并在 stderr 警告。`session fork` 和 `session resume` 返回带版本的 `supported:false` 拒绝，因为 CLI 没有通用 parent-agent 驱动，也不会复制事件文件或启动不完整的 profile。

### 本地 Skill

`dsh skill list [--cwd <path>] [--json]`、`dsh skill inspect <name> [--cwd <path>] [--json]` 和 `dsh skill validate [name] [--cwd <path>] [--json]` 在临时根中使用已有的 `ctx.skills` 注册表和文件系统 provider。它们读取所选项目根、`$DSH_HOME/skills` 和 `$DSH_AGENTS_HOME/skills`，不会加载 profile、求值 agent preset，也不会发起模型请求。Provider discovery 失败会报告 incomplete 并返回 provider 退出码；指定的 skill 缺失会返回 not-found 退出码。

`dsh skill create <name> --yes [--description <text>] [--no-input] [--json]` 只在 `$DSH_HOME/skills` 下写入新的目录，生成 `SKILL.md`、`README.md` 和 `.validation/fixture.yml`；生成的 capability 和 permission metadata 只是说明，不授予运行时访问权。`--dry-run` 会验证名称和目标并打印带版本的计划，但不写入。已占用目标、非法 kebab-case 名称或缺少 `--yes` 都返回非成功结果，写入器不会覆盖已有路径。`skill install`、`enable`、`disable` 和 `remove` 是明确的 security 拒绝：由于不存在签名的生命周期或远程 source service，CLI 不会为这些动词调用 npm、pnpm 或编辑器。

Agent 操作要求 profile 暴露已有的 `ctx.agentPresets` 注册表：`agent list`、`agent inspect <name>` 和 `agent validate <name>` 使用其 discovery/list/resolve/read 方法。`agent create <name> --profile <profile> [--from <source>] [--yes|--dry-run] [--name <display-name>] [--no-input] [--json]` 默认复制 roster default，或通过 `AgentPresets.copy` 复制指定来源；`agent clone <source> <name>` 是显式的 source-first 形式。两者都会在服务操作中再次检查来源、目标占用、可写 root 和确认状态；服务通过自己的 atomic authoring path 执行完整目录复制，不覆盖目标。`agent edit <name>` 因服务没有就地 editor API 而返回 `supported:false`，CLI 不调用任意编辑器，也不接受未经检查的 composition 文本。`agent remove <name> --yes` 使用服务自己的删除并拒绝随附 preset；`--dry-run` 会解析目标并报告 `changed:false`，但不会删除。Validate 是注册表的 discovery health 检查，不会挂载可执行的 preset 行。只有声明随附 `headless-runner` 的 profile 才能组合 `agent run --profile <name> <task>`，该命令执行正常的真实启动并遵循模型及凭据要求。`agent resume` 因没有通用 CLI resume 驱动而返回拒绝。

Workflow discovery 是持久化 session 日志中已有 `tool-workflow/*` 事件的投影：`workflow list` 扫描 session，`workflow inspect <run-id>` 和 `workflow validate <run-id>` 可用 `--session <id>` 缩小范围。如果所属的持久化 Turn 或 Step 已关闭但缺少 `run-end`，open run 会被报告为 `interrupted` 而不是 `running`；inspect 不会 repair 或 resume 它们。它们不执行脚本。`workflow run` 返回 `supported:false`；已有 `ctx.workflowEngine.start()` 要求活动 parent Agent，CLI 不会臆造该 owner 或声称模型免费运行。

会话命令当前只接受 `@deepseek-ai/dsh-session-persistence-jsonl`。缺少提供方、存在多个提供方、使用其他后端、包无法解析或只读存储树启动失败时，命令会明确返回非零错误；CLI 不会把这些情况转换为空会话列表。`list()` 读取轻量级持久化 header；`inspect`、`verify` 和 `timeline` 使用持久化服务的非修改 `inspect()` 方法，报告逻辑状态，不提交崩溃修复、不恢复 Session，也不创建 Agent。机器可读的拒绝和破坏性确认失败会使用非零状态，并包含可执行的 `next` 字段。

### CLI 自有退出码

无启动 operational 命令、plugin inventory、skill 命令和 agent-preset authoring 使用以下稳定映射：

| 代码 | 类别 | 含义 |
|---:|---|---|
| `0` | success | 请求或 dry run 成功完成。 |
| `2` | usage | Commander 拒绝了命令语法或选项组合。 |
| `3` | configuration | 本地 profile 或配置文档不可用。 |
| `4` | validation | 输入或发现的数据无效，包括未确认的受支持修改。 |
| `5` | permission | 当前用户不能执行所请求的文件系统操作。 |
| `6` | provider | 必需的 provider 无法加载或未完成 discovery。 |
| `7` | runtime | 发生未预期的操作失败。 |
| `8` | security | 命令被 capability 或 supply-chain policy 拒绝。 |
| `9` | not-found | 所选 profile、plugin、skill、preset 或 session 不存在。 |

`--json` 报告保持 `schemaVersion`、operation 和可执行 reason 稳定；不支持的生命周期命令始终返回非零码。旧的 `dsh plugin --profile <name> <pnpm args>` 转发器有意不属于该表，并保留 pnpm 的退出码。Profile 启动和应用专属模型驱动保留其现有的 runtime 退出码。

## Profile 启动

`dsh --profile <name>` 启动位于 `$DSH_HOME/profiles/<name>` 的 profile。生效配置树以空根节点为起点，依次叠加 profile manifest（元数据清单）的 `dsh.profile.bundles` 列表中指定的各组合包 patch、profile 自身的 `cordis.patch.yml`、home 级的 `$DSH_HOME/cordis.patch.yml`（这是各 profile 共享的机器本地偏好，因此优先于逐 profile 配置层），以及按 argv 顺序指定的各个 `--patch <path>` 覆盖层。对同一配置行，后应用的层优先。patch 会替换目标行的整个 `config` 值，而不是深度合并其中的键；patch 也可以插入新行。配置解析、schema 校验、模块解析或插件启动失败时，系统会报告错误并以非零状态退出。收到 SIGINT 或 SIGTERM 时，挂载的根节点会先 dispose（资源释放）再退出。

组合包名称先从 dsh 安装目录解析，再从 profile 目录解析。因此，内置组合包（`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-headless`）始终来自当前运行的 `dsh` 所属的安装；树外组合包则来自 profile 中由 pnpm 管理的 `node_modules`。patch 行中的裸插件 `name` 会从 profile 目录开始，按照 Node 的模块解析规则逐级向父目录查找，直至由 dsh 维护的安装后备目录 `$DSH_HOME/profiles/node_modules`。该目录为 dsh 安装中的应用和组合包所依赖的每个包各维护一个符号链接，并在每次启动时修复这些链接。

`web` 和 `headless` profile 首次使用时会从随附模板自动初始化（`web`：base + web-app；`headless`：base + headless）。其他缺失的 profile 会显式报错，并提示先审查 package 后运行 `dsh plugin --profile <name> add <package> --yes`。

### 应用参数

启动器自身的 flag 必须写在最前面，并在遇到第一个无法识别的 token 时结束；从该 token 开始的所有内容都会通过 `ctx.cmdlineArgs` 原样交给已启动的 profile，注入该 profile 的任意应用插件都可以解析这些内容（[`dsh-cmdline`](../../../packages/boot/cmdline/README.zh.md)）。因此，`dsh --profile web --port 8080` 会将 `--port` 交给 web 应用；`dsh --profile web --help` 只打印该应用的帮助信息，不启动应用；`dsh --help` 没有可供交付参数的 profile，因此会打印启动器自身的帮助信息。`-V`/`--version` 位于应用参数边界之前时，会打印启动器的版本。

每套组合只会挂载一次。普通插件注入 `cmdlineArgs`，解析所属应用的参数，并将解析结果作为服务提供。每个从 flag 取值的配置行都会注入该服务；Loader 会等到服务激活后，再对该行的配置求值（`port: !!js ctx.webStartup.port ?? 3080`），因此 flag 的优先级高于配置行中写明的值。要维持这一优先级，配置行必须保留该表达式；如果用户 patch 用字面量替换整个 `config`，也会随之移除运行时读取。帮助参数和被拒绝的参数都会请求退出：参数被拒绝时以非零状态退出，显示帮助时以 0 退出；依赖该提供方服务的配置行不会激活。在线编辑 `cordis.patch.yml` 时，系统会根据仍在运行的服务重新计算表达式，因此不会重置当前正在使用的端口。

启动器的 flag 必须写在应用参数之前，且启动器的解析器会消耗掉一个 `--`：必须以字面量 `--` 送达应用的参数需要写成 `-- --`。如果应用的第一个参数恰好等于 `web` 或 `plugin`，会选择对应的子命令。`ctx.cmdlineArgs.get()` 是共享的不可变读取：多个插件可以解析同一份快照，没有读取方的 profile 则会忽略自己的应用参数。

随附的应用接受以下命令行参数：

| Profile | 参数 |
|---|---|
| `web` | `--host`、`--port`、可重复的 `--trusted-host`、`--no-open` |
| `headless` | 任务文本，作为位置参数 |

一次性任务（`dsh --profile headless "run the tests"`）通过核心注册表创建一个全新的持久化 Agent（智能体），提交任务、等待完全停稳并对会话执行 flush，再从其持久化事件区间中推导最后一个非空 assistant 文本与最终 `turn/end` 原因。它在 stdout 打印文本，并在原因为 `completed` 时以 0 退出，否则以 1 退出。没有任务的调用是该应用的用法错误。随附 headless profile 不挂载 ApiProxy、Host、HTTP 服务器、Web 运行时或浏览器客户端；成功运行不会向 stderr 写入任何内容，也不会打开监听端口。

可在不启动的情况下检查组合出的配置树：

```sh
dsh --profile web --dump-default-config
dsh --profile web --patch ./extra.yml --dump-config
```

`--dump-default-config` 只打印组合包各层；`--dump-config` 额外加上 profile 的 `cordis.patch.yml`、home 级的 `$DSH_HOME/cordis.patch.yml` 和 `--patch` overlay。两者都会打印注释，标明每行由哪个文件提供，以及哪些 overlay 修改过它；`!!js` 表达式保持未求值，找不到目标的 patch 会报告到 stderr。dump 操作不会运行应用的命令行参数提供方，因此展示的是解析任何应用参数之前的组合配置树；如果调用中包含应用参数，dump 会拒绝该调用。

## 插件管理

`dsh plugin --profile <name> <args...>` 在 profile 缺失时先初始化它（有随附模板的用模板，其他名称只装 `@deepseek-ai/dsh-base`），然后只以 profile 目录为工作目录运行 allowlist 中的 pnpm 动词：`why`、`list`、`outdated`、`view`、`info`、`which`、`licenses` 和 `root` 是只读操作；`add`、`remove`、`uninstall`、`update` 和 `install` 必须明确带 `--yes`；root/global 覆盖以及任意 `exec`、`run` 或 `dlx` 动词会在初始化前被拒绝。相对路径 spec（`.`、`../plugin` 及其 `file:`/`link:` 形式）会先锚定到调用目录，因此在插件 checkout 中执行 `add . --yes` 安装的是该 checkout，而不是 profile。每次成功运行后，系统都会根据当前安装状态更新 `dsh.profile.bundles`：如果某项依赖解析到的包在 manifest 中声明了 `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`，该依赖就会加入配置层栈；如果某项依赖在 `update` 后获得该声明，也会随即激活。没有组合包声明的依赖仍作为普通依赖保留，并显示一次性警告；已移除的依赖则从配置层栈中删除。

Codex 与 Claude Code subagent provider 是两个彼此独立的可选 Bundle。可以只添加一个包、在同一命令中添加两个包，或独立移除任一包：

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-codex --yes
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-claude-code --yes
dsh plugin --profile <name> add @deepseek-ai/dsh-subagent-codex @deepseek-ai/dsh-subagent-claude-code --yes
dsh plugin --profile <name> remove @deepseek-ai/dsh-subagent-codex --yes
dsh plugin --profile <name> remove @deepseek-ai/dsh-subagent-claude-code --yes
```

pnpm 操作成功后只会改变磁盘上的 Profile manifest 与 Bundle 列表；正在运行的 Profile 会保留本次启动时的 Bundle 集合。添加、移除或更新 Bundle 后须重启该 Profile。这个启动边界只适用于 Bundle 成员变化，Profile 或 home 中普通 `cordis.patch.yml` 的编辑通过热重载生效。下一次启动时，每个已安装 Bundle 只注册自己的休眠 Host provider；还须在复制出的 Preset 中单独启用对应工具行，新 Agent 才能看到该工具。[Codex provider README](../../../packages/subagent/subagent-codex/README.zh.md)与 [Claude Code provider README](../../../packages/subagent/subagent-claude-code/README.zh.md)负责可执行文件、身份验证、载荷与失败细节；[base Bundle 参考](../../../packages/bundle/base/README.zh.md)负责默认依赖闭包。

```sh
dsh plugin --profile tui add github:deepseek-harness/turtle-ui --yes
dsh plugin --profile tui remove turtle-ui --yes
dsh --profile tui
```

### 无启动 Plugin inventory

`dsh plugin list --profile <name> [--json]` 读取已有 profile 的 `package.json`、依赖映射和有序的 `dsh.profile.bundles` 列表。`dsh plugin inspect <package> --profile <name> [--json]` 缩小到一个包，`dsh plugin validate [package] --profile <name> [--json]` 检查 package manifest、包路径包含关系和已声明的 bundle patch 文件，不导入 plugin 代码。这些命令不会初始化缺失 profile、运行包管理器或求值应用 composition。`list` 可能显示 `ready`、`plain`、`missing` 或 `invalid`；检查和验证在选中的数据不可用时返回 not-found 或 validation 退出码。

`dsh plugin install|enable|disable --profile <name> [args] [--json]` 有意 fail closed。这些动词没有签名且 allowlisted 的 lifecycle provider，因此 CLI 返回 `supported:false`、security 退出码和可执行的 `next`，不会把请求转发给 npm 或 pnpm。旧包管理器形式也受到保护：修改必须带 `--yes`，任意执行动词会在 profile 初始化前被拒绝。

随源码发布的 Git 托管插件会在安装期间通过 `prepare` 脚本构建，而 pnpm ≥10 默认会阻止该脚本，直到使用方明确允许。首次运行 `add` 会失败，并显示 pnpm 的 `allowBuilds` 提示；dsh 还会提示应修改该 profile 的 `pnpm-workspace.yaml`。将输出的键复制到该文件后，重新运行命令即可。安装已经构建好的 tarball 或本地 checkout 时，无需加入 `allowBuilds`。

## Web 别名

`dsh web` 是 `--profile web` 的硬编码别名；写在它之后的 flag 属于 web 应用，由组合包中的普通提供方解析。`--host` 和 `--port` 覆盖承载它们的那些行的组合取值，可重复的 `--trusted-host` 通过 `ctx.webRuntime.trustedHosts` 提供本次调用的 authority（部署表达式会拼接自己的 authority），`--no-open` 则只对本次调用关闭默认浏览器交接。客户端插件 HMR（热模块替换）接收器始终挂载，在单独运行的 `pnpm run dev:web` watcher 重建客户端 bundle 之前保持空闲。

```sh
dsh web
dsh web --no-open
dsh web --patch ./extra.cordis.yml
dsh web --dump-config
dsh web --help
```

生产 Web 运行器需要已构建的包和前端产物（`pnpm run build`）。默认服务地址是 `http://127.0.0.1:3080`；本机启动时，只在完整 Loader 配置树结算后才用默认浏览器打开该规范宿主机 URL。继承的 `SSH_CONNECTION` 或 `SSH_TTY` 非空时会跳过浏览器交接，因为本地转发地址由 SSH 客户端或编辑器持有；宿主机 URL 仍会打印。CLI 目前有意不支持 `--host 0.0.0.0`，并会以用法错误退出。本机交接前会打印英文提示 `dsh web: opening the default browser; pass --no-open to disable`；若操作系统交接失败，stderr 诊断会说明原因、给出 URL 供手动访问，服务器仍继续运行。`--trusted-host` 可添加 `/api` 浏览器信任围栏接受的具名 authority。

进程关闭时，插件树最多有 5 秒完成 dispose。首次收到 `SIGINT` 或 `SIGTERM` 时会开始优雅排空：`SIGTERM` 是监督进程发出的常规停止请求，在所有运行模式下都以 0 退出；`SIGINT` 则报告 130。第二次收到信号时会立即强制退出。如果一次性运行在正常结束时已经卡在 dispose 阶段，第一次按下 `Ctrl+C` 就会直接升级为强制退出，而不会被忽略。

所有模式都将运行命令时所在的目录作为默认 workspace 根目录，以 65,536 字节渲染预算加载适用的 `AGENTS.md` 或 `CLAUDE.md` 指令，并使用内存 SQLite 会话内容索引。每次启动 profile 时，系统都会监视 profile 与 home 两个 `cordis.patch.yml` 配置层的有效变更，并以事务方式重新应用；一次性运行模式通过有界关闭流程退出，该流程会先 dispose 监视器。

新会话默认使用 `workspace-write` 权限预设。Bash 和文件系统修改仅限于会话 workspace 与平台临时根目录；读取和网络访问不受限制，进程可见性则取决于所选沙箱后端——bwrap 在私有 PID 命名空间中运行命令并隐藏宿主进程，Landlock 与 Seatbelt 保持宿主进程可见性不变。`DSH_PERMISSION_MODE` 更改进程后备值。General settings 中存储的权限影响后续 Web 会话，不改变已打开的会话。

`DSH_TOOLS_MODE` 为进程选择 `native`、`code` 或 `both`；其他值会导致启动失败。随附的 `minimal` agent preset 会保留该部署的呈现方式，将完整系统提示词固定为 `You are a helpful software engineer assistant.`，并且仅组合持久 `bash` 和 `str_replace_editor`。创建 Web 会话时请选择极简模式；该 agent 不包含任何其他提示词段落或面向模型的插件，而共享的浏览器、workspace、持久化、沙箱与权限宿主保持不变。

## 共享部署行为

基础组合包挂载原生 DeepSeek 适配器、settings 与凭据提供方、稳定的 `web_search` 和已禁用的会话遥测。提供方凭据依次从继承环境、`$DSH_HOME/.credentials.yaml`、调用目录的 `.env` 和 `$DSH_HOME/.env` 解析；受管文档从不物化进 `process.env`，而两个 `.env` 文件都是普通启动环境层。搜索使用 `DEEPSEEK_API_KEY` 并接受 `DEEPSEEK_SEARCH_BASE_URL`；只有 patch 层插入提供方并启用 `web_fetch` 后，该工具才可用。

会话遥测默认留在本地。`DSH_TELEMETRY_MODE=FULL` 将每条已投影会话事件作为 OTLP/HTTP 日志流式发送，`DSH_TELEMETRY_MODE=FEEDBACK_ONLY` 则仅在记录反馈时上传会话日志后缀。`DSH_TELEMETRY_OTLP_URL` 选择其他 collector。任何非空的 `DSH_TELEMETRY_DISABLED` 都是具有最终效力的遥测强制关闭开关。启用遥测后，系统会在导出前使用内置启发式规则清理常见凭据字段、Bearer 令牌、API key 前缀和私钥区块；它不会删除普通消息文本、工具参数、结果或 workspace 路径。相关部署决策见[默认关闭 Agent Note](../../../.agents/notes/implemented/feature/2026-08-10-telemetry-default-off.zh.md)。

通过 `dsh plugin --profile <name> add <package-or-git-spec> --yes` 安装外部插件组合包，但必须先审查 package 及其 install scripts。安装的包拥有其依赖，并贡献其声明的 `cordis.patch.yml` 层。CLI 还随附 `@deepseek-ai/dsh-mcp-client` 作为供 patch 层使用的依赖，但默认不启用 MCP 服务器，因为每条服务器命令都是 agent（智能体）沙箱之外的受信任可执行代码。

<a id="source-execution"></a>

## 源码执行

请在仓库根目录中，于全新 checkout 之后及产物需要更新时单独运行 `pnpm run build`，然后使用 `pnpm dsh <args...>`。`package.json` 中的脚本不会构建，而是通过 `node --import tsx/esm` 启动 `apps/cli/src/bin.ts`，并转发所有参数。Typert Host 产物缺失时，profile 启动会因不含构建指引的模块解析错误而失败。这些 Host 产物存在后，如果前端或 Client plugin 组合包缺失，启动会失败并提示运行 `pnpm run build`。启动器不会检查产物是否为最新，因此已有的陈旧组合包可能继续运行旧版浏览器代码，直至重新构建。该进程会继承启动环境；当支持环境代理的 Node 版本必须遵循 `HTTP_PROXY` 和 `HTTPS_PROXY` 时，请设置 `NODE_USE_ENV_PROXY=1`。安装形式会直接启动构建后的 `apps/cli/lib/bin.js`，不会重新构建仓库。
