/**
 * Authorization domain contract: the asynchronous Host↔Web control plane for
 * human-paced provider login. Secrets stay inside the provider-owned flow;
 * this API carries only redacted notices, prompts, and opaque attempt ids.
 */

import type {
  AuthorizationAttemptView, AuthorizationEntry, AuthorizationPromptOption,
} from '@deepseek-ai/dsh-authorization/types'
import type { RpcRequest, RpcResponse } from './rpc.ts'

/** Flow metadata enriched with value-free credential state. */
export interface AuthorizationFlowView extends AuthorizationEntry {
  /** Whether the flow's owned credential record currently exists. */
  configured: boolean
  /** Whether the record can be changed by the mounted credential provider. */
  writable: boolean
}

/** Snapshot returned by authorization.list. */
export interface AuthorizationListView {
  /** Registered provider-owned login flows. */
  flows: AuthorizationFlowView[]
  /** In-flight and recently settled attempts held by this Host process. */
  attempts: AuthorizationAttemptView[]
}

/** Authorization-domain unary methods (the map keys authorization.*). */
export interface AuthorizationApi {
  /** List available flows and redacted transient attempts. */
  list(request: RpcRequest<{}>): Promise<RpcResponse<AuthorizationListView>>

  /** Start one flow without holding the HTTP request open for the browser. */
  start(
    request: RpcRequest<{ key: string; method?: string }>,
  ): Promise<RpcResponse<{ attempt: AuthorizationAttemptView }>>

  /** Answer the prompt currently waiting in one attempt. */
  respond(
    request: RpcRequest<{ attemptId: string; promptId: string; answer: string }>,
  ): Promise<RpcResponse<{ accepted: true }>>

  /** Withdraw one host-owned attempt. */
  cancel(request: RpcRequest<{ attemptId: string }>): Promise<RpcResponse<{ accepted: true }>>

  /** Delete the provider-owned local grant without exposing its contents. */
  logout(request: RpcRequest<{ key: string }>): Promise<RpcResponse<{ loggedOut: true }>>
}

/** Keep the prompt option type visible to generated API catalogs. */
export type { AuthorizationAttemptView, AuthorizationPromptOption }
