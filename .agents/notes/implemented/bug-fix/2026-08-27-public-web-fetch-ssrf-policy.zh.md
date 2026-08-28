# Agent Note: 公共 Web 抓取目标策略

Status: implemented

[English](2026-08-27-public-web-fetch-ssrf-policy.md) | 中文

## Problem

本地 HTTP 抓取提供方接受字面量 loopback／私有地址，也不检查主机名的 DNS 答案。同源重定向检查阻止了源变化，却不能阻止看似公共的主机名解析到内部服务；独立的“先解析再连接”还会在验证和连接之间留下 DNS rebinding 窗口。

## Decision

提供方默认拒绝特殊用途 IPv4 和 IPv6 目标，包括 loopback、未指定、link-local、unique-local、multicast、文档、基准测试、共享地址和 IPv4 映射范围。主机名会解析所有地址族，只要有一个答案不是公共地址就失败关闭。已验证的记录会交给本次请求的 Undici DNS interceptor；连接使用固定地址，同时保留原始主机用于 HTTP `Host` 和 TLS SNI。每个重定向都会重新验证和解析，因为它是独立请求。

`allowPrivateNetworks` 是面向隔离 loopback fixture 和受信任本地部署的显式配置逃生口，默认值为 `false`，只由确定性的 Web snapshot 和集成 fixture 设置。它不能替代部署级出口 allowlist、代理策略或网络命名空间隔离。

## Alternatives considered

**只阻止字面量私有 IP。** 拒绝，因为主机名可能解析到 loopback、metadata 或其他私有地址，而且仍会留下 DNS rebinding 风险。

**解析并验证后照常使用全局 fetcher。** 拒绝，因为连接可能再次执行 DNS 查询，并在验证之后选择不同地址。

**把请求 URL 改写为已验证的 IP。** 拒绝，因为 HTTPS 证书校验和 SNI 会使用 IP 而不是请求主机名；手动重建这些细节会重复 Undici 已拥有的传输行为。

**为保持兼容而默认允许私有目标。** 拒绝，因为面向模型的 Web 工具必须在 overlay 意外启用 HTTP 提供方时失败关闭。本地 fixture 明确选择加入。

## Consequences

公共抓取在建立 HTTP 连接前执行 DNS 操作，并为每个请求创建短生命周期 dispatcher。这增加了有界的准备工作，也让 DNS 失败明确可见。该策略不是完整的企业级出口控制：需要域名 allowlist、认证代理或操作系统网络隔离的部署必须在提供方之外增加这些控制。包测试覆盖特殊用途字面量、IPv4 映射 IPv6、loopback DNS、本地 fixture 选择加入，以及现有的重定向、取消、大小和解码路径。
