# 执行诊断

[English](execution.md) | 中文

`dsh-execution-result` 是工具、子进程、任务、测试、浏览器检查和编排共用的值代数。它在执行边界记录事实，使消费方无需在 stdout 或 stderr 中搜索词语即可分别判断传输与进程结果。

## 正交的执行事实

一次执行具有一个不透明标识和两个输出流。传输状态表示调用通道是否工作；执行状态表示生命周期如何结束；语义状态表示该能力如何解释结果。`failureCategory` 与 `retryable` 显式记录故障和重试策略。这些轴可以同时成立：命令可以到达进程边界并以非零退出，同时外围工具 dispatch 仍然成功。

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

## 生产方与投影

`startExecution()` 在工作开始前记录标识；`classifyExecution()` 根据显式事实派生生命周期和故障字段；`finishExecution()` 冻结完整结果。超时、取消、信号终止、传输失败或非零退出都走各自的分类路径，输出内容不会改变分类。

Shell 工具将结果投影到 `tool/result.meta.execution`，后台任务将它带入终止快照和直接工具元数据。面向模型的文本仍是能力自己的 presentation；结构化执行事实则提供给 evidence 构造器和运行时诊断。较低层的 `SubprocessOutcome` 仍然有意不分类，因为子进程提供方并不拥有每个消费方的执行语义。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->
<!-- END GENERATED cordis-surface -->

## Model Experience

无。本包不贡献 prompt 片段、面向模型的 schema、消息或请求字段；消费方决定结构化事实属于工具结果还是任务投影。

## Known Limitations and Deferred Work

- **能力特定语义** — 生产方选择适合其能力的分类、重试权威和输出保留策略。
- **时钟来源** — 调用方提供 wall-clock 时间戳；需要单调时长采样的长时间生产方仍自行负责。
