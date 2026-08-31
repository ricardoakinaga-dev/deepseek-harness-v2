# Discovery Engine

## Load when

Load when the problem, affected users, desired outcome, value, current workflow, constraints, or decisive unknowns are not sufficiently established. Typical use is a broad greenfield request or an existing system whose reported solution may not address the real problem.

## Purpose

Turn an intent, pain, or opportunity into an evidence-backed problem definition and a decision about whether product definition should proceed. Discovery defines the problem and outcome; it does not choose the product architecture.

## Questions answered

- What problem exists, for whom, and in what context?
- Why does it matter and what outcome would count as improvement?
- What facts, assumptions, hypotheses, decisions, and unknowns exist?
- What evidence or experiment can resolve the important uncertainty?

## Do not load when

Do not load for a local T0/T1 change with an objective outcome, or when current approved evidence already answers these questions for the requested scope. Do not use Discovery to write product requirements or a technical design.

## Entry and depth

Start from the original request, the [Project Context Pack](02-project-detection.md), available repository/runtime evidence, and the obligations selected by [Adaptive Engineering](01-adaptive-engineering.md). In brownfield or legacy work, observe the current behavior and workflow before treating the requested solution as the problem.

For small, bounded discovery, one concise record may be enough. Separate supporting evidence when multiple workflows, stakeholder conflicts, consequential assumptions, or independent review make a single document unsafe. Use the output scaffold at ../assets/templates/discovery.md only when a persistent artifact is justified.

## Discover the problem

Answer or explicitly leave unknown:

1. What observable problem exists, and what evidence supports it?
2. Who experiences, operates, decides, supports, benefits from, or may be harmed by it?
3. In which workflow and conditions does it occur, including exceptions and workarounds?
4. Why does it matter in user, business, operational, safety, or compliance terms?
5. What result matters, and how could improvement be recognized?
6. Which technical, legal, financial, temporal, organizational, and operational constraints apply?
7. Which assumptions and alternative explanations could invalidate the framing?
8. How can the problem or value hypothesis be tested with the least risky evidence?

Do not invent frequency, impact, market evidence, targets, stakeholder views, or causes. A single report can confirm that a perception exists; it may not confirm prevalence.

## Procedure

1. Preserve the user's trigger and desired result in neutral language.
2. Separate the proposed solution from the underlying outcome or pain.
3. Map the current workflow: actors, inputs, steps, decisions, handoffs, data, tools, duration, failures, exceptions, and workarounds.
4. Identify direct users, beneficiaries, operators, approvers, maintainers, support roles, and affected non-users.
5. Gather available direct evidence: observed behavior, repository artifacts, logs or metrics, supplied user reports, tickets, safe walkthroughs, and existing decisions.
6. Frame the problem with population, context, observable difficulty, consequence, evidence, and constraints. Keep proposed causes labeled.
7. Establish baseline and desired outcome when evidence allows. Otherwise define the measurement needed instead of manufacturing a number.
8. Form a falsifiable value hypothesis that connects a change in capability to an observable result and guardrails.
9. Rank assumptions and unknowns by how much they can change value, scope, harm, or feasibility. Create a safe validation action for the important ones.
10. Critique solution bias, missing stakeholders, alternative causes, perverse incentives, accessibility, and the option of a simpler process/non-software change.
11. Issue a recommendation and evaluate the DISCOVERY_READY gate in [Lifecycle and Gates](03-lifecycle-gates.md).

## Claims and evidence

Use the separate claim type, evidence status, and confidence axes in [contracts.json](contracts.json) as explained by the [Kernel](00-framework-kernel.md). UNKNOWN is evidence status, not a replacement claim type. Give each material assumption a falsification method and each hypothesis a measurement and decision rule.

A useful problem statement names the user/context, observable problem, consequence, evidence or labeled causal uncertainty, desired outcome, and constraints without embedding an unvalidated implementation.

## Discovery output

Persist only what later decisions need:

- trigger and scope;
- problem and evidence;
- users and stakeholders;
- current workflow, exceptions, and baseline;
- desired outcome and guardrails;
- constraints and dependencies;
- assumptions, hypotheses, unknowns, risks, and validation actions;
- recommendation, confidence, and next action.

Recommendations may advance to PRD, advance with non-blocking conditions, run more discovery/experiment, choose a non-software response, defer, or reject. Do not convert schedule pressure into evidence.

## Exit and gate

DISCOVERY_READY requires a specific problem, relevant affected parties, sufficient current-state evidence, a meaningful outcome, material constraints and risks, labeled uncertainty, and a recommendation consistent with the evidence. A condition that could invalidate the problem or value is blocking, not non-blocking.

Stop and request a human decision only when the unresolved question materially changes product meaning, harm, authority, or the safe next action. Otherwise continue safe inspection or record the uncertainty and its validation path.
