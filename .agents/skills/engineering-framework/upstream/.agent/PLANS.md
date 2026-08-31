# Execution Plans

An ExecPlan is a living, self-contained implementation document for work that is complex, long-running, cross-boundary, risky, or likely to outlive a conversation. It is a repository convention inspired by the [OpenAI ExecPlans cookbook](https://developers.openai.com/cookbook/articles/codex_exec_plans), not a native Codex runtime primitive and not the same as conversational Plan mode.

## When a plan is required

Create or continue an ExecPlan for T3/T4 work. Use one for T2 when the work crosses boundaries, has multiple milestones, contains material unknowns, or may span sessions. Do not create one for T0; use a short task contract for T1 unless a real recovery need exists.

## Required properties

Every ExecPlan must remain:

- self-contained enough for a new contributor with only the working tree and plan;
- living, with progress, discoveries, decisions, and outcomes updated as work changes;
- outcome-driven, with observable acceptance rather than file-creation goals;
- implementation-oriented, naming repository-relative files, dependencies, and commands;
- safe and repeatable, with idempotence, retry, rollback, or recovery instructions;
- verifiable, with exact procedures, expected observations, and honest limitations;
- proportional, explaining why its scope and milestones justify a plan.

## Required sections

Use these sections unless one is explicitly inapplicable with a reason:

1. Purpose / Big Picture
2. Progress
3. Surprises & Discoveries
4. Decision Log
5. Outcomes & Retrospective
6. Context and Orientation
7. Scope and Constraints
8. Architecture and Interfaces
9. Milestones
10. Plan of Work
11. Concrete Steps
12. Validation and Acceptance
13. Risks and Human Decisions
14. Idempotence and Recovery
15. Artifacts and Evidence

Progress entries use timestamps and distinguish completed, pending, and partial work. Decisions record context, alternatives, reason, consequences, author, and date. Milestones describe a useful incremental outcome and how it will be demonstrated; they are not arbitrary layer batches.

## Maintenance rules

Before acting, read the complete current plan and reconcile it with the working tree, Git state, relevant instructions, backlog, log, and verification records. Update the plan when evidence changes scope, architecture, risk, or order. Do not erase failed attempts or older decisions; add a superseding record.

At a stopping point, make the current state and next action unambiguous. At completion, compare outcomes with the original purpose, list residual limitations, and link fresh evidence. A checked progress box is not acceptance evidence.
