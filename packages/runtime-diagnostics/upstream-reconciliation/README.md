# @deepseek-ai/dsh-upstream-reconciliation

English | [中文](README.zh.md)

Boot-free, evidence-bound Git reconciliation for the custom DeepSeek Harness repository. The package treats upstream as input, keeps the integrated base explicit, analyzes delta and risk without changing a worktree, and builds candidates only in an owned Git worktree.

## Surface

```ts
import { runUpdateV2 } from '@deepseek-ai/dsh-upstream-reconciliation'

const result = await runUpdateV2({ operation: 'dry-run', root: '/work/deepseek-harness-v2' })
```

`status` reads only local state. `check` fetches the configured full ref and records an exact analysis without merging. `dry-run` also performs a non-mutating merge-tree simulation. `initialize` proposes the common ancestor and accepts it only with explicit confirmation. `run`, `resume`, `verify-candidate`, `promote`, `abort`, and `rollback` use the durable state machine, ownership checks, protected-path policy, and evidence hashes. State records copied between worktrees re-anchor owned evidence and candidate paths to the active checkout only when their integration identifier identifies the configured directory; unrelated absolute paths remain invalid.

Analysis emits deterministic subsystem waves for large deltas and caches identical commit/policy comparisons by an exact SHA-256 identity. A full validation profile records repository, static, affected, invariant, regression, coverage, snapshot, E2E, build, hygiene, documentation, artifact, Linux, security, readiness, recovery, isolation, data-security, and release gates; an unavailable gate is recorded as `MISSING`.

Git commands use argv with no shell, bounded output, a timeout, a scrubbed Git environment, and exact object IDs. Custom-owned control-plane files and critical invariant tests cannot be replaced by upstream. A dirty custom worktree, missing base, protected critical path, semantic overlap, stale evidence, missing gate, or moved ref stops the operation. Rollback creates ordinary revert commits and never resets the custom branch.

Conflict evidence preserves both Git conflict paths and diagnostics emitted by configured merge drivers.

The repository-level command is `dsh update-v2`; the CLI owns presentation and exit-code mapping while this package owns the domain result and mutation rules.

## Model Experience

None, as this is a host-side maintenance service and does not enter a model request, session transcript, or prompt prefix.

#### KV Cache effect

None; no model-visible data is produced.

## Known Limitations and Deferred Work

- Candidate validation uses trusted custom gate definitions, a temporary credential-free home, and disabled package-manager install scripts, but candidate code can still access filesystem and network resources permitted by the host process. Production validation requires an operating-system or remote sandbox; the detailed threat model is [upstream-reconciliation-threat-model.md](../../../docs/security/upstream-reconciliation-threat-model.md).
- Evidence hashes prove integrity and freshness of local inputs; they do not provide cryptographic source authenticity or signing attestation.
- No automatic conflict resolution is available. Every merge conflict, including a conflict in a configured low-risk category, remains a manual reconciliation task.
- The first repository bootstrap needs an explicit `--initialize` decision; the engine never claims that all existing custom history came from upstream.
