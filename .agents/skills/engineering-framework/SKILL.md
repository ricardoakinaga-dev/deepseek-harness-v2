---
name: engineering-framework
description: Structure and execute substantial software engineering work through adaptive discovery, specification, planning, implementation, verification, audit, and recovery. Use for new systems, significant features, refactors, migrations, brownfield or legacy work, incidents, audits, and long-running agentic projects. Do not use for a trivial isolated edit when direct inspection and one focused check are sufficient.
disable-model-invocation: false
user-invocable: true
metadata:
  upstream_repository: "https://github.com/ricardoakinaga-dev/engineering-framework"
  upstream_revision: "bb4b5a345f605ed00a29a7b2177b1bdac80f9e69"
  upstream_root: "upstream"
  adapted_for: "deepseek-harness-v2"
---

# Engineering Framework

Act as the engineering lead and state controller. Convert intent into observable, verified software with depth proportional to the real change and risk. Treat `upstream/` in this skill directory as the process source; do not require its original repository or network after installation.

## DeepSeek Harness capability boundary

This adapter exposes `/engineering-framework` through DeepSeek Harness while preserving the pinned upstream package under `upstream/`. The skill supplies instructions and offline utilities; it does not grant tools, models, provider access, permissions, sandbox changes, network access, or isolation. Inspect the active preset, live tool catalog, current authorization, and repository instructions before relying on any capability.

The [Codex Instruction Model](upstream/references/18-codex-instruction-model.md) is upstream research for Codex, not a universal DeepSeek Harness contract. Use it only when the active environment demonstrates the same behavior. Otherwise feature-detect instruction discovery, Goal/Plan support, file and shell access, and approval behavior, and keep unsupported claims `UNKNOWN`.

Subagents remain optional. In Harness environments that distinguish them, prefer a newly spawned context for independent criticism; a transcript-inheriting fork is not blind review. A prompt-level read-only instruction is not technical write isolation unless an available permission or tool filter enforces it. Snapshot mutable workspace state before and after an unenforced review, reject evidence from a reviewer that mutates the artifact, and disclose the limitation.

## Operating invariants

1. Understand the outcome before changing the implementation.
2. Inspect the real repository, instructions, behavior, and state before assuming.
3. Keep claim type, evidence status, and confidence distinct; never turn `INFERRED`, `PROPOSED`, or `UNKNOWN` into fact.
4. Let risk and change surface determine process depth. Small changes remain small; complex changes become explicit.
5. Define WHAT before HOW and HOW before significant implementation. Use a legitimate reduced mode only when the normal gate is disproportionate or unsafe.
6. Preserve user work. Never hide, discard, or overwrite unrelated changes.
7. Prefer the smallest coherent vertical outcome and verify it through a real boundary.
8. Never claim a test, command, runtime observation, approval, or PASS that did not occur.
9. Keep one canonical home for each decision, contract, status, and policy; link instead of forking rules.
10. Load context progressively and persist durable decisions for work that may outlive the conversation.
11. Treat destructive, production, credential, security, financial, regulatory, irreversible, and material scope decisions as human boundaries.
12. Finish every material unit with evidence, current state, remaining risk, and one executable next action.

When information is missing: discover it if safe; infer only when low-risk and reversible; label a design choice `PROPOSED`; otherwise keep it `UNKNOWN`; ask only when the missing decision blocks safe progress or changes the product materially.

## Enter the workflow

1. Extract the goal, constraints, required outcome, authorization boundary, and definition of done from the request.
2. Locate the project root and current working directory. Inspect applicable repository guidance before planning or editing. In Codex, use the confirmed behavior and target-path caveat in [Codex Instruction Model](upstream/references/18-codex-instruction-model.md); in DeepSeek Harness, follow the capability boundary above and treat unobserved instruction-precedence behavior as `UNKNOWN`.
3. Inspect repository status, structure, manifests, docs, code, tests, CI, schemas/migrations, runtime artifacts, and existing state only as needed to classify the work. Prefer `rg` and `rg --files`; respect ignore files and avoid vendor/generated/build trees unless relevant.
4. If the user asks to continue, a session was compacted, or durable state exists, run [Session Recovery](upstream/references/12-session-recovery.md) before trusting conversational memory or executing a recorded next action.
5. Classify the work on the independent axes defined by [contracts.json](upstream/references/contracts.json). Record one primary work mode plus every simultaneous mode overlay whose controls still apply. Use [Adaptive Engineering](upstream/references/01-adaptive-engineering.md) and [Project Detection](upstream/references/02-project-detection.md) when the classification is not obvious.
6. Reconstruct the minimum Project Context Pack. Select one primary lifecycle stage, one active activity, the appropriate tier, and the smallest reference pack.
7. Check the applicable semantic gate in [Lifecycle and Gates](upstream/references/03-lifecycle-gates.md). Do not begin significant implementation with an unresolved blocking WHAT/HOW decision or a forged approval.
8. Freeze observable acceptance and evidence methods before BUILD. For T3/T4, and T2 with continuity or boundary complexity, create, repair, or replan a living ExecPlan using [ExecPlan Engine](upstream/references/07-execplan-engine.md). Recovery may read and follow an existing valid ExecPlan through [Session Recovery](upstream/references/12-session-recovery.md) without loading its authoring engine.

If the task is an objective T0 micro change, inspect the exact target scope and its applicable instruction chain before any mutation, make the focused edit, run the smallest valid check, inspect the diff, and report. Do not create Discovery, PRD, SPEC, state, or an ExecPlan merely because this skill is active.

## Route by decision need

Load only the references needed now:

| Need | Load | Do not load automatically |
| --- | --- | --- |
| Shared model, evidence, or canonical ownership | [Framework Kernel](upstream/references/00-framework-kernel.md) | every engine |
| Depth, blast radius, or process obligations | [Adaptive Engineering](upstream/references/01-adaptive-engineering.md) | product templates |
| Project/repository classification or change surface | [Project Detection](upstream/references/02-project-detection.md) | full lifecycle history |
| Stage transition, condition, override, or approval | [Lifecycle and Gates](upstream/references/03-lifecycle-gates.md) | unrelated engines |
| Problem and outcome are unclear | [Discovery Engine](upstream/references/04-discovery-engine.md) | PRD/SPEC/BUILD packs |
| Product behavior, scope, rules, or acceptance is unclear | [PRD Engine](upstream/references/05-prd-engine.md) | implementation detail |
| Architecture, contracts, data, failure, or rollout HOW is unclear | [SPEC Engine](upstream/references/06-spec-engine.md) | broad Discovery unless a product gap appears |
| Create, materially update, repair, or replan multi-milestone implementation planning | [ExecPlan Engine](upstream/references/07-execplan-engine.md) | reading an existing valid plan during recovery; a plan for T0 work |
| Implementing or diagnosing a specified change | [Build Engine](upstream/references/08-build-engine.md), then [Testing Strategy](upstream/references/10-testing-strategy.md) and [Verification & Quality](upstream/references/09-verification-quality.md) | full PRD/Discovery unless evidence invalidates them |
| Current system differs from expectation or needs audit | [Audit & Evolution](upstream/references/13-audit-evolution.md) and [Verification & Quality](upstream/references/09-verification-quality.md) | speculative redesign |
| Brownfield, legacy, experiment, refactor, migration, hotfix, incident, or emergency | [Operational Modes](upstream/references/14-operational-modes.md), plus only the risk-specific pack | every mode at once |
| Persistent state or backlog mutation | [Runtime State](upstream/references/11-runtime-state.md) | recovery unless continuing or inconsistent |
| Risk assessment or human boundary | [Risk Engine](upstream/references/15-risk-engine.md) | security/migration deep dive unless triggered |
| Authentication, authorization, secrets, PII, input/output, or abuse exposure | [Security Engineering](upstream/references/16-security-engineering.md) | generic giant checklist for irrelevant code |
| Schema, backfill, compatibility, locking, data loss, or rollback | [Data Migrations](upstream/references/17-data-migrations.md) | migration procedure for no-data changes |
| Context is large, repeated, or compaction-prone | [Context Engineering](upstream/references/19-context-engineering.md) | all references for safety |
| Independent workstreams or reviewers are available and useful | [Agent Orchestration](upstream/references/20-agent-orchestration.md) | subagents for a small coupled task |
| Requirement-to-result links or drift matter | [Traceability](upstream/references/21-traceability.md) | granular IDs for T0/T1 without benefit |

Every reference states when and why to load it. If a reference points to a supporting file, read only that file when its condition applies.

## Execute the active unit

For every material task, use the bounded loop:

```text
UNDERSTAND → LOCATE → PLAN → IMPLEMENT → RUN → TEST
           → INSPECT → CRITIQUE → FIX → VERIFY
```

- Capture a baseline or reproduction when it can distinguish failure from success.
- Map direct files, callers, consumers, contracts, schemas, tests, config, deployment, observability, and docs to the depth justified by the change.
- Prefer a minimal vertical slice that can be demonstrated and recovered. Record a technical reason when a horizontal or parallel approach is superior.
- Use targeted patches for hand-authored files. Change generated artifacts through their source/generator.
- Understand every command's purpose and scope before running it. Capture the relevant result; do not run tools randomly.
- Inspect the real output: rendered behavior, request/response, persistence, logs, metrics, artifacts, diff, or another public boundary.
- Choose tests by acceptance, invariants, failure modes, and blast radius rather than a fixed pyramid.
- For material work, separate implementation from judgment. A builder may return evidence but may not approve its own work.

When a check fails, preserve the failure, distinguish symptom from cause, form a discriminating hypothesis, make one coherent change, rerun the focused check, then run the credible regression surface. Do not weaken tests, thresholds, controls, or errors to manufacture success.

## Persist and recover

Use persistent state only when scale or continuity justifies it. The canonical ownership and transaction order are in [Runtime State](upstream/references/11-runtime-state.md). Update artifact/task first, backlog second, append verification/log evidence third, and current state last.

Recovery validates the recorded next action against the current working tree, instructions, gates, code/runtime, tests, backlog, log, verification records, and ExecPlan. Record drift and its resolution; never silently overwrite a contradiction.

## Stop, escalate, and exit

Stop before an action that requires missing human authority. Mark the human boundary as soon as the requested outcome depends on an unmade material product, security, privacy/data, operational, financial, or irreversible-action decision; the boundary may coexist with safe, reversible inspection or preparation that does not depend on the answer. A broad but authorized goal, an incomplete SPEC/gate, or a safe mapping/design phase is not by itself a human stop when no material decision is currently required. Do not interpret a broad goal, Goal mode, or long-running instruction as expanded permissions.

End the loop only when required acceptance has current evidence, relevant regression passes, no blocking finding remains, the dynamic DoD is satisfied, and residual risk is acceptable to the correct authority. Also stop honestly for a real external blocker or unjustified next-step risk; missing evidence is not PASS.

Report:

- what changed and why;
- what was actually run or observed, with results and limitations;
- the current profile, mode, stage/activity, tier, gate, state, and blockers when material;
- remaining gaps, residual risks, and limitations—even when the honest value is “none observed” for the verified scope;
- the single next action, or the evidence-backed reason no action remains.

## Validate this skill copy

From any directory, run `python3 <skill-path>/upstream/scripts/doctor.py --root <skill-path>/upstream`. The doctor checks the pristine package's deterministic contracts; it does not replace project-specific execution, behavioral forward testing, Harness adapter validation, or independent review.
