# 架构地图

[English](architecture-map.md) | 中文

DeepSeek Harness 在 Cordis loader 树中进行组合，其中每项产品贡献都是插件。产品主干位于 `packages/core`：会话状态和持久化为 system-prompt 组装、工具注册、agent 执行与 agent loop 提供输入。能力组公开 Service Definition、一个或多个 Provider 以及 Consumer；`packages/api` 组装远程 BFF 和 Typert gateway，`packages/sdk` 为外部调用方投影协议。

运行时有三个重要平面。源代码平面通过 TypeScript paths 解析 workspace 导入，并支持静态检查和源码测试。产物平面消费构建后的 `lib/` 输出，供子进程、打包示例和发布冒烟使用。配置叶子（`examples/`）从 `packages/examples` 加载 bundle，测试组合后的树而不是孤立的包 mock。

持久会话事件是模型可见行为的共享记录。SQLite 持久化、replay、snapshot fixture、telemetry 和两个 SDK 都是该事件流的投影。因此 loop、会话生命周期或 event map 的改动必须同时跨越包、fixture 和 SDK。权威的有序组合与扩展点仍位于[architecture.md](../architecture.zh.md)。
