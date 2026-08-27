/**
 * Durable projections for model tool-call arguments.
 *
 * The live assembler and tool scheduler keep the provider's original call
 * blocks. Session events and replay-facing stream chunks use the registry's
 * fail-closed projection instead, so observation cannot expose model arguments
 * before a tool's explicit safe projector has run.
 *
 * @module dsh-agent-loop/tool-logging
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { AssistantMessage, ContentBlock, StreamChunk, ToolCallBlock } from '@deepseek-ai/dsh-llm'

/** Parse model arguments in the same loss-tolerant way as the call scheduler. */
function parseArguments(raw: string): unknown {
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    return raw
  }
}

/** Project one tool-call block for session and replay consumers. */
function projectToolCall(ctx: Context, agent: Agent, block: ToolCallBlock): ToolCallBlock {
  const argumentsText = ctx.tools.logArguments(
    block.name,
    parseArguments(block.arguments),
    block.arguments,
    agent,
  )
  return argumentsText === block.arguments ? block : { ...block, arguments: argumentsText }
}

/** Project tool-call blocks inside an assistant message while retaining its id and provenance. */
export function projectAssistantMessage(ctx: Context, agent: Agent, message: AssistantMessage): AssistantMessage {
  const content: ContentBlock[] = message.content.map((block) => {
    if (block.type !== 'tool-call') return block
    return projectToolCall(ctx, agent, block)
  })
  return { ...message, content }
}

/**
 * Project one streamed chunk for the durable log. Every incremental argument
 * fragment is omitted because a later fragment may reveal a value that cannot
 * be redacted retroactively. The closing block and assistant message carry the
 * complete safe projection, or the stable placeholder when no projector exists.
 */
export class ToolArgumentLogProjector {
  /**
   * @param ctx - context whose tool registry resolves the effective definition.
   * @param agent - agent scope whose tool definition will execute.
   */
  constructor(private readonly ctx: Context, private readonly agent: Agent) {}

  /**
   * Project a stream chunk for durable storage while leaving the live chunk untouched.
   * @param chunk - raw provider chunk consumed by the live assembler.
   * @returns the durable copy of the chunk.
   */
  project(chunk: StreamChunk): StreamChunk {
    switch (chunk.type) {
      case 'tool-call-delta': {
        return { ...chunk, argumentsDelta: '' }
      }
      case 'block-end': {
        if (chunk.block.type !== 'tool-call') return chunk
        const projected = projectToolCall(this.ctx, this.agent, chunk.block)
        return projected === chunk.block ? chunk : { ...chunk, block: projected }
      }
      default:
        return chunk
    }
  }
}
