# runtime-diagnostics/ — host-side runtime diagnostics

English | [中文](README.zh.md)

These packages record facts about execution, environment capability, quality evidence, artifacts, and recovery state. They do not replace the product seams that produce or present those facts.

| Package | Role |
|---|---|
| [`invariants/`](invariants/README.md) | Checks package-owned runtime relationships |
| [`quality/`](quality/README.md) | Defines quality contracts, evidence, artifact review, arbitration, and completion attestations |
| [`quality-local/`](quality-local/README.md) | Persists the quality service in a session event log |
| [`upstream-reconciliation/`](upstream-reconciliation/README.md) | Analyzes and reconciles upstream Git input through isolated, evidence-bound candidates |

Execution diagnostics are shared from [`util/execution-result/`](../util/execution-result/README.md), where tools and process providers record orthogonal lifecycle and semantic outcomes.

## Model Experience

None, as these packages record host-side diagnostics and delegate every model-facing projection to capability consumers.

#### KV Cache effect

No direct effect; the consumer that projects a diagnostic owns any request-prefix change.

## Known Limitations and Deferred Work

- **Runtime diagnostics are host-local** — a remote or distributed implementation must preserve the same provenance, replay, and failure-classification guarantees.
