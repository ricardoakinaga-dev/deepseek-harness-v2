# @deepseek-ai/dsh-client-connection

[English](README.md) | 中文

协议消费层：客户端插件的 apply 会挂载 `ctx.connection`（共享 API 客户端 + 当前页面的 loopback 状态 + 可观察且按 generation 生效的 `hostDescription` + 单消费方流循环启动器）；导出表层携带协议约定类型、`AbstractApiClient` 抽象，以及循环的 sink／配置类型。每次就绪握手成功后，都会在 `onConnected` 之前发布完整的 `host.describe` 值；generation 失效或显式 stop 会清空它，因此原生能力消费者不会保留已经断线的判断。浏览器载体以 HTTP POST 发送普通 unary／respond，为 `events.mux` 打开只下行的 WebSocket，并在 `events.host` WebSocket 上同时承载 Host 事件和绑定 capability 的动态 Remote 调用；进程内载体满足同一双流抽象。导出的 `ClientTransportHooks` 命名了整体替换浏览器载体的页面全局量 `__DSH_TRANSPORT__`：served web app 不设置它、走 HTTP + WebSocket；拥有另一种物理传输的壳（worker 预览的 postMessage 隧道）则在此提供 `createApiClient` 与 `fetch`——当它同时持有 bundle 字节时再加 `loadBundle`——而不必 fork 本插件。Host half 持有唯一 `/api` route 及其 Fetch bridge；已注册的 Typert interceptor 会先认领自己的 Remote endpoint，未认领请求再回退 API Proxy。Loopback hostname 判定逻辑留在包内部：`/api` Host fence 与 WebSocket upgrade 会直接使用它，其他客户端插件则消费派生的 `ctx.connection.isLoopback` 状态。node 半侧的 `/api` 路由让特权方法集（`host.pickDirectory`、`host.openPath`，以及整个配置面——`settings.describe`/`openDocument`/`update`/`replace`/`mutate` 与 `credentials.describe`/`set`/`unset`；读取与原生操作也在内，因为 describe 会返回已暴露的配置、打开操作会作用于 Host 桌面，而探测任意引用会报出某条凭据来自何处——以及 agent（智能体） preset 的创作面 `agentPreset.read`/`copy`/`openDocument`/`remove`，因为组装指明了一个会话所运行的插件，读取它是侦察，而 copy/remove/openDocument 管理名单并驱动宿主桌面（创作只有复制一种写入，因此这些方法都不接收组装文本或路径）；`agentPreset.list` 与 `agentPreset.select` 不在其中——名单只携带 id 与信任级别，而选择一个 preset 并不比 `session.create` 自带的 `agentPreset` 多给任何能力，何况默认 preset 本就带着 bash）以空信任表过信任 fence，从而钉在回环——已声明的 `trustedHosts` 授权可达其余全部方法，而这些方法在真正的认证层出现之前仍只限回环本机。平台载体与 ConnectionController 循环属于包内部；apply 负责选择并驱动它们。下行边界见 [WebSocket 下行载体 Agent Note](../../../.agents/notes/implemented/architecture/2026-08-04-websocket-downlink-carrier.zh.md)。

## /api 浏览器信任栅栏

node 半侧在桥接或 upgrade 前守卫 `/api` 下的每个入口（`src/api-request-trust.ts`）。每个请求——无论是否带浏览器标记——`Host` 都必须是回环地址权威，或与某个 `trustedHosts` 条目匹配：带端口的 `host:port` 条目精确匹配，不带端口的条目匹配任意端口，两侧均经 WHATWG 归一化后比较（DNS rebinding 防御）。刻意不为无浏览器标记的 HTTP 请求开捷径：明文 HTTP 下浏览器的图片与导航读取既不带 `Origin` 也不带 Fetch-Metadata，因此无标记请求仍可能是被重绑页面发起的、响应可被读走的读取，而 Host 是重绑唯一伪造不了的请求头；WebSocket 浏览器握手会带 `Origin` 并通过同一道比较。非浏览器客户端经由回环地址、部署推导的 LAN IP 字面量或已声明的权威通过同一道栅栏。当标记存在时，如附带 `Origin`，则它必须与 Host 权威完全一致；显式的 `sec-fetch-site: cross-site` 标记一律拒绝。不是纯的、规范形 `host[:port]` 权威的 `trustedHosts` 条目——即 WHATWG 解析读回后与原文不完全一致的——会让插件加载明确报错：否则解析会悄悄授权 `harness.internal/path` 这类笔误里的 hostname，或把悬空冒号、补零端口放大成任意端口授权。HTTP 失败在任何 RPC 分发之前以纯 403 应答，upgrade 失败在启动任何事件流前拒绝握手。非回环组合必须显式信任其服务权威：Web 运行时从全接口服务器配置推导 LAN IP 字面量，cordis.yml 中的 `trustedHosts` 与 CLI（命令行界面）的 `--trusted-host` flag 则声明具名权威。`dsh web --host 0.0.0.0` 在远程访问具备认证层之前有意不受支持。这道栅栏是可达性策略，而不是认证；Web 载体不提供认证层。决策记录：[api 浏览器信任边界 Agent Note](../../../.agents/notes/implemented/architecture/2026-07-28-api-browser-trust-boundary.zh.md)。

原始 `GET /api/session.export` 路由即使 `trustedHosts` 为远程 authority 开启了普通 API 流量，也只允许回环请求。它没有独立的认证令牌，并可能包含完整的持久化转录，因此可信主机上的浏览器不能把它当作未认证的转录读取器；Host handler 仍会在准备字节前校验同源标记以及显式的 Agent/Session 身份。

## `/api` WebSocket 下行

`/api/events.mux` 仍然只下行。`/api/events.host` 首帧会发送一个新的 256 bit capability，随后才是普通 Host 事件流。Connection 把该 capability 保留在载体内，不投递给业务 sink 或 envelope observer。`dynamicCordisRunner/*` 下的调用会在 HTTP 上被拒绝，并以关联请求的形式走同一条 Host socket；`HostConnectionService` 只接受 capability 属于当前承载它的存活 socket 的调用，socket 关闭即撤销 lease。capability 缺失或格式错误会在 Remote handler 运行前 fail closed。任一 socket 结束都会使当前 connection generation 失败并重建两条流；连接就绪要求 mux socket、已收到 capability 的 Host socket，以及成功的 `host.describe` HTTP 调用。Host teardown 会终止两条 socket、中止各自的 source 和正在进行的 Host-socket 调用，并等待 source 清理完成后再返回。普通网络 GET 这些路径会返回 426，不保留 SSE（Server-Sent Events）回退；`toFetchHandler` 的 SSE 编解码只服务显式的进程内 fixture 路径。

对于模型驱动的动态运行，第一次有效的 `runHostHalf` 或直接拒绝会把审批 request id 绑定到调用方的 Host-socket lease。此后，即使另一页面提供自己的有效 capability 和已广播的 request id，它的 `runHostHalf` 与 `resolveRequestRun` 也会在 Remote handler 运行前被拒绝。成功结算或所有者 socket 关闭会释放该绑定。

ChatGPT/Codex 授权使用同一条绑定页面的 Host socket。`authorization.list`、`authorization.start`、`authorization.respond` 与 `authorization.cancel` 从不回退到 HTTP；Host 按 socket 过滤 list，只让拥有该 socket 的页面看到尝试，在提供方开始执行之前绑定返回的 attempt id，并只发送该页面的脱敏 `host/authorization-updated` 帧。关闭 socket 会取消它所拥有的尝试。`authorization.logout` 仍是 loopback 配置调用，因为它只删除本地 grant 且不携带尝试状态；任何授权调用都不会进入通用 envelope observation stream。

## 模型体验

无。协议消费层只在浏览器与主机之间搬运已经组合好的消息；这里没有任何内容进入模型请求。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与暂缓事项

- **History 会恢复未附加的会话**：打开 history 可能创建宿主侧 agent，并增加首次打开的延迟；没有仅从持久化读取的路径。
- **`/api` 桥把每个请求体整体缓冲在内存里**：`maxRequestBodyBytes`（默认 300 MiB，按默认 200 MiB 图片总量上限经 base64 膨胀加信封余量得出）因此同时是单请求的驻留内存上界；要降低它而不缩小图片限额，需要流式请求体路径。
- **自定义 `__DSH_TRANSPORT__` 载体没有 Host-socket capability hook**：在这类载体提供等价的页面绑定通道前，动态 Remote 调用会 fail closed；普通 Remote 调用继续走它的 `fetch` hook。
