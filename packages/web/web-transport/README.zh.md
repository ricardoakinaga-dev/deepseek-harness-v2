# dsh-web-transport

[English](README.md) | 中文

`@deepseek-ai/dsh-web-transport` 定义 `ctx.webTransport`，这是凭据型 Web API 使用的、与提供方无关的出站 HTTP 能力。接口接受有界 HTTP 请求并返回完整响应；提供方负责 DNS 解析、出站策略、对端校验、超时、字节上限、拒绝重定向和安全诊断。

API 适配器负责凭据和 JSON 映射，不直接调用平台 `fetch()`。Node 实现由 `dsh-web-fetch-http` 挂载，未来的沙箱或远程实现可以满足同一接口。

## Model Experience

### Credentialed search transport

#### What the model sees

带凭据的搜索 provider 使用 `ctx.webTransport` 发出有界出站请求。模型只接收 provider 解析后的结果或故障安全错误；凭据、DNS 地址、重定向和传输诊断不会进入模型 transcript（记录）。

#### Token effect

传输元数据和凭据不消耗模型 token。Provider 响应内容可能影响结果文本，进而影响调用方模型请求发出的 token。

#### KV Cache effect

Transport 不设置模型缓存策略或缓存 key。搜索适配器负责解析后 provider 结果的任何缓存行为。

## Known Limitations and Deferred Work

- 当前发布的实现是 Node transport，不能隔离任意进程内 provider。在允许不受信任的扩展代码发出网络请求前，沙箱或远程 provider 必须执行相同的出站和响应限制。
