# Gauntlet State: runtime modernization

## Goal

Make the requested agent-runtime controls executable and replayable while preserving the existing Cordis plugin architecture and explicit local-only readiness limits.

## Frozen bar

The authoritative criteria are `RTM-EXEC`, `RTM-CAP`, `RTM-QUAL`, `RTM-ARB`, `RTM-SCORE`, `RTM-ORCH`, `RTM-EDIT`, `RTM-CONTEXT`, `RTM-RECOVERY`, and `RTM-REG` in `.agent/plans/sat3-runtime-modernization.md`.

## Cycle

`GOAL → QUALITY CONTRACT → PLAN → BUILD → EXECUTE → OBSERVE → EVIDENCE → CRITIQUE → ARBITRATE → SCORE → HIGHEST-IMPACT GAP → FIX → INVALIDATE → RETEST → GLOBAL REVIEW → CONVERGENCE CHECK → ATTESTATION`

## Required independent reviews

- Architecture and ownership: no hidden service defaults, circular package dependency, or second lifecycle owner.
- Evidence integrity: provenance, revision freshness, conflict handling, and false-completion resistance.
- Long-horizon recovery: append ordering, duplicate suppression, compaction fallback, and bounded async coordination.
- Product quality logic: score dimensions, perceptual quality, planner priority, and local-optimum detection.

## Stop rule

Do not report `PASS` for an unverified or stale criterion. External-provider, native-platform, signing, deployment, and irreversible-retention work remains explicitly outside this local gate.
