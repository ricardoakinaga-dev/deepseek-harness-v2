# Agent loop 地图

[English](agent-loop-map.md) | 中文

Loop 接收用户请求，解析显式能力 specification，组装模型请求，通过 LLM service 发送，处理 assistant 输出和工具调用，持久化事件，并重复直到完成或取消。工具加入时就决定工具呈现：render intent 和 location 元数据属于用户可见设计，而呈现辅助函数保持为工具参数的纯函数。

Loop 由提供方包围，而不是把部署选择写进 loop。Shell、filesystem、web、subagent、workflow、compaction、interaction 和 plan 行为通过记录在案的扩展点进入。因此 timeout、cancel、retry 和 resource-limit 策略属于各自能力或 guard 插件，并且只要进入模型请求，就必须反映在会话 transcript 中。

Event map 是通过 declaration merging 扩展的 map。required-on-read 的事件成员会让未知事件 fail closed，除非 envelope 明确标记为可忽略。Session format 改动与普通事件新增分开，并受 session format version 管理。TypeScript 和 Python SDK 都是该 loop 及其生命周期的独立投影。
