/**
 * Artifact-plane test seam for deterministic HTTP fixture providers. This
 * subpath is not part of the root deployment API; it exists so built example
 * fixtures can exercise the same provider implementation without importing
 * TypeScript source under plain Node.
 * @module @deepseek-ai/dsh-web-fetch-http/testing
 */

import {
  createHttpFetchProviderForTests as createProvider,
  type HttpFetchLimits,
  type HttpFetchProvider,
  type HttpFetchProviderOptions,
} from './provider.ts'

export type {
  HttpFetchProviderOptions,
  HttpFetchTransport,
  HttpFetchTransportRequest,
} from './provider.ts'

/**
 * Create a provider with deterministic resolver or transport replacements.
 * This helper is intended for built snapshot fixtures and package tests only.
 * @internal
 * @param limits - validated resource and redirect limits.
 * @param options - deterministic dependency replacements.
 * @returns a provider backed by the supplied test dependencies.
 */
export function createHttpFetchProviderForTests(
  limits: HttpFetchLimits,
  options: HttpFetchProviderOptions = {},
): HttpFetchProvider {
  return createProvider(limits, options)
}
