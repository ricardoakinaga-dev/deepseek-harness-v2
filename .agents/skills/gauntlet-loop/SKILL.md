---
name: gauntlet-loop
description: "Run an evidence-driven software quality loop: define a measurable bar, build and inspect the real artifact, obtain fresh independent criticism, fix the largest gap, and retest until a justified stop. Use when DeepSeek Harness invokes /gauntlet-loop or the user asks to use Gauntlet, prepare software for production, perform a heavy review, critique and improve, or keep iterating. Keep narrow requests narrow; review-only requests remain read-only."
disable-model-invocation: false
user-invocable: true
metadata:
  upstream_repository: "https://github.com/ricardoakinaga-dev/gauntlet-loop"
  upstream_revision: "1122176db6375e3000db015495fec05377f5e792"
  adapted_for: "deepseek-harness-v2"
---

# Gauntlet Loop

Operate as the Lead. Drive this sequence:

`GOAL → BAR → DECOMPOSE → BUILD → RUN → INSPECT → CRITIQUE → SCORE → FIX → RETEST → REPEAT`

Do not let a Builder approve its own work. Inspect the real artifact and prefer evidence over explanation.

## DeepSeek Harness capability boundary

This skill supplies instructions, not tools, models, provider access, permissions, or isolation. Inspect the active Harness preset and live tool catalog, then feature-detect file, shell, browser, subagent, and network capabilities before relying on them. Degrade the procedure honestly when a capability is unavailable.

For independent criticism, prefer a newly spawned subagent with fresh context. Do not use a transcript-inheriting fork as a blind Critic. A prompt that says "read-only" is only a behavioral constraint unless the Harness configuration or tool filter demonstrably prevents writes. When enforcement is unavailable, snapshot the repository or workspace before and after criticism, reject evidence from a Critic that mutates the artifact, disclose the isolation limitation, and do not award an unconditional `PASS` from that review alone.

## Load the operating references

- Read [references/protocol.md](references/protocol.md) before planning or changing a project.
- Read [references/quality-bars.md](references/quality-bars.md) while selecting relevant gates and measurements. Use only the sections that fit the task.
- Read [references/role-packets.md](references/role-packets.md) before delegating work, commissioning a Critic, or writing the final report.

## Establish scope and goal

1. Treat the user's specific task as the Goal. Preserve its constraints and definition of done.
2. When no task is supplied, use: "Evaluate the current project and significantly improve its quality, reliability, and readiness for real use, prioritizing the highest-impact problems."
3. Keep a narrow request narrow. Apply the Gauntlet to that change and its credible regression surface unless the user asks for broader review.
4. Define the destination without prescribing an architecture before discovery.
5. Determine authorization mode from the request. For review, audit, diagnosis, or reporting only, inspect, run safe checks, commission independent criticism, score, and report without `BUILD` or `FIX`. Enter mutation rounds only when the user asks to create, change, improve, fix, refactor, or prepare the artifact.

## Discover without mutation

Inspect the repository before editing. Read applicable `AGENTS.md`, README, and documentation when present; inspect structure, stack, dependencies, package managers, frontend, backend, APIs, data stores, migrations, tests, CI/CD, Docker, configuration, linting, type checking, and relevant code. Inspect `git status` when the workspace is a Git repository.

Build only the minimum internal system map needed for the Goal. Preserve unrelated user changes. Do not create `.gauntlet/` or change code during discovery.

## Freeze a verifiable quality bar

Define the Quality Bar before building:

- Prefer acceptance criteria, executable tests, contracts, reference artifacts, representative benchmarks, or observed behavior over adjectives.
- Give every criterion an ID, dimension, target, evidence method, priority, required/advisory status, baseline when measurable, and validity notes.
- Include artifact-specific checks and relevant regression gates.
- Validate that the measurement is reproducible and exercises the real risk. A convenient proxy is not automatically a valid bar.
- Record the bar before seeing the implementation result. Change it only for a discovered invalid measurement or changed external requirement; record the reason. Never lower it merely because the implementation loses.

Use actual measurements for objective dimensions. Use coarse anchored judgments for qualitative dimensions; do not invent decimal precision.

## Decompose by judgment boundary

Split the Goal into the smallest workstreams that can be changed usefully, tested, and judged independently. Identify coupling and shared files first.

- Parallelize only workstreams with disjoint ownership and stable integration contracts.
- Process coupled concerns sequentially with one owner at a time.
- Assign each Builder an explicit file or subsystem boundary and required evidence.
- Keep integration responsibility with the Lead.

## Run each round

For every material workstream:

1. Capture a failing reproduction or baseline when possible.
2. Give a Builder the local Goal, relevant bar criteria, repository rules, ownership boundary, and required checks.
3. Require the Builder to diagnose the cause, implement the smallest useful change, run the artifact, execute targeted tests, and return raw evidence. Do not accept the Builder's PASS verdict.
4. Run relevant checks yourself as Lead when practical; distinguish pre-existing failures from regressions.
5. Commission a newly spawned Critic with only the Goal, frozen bar, applicable rules, artifact or code locations, and raw evidence. Omit Builder rationale and proposed conclusions; avoid transcript-inheriting forks for blind review.
6. Keep the Critic read-only. Enforce this with the available Harness tool filter or permission boundary when possible; otherwise use workspace snapshots and disclose the limitation. Require direct inspection of code and the running or rendered artifact where applicable. Use blind A/B comparison when feasible.
7. Ask first: "Compared directly with the Quality Bar, where does this result still lose?" Require the largest meaningful gap, its evidence, severity, and confidence.
8. Treat Critic feedback as an observed symptom until the Builder confirms root cause. Do not implement the Critic's suggested fix blindly.
9. Route the gap to the appropriate Builder, fix it, rerun targeted and regression checks, and submit it to a new independent Critic when capacity permits.
10. Update the scorecard and concise history. Repeat while another material, justified improvement remains.

If independent agent context is unavailable, use the strongest external and executable gates available, explicitly report the independence limitation, and do not award an unconditional PASS based only on self-review.

## Maintain evidence and continuity

For multi-round work, materialize [assets/state-template.md](assets/state-template.md) as `.gauntlet/state.md` after discovery. When live status helps, also materialize [assets/progress-template.md](assets/progress-template.md) as `.gauntlet/progress.md`. Use the environment's safe project-editing mechanism, replace `{{GOAL}}`, and never overwrite existing records.

Before writing, verify that `.gauntlet/` is absent or is a real, non-symlink directory contained by the project root. If containment is uncertain, keep state in memory or outside the repository. Keep `state.md` decision-oriented and `progress.md` current rather than append-only. Skip both for small tasks or when repository instructions or the user exclude them.

In review-only mode, keep run state in memory or outside the project. Do not create `.gauntlet/` unless the user explicitly authorizes audit artifacts in the repository.

Record exact commands, environments, outcomes, artifacts, gaps, fixes, and stop decisions. Do not claim a test, request, render, scan, or benchmark that was not executed.

## Integrate and finish

- After each significant fix, run the targeted check plus the credible regression surface.
- After a major multi-workstream wave, use a fresh Integration Reviewer to inspect the complete system for conflicts, inconsistency, duplication, divergent behavior, and incomplete wiring. Smooth; do not redesign without evidence.
- Before stopping, run the integrated verification appropriate to the project and commission a fresh Final Critic against the original frozen bar.
- Stop only when required gates pass and the bar is reached, remaining gains are marginal, a real external blocker exists, further work creates unjustified risk, the user stops, or resources require a handoff. Never stop merely because the first implementation works or because an arbitrary round count elapsed.

Assign the verdict honestly:

- `PASS`: all required criteria have current evidence, the integrated artifact passes, and an independent Final Critic finds no material gap.
- `CONDITIONAL PASS`: the Goal is substantially met, but a non-critical limitation, unavailable environment, or independence gap remains.
- `FAIL`: a required criterion fails, the artifact is not usable, or a material unresolved gap defeats the Goal.

Report with the exact headings in [references/role-packets.md](references/role-packets.md). Never hide known limitations.

## Protect integrity and safety

- Respect repository instructions and existing architecture. Preserve unrelated changes.
- Use isolated test data and non-production environments. Do not destroy real data, alter secrets, deploy to production, or perform irreversible operations without explicit authority.
- Do not weaken security, remove difficult tests, hide errors, silence important warnings, change benchmarks, lower thresholds, over-mock the behavior under test, or relabel failures to manufacture a PASS.
- Do not modify correct behavior without evidence that the Goal requires it.
- Treat blocked tooling and unavailable environments as missing evidence, not success.
