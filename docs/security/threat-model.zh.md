# 安全威胁模型

[English](threat-model.md) | 中文

Harness 接收来自不同信任域的模型输出、工具参数、URL、凭据、文件、子进程请求和会话数据。模型内容和抓取的 web 内容都是不可信指令；仅仅因为内容进入 prompt 或工具结果，就不能获得权限。持久文件、子进程边界和 wire 输入都需要解析与验证。

最高优先级的网络威胁是通过 web fetch 和带凭据的 search Consumer 进行 SSRF。共享的 hardened transport 限制 scheme、URL 凭据、redirect、响应大小、content type、请求时间和请求方法；其已解析的 egress 策略控制 public/private 目标、精确主机和 CIDR。它拒绝 loopback、link-local、metadata、multicast、映射、保留和其他硬性安全目标，拒绝混合的 DNS 结果，绑定已验证的对端。transport 拒绝所有 redirect，因此带凭据的 search provider 不能跟随带凭据的 redirect。

其他控制仍然必要：诊断和 telemetry 必须隐藏凭据，fetch presentation 和 UI 展示必须使用安全的显示 URL，shell 和 filesystem 必须使用已配置的策略，session projection 不能暴露 secret。共享 observation redactor 会从 telemetry 和持久化的工具参数副本中移除已识别的凭据键、请求头、查询参数、JWT 和常见 provider key；普通文本中任意没有标签的秘密仍需部署方制定规则，模型可见的权威会话日志也不会被重写。`web_fetch` projector 会序列化规范的安全参数对象，而不是保留原始 JSON，从而阻止重复 key 绕过 redaction。工具可以提供自有的 `logArguments` 投影器；循环会将其应用于持久化的 assistant 分片／消息、原生 `tool/call`、Code Mode dispatch 记录和流式工具调用分片，同时执行仍保留原始参数。面向模型的搜索结果和成功抓取结果带有结构化 `[UNTRUSTED_EXTERNAL_CONTENT]` 标记以及 `untrustedExternalContent: true` metadata；缺少该标记的重放 metadata 会被拒绝。安全测试覆盖字面地址、DNS、redirect、IPv4/IPv6、映射地址、metadata 和 rebinding 情况。权威的包契约位于[packages/web](../../packages/web/README.zh.md)以及 credential 和 filesystem 能力文档中。

Bundle admission 现在要求 schema-1 安全元数据、package-tree SHA-256 声明、由来源推导的信任、in-process 隔离以及经过校验的 profile 策略；user 或 deny-by-default 来源还要求外部 digest pin。Skill 文件是 data-only，只允许 `instructions` 能力，本地来源默认是不可信且仅供用户调用，并在加载 bundled skill 前再次校验目录哈希。这些检查用于分类和准入扩展，不会沙箱化任意 in-process plugin JavaScript。在真正的 worker 或 subprocess 能力能够执行 process 隔离前，process 声明会被拒绝，部署仍必须把已准入代码视为可信代码。
