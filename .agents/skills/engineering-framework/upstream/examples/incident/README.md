# Incident Example — Checkout Returning 503

## Trigger and classification

Alert: checkout success fell from 97% to 41% after a production release; affected requests return HTTP 503 while catalog browsing remains healthy.

```yaml
project_profile: BROWNFIELD
work_mode: INCIDENT
work_mode_overlays: []
active_stage: AUDIT
active_activity: OPERATE
engineering_tier: T4_CRITICAL
risk_level: HIGH
blast_radius: SERVICE
work_status: IN_PROGRESS
next_gate: VERIFIED
next_action: correlate failed checkout requests with the release and payment-provider dependency without mutating production
```

Feature work pauses. The primary outcome is safe restoration and evidence, not completing the roadmap. [Operational Modes](../../references/14-operational-modes.md), [Risk Engine](../../references/15-risk-engine.md), and [Session Recovery](../../references/12-session-recovery.md) apply.

## Current incident record

- Impact: customers cannot place orders; no confirmed duplicate charges or data loss.
- Evidence status/confidence: `FACT / CONFIRMED / HIGH` for the 503 rate from the monitored public boundary; `HYPOTHESIS / INFERRED / MEDIUM` that the release changed payment-provider timeout behavior.
- Unknowns: whether provider requests complete after the local timeout; whether retries can duplicate authorization; whether rollback is data-compatible.
- Safety boundary: no production rollback, credential rotation, payment replay, data repair, or provider-side action without authorized owner and idempotency evidence.
- Preservation: keep release identifier, correlation IDs, sampled redacted errors, dependency latency, queue/job state, and the incident timeline.

## Immediate loop

1. Confirm scope through checkout, provider, database, queue, and error signals; avoid exposing payment data.
2. Determine whether safe containment exists, such as disabling an optional path or stopping automatic retries. Mark it `PROPOSED` until the authorized operator approves the production action.
3. Restore the smallest safe service using the confirmed runbook and compatibility evidence.
4. Verify recovery through checkout success/error rate, dependency behavior, persisted order/payment state, and duplicate/late completion checks.
5. Continue observation for the defined window; one successful request is insufficient.
6. Diagnose root cause after containment, implement a reproducible regression test, remediate, and re-audit.

## Recovery gate

The incident is not resolved merely when 503 volume drops. Required evidence includes:

- affected public-boundary success and error behavior within the frozen operational bar;
- no duplicate or inconsistent order/payment state in the inspected scope;
- retries/timeouts and late provider completion behave safely;
- logs/metrics identify and correlate remaining failures without sensitive leakage;
- rollback or forward remediation compatibility is confirmed;
- residual risk and production authority are recorded;
- follow-up tasks cover root cause, regression, observability, and any accepted limitation.

If subagents are unavailable, the lead executes containment analysis, evidence collection, and review sequentially. Optional orchestration never blocks incident response.
