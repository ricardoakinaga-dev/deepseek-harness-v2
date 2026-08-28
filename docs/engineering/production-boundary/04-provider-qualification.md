# Phase 3 DeepSeek provider qualification

English | [中文](04-provider-qualification.zh.md)

Provider qualification covers the real `packages/llm/llm-deepseek` path, not only mock servers or serializer tests. Keyless tests remain the default. Real traffic is an explicit, paid-capable lane enabled only by both `DEEPSEEK_API_KEY` and `DSH_REAL_PROVIDER_TESTS=1`.

## Qualification matrix

| Surface | Required observation | Evidence status on this host |
|---|---|---|
| Credentials and endpoint | Credential source, endpoint policy, redaction, and refusal without a key | Keyless behavior is tested; real credentials were not supplied. |
| Streaming | Ordered block deltas, finish reason, usage, reasoning fields, and early close | Mock coverage exists; live proof is unavailable. |
| Tool calls | Request serialization, arguments, results, multi-round passback, and structured output | Mock and snapshot paths exist; live proof is unavailable. |
| Cancellation | Abort during connect, headers, body, and stream drain with settled resources | Local tests exist; provider-specific live timing remains unproven. |
| Errors and retry | HTTP, protocol, malformed payload, rate limit, retry budget, and terminal taxonomy | Local provider and retry tests exist; live service behavior is unavailable. |
| Files API | Upload, list, retrieve, delete, quota, and cancellation behavior | Mock coverage exists; live quota and authorization behavior are unavailable. |

## Run policy

The real lane must use a disposable session, a bounded prompt, an allowlisted endpoint, and a cost ceiling. It must record model/provider identifiers, request count, token usage, latency distributions, HTTP status classes, and sanitized failure codes without recording the key or raw sensitive payloads. A missing key or opt-in switch is `unavailable`, never an implicit paid call and never a pass.

## Provider conformance

The conformance harness should invoke the common LLM adapter interface so each provider is tested for the same stream grammar, tool round trip, usage accounting, abort settlement, and error taxonomy. Provider-specific exceptions belong in the provider's README and evidence, not in a generic normalizer that hides a divergence.

Live evidence proves only the credential, endpoint, model, and commit used by that run. It does not certify future service behavior or a different deployment.
