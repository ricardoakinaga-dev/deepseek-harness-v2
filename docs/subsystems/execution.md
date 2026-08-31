# Execution Diagnostics

English | [中文](execution.zh.md)

`dsh-execution-result` is the shared value algebra for tools, subprocesses, jobs, tests, browser checks, and orchestration. It records facts at the execution boundary so consumers can reason about transport and process outcomes without searching stdout or stderr for words.

## Orthogonal execution facts

An execution has one opaque identity and two output streams. Transport status says whether the invocation channel worked; execution status says how the lifecycle ended; semantic status says what the capability means by the result. `failureCategory` and `retryable` make the failure and retry policy explicit. These axes can coexist: a command can reach its process boundary with a non-zero exit while the surrounding tool dispatch succeeds.

```ts type-equiv
/** Failure categories shared by tools, subprocesses, tests, and orchestration. */
type ExecutionFailureCategory =
  | 'TOOL_PROTOCOL_ERROR'
  | 'TOOL_EXECUTION_ERROR'
  | 'COMMAND_FAILURE'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'SIGNAL_TERMINATION'
  | 'DEPENDENCY_FAILURE'
  | 'ENVIRONMENT_FAILURE'
  | 'AUTH_FAILURE'
  | 'NETWORK_FAILURE'
  | 'TEST_FAILURE'
  | 'BUILD_FAILURE'
  | 'LINT_FAILURE'
  | 'TYPECHECK_FAILURE'
  | 'RUNTIME_FAILURE'
  | 'BROWSER_FAILURE'
  | 'MODEL_FAILURE'
  | 'SUBAGENT_FAILURE'
  | 'CONTEXT_FAILURE'
  | 'COMPACTION_FAILURE'
  | 'SANDBOX_FAILURE'
  | 'UNKNOWN_FAILURE'
```

```ts type-equiv
/** Text and loss information retained for one output stream. */
interface ExecutionOutput {
  /** Retained output text; it may be a bounded tail. */
  readonly text: string
  /** Whether the complete stream contained bytes omitted from `text`. */
  readonly truncated: boolean
  /** Optional path to a complete spill artifact. */
  readonly spillPath?: string
}
```

```ts type-equiv
/** Identity and start timestamp captured before invoking the capability. */
interface ExecutionStart {
  readonly executionId: ExecutionId
  readonly tool: string
  readonly startedAt: number
}
```

```ts type-equiv
/** Facts supplied by a tool, subprocess adapter, or orchestration caller at settlement. */
interface ExecutionFacts {
  readonly finishedAt?: number
  readonly exitCode?: number | null
  readonly signal?: string | null
  readonly timedOut?: boolean
  readonly cancelled?: boolean
  readonly transportStatus?: TransportStatus
  readonly semanticStatus?: SemanticStatus
  readonly retryable?: boolean
  readonly stdout?: string | ExecutionOutput
  readonly stderr?: string | ExecutionOutput
  /** Explicit category wins over the generic classifier when the producer knows more. */
  readonly failureCategory?: ExecutionFailureCategory
}
```

```ts type-equiv
/** Complete, immutable diagnostic result for one settled execution. */
interface ExecutionResult extends ExecutionStart {
  readonly finishedAt: number
  readonly durationMs: number
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly cancelled: boolean
  readonly transportStatus: TransportStatus
  readonly executionStatus: ExecutionStatus
  readonly semanticStatus: SemanticStatus
  readonly retryable: boolean
  readonly stdout: ExecutionOutput
  readonly stderr: ExecutionOutput
  readonly failureCategory: ExecutionFailureCategory | null
}
```

## Producers and projections

`startExecution()` captures identity before work; `classifyExecution()` derives lifecycle and failure fields from explicit facts; `finishExecution()` freezes the complete result. A timeout, cancellation, signal termination, transport failure, or non-zero exit follows its own classification path, and output content never changes that classification.

Shell tools project the result into `tool/result.meta.execution`, while background jobs carry it in terminal snapshots and direct tool metadata. The model-facing text remains the capability's presentation; structured execution facts remain available to evidence builders and operational diagnostics. The lower-level `SubprocessOutcome` remains intentionally unclassified because subprocess providers do not own the meaning of every consumer's execution.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->
<!-- END GENERATED cordis-surface -->

## Model Experience

None. This package contributes no prompt section, model-facing schema, message, or request field; consumers decide whether structured facts belong in a tool result or a job projection.

## Known Limitations and Deferred Work

- **Capability-specific semantics** — producers choose the category, retry authority, and output retention policy appropriate to their capability.
- **Clock source** — callers provide wall-clock timestamps; long-running producers remain responsible for monotonic duration sampling when they need it.
