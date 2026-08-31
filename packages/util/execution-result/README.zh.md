# dsh-execution-result

[English](README.md) | 中文

`dsh-execution-result` 是工具、子进程、测试、浏览器和编排诊断共用的值代数。它记录终止事实，并且不会搜索输出文本来分类结果。

## ExecutionResult

`startExecution()` 在工作开始前记录不透明的执行 id、工具名称和开始时间。`finishExecution()` 增加结束时间、耗时、退出码、信号、超时与取消事实、传输状态、语义状态、可重试性、有界输出和明确的失败类别。返回对象会深度冻结。

`classifyExecution()` 为超时、取消、信号终止、传输失败、非零退出和语义失败提供各自路径。生产者明确给出的类别或可重试性优先于通用分类器。即使进程返回退出码零，超时或取消也不能产生语义成功；分类过程不会检查输出文本。

## 工具与任务投影

Shell 和后台任务 Consumer 会将冻结后的值作为结构化展示元数据携带。这样，Shell 命令的非零退出、超时或取消会继续出现在 `tool/result.meta.execution` 和终止任务快照中，即使外层工具结果仍将命令输出报告为已成功 dispatch 的值；dispatch 失败与命令语义失败是两个独立的轴。

## Model Experience

无。本包为运行时消费者记录诊断，不组装提示词、模式、消息或模型请求。

#### KV Cache effect

无；执行诊断独立于 provider 请求构造。

## Known Limitations and Deferred Work

- **能力专属含义** — 本包提供共享的生命周期词汇；每个工具或 provider 仍负责选择明确的语义类别、输出恢复策略和重试权限。
- **时钟来源** — 时间戳由调用方或主机墙上时钟提供；长时间测量所需的单调时钟采样仍由测量生产者负责。
