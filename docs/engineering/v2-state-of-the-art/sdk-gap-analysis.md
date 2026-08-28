# SDK Gap Analysis

English | [中文](sdk-gap-analysis.zh.md)

The TypeScript and Python SDKs both expose the remote runtime, but their wire models and process options are not currently enforced by a shared parity test.

## Current surfaces

TypeScript protocol types and transport live in [`packages/sdk/protocol`](../../../packages/sdk/protocol/README.md); the TypeScript client is in [`packages/sdk/client`](../../../packages/sdk/client/README.md); the server is in [`packages/sdk/server`](../../../packages/sdk/server/README.md). The Python client and models are in [`python/sdk`](../../../python/sdk/README.md).

The protocol defines server identity, session operations, agent results, errors, and JSON-RPC transport. Both SDKs can start or connect to a runtime and expose model interaction. The repository includes focused TypeScript tests and Python tests, but the two test suites do not consume one canonical schema or shared expected transcript.

## Confirmed parity risks

The TypeScript protocol requires `serverInfo.name` and `serverInfo.version`, while the Python model permits optional server identity fields. Python result models expose fields such as `finish_reason` and `session_root` that are not represented identically in the TypeScript client types. Environment handling also differs: Python overlays environment values, while the TypeScript client replaces the parent environment according to the independent audit.

These are wire-contract risks because a client can accept a response that another client rejects or silently omit lifecycle information. They must be resolved at the protocol owner, not patched independently in each language binding.

## Acceptance criteria

Generate or hand-maintain one versioned protocol fixture set containing server identity, session list/read/resume, agent result, structured error, cancellation, pagination, and environment options. Replay every fixture through TypeScript and Python parsers and compare normalized typed values without discarding fields that are meaningful to one SDK.

Add a compatibility matrix for Node and Python versions, source and bundled runtime launch, malformed wire data, unknown fields, missing required fields, cancellation, timeout, and process exit. Any intentional difference must be named in the protocol documentation and tested in both clients.

SDK lifecycle changes must update the TypeScript and Python expected outputs together. A package-local green test is insufficient evidence for a cross-SDK contract.
