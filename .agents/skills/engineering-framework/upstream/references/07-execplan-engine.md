# ExecPlan Engine

## Load when

Load when creating, materially updating, repairing, or replanning complex, cross-boundary, multi-milestone, long-running, interruption-prone, T3/T4 work, and for T2 work when cross-boundary coordination or multiple sessions make a durable plan valuable.

## Purpose

Create and maintain a self-contained, living, implementation-oriented plan that another agent can execute and recover without prior conversation. ExecPlan is a repository convention, not a native Codex primitive.

## Questions answered

- Does this work need an ExecPlan?
- How should project, milestone, plan, task, subtask, and action differ?
- What must the plan contain to remain executable and recoverable?
- How is progress updated without duplicating backlog, state, or verification?

## Do not load when

Do not load for T0/T1 work or a single bounded T2 task unless the user explicitly requests a durable plan. During recovery, merely reading and following an existing valid ExecPlan is owned by Session Recovery and Runtime State; load this authoring engine only if the plan must be created, materially repaired, updated, or replanned. Do not create a plan to make simple work look sophisticated.

## Work hierarchy

Use these meanings; do not turn one mega-task into a system plan:

| Unit | Responsibility |
| --- | --- |
| Project | enduring product/system outcome and its governance boundary |
| Milestone | independently demonstrable outcome that advances the project |
| ExecPlan | living route through one complex outcome, including recovery and validation |
| Task | smallest independently implementable and verifiable behavior or artifact |
| Subtask | bounded part of a task that is not independently valuable |
| Action | immediate operation such as inspect, edit, run, or review |

Sprint is optional project vocabulary, not a framework requirement. Backlog status and transitions belong to [Runtime State](11-runtime-state.md) and exact values belong to [contracts.json](contracts.json).

## Trigger decision

Use the tier baseline in [Adaptive Engineering](01-adaptive-engineering.md) and [contracts.json](contracts.json). Create an ExecPlan when any of these make repository-backed continuity materially safer:

- multiple milestones or public boundaries;
- architectural, schema, migration, deployment, or integration sequencing;
- several sessions or expected handoff;
- substantial discovery during implementation;
- rollback, recovery, or release coordination;
- multiple independently owned workstreams;
- high uncertainty that must be retired in ordered experiments.

If none applies, use a task contract or a short conversational plan. Record the decision when its absence could surprise a later agent.

## Plan contract

Write for a capable newcomer with repository access but no conversation history. The plan must remain:

- self-contained: define goal, relevant local terms, paths, commands, constraints, and dependencies;
- living: update progress, discoveries, decisions, risks, and results as reality changes;
- outcome-driven: each milestone produces visible behavior or evidence, not merely files;
- implementation-oriented: name where to inspect/change, expected intermediate states, and safe execution order;
- verifiable: connect acceptance to procedures and public boundaries;
- recoverable: explain current state, incomplete effects, idempotence, rollback, and exact next action;
- beginner-readable: avoid relying on private shorthand or unstated project knowledge.

Include, when applicable:

1. Purpose and expected outcome.
2. Context, constraints, and applicable instructions.
3. Current state and evidence.
4. Relevant current and target architecture.
5. Milestones with demonstrations and exit criteria.
6. Implementation steps in safe dependency order.
7. Validation strategy and exact procedures discoverable in the project.
8. Acceptance criteria and Quality Bar links.
9. Timestamped progress showing completed, active, blocked, and remaining work.
10. Discoveries with evidence and impact.
11. Decisions with alternatives, reason, consequences, and status.
12. Risks, controls, residual uncertainty, and authority needs.
13. Recovery instructions, idempotence, rollback or roll-forward, and next action.
14. Results and retrospective when the outcome closes.

Use ../assets/templates/execplan.md when creating a project artifact. Replace every scaffold marker with actual content or remove the inapplicable section with a reason.

When persistent runtime state requires an ExecPlan, `active_execplan` points to a project-owned Markdown file under `.agent/plans/`, never to `.agent/PLANS.md`, a README, or an arbitrary existing file. The checker requires the canonical sections declared by `execplan_invariants` and rejects unresolved `{{...}}` scaffold tokens. `.agent/PLANS.md` owns the local authoring convention; `.agent/plans/*.md` owns executable living plans.

## Plan the work

1. Confirm the stage gate and scope before decomposing implementation.
2. Freeze observable acceptance and the applicable [Quality Bar](09-verification-quality.md).
3. Map change surface, dependencies, shared files, irreversible steps, and validation boundaries.
4. Choose milestones using the canonical [vertical-slice policy](08-build-engine.md#implement-a-coherent-slice), with any technically necessary exception explained by evidence.
5. Decompose the near horizon into ready tasks; keep distant work at milestone level until evidence supports detail.
6. For each task, state objective, input/current behavior, expected outcome, permitted surface, contracts to preserve, dependencies, risks, tests, acceptance, and expected proof.
7. Order risk retirement, walking skeleton, central behavior, failure/security/operations, then justified optimization. Do not build every layer before exercising an integrated path.
8. Mark parallel work only when boundaries and ownership are disjoint and integration criteria are stable.

## Living updates and ownership

Update the ExecPlan after a material discovery, decision, completed milestone, failed assumption, changed scope, gate result, or interruption. Preserve earlier facts through dated corrections; do not rewrite the plan to hide a failed approach.

Avoid competing truths:

- the plan owns narrative purpose, milestones, progress, discoveries, decisions, recovery, and outcome;
- the backlog owns item status, priority, dependencies, and evidence links;
- runtime state owns current pointers and next action;
- verification records own procedures, results, artifacts, limitations, and freshness;
- PRD/SPEC own approved WHAT/HOW.

Link to those sources rather than copying their mutable content.

## Recovery and completion

At every safe checkpoint, make the last confirmed result, incomplete side effects, blockers, and next executable action obvious. A new agent should be able to read applicable instructions, the plan, its active task, state, recent evidence, and relevant code, then continue without reconstructing the conversation.

An ExecPlan completes only when its outcome and required milestones are verified, residual risk and limitations are explicit, state/backlog references agree, and results/retrospective record what actually happened. Plan completion does not itself prove release readiness.
