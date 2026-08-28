# 当前安全状态

[English](security-current.md) | 中文

extension security declaration 区分 trust 和 isolation，解析器拒绝 `trust: untrusted` 与 `isolation: in-process` 的不安全组合。当前 VM host 仍是 cooperative containment，不能替代 process、syscall、network、resource 或 descendant-lifetime isolation。

local sandbox provider 在 primitive 不可用时 fail-closed admission，并应用配置的 filesystem 和 subprocess policy。但它尚未在每个支持的 host 上证明 hostile JavaScript、network denial、CPU 或 memory ceiling、descendant cleanup 或 crash containment。

model output、tool argument、dynamic source、remote message 和 imported file 都是 untrusted data。approval、profile composition、self-modification、publication、retention 和 privilege change 必须经过各自 owner 的 control；prompt text 不能授予这些权限。详细限制和当前 evidence 见 [plugin extensions](../security/plugin-extensions.zh.md)、[defensive patterns](../defensive-patterns.zh.md) 和 [Phase 3 isolation](../engineering/production-boundary/03-plugin-isolation.zh.md)。
