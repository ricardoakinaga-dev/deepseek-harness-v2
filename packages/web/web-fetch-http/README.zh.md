# @deepseek-ai/dsh-web-fetch-http

[English](README.md) | 中文

一个匿名公共 HTTP(S) `WebFetchProvider`，用于 harness [web 能力 seam](../web/README.zh.md)（`ctx.web`）。它获取具体 URL，返回状态码和长度受限的解码内容。

这是一个**实现**包：它向 `ctx.web` 注册提供方，不拥有该键，也不注册面向模型的工具。它是函数／命名空间插件（`inject: ['web']`）。

## 职责拆分

提供方拥有**安全资源获取**：URL 验证、可配置的 egress 策略、HTTP 传输、重定向策略、资源兜底超时、中止传播、字节上限、charset 解码、内容类型分类与二进制拒绝。`@deepseek-ai/dsh-tool-web` 拥有**呈现**（HTML→markdown、截断格式）。非 2xx HTTP 响应是*结果*（状态码 + 解码主体），不是错误；`WebError` 只用于无法安全获取或表示资源的失败。

提供方的 `timeoutMs` 是直接 `ctx.web.fetch()` 调用方和配置有误的部署所用的资源兜底，不是面向模型的工具调用预算。[`dsh-tool-call-timeout-policy`](../../guard/timeout-policy/README.zh.md) 拥有 `web_fetch` 工具调用预算，并让 `exec.signal` 在超时时触发，以强制执行该预算。

同一个插件还提供 `ctx.webTransport`，这是带认证搜索适配器使用的、与提供方无关的 HTTP 能力。适配器把受限的方法、标头和主体值交给这里的 Node 实现；它们不会直接调用平台 `fetch()`。带凭据的请求使用相同的 DNS／egress／对端验证、超时、响应字节上限和禁止重定向策略，而凭据与响应解码仍由各提供方包负责。

已交付的 web 工具部署会把提供方兜底设为高于工具预算，因此模型调用通常返回 `TOOL_TIMEOUT`。如果外层截止期限先于提供方的兜底超时触发，提供方会报告 `WEB_ABORTED`，外层策略再将其替换为 `TOOL_TIMEOUT`。因此，`WEB_FETCH_TIMEOUT` 表明直接服务调用方的提供方预算已经耗尽。

## 传输卫生

- 只接受 `http:` 和 `https:` URL；拒绝 URL 中的凭据（`WEB_BLOCKED_URL`）以及过长／格式错误的 URL（`WEB_INVALID_URL`）。
- 默认 egress 策略在建立连接前拒绝本地和特殊目标：loopback、私有、link-local、multicast、未指定、保留地址、IPv4 映射的私有地址，以及已知云元数据地址，例如 `169.254.169.254`、`168.63.129.16` 和 `100.100.100.200`。`allowPrivateNetworks` 可以显式允许 RFC1918、CGNAT 或 IPv6 ULA 范围，但 loopback、link-local、metadata、multicast 和保留范围仍然被拒绝。
- 在每次请求前解析主机名的全部 A/AAAA 结果。只要有一个结果被阻止，就拒绝整个结果集，因此混合公共／私有响应会失败关闭。重定向目标会在下一次连接前再次解析、分类，并重新执行同源检查。
- 支持精确的 `allowedHosts`／`blockedHosts` 列表以及 `allowedCidrs`／`blockedCidrs` 列表。主机条目使用标准化后的精确匹配；阻止 CIDR 优先于允许 CIDR，硬性安全范围不能加入允许列表。
- 默认 Node 传输连接到已验证的字面 IP，检查已建立连接的对端，并且不复用连接。它保留 URL 主机名用于 HTTP `Host` 标头以及 HTTPS SNI／证书验证，防止 DNS rebinding 选择另一对端。
- 强制执行 URL 最大长度、响应字节上限（`WEB_FETCH_TOO_LARGE`）、解码主体字符上限、超时（`WEB_FETCH_TIMEOUT`）和重定向跳数上限。
- 把调用方的中止信号（`WEB_ABORTED`）传播到网络请求与流式读取。
- 只跟随**同源**重定向；跨源重定向以 `WEB_REDIRECT_BLOCKED` 失败，要求发起新的工具调用（沿用 Claude Code 的 WebFetch 模式）。
- 发送显式的产品 `User-Agent`，绝不伪装成浏览器。
- 不受支持的内容类型（例如二进制）以 `WEB_UNSUPPORTED_CONTENT_TYPE` 拒绝。
- 发出结构化的 `fetch/audit` logger 记录，其中包含已隐藏的 URL、目标决策、已解析地址、耗时、状态和保留的响应字节数；redirect 记录还包含已隐藏的 source 与 target URL、跳数和 redirect status，audit sink 失败不会改变获取行为。
- 显式的 `./testing` package 子路径仅用于确定性 fixture；它不属于根 provider barrel 或 Cordis 部署面。

## 配置

| 配置键 | 默认值 | 含义 |
|---|---|---|
| `maxUrlLength` | `2048` | 接受的请求 URL 最大长度。 |
| `maxResponseBytes` | `5_000_000` | 响应主体最大字节数。 |
| `maxBodyChars` | `100_000` | 解码主体最大字符数。 |
| `timeoutMs` | `30_000` | Node 定时器范围内的抓取超时：直接 `ctx.web.fetch()` 调用方的资源兜底，而非面向模型的工具调用预算（后者属于 `dsh-tool-call-timeout-policy`）。 |
| `maxRedirects` | `5` | 同源重定向最大跳数（`0` 表示完全不跟随）。 |
| `userAgent` | `deepseek-harness/…` | `User-Agent` 标头。 |
| `egressPolicy` | 仅公共互联网 | 嵌套的 `allowPublicInternet`、`allowPrivateNetworks`、精确主机列表和 CIDR 列表。metadata 与其他硬性安全范围仍会被拒绝。 |

数值限制会在插件构造时验证：除 `maxRedirects` 外，每个上限都必须是正的有限数；`maxRedirects` 必须是非负整数。无效值会抛出异常，不会静默构造限制荒谬的提供方。

## 模型体验

通过 [`dsh-tool-web`](../tool-web/README.zh.md) 间接影响；该工具把此提供方经 `maxBodyChars` 限制的解码文本或由 HTML 转换得到的 markdown 置于抓取结果包装层中，并保留提供方失败；重定向、标头与传输机制保持隐藏。

#### KV Cache 影响

不会直接导致 KV Cache 失效；请求前缀变更由上述消费方负责。

## 已知限制与暂缓事项

- **目标策略不建立内容信任**：主机和 CIDR 列表控制提供方可以连接的位置；公共响应仍是不可信数据，可能包含 prompt injection 指令。
- **只解码文本内容**：包括 html/xhtml 与 `text/*` 加 JSON/XML 家族；缺少 `Content-Type` 或任何二进制类型都会抛出 `WEB_UNSUPPORTED_CONTENT_TYPE`，可提取文本的 PDF 解码属于明确的暂缓工作。
- **charset 只来自 `Content-Type` 标头**（默认为 UTF-8）：HTML `<meta charset>` 声明会被忽略；声明但无法识别的 charset 标签会抛出异常，而非回退。
