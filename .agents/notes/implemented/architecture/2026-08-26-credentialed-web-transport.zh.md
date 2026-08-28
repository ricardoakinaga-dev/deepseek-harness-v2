# Agent Note: 带凭据 Web 提供方的共享加固传输

Status: implemented

[English](2026-08-26-credentialed-web-transport.md) | 中文

## Problem

带凭据的 search 适配器以前各自拥有 HTTP 调用，因此匿名 fetch provider 的 DNS pinning、egress 策略、字节上限和 redirect 行为不能保护认证请求。

## Decision

`@deepseek-ai/dsh-web-transport` 定义 `ctx.webTransport`。由 `dsh-web-fetch-http` 挂载的 Node 实现会校验所有 DNS 结果、阻止不安全目标、绑定已校验的对端、应用请求和响应限制、发送固定 user agent，并拒绝所有 redirect。DeepSeek、Exa 和 Perplexity 适配器注入该能力，不再直接调用平台 `fetch()`。接口只接受有界的 GET 和 POST 请求；适配器仍负责凭据解析和响应解析。

匿名 `ctx.web` fetch provider 保留同源 redirect 跟随行为，因为它不发送环境凭据。带凭据的 provider 使用不跟随 redirect 的传输路径，并把 redirect 响应作为 provider 错误暴露。

## Alternatives considered

**在每个 search 适配器中保留独立 HTTP client。** 拒绝，因为每个适配器都必须重复 DNS、对端、redirect、超时和响应限制，任何漏点都会重新打开 SSRF。

**在 DNS 校验后复用平台 `fetch()`。** 拒绝，因为平台可能在校验后再次解析 hostname，留下 rebinding 窗口。

**把传输做成 web-runtime 方法。** 拒绝，因为与提供方无关的 egress 是独立能力，具有独立实现，web provider registry 不应拥有 HTTP client 细节。

## Consequences

认证 search 流量共享加固的 egress 策略，不能通过 redirect 转发凭据。部署必须在带凭据 search provider 之前挂载 `web-fetch-http`；缺少传输会以 loud provider-unavailable 错误失败。Node 实现不是进程沙箱，配置的 API endpoint 仍是部署方信任的权限来源。
