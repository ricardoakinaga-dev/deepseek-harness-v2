# 运行时地图

[English](runtime-map.md) | 中文

调用从 `dsh`、ACP、JSON-RPC 或打包示例等 bin 进入。bin 选择 profile 并加载 Cordis 组合。Boot 插件建立 settings、credentials、identity、interaction、persistence、能力提供方和 agent 主干。随后 loader 暴露服务并注册 effect 与事件监听器。

Agent turn 接收用户请求，解析显式的 request specification，组装 system prompt 和工具，通过 LLM service 调用模型，分派工具 Consumer，追加会话事件，并持续到 loop 得到终态、取消或模型失败。Session persistence 是持久所有者；telemetry 和 snapshot 观察同一事件流的投影。

关闭是独立生命周期：取消传播到提供方和子进程，会话写入完成，监听器和资源释放，流排空，进程退出。启动、执行空闲和 teardown 有不同的失败所有者和预算。当前 harness 工作让这些阶段显式化，而不是用一个进程超时覆盖全部阶段。
