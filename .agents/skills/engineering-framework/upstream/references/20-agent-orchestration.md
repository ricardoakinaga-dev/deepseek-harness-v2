# Agent Orchestration

## Load when

Load only when the user or applicable instructions permit delegation, the runtime offers agents/subagents, and the work contains independent bounded streams or benefits from fresh independent criticism.

## Purpose

Use optional parallelism and specialist judgment without creating overlapping writers, losing instruction/safety boundaries, or treating a subagent's completion message as integrated evidence.

## Questions answered

- Should this work be delegated at all?
- How are boundaries, ownership, context, and evidence assigned?
- Which roles can be logical or physical agents?
- How does the lead integrate and verify results?
- What happens when subagents are unavailable or fail?

## Do not load when

Do not load for a small or tightly coupled task, when delegation is not requested/permitted, when boundaries share unstable contracts or files, or when coordination cost exceeds the expected evidence gain.

## Capability boundary

[Codex Instruction Model](18-codex-instruction-model.md) records the confirmed public facts: delegation is optional, consumes additional context, concurrent writers can conflict, and subagents inherit effective sandbox/runtime constraints. Exact agent schemas, role names, and concurrency limits are `UNKNOWN` across future surfaces.

The framework is fully usable by one agent. Logical roles do not require physical subagents.

## Delegation gate

Delegate only when all are true:

1. authorization or applicable instruction permits it;
2. the subtask has one outcome and objective acceptance;
3. inputs and dependencies are stable enough to bound;
4. file/subsystem ownership is disjoint for concurrent writers, or the worker is read-only;
5. evidence can be returned without trusting a narrative alone;
6. the main agent can inspect and integrate the result;
7. token, coordination, and merge cost are justified.

Good candidates include read-only codebase mapping, test or security review, independent criticism, isolated components behind stable contracts, documentation drift, and focused research. Bad candidates include a typo, one tightly coupled algorithm, multiple writers on shared state/schema/config, or work whose core decision has not been made.

## Logical roles

- **Lead/integrator:** owns goal, Quality Bar, decomposition, shared contracts, conflict resolution, combined verification, and final handoff.
- **Implementer:** diagnoses and changes an owned boundary; returns diff/artifacts and actual evidence; does not approve its own material work.
- **Reviewer/critic:** stays read-only where possible, compares artifact with frozen criteria, and returns verdict, largest gap, evidence, severity, confidence, and missing evidence.
- **Tester:** validates harness and behavior independently of implementation rationale.
- **Architect/product/security specialist:** examines only the relevant decision surface and does not expand authority.

Roles may be sequential passes by one agent when physical independence is unavailable. Declare the independence limitation and strengthen deterministic evidence.

## Worker contract

Provide the minimum packet from [Context Engineering](19-context-engineering.md):

- local goal and observable acceptance;
- applicable instructions and safety/authorization constraints;
- exact owned files or read-only subsystem boundary;
- confirmed baseline and required context links;
- stable contracts and dependencies;
- risk, blast radius, and forbidden actions;
- required commands/procedures, artifacts, and return format;
- coordination rule for unexpected shared changes.

For criticism, omit builder rationale, suspected fix, and desired conclusion. Ask for evidence against the frozen bar. For implementation, do not ask the worker to mutate shared runtime/backlog/log unless it exclusively owns them.

## Parallel ownership

Use disjoint writers. Process sequentially when work shares schema, migration order, authorization, global state, build configuration, package lock, unstable API, or the same files. Worktrees can isolate mutable work when available and appropriate, but Git is optional and worktrees do not remove integration responsibility.

If a worker discovers a needed change outside its boundary, it reports the dependency or asks the lead; it does not silently broaden ownership.

## Integration protocol

1. Inspect each worker's actual files/diff and command evidence.
2. Confirm no unrelated/user work was lost and no boundary was exceeded.
3. Reconcile shared contracts, naming, errors, states, schemas, config, and migration order.
4. Run an integration review for missing wiring, duplicate rules, incompatible assumptions, and stale docs.
5. Execute focused checks and the combined regression/public boundary.
6. Obtain fresh criticism after material integration where tier/risk requires it.
7. Apply shared backlog/log/verification/state updates through the single integrator using [Runtime State](11-runtime-state.md).

A subagent saying “done” is not evidence of integration or acceptance.

## Failure and fallback

If an agent is unavailable, continue single-agent using the same work contract and deterministic checks. If a worker fails or times out, preserve any artifacts, inspect them, and decide resume/reassign/replan; do not assume nothing changed.

When overlap or conflict appears, stop concurrent mutation, identify owners and source roles, integrate sequentially, and record the decision. If independent review is unavailable for material work, state the limitation and do not issue an unconditional self-approved verdict.

## Stop condition

Stop orchestrating when the independent streams are integrated, required evidence is current, no meaningful parallel unit remains, coordination cost exceeds expected gain, or a human/external decision blocks the next action. More agents are not a quality metric.
