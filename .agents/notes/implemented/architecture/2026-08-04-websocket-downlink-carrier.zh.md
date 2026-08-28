# Agent Note: 浏览器下行 WebSocket 载体

Status: implemented

[English](2026-08-04-websocket-downlink-carrier.md) | 中文

## Problem

浏览器 Web GUI 的 `events.mux` 与 `events.host` 长期使用两条 SSE（Server-Sent Events）响应。HTTP/1.1 浏览器通常只允许每个来源约六条并发连接；每个页面永久占住两条会让同源多标签页、插件资源和普通 RPC 争抢连接槽，达到上限后不是降速而是排队阻塞。RPC 协议本身是通道无关的，约束来自浏览器物理载体，不应渗入会话/运行时对象层。

## Decision

浏览器真实载体为两类下行流各开一条独立 WebSocket：`/api/events.mux` 只发送 `MuxFrame`，`/api/events.host` 只发送 `HostFrame`。每条文本消息是一份完整的 `ServerRequest` JSON；客户端继续先校验信封，再按路径校验具体 frame union，并把窄形 `RpcRequest<Frame>` 交给既有 `ConnectionController`。两条流保持独立生命周期和无跨流顺序保证，任一条结束仍使整个 connection generation 失败并按既有退避策略重建。

mux WebSocket 只承担 host→browser 下行。普通 client→host unary 调用和对 server request 的 `respond` 继续使用 `POST /api/*`。Host WebSocket 只接受一类窄上行消息：绑定 capability 的动态 Remote 请求及其取消，具体见[页面绑定的动态 Remote capability 决策](../bug-fix/2026-08-27-page-bound-dynamic-remote-capability.zh.md)。`WebApiClient` 因而同时持有普通上行用的 HTTP `fetch`、事件投递用的 WebSocket，以及这一受保护的例外；显式 fixture 和 `InProcessApiClient(toFetchHandler(api))` 则保留进程内信任路径。进程内 fetch 载体保留 SSE 编解码，但网络上对 `/api/events.*` 的 GET 请求只返回 upgrade required，不作为浏览器兼容回退。

## Upgrade 与生命周期边界

`dsh-host-webserver` 提供与普通 route 并列的精确 upgrade-route 注册点，只按 pathname 分发 Node upgrade socket，隔离原始 socket 错误，并在 server teardown 期间等待仍存活的升级连接关闭；它不认识 Harness 帧或 WebSocket 消息。`dsh-client-connection` 拥有 WebSocket handshake、frame 写出和流取消，并在 upgrade 前复用 `/api` 的 Host／Origin 信任栅栏。未受信任的 authority 或跨来源 Origin 在 `ctx.apiProxy.events.*` 启动前即被拒绝。

浏览器 abort 或 socket close 会取消对应的 host 流；关闭 Host socket 还会撤销它的动态 Remote capability，并中止与该 socket 关联的请求。插件 teardown 会等待 source iterator 完成清理。host 流中途抛错时，载体发送一个现有的 `stream/error` frame 后关闭 socket；客户端把该 frame 收敛为连接丢失，不投递给业务 sink。mux socket 在 open 时报告就绪；Host socket 只在收到私有 capability frame 后报告就绪，connection handshake 还会等待 `host.describe` HTTP 调用成功后才发布 connected。

## Verification

webserver 约定测试钉住 upgrade pathname 分发、重复注册拒绝、资源释放与 teardown；connection 的真实网络测试钉住两条 WebSocket 各自的信任检查、frame 顺序、流错误、关闭时取消、每 socket capability 唯一性、复制 token 拒绝、第一条 socket 绑定审批后第二条 socket 自己的 capability 被拒绝，以及只有 request id 的批准拒绝。客户端测试证明下行创建 `ws:`／`wss:` URL，普通 unary 与 `respond` 仍调用 HTTP `fetch`，受保护的动态 Remote 调用则在 Host capability 到达前 fail closed。

## Alternatives considered

**用一条 WebSocket 复用 mux 与 host。** 这会新增 channel tag、复用队列与单连接背压策略，并改变现有双流 readiness 语义；两条 WebSocket 已避开 HTTP/1.1 六连接上限，同时让本次变更保持在物理载体层。

**把所有 unary 与 respond 一并迁入全双工 WebSocket。** 这会为无需页面绑定的方法改写超时、HTTP 状态、信任栅栏和请求关联行为。HTTP 仍是普通上行；只有安全敏感的动态 Remote namespace 使用 Host socket。

**保留网络 SSE 回退。** 双载体会让生产浏览器路径可因代理或握手差异静默分叉，并让连接上限问题继续存在于一个受支持分支；预发布阶段只交付 WebSocket 下行，失败由既有重连与连接状态显式呈现。

**依赖 HTTP/2 扩大并发连接能力。** 内置开发服务器是明文 Node HTTP/1.1，部署前置代理也不是产品可依赖的不变式；物理下行应直接使用不受该连接池限制的浏览器原语。

## Consequences

每个 Web 页面仍有两条长期事件连接，但它们不再消耗浏览器的 HTTP/1.1 六连接配额；运行时继续消费原有双流并保留所有重连、流修复和跨流无序语义。Host 载体还按 socket 维护请求关联和一份 capability lease。代价仍是 webserver 的一个 upgrade 注册面、connection 包 Host 半侧的 WebSocket 实现依赖，以及分别维护浏览器 WebSocket 与进程内 SSE 编解码。
