# `@deepseek-ai/dsh`

[English](README.md) | 中文

`dsh` 是 DeepSeek Harness 中用于启动 profile 的命令；profile 由多个插件组合包 patch 层按顺序叠加而成，其上再应用用户自己的覆盖配置。[`src/args.ts`](src/args.ts) 负责命令语法，[`src/bin.ts`](src/bin.ts) 只加载选中的运行器。无效命令、来自其他模式的选项、配置错误和启动失败都会以非零状态退出。

## 入口模式

| 命令 | 用途 |
|---|---|
| `dsh --profile <name>` | 启动位于 `$DSH_HOME/profiles/<name>` 的指定 profile。 |
| `dsh --profile headless "job"` | 运行一个全新的持久化会话，打印最终答案并退出。 |
| `dsh web` | `--profile web` 的别名。 |
| `dsh plugin --profile <name> <pnpm args>` | 通过在 profile 目录中转发给 pnpm 来管理该 profile 的插件。 |
| `dsh plugin --profile <name> list|inspect|validate` | 在不启动 profile 的情况下检查已配置的 plugin row。 |
| `dsh agent list|inspect <id>` | 在不执行的情况下列出或检查持久化 agent session。 |
| `dsh session list|inspect|export|replay <id>` | 读取持久化 session header 或事件 projection。 |
| `dsh skill list|inspect|validate <id>` | 在不执行的情况下检查本地和随附 skill。 |
| `dsh workflow list|inspect [--profile <name>]` | 在不运行 script 的情况下检查 workflow capability row。 |
| `dsh status --profile <name> [--format json|--json]` | 在不启动 profile 的情况下读取其已配置的插件清单。 |
| `dsh doctor [--profile <name>] [--format json|--json]` | 在不启动 profile 的情况下检查启动器前置条件和可选的 profile 组合。 |

运行命令时所在的目录将作为默认 workspace 根目录。`web` 和 `headless` profile 在首次使用时会从随附模板自动初始化；其他任何 profile 都必须通过 `dsh plugin` 创建。

## 应用参数

启动器只解析自身的 flag，并将其后的所有内容交给已启动的 profile；注入该 profile 的任意应用插件都可以解析这份共享的不可变快照（[`dsh-cmdline`](../../packages/boot/cmdline/README.zh.md)）。因此，启动器的 flag 必须写在最前面；启动器无法识别的第一个 token 标志着应用参数的开始：

```sh
dsh --profile web --port 8080       # --port belongs to the web app
dsh --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
dsh --profile headless "run the tests"
dsh --profile web --help            # the web app's flags, not the launcher's
dsh --help                          # the launcher's own help
```

<a id="profiles"></a>

## Profile

profile 目录包含一个 `package.json`，其中记录树外插件依赖，以及 profile manifest（元数据清单）`dsh.profile` 和其中按顺序排列的 `bundles` 列表；还包含一个 `cordis.patch.yml`，其中保存用户自己的 patch 层。

配置树以空根为起点，依次叠加以下配置层：
- `dsh.profile.bundles` 中各组合包的 patch
- profile 自身的 `cordis.patch.yml`，然后是 home 级的 `$DSH_HOME/cordis.patch.yml`
- `--patch` 指定的覆盖层

`dsh.profile.bundles` 中列出的组合包先从 dsh 安装目录解析（`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-headless`），再从 profile 自身的 `node_modules` 解析；pnpm 会将树外插件安装到该目录。

使用 `--dump-default-config` 和 `--dump-config` 可在不启动的情况下检查组合后的配置树。

`dsh status --profile <name>` 是只读的 profile 诊断命令。它解析所选 profile 的组合包层、profile patch 和 home patch，然后打印生效的非 group 插件清单；`--format json` 和 `--json` 输出供脚本使用的稳定版本化 payload。检查失败时以 1 退出，并将稳定且安全的诊断写入 stderr，不暴露 loader 细节。该命令不会启动插件、初始化随附模板、改写 manifest 或 patch、创建 `cordis.yml`，也不会修复 profile 模块后备目录。输出字段和 JSON schema 见 [CLI 行为参考](reference/README.zh.md#profile-status)。

`dsh doctor` 是只读的启动器诊断命令。它检查受支持的 Node 运行时、可选的 pnpm 可用性、符号化的 Harness home、构建后的启动器产物，以及（提供 `--profile` 时）与 `status` 使用相同的 profile 组合。警告不会令命令失败；组合错误和运行时不兼容会失败。`--format json` 和 `--json` 输出带版本的报告，其中包含稳定的 check id 和安全的修复说明。Doctor 不会创建目录、写入 profile、求值 `!!js`、启动 Cordis 或启动 provider。

Operational inventory command 是只读 projection。`agent` 和 `session` 使用持久化 JSONL；`session export` 和 `session replay` 检查 record，但不会重新执行 model 或 tool effect。`skill` 使用现有 registry 和 filesystem provider，并关闭 watch 与执行。`plugin` 和 `workflow` 检查静态 profile 组合；只有存在启用的 workflow engine row 时，`workflow` 才报告 engine。Human 输出面向 operator 保持稳定，`--format json` 或 `--json` 输出带版本的 payload。缺失的 identifier 会以非零状态返回。这些 command 不报告 live Fiber 状态，也不取代 application-owned 的可变更控制。

层的确切优先级、flag、关闭行为、部署默认值和源码执行方式，以 [CLI（命令行界面）行为参考](reference/README.zh.md)为准。

## 开发

生产运行需要已构建的包与前端产物。请在仓库根目录单独运行 `pnpm run build`，然后使用 `pnpm dsh <args...>` 运行 TypeScript 入口并转发所有参数；模块解析约定以[源码执行参考](reference/README.zh.md#source-execution)为准。
