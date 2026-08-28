# 插件系统地图

[English](plugin-system-map.md) | 中文

每项贡献都作为 Cordis effect 或事件监听器注册。能力 seam 只有在 Service Definition 命名类型化服务、Provider 注册实现、Consumer 通过服务使用它时才完整。Registry 返回 disposer，reload 和 teardown 必须移除所有自有注册。

重要关系如下：

- `dsh-llm` 定义 model request，Provider 实现 DeepSeek transport，agent loop 消费该服务。
- `dsh-shell`、`dsh-fs`、`dsh-web`、`dsh-subagent` 和 `dsh-workflow` 定义能力 API，并通过 Consumer 暴露工具。
- `dsh-session` 拥有持久记录以及 query/projection 服务；snapshot、replay、telemetry 和 SDK 消费这些记录。
- `dsh-preset` 组合 profile；`dsh-boot` 和应用 bin 将 profile 转为可运行的 loader 树。

运行时不变式在权威事件流或可变数据中断言自有关系。插件元数据、服务存在性和 effect 存在性不能替代行为。新的模型可见输入必须有会话事件，以便 replay 重建它。
