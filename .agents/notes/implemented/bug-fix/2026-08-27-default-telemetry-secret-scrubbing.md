# Agent Note: Scrub common secrets before telemetry handoff

Status: implemented

English | [中文](2026-08-27-default-telemetry-secret-scrubbing.zh.md)

## Problem

The canonical Session log must retain original model-visible content for deterministic replay, but the telemetry coordinator could send that content unchanged when a deployment did not mount a redaction listener. A command result, error, or user message could therefore move an API key or authorization value into a shared reporting backend by default.

## Decision

The telemetry coordinator applies a small built-in scrubber to the outbound copy before the existing `session-telemetry/record` waterfall. It removes values under common credential field names and replaces common bearer, API-key, GitHub-token, Google-key, and private-key text forms. Deployment listeners remain the extension point for domain-specific classification and can further transform or withhold records. The canonical Session log is never rewritten.

## Alternatives considered

**Redact only when a deployment adds a listener.** Rejected because an omitted optional policy must not turn a reporting backend into a secret sink.

**Rewrite the canonical log.** Rejected because replay, fork, and model reconstruction depend on lossless original events.

**Treat every field containing `token` or every high-entropy string as secret.** Rejected because that would remove token counts and ordinary content unpredictably; the default is deliberately narrow and documented as heuristic.

**Build a full data-classification engine in the capture seam.** Deferred because arbitrary secret detection needs deployment context, domain schemas, and a maintained classification policy; the seam now provides safe common defaults plus a policy hook.

## Consequences

Telemetry records are safer by default, but a value hidden in prose or an unknown encoding can still pass through. Deployments that export sensitive sessions must add classification-specific rules and must treat telemetry as an outbound data path. The scrubber operates on a fresh structure and contains cycles defensively without changing the source log.

## Verification

Focused telemetry tests cover common key formats, nested credential fields, preservation of useful values, custom waterfall ordering, fail-closed listener errors, and the unchanged canonical log. The generated subsystem catalog and bilingual pairing record must be refreshed with the source change.
