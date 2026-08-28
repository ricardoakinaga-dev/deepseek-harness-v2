# Phase 3 knowledge, observability, and operational control

English | [中文](09-knowledge-and-operations.zh.md)

Production operation needs discoverable decisions, correlated diagnostics, and explicit trust propagation. The repository's Agent Notes are the decision record; generated navigation must not become a second authority or a replacement for the note tree.

## Knowledge distillation

Every non-trivial decision keeps its Agent Note with problem, decision or proposal, alternatives, consequences or risks, and verification gaps. A generated or ephemeral query may group active notes by lifecycle, class, package, owner, topic, date, and freshness, but it must point back to the note and preserve the no-central-index decision. Archived notes remain frozen and are never treated as current authority.

## Observability

Operational records use a correlation id that joins session, turn, tool call, workflow run, child run, process, worker, and provider request without exposing secrets. Logs distinguish user-visible transcript, canonical event log, diagnostic detail, and metrics. Error taxonomy is stable across CLI, SDK, provider, workflow, and wire surfaces; a timeout, cancellation, provider refusal, protocol violation, and child crash must remain distinguishable.

## Trust propagation

Model output, tool arguments, dynamic package source, workflow scripts, remote messages, and imported files are untrusted data. A prompt-injection string cannot grant authority, widen sandbox policy, select an undeclared service, approve a plugin, or mutate durable data. Self-modification is monotonic: inspection and proposal may be broad, while activation, privilege increase, release, retention, and publication require their own explicit authorization.

## Operator controls

Commands expose status, inspect, timeline, export, verify, delete, and workflow views with honest read-only or mutating labels. Live stop, resume, fork, retry, and repair require an owner-aware controller, idempotency, fencing, and a durable audit fact. Unknown state is surfaced as unknown; the CLI never guesses that an operation completed.

## Evidence freshness

Readiness records include commit, worktree, host, and the capture timestamp. The production-boundary baseline additionally records checksum-bound evidence-file paths, byte counts, and digests; the State-of-the-Art ledger records its own platform and artifact inventory. The production-boundary checker validates the readiness companion against the baseline bytes; CI or a release controller rejects stale evidence before promotion. When the current implementation cannot prove a claim, the operator receives a bounded next action and the classification remains unchanged.
