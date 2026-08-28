# Agent Note: Explicit opt-in for real provider qualification

Status: implemented

English | [中文](2026-08-28-explicit-real-provider-opt-in.zh.md)

## Problem

DeepSeek-capable E2E suites were gated by the presence of `DEEPSEEK_API_KEY` alone. A credential could therefore enable paid traffic when a caller intended only to run the general e2e suite, and a misconfigured trusted CI job could look green after every real-provider test self-skipped.

## Decision

Every DeepSeek-capable E2E, Web, and snapshot-record test process passes through a shared guard before discovery. It preserves `DEEPSEEK_API_KEY` only when the key is non-blank, contains no whitespace, and `DSH_REAL_PROVIDER_TESTS=1` is exact; otherwise it removes the key from the process environment, including child processes. The trusted CI workflow preflights both conditions and sets the same explicit flag on the test step. Keyless runs remain skip-safe, and no key value is printed or recorded.

## Alternatives considered

**Use the API key as the only opt-in.** Rejected because credential presence is not an operator decision to spend money on a test run.

**Make the suites fail whenever the key is absent.** Rejected because the repository's keyless unit and e2e lanes must remain runnable without external credentials.

**Gate only the two adapter files.** Rejected because other package, workflow, example, Web, and snapshot-record suites can also route a DeepSeek model or pass its credential to a child process.

**Duplicate the opt-in condition in every suite.** Rejected because shared E2E/Web/snapshot configuration guards cover the whole process and its children without allowing one newly added suite to omit the condition; individual suites retain their own provider-specific skip rules.

## Consequences

Real-provider evidence now has an explicit, reviewable activation condition and CI cannot silently report a skipped provider lane as a successful qualification. A run without the flag is still not provider evidence and remains unavailable for readiness promotion.

## Verification

- `DEEPSEEK_API_KEY=guard-validation-key DSH_REAL_PROVIDER_TESTS=0 pnpm exec vitest run --config vitest.e2e.config.ts packages/llm/llm-deepseek/tests/adapter.e2e.ts packages/llm/llm-pi-ai/tests/adapter.e2e.ts`
- `DEEPSEEK_API_KEY='' DSH_REAL_PROVIDER_TESTS=1 pnpm exec vitest run --config vitest.e2e.config.ts packages/llm/llm-deepseek/tests/adapter.e2e.ts packages/llm/llm-pi-ai/tests/adapter.e2e.ts`
- `pnpm exec vitest run scripts/real-provider-opt-in.spec.ts scripts/ci-workflow.spec.ts`
- `vitest.snapshot.config.ts` applies the same guard after its record-only `.env` load.
