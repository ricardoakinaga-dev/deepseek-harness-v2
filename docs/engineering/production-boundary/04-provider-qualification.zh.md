# Phase 3 DeepSeek provider 资格验证

[English](04-provider-qualification.md) | 中文

Provider 资格验证覆盖真实的 `packages/llm/llm-deepseek` 路径，而不仅是 mock server 或 serializer 测试。无 key 测试仍是默认路径。真实流量是一个明确的、可能产生费用的 lane，只有同时设置 `DEEPSEEK_API_KEY` 和 `DSH_REAL_PROVIDER_TESTS=1` 才能启用。

## 资格矩阵

| 关注面 | 所需观察 | 这台主机上的证据状态 |
|---|---|---|
| Credential 和 endpoint | Credential 来源、endpoint policy、redaction 以及无 key 时的拒绝 | 已测试无 key 行为，未提供真实 credential。 |
| 流式传输 | 有序 block delta、finish reason、usage、reasoning 字段和提前关闭 | 存在 mock 覆盖，实时证明不可用。 |
| Tool call | Request serialization、参数、结果、多轮 passback 和 structured output | 存在 mock 和 snapshot 路径，实时证明不可用。 |
| 取消 | 在连接、headers、body 和 stream drain 期间 abort，并完成资源 settlement | 存在本地测试，provider 专属的实时 timing 仍未证明。 |
| 错误和 retry | HTTP、protocol、格式错误 payload、rate limit、retry 预算和终止 taxonomy | 存在本地 provider 与 retry 测试，实时服务行为不可用。 |
| Files API | Upload、list、retrieve、delete、quota 和取消行为 | 存在 mock 覆盖，实时 quota 与 authorization 行为不可用。 |

## 运行策略

Real lane 必须使用 disposable session、有界 prompt、allowlist endpoint 和费用上限。它必须记录 model/provider 标识、请求数量、token usage、latency 分布、HTTP status 类别和已清理的 failure code，但不能记录 key 或原始敏感 payload。缺少 key 或 opt-in 开关时状态是 `unavailable`，绝不是隐式付费调用，也绝不是通过。

## Provider 一致性

Conformance harness 应调用通用 LLM adapter 接口，让每个 provider 接受相同的 stream grammar、tool round trip、usage accounting、abort settlement 和 error taxonomy 测试。Provider 特例应写在 provider 自己的 README 和证据中，而不是由隐藏差异的通用 normalizer 吸收。

实时证据只证明该次运行所使用的 credential、endpoint、model 和 commit。它不能证明未来的服务行为，也不能证明另一个部署。
