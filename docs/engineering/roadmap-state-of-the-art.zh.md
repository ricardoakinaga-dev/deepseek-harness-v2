# State-of-the-art 路线图

[English](roadmap-state-of-the-art.md) | 中文

生产就绪 MVP 的顺序是：

1. 在修复旧的 rescope 记录和记录基线的同时保持静态完整性。
2. 让 HTTP 出口对 private 和特殊目标、DNS rebinding、redirect 以及诊断信息 fail closed。
3. 为 startup、execution、idle、teardown、gate 和 coverage child 生命周期增加阶段预算、诊断和确定性清理。
4. 稳定 snapshot、PTY shutdown、警告所有权和 coverage merge 行为，不削弱断言。
5. 增加只读且支持 JSON 的 CLI status/inspect 切片，再增加 doctor 和持久 session/agent inventory。
6. 增加结构化可观测性、secret redaction、resource/backpressure 测量和 artifact-plane smoke 证据。
7. 改进 release check、migration/recovery 文档、Vite chunk 策略、跨平台验证和最终审计。

每一步都需要针对性测试；公开契约变化时需要成对文档；非平凡决策需要 Agent Note。行为失败尚未解决时，路线图不会把静态 gate 通过变成发布声明。
