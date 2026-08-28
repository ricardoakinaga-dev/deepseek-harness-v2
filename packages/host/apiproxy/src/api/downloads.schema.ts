/**
 * downloads domain zod schemas. The download surface has no wire
 * envelope: the request arrives as query parameters (all strings), so its
 * request schema parses the raw query-parameter object into the method's
 * exact request shape. SessionId brand cast point: sessionIdSchema, and only
 * there (hosted in sessions.schema like every other cast).
 */

import { z } from 'zod'
import type { SessionLogRequest } from './downloads.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { sessionIdSchema } from './sessions.schema.ts'

/** Parsed query fields carried by the HTTP-only session export route. */
export interface SessionLogHttpQuery extends SessionLogRequest {
  /** Shared Agent/Session identity of the caller. */
  readonly agentId: SessionId
}

/**
 * session.export query params → the HTTP request. `agentId` is required and
 * `includeDescendants` accepts exactly `true`/`false`/absent; any other value
 * is rejected (400) so a missing caller or misspelled flag cannot silently
 * under-authorize or under-export.
 */
export const sessionLogQuerySchema = z
  .object({
    sessionId: sessionIdSchema,
    agentId: sessionIdSchema,
    includeDescendants: z.union([z.literal('true'), z.literal('false')]).optional(),
  })
  .transform(query => ({
    sessionId: query.sessionId,
    agentId: query.agentId,
    ...(query.includeDescendants === 'true' ? { includeDescendants: true } : {}),
  })) satisfies z.ZodType<SessionLogHttpQuery>
