# dsh-redaction

[English](README.md) | 中文

`@deepseek-ai/dsh-redaction` 是跨越持久日志、遥测和诊断输出的共享故障安全脱敏工具。它递归移除凭据字段，并清理字符串中带标签的请求头、URL 查询参数和 JWT 形式。

```ts
import { redactJsonObject, redactSensitiveText } from '@deepseek-ai/dsh-redaction'

const durableArguments = redactJsonObject({ query: 'docs', apiKey: 'secret' })
const diagnostic = redactSensitiveText('authorization: Bearer secret')
```

实时值仍由其所有者保留。调用方必须在每个观测出口应用安全副本；该工具不会修改输入，也不会尝试发现没有标签的任意不透明秘密。

## Model Experience

### Observation projections

#### What the model sees

该工具没有独立的模型 API。核心工具使用 `redactJsonObject` 生成持久参数投影，遥测和诊断使用安全的对外观测副本；执行值保持不变。

#### Token effect

该工具不添加 prompt 或 completion token。工具拥有的值被移除后，脱敏的持久投影可能减少后续回放文本。

#### KV Cache effect

脱敏不改变实时请求缓存。回放文本的任何变化都由 session 和模型请求组装层负责。

## Known Limitations and Deferred Work

- 对带标签凭据和常见 provider token 前缀的识别是启发式的，因此部署特有的不透明秘密仍需要显式 projector 或策略。权威会话日志仍然是模型可见的，本包不会改写它。
