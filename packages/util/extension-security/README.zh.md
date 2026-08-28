# @deepseek-ai/dsh-extension-security

[English](README.md) | 中文

`@deepseek-ai/dsh-extension-security` 验证可安装 bundle 与本地 skill 使用的封闭安全元数据，针对发布文件（排除包管理器的 `node_modules`）计算确定性的 SHA-256 目录摘要，并检查 profile 的完整性 pin。

这些辅助函数验证声明和准入策略；进程内 JavaScript 仍可访问宿主提供的权限。不受信任的可执行扩展不能声明 `in-process`；因此，在真正的进程 provider 可用前，当前 bundle loader 仍会拒绝声明 `process` 隔离的扩展。

## Model Experience

### Extension admission

#### What the model sees

该包没有直接面向模型的 API。已验证的 `security` 元数据决定 bundle 或 skill 是否在其工具或指令进入会话前加载。

#### Token effect

准入元数据不消耗模型 token；已准入的扩展可以添加自己的 prompt、schema 或结果。

#### KV Cache effect

该包不改变缓存 key 或缓存内容。扩展获准后，其模型可见声明才决定后续缓存影响。

## Known Limitations and Deferred Work

- 清单验证和完整性 pin 不能隔离进程内 JavaScript，也不能证明运行时行为。在允许不受信任的可执行扩展之前，仍需要进程隔离 provider 和宿主级能力强制。
