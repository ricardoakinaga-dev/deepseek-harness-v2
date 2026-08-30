# Agent Note：Harness 中的 ChatGPT/Codex OAuth

Status: implemented

[English](2026-08-29-chatgpt-codex-oauth-web.md) | 中文

## 问题

已安装的 `openai-codex` provider 已经能对接 Codex Responses API，但 Harness Web 配置面没有完整取得 ChatGPT grant 的途径。浏览器登录需要 Host 拥有的 loopback 回调、供无头使用的设备码选项、可持久化的 refresh 状态，以及一个能渲染人工交互 prompt、又不会把 token 或答案放进通用事件的页面。

## 决策

`dsh-llm-pi-ai` 在 provider profile 尚不存在时，就注册 `llm-pi-ai/openai-codex` 授权 flow。浏览器方法使用 Codex OAuth client id、PKCE、新 state，以及固定的 `http://localhost:1455/auth/callback` redirect。Host 回调监听器只接受预期路径、loopback host、匹配 state 且 URL 长度受限的 GET 请求；备用 prompt 只接受来源和 state 都匹配的完整 redirect URL。设备码方法使用 Codex user-code 和轮询端点，并限制响应大小、支持取消以及提供方的 pending/slow-down 状态。

授权协调器把尝试保存在 Host 内存中。`authorization.start` 返回脱敏的 starting 视图，notice 与 prompt 作为私有 `host/authorization-updated` 帧只发送给发起尝试的 socket。`authorization.list` 同样绑定 socket，并按 lease 过滤基线。回答必须带当前 prompt id、有效选项和非空答案；答案从不记录，也不复制到任何视图。关闭 socket 会取消它拥有的尝试，登出只删除提供方拥有的本地记录。

成功的 token 交换必须含有 ChatGPT account id claim，并通过已有的 pi-ai credential store 写入。Codex provider route 使用同一个有上限的 refresh 函数，login/refresh 写入继续位于记录提供方的跨进程 mutation 锁内。`credentials-local` 把 grant payload 存为带认证的 AES-256-GCM 信封，使用仅属主可读的 sidecar 密钥；启动时一次性迁移旧的明文 grant，缺失或被篡改的密钥或信封则 fail closed。

Models 页面渲染专用的 ChatGPT/Codex 卡片，支持浏览器和设备 notice、select/text/secret prompt、取消、重试及本地登出。授权成功后，卡片通过带 revision 检查的 settings mutation 具化休眠的 catalog profile，因此成功登录后无需第二次配置即可选择模型。

## 备选方案

**通过普通 HTTP API 暴露 pi-ai login。** 否决：长时间的浏览器回调和 prompt 会脱离发起它的页面，另一个本地页面也可能读取或回答其临时状态。

**持久化尝试和 prompt 答案。** 否决：只有提供方 grant 需要持久化；尝试状态可以通过重新开始恢复，而持久化答案会扩大机密暴露面，却不会帮助 token refresh。

**保留明文 YAML grant 或新建 token store。** 否决：已有 credential seam 已经拥有记录写入和 refresh 串行化。只加密提供方拥有的 grant payload 可以保留这个 API，同时保护被单独暴露的 YAML 副本；若要更强的同 UID 隔离，OS keychain 仍应作为未来的独立 provider。

## 后果

浏览器路径在登录期间依赖本地 `1455` 端口，并要求 Host WebSocket 保持连接。浏览器重载或 Host 重启会放弃临时尝试，但不会在持久 Session 日志中留下 pending prompt。本地凭据文档现在有一个必须一起备份并保护的 sibling key 文件。OAuth client id 和 provider endpoint 遵循已安装的 Codex 协议；上游协议变化时必须同步更新这个适配器。

## 验证

- Codex OAuth 测试覆盖 PKCE 回调完成、state 校验、回调响应 header、设备码 pending 轮询、token refresh 和取消。
- credentials-local 测试覆盖加密写入、仅属主权限、旧版迁移、sidecar 缺失、信封篡改以及原有 watcher/lock 行为。
- Host API 与 Connection 测试覆盖异步 start、prompt 回答、登出、按 socket 过滤 list、私有帧、跨 socket 尝试拒绝和断开取消。
- 新 flow 与受保护传输加入组合后，现有 Models UI、authorization、LLM、API 与 Connection 测试仍保持通过。
