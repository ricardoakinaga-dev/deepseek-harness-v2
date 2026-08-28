# Agent Note: Observation redaction at durable sinks

Status: implemented

English | [中文](2026-08-26-observation-redaction.zh.md)

## Problem

Tool arguments, streamed fragments, diagnostics, and telemetry copies can contain credentials even when execution itself must retain the original value. Producer-specific projectors alone leave unregistered, malformed, and telemetry-only paths with inconsistent handling.

## Decision

The shared `@deepseek-ai/dsh-redaction` utility performs structural key redaction and conservative text scrubbing. Tool argument logging uses it when no producer projector exists, redacts projector output again, blanks incremental argument fragments, and uses a fixed object when the tool is unknown or projection fails. Telemetry runs the deployment extension waterfall on the copied record and applies the shared redactor to the final projection, so deployments can select a safe marker while listeners cannot reintroduce recognized credentials; the OTel backend applies it again before direct SDK emission. Execution values and the canonical model-visible session log remain unchanged.

The policy covers recognized credential keys, authorization headers, sensitive URL query fields, JWTs, and common provider-key prefixes. It is deliberately heuristic; deployments with domain-specific secret formats add a `session-telemetry/record` listener.

## Alternatives considered

**Rewrite the canonical session log.** Rejected because `tool/result` and other event data are model-visible and must remain reconstructable for replay; rewriting them would change the conversation contract.

**Require every tool to implement a projector.** Rejected because unknown and legacy tools still need a safe default, and a missing projector must not create a raw observation path.

**Redact only in the OTel backend.** Rejected because durable assistant records, native telemetry sinks, and direct service consumers would remain unprotected.

## Consequences

Observation paths have one baseline policy and fail closed on malformed durable argument projections. Recognized secrets cannot be reintroduced by a telemetry listener. Arbitrary unlabeled secrets in ordinary text remain a deployment responsibility, and raw canonical model-visible records remain local session data rather than export-safe copies.
