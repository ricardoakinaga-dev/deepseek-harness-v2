# Upstream integration

English | [中文](README.zh.md)

This reference explains the operator workflow for `dsh update-v2`. The updater treats upstream as input, keeps the accepted base explicit, builds candidates in an owned worktree, and requires fresh evidence before promotion.

## Read first

Read the [architecture](architecture.md), [operations](operations.md), [conflict](conflicts.md), and [recovery](recovery.md) references before a mutating operation. The [first reconciliation](../engineering/upstream-reconciliation/first-reconciliation.md) and [final audit](../engineering/upstream-reconciliation/final-audit.md) record the current repository result.

The updater does not pull into `master`, change `origin`, stash work, reset refs, resolve conflicts automatically, or run candidate code inside an operating-system sandbox. A clean checkout, an explicit accepted base, and approved risk are prerequisites for candidate work.

## Command sequence

Inspect local state with `dsh update-v2 --status`; after a previous fetch this includes the latest known upstream, comparable commit count, update availability, and active invariant count without fetching again.

Fetch the configured full ref and persist analysis with `dsh update-v2 --check`.

Run the same analysis with non-mutating merge-tree simulation using `dsh update-v2 --dry-run`.

Review the latest persisted report with `dsh update-v2 --report`.

Accept an explicit base only after review with `dsh update-v2 --initialize --yes`.

Create a candidate with the default operation `dsh update-v2`.

Resume or select a candidate with `dsh update-v2 --resume <id>`; verify it with `dsh update-v2 --verify-candidate <id>`.

Promote only a verified candidate with `dsh update-v2 --promote --yes`.

Abort an unpromoted candidate with `dsh update-v2 --abort`; roll back a promotion with `dsh update-v2 --rollback --yes` using the generated anchor, or provide that exact generated anchor explicitly.

Use `--json` for automation. Treat a nonzero exit or a `blocked` result as a durable stop that requires inspection.

## State and evidence

`.upstream/config.json` defines the repository, branch, source URL, ref, validation profile, command limits, and evidence locations. `.upstream/base.json` records the accepted upstream base only after explicit initialization or successful promotion.

Each integration evidence directory contains exact delta, risk, impact, report, and manifest artifacts; candidate validation adds gate evidence. The manifest binds the source object, custom head, policy inputs, candidate commits, toolchain, and validation result.

## Safety rule

The first real checkout is intentionally non-promoting when the base is absent, the delta is critical, or the worktree is dirty. Do not bypass a stop by supplying a merge strategy, copying evidence, or deleting the control-plane record.
