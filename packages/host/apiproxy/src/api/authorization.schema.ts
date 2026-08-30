/** Zod schemas for the asynchronous authorization control plane. */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import type {
  AuthorizationAttemptId, AuthorizationAttemptView, AuthorizationPromptId, AuthorizationPromptOption,
} from '@deepseek-ai/dsh-authorization/types'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials'
import type { AuthorizationFlowView } from './authorization.ts'

/** Scoped credential key accepted at the wire boundary. */
export const authorizationKeySchema = z.string().regex(/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/) as unknown as z.ZodType<CredentialKey>

/** Opaque attempt/prompt ids are non-empty; hosts mint UUIDs, fixtures may use readable ids. */
export const authorizationAttemptIdSchema = z.string().min(1) as unknown as z.ZodType<AuthorizationAttemptId>
/** Opaque prompt id accepted at the protected answer boundary. */
export const authorizationPromptIdSchema = z.string().min(1) as unknown as z.ZodType<AuthorizationPromptId>

/** One redacted notice from a provider login. */
export const authorizationNoticeSchema = z.object({
  message: z.string().min(1),
  url: z.url().optional(),
  code: z.string().min(1).optional(),
})

/** A selectable login option. */
export const authorizationPromptOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
}) satisfies z.ZodType<Wire<AuthorizationPromptOption>>

/** Current prompt with its process-local signal removed. */
export const authorizationPromptViewSchema = z.discriminatedUnion('kind', [
  z.object({
    id: authorizationPromptIdSchema,
    kind: z.literal('text'),
    message: z.string().min(1),
    placeholder: z.string().optional(),
  }),
  z.object({
    id: authorizationPromptIdSchema,
    kind: z.literal('secret'),
    message: z.string().min(1),
    placeholder: z.string().optional(),
  }),
  z.object({
    id: authorizationPromptIdSchema,
    kind: z.literal('select'),
    message: z.string().min(1),
    options: z.array(authorizationPromptOptionSchema).min(1),
  }),
])

/** Redacted attempt projection carried by list and the pushed event. */
export const authorizationAttemptViewSchema = z.object({
  attemptId: authorizationAttemptIdSchema,
  key: authorizationKeySchema,
  method: z.string().min(1),
  state: z.union([
    z.literal('starting'), z.literal('waiting'), z.literal('authorized'),
    z.literal('cancelled'), z.literal('failed'),
  ]),
  notice: authorizationNoticeSchema.optional(),
  prompt: authorizationPromptViewSchema.optional(),
  error: z.string().min(1).optional(),
}) satisfies z.ZodType<Wire<AuthorizationAttemptView>>

/** Public flow row; credential metadata is value-free. */
export const authorizationFlowViewSchema = z.object({
  key: authorizationKeySchema,
  label: z.string().min(1),
  methods: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).min(1),
  inFlight: z.boolean(),
  configured: z.boolean(),
  writable: z.boolean(),
}) satisfies z.ZodType<Wire<AuthorizationFlowView>>

/** authorization.list request payload. */
export const authorizationListRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'authorization.list'>>>

/** authorization.list response value. */
export const authorizationListValueSchema = z.object({
  flows: z.array(authorizationFlowViewSchema),
  attempts: z.array(authorizationAttemptViewSchema),
}) satisfies z.ZodType<Wire<ResponseValue<'authorization.list'>>>

/** authorization.start request payload. */
export const authorizationStartRequestSchema = z.object({
  key: authorizationKeySchema,
  method: z.string().min(1).optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'authorization.start'>>>

/** authorization.start response value. */
export const authorizationStartValueSchema = z.object({
  attempt: authorizationAttemptViewSchema,
}) satisfies z.ZodType<Wire<ResponseValue<'authorization.start'>>>

/** authorization.respond request payload. */
export const authorizationRespondRequestSchema = z.object({
  attemptId: authorizationAttemptIdSchema,
  promptId: authorizationPromptIdSchema,
  answer: z.string(),
}) satisfies z.ZodType<Wire<RequestPayload<'authorization.respond'>>>

/** authorization.respond response value. */
export const authorizationRespondValueSchema = z.object({
  accepted: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'authorization.respond'>>>

/** authorization.cancel request payload. */
export const authorizationCancelRequestSchema = z.object({
  attemptId: authorizationAttemptIdSchema,
}) satisfies z.ZodType<Wire<RequestPayload<'authorization.cancel'>>>

/** authorization.cancel response value. */
export const authorizationCancelValueSchema = z.object({
  accepted: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'authorization.cancel'>>>

/** authorization.logout request payload. */
export const authorizationLogoutRequestSchema = z.object({
  key: authorizationKeySchema,
}) satisfies z.ZodType<Wire<RequestPayload<'authorization.logout'>>>

/** authorization.logout response value. */
export const authorizationLogoutValueSchema = z.object({
  loggedOut: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'authorization.logout'>>>
