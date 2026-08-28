# Agent Note：页面绑定的动态 Remote capability

Status: implemented

[English](2026-08-27-page-bound-dynamic-remote-capability.md) | 中文

## Problem

动态 Cordis Client 操作可以求值 Host 半、取得浏览器源码、调用存活的 Host handler，以及结算挂起的运行批准。浏览器以前经普通 HTTP 发送这些 Remote 调用。request id 能关联一次待处理批准，却不能证明是哪个页面作答，因此另一个同源页面可以复用已观察到的批准数据。Host／Origin 栅栏建立的是部署可达性，不是页面身份。

## Decision

Connection 在接受每条 `/api/events.host` WebSocket 后生成 32 个随机字节，并把 base64url capability 作为该 socket 的第一条私有 frame 发送。浏览器载体在业务 sink 和 envelope observer 之外保留它。每个 `dynamicCordisRunner/*` Remote 请求（包括 `runHostHalf` 和 `resolveRequestRun`）都携带该 capability，经同一条 Host socket 上行；HTTP 在 Remote dispatch 前拒绝整个 namespace。

`HostConnectionService` 为每条已接受的 Host socket 保留一个以对象身份识别的 lease，只在 lease 与回传 capability 都属于该存活 socket 时准入受保护的请求。socket 关闭会撤销 lease，并中止它正在进行的请求。capability 缺失或格式错误、来自另一页面的 token、该上行中的非受保护 endpoint，或者只带 request id 而不带 capability，都会在动态 Remote handler 运行前失败。mux socket 仍然只下行，Host socket 也不接受其他 Client 消息语汇。

对于模型驱动的运行，第一次有效 `runHostHalf` 调用会在 dispatch 前，以原子方式把它的非 null 审批 request id 绑定到调用方 lease。无需启动 Host 时，经 `resolveRequestRun` 发出的直接拒绝会建立同样的绑定。绑定后，即使另一页面使用它自己的有效 capability 和已广播的 request id，来自其他 lease 的 `runHostHalf` 和 `resolveRequestRun` 也会在 gateway dispatch 前失败。第一次 Host 启动失败会释放 claim，成功结算或所有者 socket 关闭会释放绑定。

动态 Remote 方法签名与传输无关。直接 service 调用和 `WebSocketDownlinks.trustedFixture(...)` 是显式的进程内信任路径，因此单元 fixture 不会制造浏览器权限。没有等价页面绑定通道的自定义浏览器传输 hook 会对受保护 namespace fail closed。

该决策扩展了[动态包批准与归属控制](2026-08-27-dynamic-package-capability-approval.zh.md)，并收窄了 [WebSocket 载体决策](../architecture/2026-08-04-websocket-downlink-carrier.zh.md)记录的上行例外。

## Alternatives considered

**经 HTTP header 发送 bearer token。** 拒绝，因为 HTTP 请求无法标识浏览器页面。页面 A 取得的 token 可被页面 B 重放，而这正是本决策必须阻止的失败。

**把 request id、页面提供的 id，或任意有效的页面 capability 当成审批权限。** 拒绝，因为关联 id 可被观察或复制，页面 B 自己的 capability 也只能证明页面 B 持有一条 Host socket。审批序列会把 request id 绑定到第一个开始或拒绝它的 socket。

**把 capability 加入每个动态 Remote 方法签名。** 拒绝，因为传输权限会泄漏到 runner 的业务 API 和进程内调用方。Connection 拥有物理 socket，并在生成的 Remote gateway 运行前校验 capability。

## Consequences

动态浏览器操作证明的是对某一条当前已连接 Host socket 的持有，不是用户身份或用户在场。在该页面中执行的任何脚本都能使用它自己的 capability。每个已连接页面仍会收到运行通知，并可以竞速成为第一个所有者；但一个页面开始或拒绝审批后，其他页面无法用自己的 capability 继续该请求。需要用户认证的部署还需在该页面绑定之上提供认证层。

Host 事件 socket 现在承载一套窄双向协议，必须保留请求关联，直到每个响应、取消或断线。忽略 `AbortSignal` 的 handler 可能在 socket 丢失后仍完成工作，但它的响应会被丢弃。自定义传输在实现等价页面绑定之前无法调用受保护 namespace。

## Verification

真实 WebSocket 测试会创建两个页面，证明它们的 capability 不同，经页面 A 绑定一次运行，在页面 B 上拒绝页面 A 的 capability，并拒绝页面 B 自己的有效 capability 携带同一 request id 调用 `runHostHalf` 或 `resolveRequestRun`；随后接受页面 A 的结算，拒绝只有 request id 的 Host 消息，并对同一受保护 endpoint 返回 HTTP 403。每个敌对情况都会断言 Remote handler 未运行。浏览器载体测试证明该 namespace 不会回退到 fetch，在 capability frame 前失败，就绪后使用持有 capability 的 socket，并且不向 envelope observer 暴露 capability。
