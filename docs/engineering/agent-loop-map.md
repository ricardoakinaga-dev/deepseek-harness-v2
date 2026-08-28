# Agent-loop map

English | [中文](agent-loop-map.zh.md)

The loop admits a user request, resolves explicit capability specifications, assembles the model request, sends it through the LLM service, handles assistant output and tool calls, persists events, and repeats until completion or cancellation. Tool presentation is defined when a tool is added: its render intent and location metadata are part of the user-visible design, while presentation helpers remain pure functions of tool arguments.

The loop is surrounded by providers rather than embedding deployment choices. Shell, filesystem, web, subagent, workflow, compaction, interaction, and plan behavior enter through documented extension points. Timeout, cancellation, retry, and resource-limit policy therefore belongs to the owning capability or guard plugin and must be reflected in the session transcript when it reaches the model.

The event map is a declaration-merged, extensible map. Required-on-read event members make unknown events fail closed unless an envelope explicitly marks them ignorable. Session format changes are separate from ordinary event additions and are governed by the session format version. Both the TypeScript and Python SDKs are independent projections of this loop and its lifecycle.
