# dsh-web-transport

English | [中文](README.zh.md)

`@deepseek-ai/dsh-web-transport` defines `ctx.webTransport`, the provider-neutral outbound HTTP capability used by credentialed web APIs. The interface accepts bounded HTTP requests and returns complete responses; a provider owns DNS resolution, egress policy, peer validation, timeouts, byte caps, redirect denial, and safe diagnostics.

API adapters provide credentials and JSON mapping. They do not call platform `fetch()` directly. The Node implementation is mounted by `dsh-web-fetch-http`, while future sandbox or remote implementations can satisfy the same interface.

## Model Experience

### Credentialed search transport

#### What the model sees

Credentialed search providers use `ctx.webTransport` for bounded outbound requests. The model receives only the provider's parsed result or a fail-closed error; credentials, DNS answers, redirects, and transport diagnostics stay outside the model transcript.

#### Token effect

Transport metadata and credentials consume no model tokens. Provider response content can affect the result text and therefore the tokens emitted by the caller's model request.

#### KV Cache effect

The transport does not set model cache policy or cache keys. Search adapters own any cache behavior for the parsed provider result.

## Known Limitations and Deferred Work

- The shipped implementation is a Node transport and does not sandbox arbitrary in-process providers. A sandbox or remote provider must enforce the same egress and response limits before untrusted extension code can make network requests.
