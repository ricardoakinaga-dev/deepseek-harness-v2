# 插件与 skill 准入

[English](plugin-extensions.md) | 中文

Harness 将插件和 skill 元数据视为准入决策，而不是沙箱。已加载的 in-process 插件仍然可以调用宿主进程能够调用的内容，因此只有受信代码才应进入 in-process bundle；manifest parser 会拒绝请求 `in-process` 隔离的不受信可执行扩展。

## Bundle 元数据

每个 workspace bundle 都通过 `dsh.bundle.security` 声明 schema `1`、`sha256` 的 `package-tree` 完整性范围、来源信任、`in-process` 隔离、能力、权限和冲突。`verify-cordis-config` 会拒绝缺失或格式错误的信封。Profile 加载会再次校验，依据解析出的安装来源推导 `system` 或 `user` 信任，拒绝信任不匹配，拒绝不支持的隔离模式，校验 patch 路径仍在包根目录内，并拒绝声明的包冲突。

默认 profile 策略允许安装所有者的 system bundle。设置 `default: deny` 的 profile，或任何 profile-local bundle，都必须允许所声明的信任、隔离、能力和权限，并在外部以 `sha256:<hex>` pin 精确的包摘要。摘要按排序后的相对路径和文件原始字节覆盖包根目录下的普通文件，并排除 `node_modules`；符号链接和特殊文件会被拒绝。

## Skill 元数据

文件系统 skill 是 instruction data，而不是可执行插件。其信封使用 `skill-directory` 完整性、`data-only` 隔离、仅有 `instructions` 能力且无宿主权限。Bundled skill 必须声明 `system` 信任，并在发现时计算哈希、加载前再次校验。本地 skill 默认是不可信且仅供用户调用；`disable-model-invocation: off` 是进入模型目录的显式选择。无效元数据会 fail-closed 地跳过。

## 残余权限

准入层不会为已经在宿主进程运行的 JavaScript 创建进程隔离。在有实现能够执行 process 隔离前，`process` 及其他更强隔离声明会被拒绝。部署接受 system bundle 就是在接受其代码权限；digest pin 可以检测替换，但不会降低代码本身的能力。Skill 被限制为 instruction data，但其文本仍是不可信的模型输入，不能通过文字授予权限。
