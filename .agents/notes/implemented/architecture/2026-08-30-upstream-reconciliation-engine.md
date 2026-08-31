# Agent Note: Evidence-bound upstream reconciliation engine

Status: implemented

English | [中文](2026-08-30-upstream-reconciliation-engine.zh.md)

## Problem

The custom repository has a long, independently evolved history beside its original upstream, so a normal pull or direct merge cannot identify which custom behavior remains authoritative, which durable records need migration, or whether a candidate is still the one that was reviewed.

## Decision

The host-side package [`@deepseek-ai/dsh-upstream-reconciliation`](../../../../packages/runtime-diagnostics/upstream-reconciliation/README.md) owns a boot-free reconciliation service and the `dsh update-v2` command adapts its typed results for operators and automation.

Upstream is input only. The checked-in configuration binds the repository, branch, source URL, and full ref; each fetch records the exact target object ID and source tuple. The custom branch remains the authority for local policy, protected paths, invariants, and the patch ledger.

The integrated base is explicit. An absent base blocks candidate creation, and initialization records only a reviewed common ancestor after explicit confirmation. The analytical common ancestor is never silently treated as an integrated base.

Analysis uses argv-only Git processes, a scrubbed Git environment, bounded output, timeouts, NUL-delimited path parsing, exact commit IDs, package-impact discovery, protected-path classification, semantic-overlap detection, risk categories, migration impact, and non-mutating `merge-tree` simulation.

Large deltas are grouped into deterministic subsystem waves, and identical comparisons use a cache key derived from the exact custom head, integrated base, upstream target, simulation mode, and policy documents. Full candidate validation records the repository, static, affected, regression, coverage, snapshot, E2E, build, hygiene, documentation, artifact, Linux, security, readiness, recovery, isolation, data-security, and release checks individually; unavailable checks remain `MISSING`.

Candidate creation records a durable state transition, acquires an exclusive nonce-bearing lock, creates an owned branch and worktree, performs an ordinary controlled merge, commits the prospective base metadata in the candidate, and preserves conflicts for inspection. Merge conflicts are never automatically resolved, including conflicts in configured low-risk categories.

Evidence binds the custom head, accepted base, upstream source and target, configuration and policy documents, analysis digest, toolchain identity, candidate merge and final commits, validation digest, and owned paths. Freshness is recomputed before verification and promotion; moved refs, changed inputs, dirty worktrees, changed candidate commits, and missing evidence fail closed.

Promotion requires an explicitly confirmed `VERIFIED` candidate, a clean custom checkout, unchanged target and candidate refs, a rollback anchor, a passing validation manifest, and a ref compare-and-swap. The candidate includes the new base metadata, so promotion leaves the custom checkout clean. Rollback verifies the exact two-parent merge and metadata parent, creates an ordinary revert commit, and does not reset or rewrite the custom branch.

## Alternatives considered

**Direct merge into the custom branch** loses the candidate boundary and can combine upstream changes with unreviewed custom work, so the engine uses a separate owned worktree and branch.

**A named upstream remote as the authority** makes remote configuration and mutable tracking refs part of the decision, so each operation binds the configured URL, ref, fetched object ID, and local evidence without changing `origin`.

**Implicit base inference** can reinterpret existing custom history, so the engine reports a common ancestor but requires explicit initialization before candidate creation.

**Automatic conflict resolution** can turn a textual or semantic conflict into an unreviewed policy change, so every merge conflict stops for manual reconciliation.

**Reset-based rollback** can discard intervening custom commits, so rollback uses ordinary revert commits anchored to the exact pre-promotion ref.

## Consequences

The first real reconciliation records the exact relationship in [`current-divergence.md`](../../../../docs/engineering/upstream-reconciliation/current-divergence.md) and remains blocked at initialization; it does not promote `master`.

The repository carries versioned `.upstream/` configuration, base, invariant, patch-ledger, protected-path, migration, state, history, and evidence documents. Every analysis evidence directory contains machine-readable `delta.json` and a human-readable `delta.md` alongside its risk, impact, report, and manifest records. Generated state and reports are owned outputs; configuration and policy documents remain explicit inputs.

Candidate validation uses custom-owned gate definitions, protected control-plane files and critical invariant tests, a temporary credential-free home, disabled package-manager installation scripts, bounded argv-only processes, and exact evidence hashes. The candidate worktree is not an operating-system sandbox: candidate code can still access host filesystem and network resources permitted to the process, and evidence does not attest source authenticity or signatures. The detailed threat model is [`upstream-reconciliation-threat-model.md`](../../../../docs/security/upstream-reconciliation-threat-model.md).

Verification includes temporary Git repositories for exact identity, argv safety, credential scrubbing, missing-gate refusal, control-plane replacement, source/base binding, semantic overlap, merge simulation, candidate abort, stale-candidate refusal, promotion refusal, successful promotion and rollback, tampered validation evidence, lock contention, and a 1,001-commit history. The repository custom-invariant check reports eight passing entries and a failing `READINESS-001` entry because its existing five-second readiness test timeout is exceeded in the current dirty tree; that failure remains visible. Provider, native, deployment, signature, and successful first-real promotion behavior remain outside the first reconciliation evidence.
