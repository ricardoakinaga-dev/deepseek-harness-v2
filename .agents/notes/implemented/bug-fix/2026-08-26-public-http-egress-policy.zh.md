# Agent Note: Public HTTP egress policy

Status: implemented

[English](2026-08-26-public-http-egress-policy.md) | 中文

## 问题

匿名 HTTP fetch provider 需要在保持公共抓取可用的同时阻止 SSRF。这个安全决策覆盖目标分类、DNS rebinding、redirect 重新验证、部署级 egress 策略以及模型提供 URL 的持久化日志记录。

## 决策

Provider 在任何网络操作前验证直接字面目标，并在每次请求前将每个主机名解析为全部 A 和 AAAA 结果。它拒绝任何被阻止的结果，包括混合 public/private answer，并分类 IPv4、IPv6、IPv4-mapped、metadata、reserved 和 special-use 范围。同源 redirect target 会在下一次请求前重新解析、检查和分类；每个 redirect 都会发出包含已隐藏 source 与 target URL、跳数和响应状态的 audit event；允许的 redirect 还包含已验证的 hostname 与 address。

已解析的 `egressPolicy` 默认只允许公共互联网。它支持精确的 `allowedHosts` 和 `blockedHosts`、`allowedCidrs` 和 `blockedCidrs`，以及分开的 `allowPublicInternet` 和 `allowPrivateNetworks` 控制。阻止 CIDR 优先于允许 CIDR；即使启用 private network 或将 CIDR 加入允许列表，loopback、link-local、metadata、multicast、reserved 和其他硬性安全范围仍会被拒绝。同一个已解析策略同时用于 DNS 结果和已连接的对端。

默认 Node transport 连接选定的、已经验证的字面地址，而不是再次解析 URL 主机名。它在把 socket 交给 HTTP 或 HTTPS request 前检查已连接的对端，保留 URL 主机名以用于 HTTP `Host` header 和 HTTPS SNI／证书验证，并且不复用连接。现有的 scheme、credential、response、cancel、content-type 和 redirect 限制保持不变。验证与 transport 错误不会回显原始 URL 或 query value。

用于确定性测试的 resolver 和 transport seam 与 Cordis plugin 配置分离。它们接收已经验证的地址集合，不属于匿名 provider 的部署默认值；部署使用固定对端的默认 transport。公开 provider constructor 只接收 limits；自定义 dependency factory 不在根 package barrel 或部署配置中，并通过显式的 `./testing` 测试子路径提供（package 测试仍可使用源代码模块）。该子路径会被构建，因此 plain Node artifact fixture 不会导入 provider TypeScript。NAT64 的已知转换范围与其他 IPv6 special-use 范围一样会被拒绝。

`web_fetch` 参数 projector 在展示 redaction 后总是序列化规范的 `{ url }` 对象，不会保留模型的原始 JSON，因此重复 JSON key 不能把 secret 隐藏在较早的 `url` 成员中。该投影用于 native 和 Code Mode 的持久记录，而执行仍保留解析后的请求值。

## 曾考虑的替代方案

**只检查 URL 字符串。** 拒绝，因为编码后的数字地址、DNS answer、IPv4-mapped IPv6 和 redirect target 都能绕过主机名前缀检查。

**验证 DNS 后使用平台 `fetch()` transport。** 拒绝，因为平台可能在验证后再次解析主机名，留下 DNS rebinding 窗口。

**在 DNS 结果含有 private 地址时仍允许 public answer。** 拒绝，因为 resolver 的选择会成为隐式安全决策，并可能选中 private 分支。

**将所有 allowlist 放在 provider 外部。** 拒绝，因为部署需要在检查 DNS 结果、redirect 和已连接对端的位置使用声明式且可测试的目标策略；provider 仍不会把抓取内容视为可信。

**通过通用 private-network 开关或 CIDR 列表允许 metadata。** 拒绝，因为即使部署有意允许选定的 private service，云 metadata 访问仍是 SSRF 目标；硬性安全范围保持拒绝。

**解析 URL 安全时保留原始 JSON。** 拒绝，因为 JSON 解析只保留最后一个重复 key，可能丢弃仍存在于原始文本中的 secret。

## 后果

默认 provider 不再是面向 private 和 special destination 的通用 SSRF primitive。Provider 自有策略覆盖 DNS rebinding 与 redirect 重新解析，但 public address 仍然承载不可信内容，也不等同于应用 allowlist。拒绝混合 answer 并选择一个已验证地址，可能把暂时的 DNS 或连接失败变成 fail-closed provider error，而不是尝试未验证的 fallback。

Tool consumer 会在 status text、card、presentation metadata 以及 native 或 Code Mode 的持久 argument record 之前通过 display redactor 投影带 query 的 URL；client row 使用 display view，而不是持久化的原始 argument。对于声明 argument projector 的工具，增量 stream fragment 在持久副本中为空，结束的 assistant/tool-call record 携带完整的安全投影；当前执行仍接收原始解析值。确定性默认 socket 覆盖包括 HTTP 和 HTTPS 对端检查以及 TLS setup failure。每个面向模型的搜索结果或成功抓取结果都以 `[UNTRUSTED_EXTERNAL_CONTENT]` 和固定的不可信数据指令开头；其持久 result metadata 携带 `untrustedExternalContent: true`，重放会拒绝缺少该标记的 metadata。组合后的 web-fetch snapshot 使用 synthetic public fixture hostname 和仅测试 transport seam 覆盖这段措辞。

针对性的验证覆盖 provider 与 tool integration suite、web-fetch-http 源文件每文件 100% coverage、包 typecheck、URL 与 DNS policy matrix、redirect 重新解析、混合 answer 拒绝和诊断 redaction。包 README 配对文件与 web capability note 记录当前 transport 策略。
