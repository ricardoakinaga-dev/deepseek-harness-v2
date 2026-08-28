# Agent Note: Scrub common secrets before telemetry handoff

Status: implemented

[English](2026-08-27-default-telemetry-secret-scrubbing.md) | 中文

## 问题

权威 Session 日志必须保留原始的模型可见内容，以支持确定性回放；但在部署没有挂载脱敏监听器时，telemetry 协调器可能原样发送这些内容。这样命令结果、错误或用户消息就可能默认进入共享上报后端中的 API key 或 authorization 值。

## 决策

telemetry 协调器会在现有 `session-telemetry/record` waterfall 之前，对外发副本应用一个小型内置清理器。它会清除常见凭据字段名下的值，并替换 bearer、API key、GitHub token、Google key 和 private-key 的常见文本形式。部署监听器仍是领域专用分类的扩展点，可以继续变换或拦截记录。权威 Session 日志永不改写。

## 曾考虑的替代方案

**只有部署添加监听器时才脱敏。** 否决，因为省略可选策略不能让上报后端默认成为机密汇。

**改写权威日志。** 否决，因为回放、fork 和模型重建依赖无损的原始事件。

**把所有含有 `token` 的字段或所有高熵字符串都视为机密。** 否决，因为这会不可预测地移除 token 计数和普通内容；默认策略有意保持窄化，并明确记录为启发式策略。

**在捕获 seam 中构建完整的数据分类引擎。** 暂缓，因为任意机密检测需要部署上下文、领域 schema 和持续维护的分类策略；当前 seam 提供安全的常见默认值和策略 hook。

## 后果

Telemetry 记录默认更安全，但嵌在普通文字或未知编码中的值仍可能通过。导出敏感 Session 的部署必须添加符合分类策略的规则，并把 telemetry 视为外发数据路径。清理器处理新建结构，并对循环引用作防御性处理，不改变源日志。

## 验证

Telemetry focused tests 覆盖常见 key 格式、嵌套凭据字段、有用值保留、自定义 waterfall 顺序、fail-closed 监听器异常，以及未改变的权威日志。源代码变更后必须刷新生成的 subsystem catalog 和双语配对记录。
