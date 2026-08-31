# dsh-execution-result

English | [中文](README.zh.md)

`dsh-execution-result` is the shared value algebra for tool, subprocess, test, browser, and orchestration diagnostics. It records terminal facts and classifies them without searching output text.

## ExecutionResult

`startExecution()` captures an opaque execution id, tool name, and start timestamp before work begins. `finishExecution()` adds end time, duration, exit code, signal, timeout and cancellation facts, transport status, semantic status, retryability, bounded output, and an explicit failure category. The returned object is deeply frozen.

`classifyExecution()` gives timeout, cancellation, signal termination, transport failure, non-zero exit, and semantic failure their own paths. An explicit producer category or retryability decision wins over the generic classifier. A timeout or cancellation can never produce semantic success, even when the process reports exit code zero; output is never inspected for classification.

## Tool and job projections

Shell and background-job consumers carry the frozen value as structured presentation metadata. A shell command's non-zero exit, timeout, or cancellation therefore remains visible in `tool/result.meta.execution` and terminal job snapshots even when the outer tool result still reports the command output as a successfully dispatched value; dispatch failure and command semantic failure are separate axes.

## Model Experience

None, as this package records diagnostics for runtime consumers and does not assemble prompts, schemas, messages, or model requests.

#### KV Cache effect

None; execution diagnostics are independent of provider request construction.

## Known Limitations and Deferred Work

- **Capability-specific meaning** — this package supplies shared lifecycle vocabulary; each tool or provider still chooses its explicit semantic category, output recovery policy, and retry authority.
- **Clock source** — timestamps are supplied by the caller or the host wall clock; monotonic duration sampling remains the responsibility of long-running measurement producers.
