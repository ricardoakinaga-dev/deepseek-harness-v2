# dsh-redaction

English | [中文](README.zh.md)

`@deepseek-ai/dsh-redaction` is the shared fail-closed redaction utility for values crossing durable logs, telemetry, and diagnostics. It recursively removes credential-bearing object fields and scrubs labeled header, URL-query, and JWT forms in strings.

```ts
import { redactJsonObject, redactSensitiveText } from '@deepseek-ai/dsh-redaction'

const durableArguments = redactJsonObject({ query: 'docs', apiKey: 'secret' })
const diagnostic = redactSensitiveText('authorization: Bearer secret')
```

The live value remains with its owner. Callers must apply the safe copy at every observation sink; the utility does not mutate input and does not attempt to discover unlabeled opaque secrets.

## Model Experience

### Observation projections

#### What the model sees

There is no standalone model-facing API. Core tools use `redactJsonObject` for durable argument projections, while telemetry and diagnostics use safe outbound observation copies; execution values remain unchanged.

#### Token effect

The utility does not add prompt or completion tokens. A redacted durable projection can reduce later replay text when a tool-owned value is removed.

#### KV Cache effect

Redaction does not alter live request caching. Any changed replay text is owned by the session and model-request assembly layers.

## Known Limitations and Deferred Work

- Detection is heuristic for labeled credentials and common provider-token prefixes, so deployment-specific opaque secrets require an explicit projector or policy. The canonical session log remains model-visible and is not rewritten by this package.
