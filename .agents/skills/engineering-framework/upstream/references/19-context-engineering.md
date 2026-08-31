# Context Engineering

## Load when

Load when choosing a reference pack, reconstructing a Project Context Pack, handling a long-running or compacted task, delegating bounded context, or reducing duplicated/irrelevant information before a material decision.

## Purpose

Maximize engineering reliability per context token by loading the smallest fresh evidence set that answers the current decision, while durable repository artifacts preserve continuity.

## Questions answered

- What is the minimum context needed now?
- Which references and project artifacts should be loaded or omitted?
- How is context refreshed when evidence changes?
- What belongs in durable state versus conversational memory?
- How is a concise handoff prepared for another agent or session?

## Do not load when

Do not load to justify reading the entire framework. Do not copy long documents into state, plans, prompts, or summaries when stable links and focused sections are sufficient.

## Context principle

```text
Load what is needed, when it is needed, for one current decision.
```

The canonical reference manifest and Context Pack fields are in [contracts.json](contracts.json). Each reference declares its own load policy. [Codex Instruction Model](18-codex-instruction-model.md) owns native instruction facts; this reference does not alter them.

## Minimum decision pack

Build the Project Context Pack from available evidence rather than requiring another file. Fields that are inapplicable may be omitted; material unknowns are explicit. Detailed requirements, architecture, risks, plans, and results remain in their canonical artifacts and are linked.

For the current action, know enough to answer:

- goal and observable outcome;
- applicable instructions and authorization boundary;
- profile, mode, stage/activity, tier, risk, and blast radius;
- current versus expected behavior;
- target files/boundaries and change surface;
- relevant requirements, decisions, dependencies, assumptions, and unknowns;
- active plan/task and acceptance;
- verification state and freshness;
- next gate and one next action.

Stop loading when these answers are sufficient for a safe reversible next step. Expand only for a named uncertainty, contradiction, risk, or verification gap.

## Pack recipes

Use these as routing examples, not mandatory bundles:

- **T0 local edit:** effective target instructions, user request, target file and immediate context, focused verification. Do not load lifecycle manuals or create state.
- **Greenfield Discovery:** kernel, adaptive/detection, Discovery, user evidence, constraints, and current Discovery artifact. Load PRD/SPEC only after their gate becomes relevant.
- **Brownfield feature:** detection, applicable operational-mode section, relevant code/tests/config/runtime, then PRD or SPEC only for the actual WHAT/HOW gap.
- **Migration:** data migrations, risk, testing/verification, affected SPEC/ADR, schema/data/consumers, and active plan/state.
- **Incident:** incident mode, risk, compact runtime/recovery evidence, affected boundary and operator signals. Omit unrelated roadmap/product detail during containment.
- **Continuation:** Session Recovery first; then the recovered stage/activity pack and target evidence.
- **Audit:** audit/evolution, verification/quality, testing, expected artifacts, actual boundary, and conditional security/data references.
- **Delegation:** only the worker's goal, criteria, rules, owned boundary, dependencies, baseline, required evidence, and safety constraints.

## Progressive disclosure

Use layers:

1. `SKILL.md`: trigger, invariants, classification, entry/exit, and routing.
2. The one or few references needed for the present decision.
3. Focused sections of product/technical/plan artifacts.
4. Target files, neighboring patterns, tests, configuration, and runtime evidence.
5. Additional history or specialized references only when a contradiction or risk demands it.

Output templates live in `assets/templates/` so producing one artifact does not load every template. Deterministic scripts inspect structure and contracts without consuming model context with raw repetitive data.

## Freshness and invalidation

Refresh context when:

- user intent, scope, or target path changes;
- nested instructions become applicable;
- a gate passes, fails, or reopens;
- new runtime/code/test evidence contradicts the pack;
- risk, blast radius, dependency, schema, environment, or authority changes;
- another writer integrates work;
- verification becomes stale;
- recovery or audit identifies drift.

Replace stale summaries by updating their current pointer and recording history in the log; do not accumulate every prior version in runtime state.

## Durable versus ephemeral

Persist decisions and evidence that another session needs: approved requirements, SPEC/ADR, ExecPlan, task contract, current state, backlog, execution/verification records, risks, and recovery instructions. Keep transient search output, repeated source text, speculative branches, and unneeded tool chatter ephemeral.

Compaction is an implementation detail. The durable control plane and self-contained ExecPlan make the work recoverable without assuming an internal summary format.

## Compression rules

- Prefer IDs, relative paths, sections, and concise evidence summaries over pasted documents.
- Keep one canonical home per rule; summaries link instead of rephrasing normative details.
- Preserve raw evidence in an artifact only when future reproduction or audit needs it.
- Remove resolved ephemeral questions from current state through a recorded revision; keep the decision in plan/log.
- Separate fact, assumption, hypothesis, decision, evidence status, and confidence.
- State limitations and unknowns explicitly rather than expanding context to simulate certainty.

## Handoff packet

For a session or worker handoff, provide only:

```text
Goal and acceptance
Applicable instructions and owned boundary
Confirmed baseline/current state
Relevant requirement/SPEC/plan/task links
Risks, dependencies, blockers, and unknowns
Fresh verification and limitations
What changed
One next action and next gate
```

The receiver still inspects current files. A summary is navigation, not proof.
