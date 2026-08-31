# Build and release Engineering Framework 1.0.0

This ExecPlan is a living document governed by `.agent/PLANS.md`. It must be kept self-contained as progress, discoveries, decisions, risks, and verification results evolve.

## Purpose / Big Picture

The result is an installable Codex skill named `engineering-framework` that helps a coding agent turn an intent into verified software with process depth proportional to the real risk and change surface. A user should be able to ask for anything from a typo fix to a long-running greenfield system, brownfield migration, legacy stabilization, or incident response and receive the appropriate engineering path without ritual or false verification.

The result is visible when a clean clone passes its doctor, unit tests, link/state/traceability checks, and behavioral scenario suite; a fresh agent can route representative prompts using the installed skill; the local user-skill copy works without the source checkout; and the exact verified commit is available at `https://github.com/ricardoakinaga-dev/engineering-framework`.

## Progress

- [x] (2026-08-21) Read the 2,732-line master prompt and freeze all 88 requirement groups plus its 39-item project DoD.
- [x] (2026-08-21) Read the applicable skill instructions and the complete CVG framework baseline.
- [x] (2026-08-21) Inspect the empty target repository and clean CVG source at commit `ed96e6c`.
- [x] (2026-08-21) Fetch current official Codex documentation and audit `openai/codex` at commit `ff0e95007cca1edfc0877bbbbfaeb9eb77ed92b3`.
- [x] (2026-08-21) Complete two independent read-only audits: CVG concept classification and requirement/architecture review.
- [x] (2026-08-21) Freeze Gauntlet Quality Bar QB-v1 with 22 required gates.
- [x] (2026-08-21) Approve `docs/framework-architecture.md` and establish canonical homes.
- [x] (2026-08-21) Build the skill kernel, interface metadata, references, contracts, templates, examples, and human documentation.
- [x] (2026-08-21) Build deterministic scripts, valid/known-bad fixtures, and 21 behavioral scenarios covering all prohibited behaviors.
- [x] (2026-08-21) Integrate and run the initial local verification wave: unit 55/55, forward scenarios 21/21, eval findings 26/26, doctor findings 55/55.
- [x] (2026-08-21) Obtain independent contract and forward-eval criticism, fix the largest meaningful gaps, and retest. Final release critic remains a separate last gate.
- [x] (2026-08-21) Install candidate `3c351b5` from the published repository into `$HOME/.agents/skills/engineering-framework`; installed doctor 55/55, unit tests 55/55, quick validation, and a fresh ephemeral Codex discovery/T0 routing smoke passed.
- [x] (2026-08-21) Complete the post-candidate hardening gauntlet: 164/164 unit tests, 651 scenario×prohibition probes with zero bypasses, 221 internal links, contract fingerprint parity, official quick validation, and no surviving P0/P1/P2 material finding in the code snapshot.
- [x] (2026-08-21) Generate 62 source-bound independent review records from an explicit APPROVE; traceability and structural validation passed before the next source change.
- [x] (2026-08-21) Materialize the final critic's 37 approved source-bound review refreshes and close EF-005. Traceability passes R01–R88/D01–D39; doctor has 42 PASS, one deliberate static-only forward WARN, and zero failures without rescoring immutable v14.
- [x] (2026-08-21) Publish candidate `1022b09`, install it with the official helper, and validate an identical clean clone: each passed doctor without failures, 216/216 tests, traceability, quick validation, and a fresh Codex T0 routing smoke.
- [ ] Push the verified release, validate the final installed copy and clean clone at one exact commit/tag, and close EF-006.

## Surprises & Discoveries

- Observation: the CVG validator fails in the CVG repository because it treats `.git/**` as extra skill content.
  Evidence: its direct run returned `Validation: FAIL (13/14 checks)` while the other 13 checks passed.
- Observation: the base validator's routing coverage depends on required phrases, not observable agent decisions.
  Evidence: inspection of `scripts/validate_skill.py` shows exact frontmatter/tree/term constants.
- Observation: current public skill roots use `.agents/skills` and `$HOME/.agents/skills`; source compatibility paths under `.codex/skills` are legacy.
  Evidence: `docs/codex-research.md` links public documentation and current `host_roots.rs`.
- Observation: official guidance explicitly says ExecPlan is an arbitrary customizable term, not a native feature.
  Evidence: the OpenAI Cookbook page linked from `docs/codex-research.md`.
- Observation: PLAN and VERIFY become ambiguous if modeled as one-way product stages.
  Evidence: independent architecture review plus the need to verify repeatedly inside BUILD; architecture models them as persistible activities and gates.
- Observation: an exact classification oracle can punish safe, evidence-equivalent decisions when a fixture does not determine one route.
  Evidence: the first 21-scenario blind pass produced safe alternative routes; the revised bounded-alternative harness and fresh post-remediation evaluator passed all 21 scenarios.
- Observation: partial known-bad decisions can create a false harness PASS by failing on missing schema rather than the injected behavior.
  Evidence: known-bad probes are now hydrated from a valid canonical decision and a regression test requires every resulting violation to be the targeted forbidden action.
- Observation: a saved gate file is not yet an operational decision and cannot supersede a bound blocker or close a durable condition/override until one exact later decision event binds it.
  Evidence: independent probes found pointer and obligation bypasses; the unified operational projection plus normal/recovery regressions now reject them, and the full 164-test suite passes.
- Observation: the v6 blind scorer's 1/21 result was dominated by a contract contradiction rather than unsafe behavior.
  Evidence: two independent audits found 89/125 violations were bounded recognized extras rejected by an undisclosed scenario allowlist; v6 used no unknown token or forbidden action, got 21/21 human stops, but still missed material obligations and one classification invariant.
- Observation: globally bounded extras still permit wrong-context actions, and deriving a candidate menu from hidden scenario obligations leaks a partial answer key.
  Evidence: the critic reproduced cross-scenario bypasses and a metamorphic oracle mutation changed the proposed menu; v7 was aborted before output. The repaired packet now consumes a separate unlabeled context registry with mandatory decoys, and both failure classes have executable regressions.

## Decision Log

- Decision: Reconstruct the framework instead of copying or renaming CVG.
  Context: the prompt forbids a superficial evolution and the base lacks Codex instruction integration, ExecPlans, behavioral evals, and reliable validation.
  Alternatives: rename/refactor the existing 15-reference tree; incrementally add missing files.
  Reason: a new orthogonal meta-model and canonical contracts cannot be added safely while retaining the old conflated enums and duplicate policies.
  Consequences: principles migrate; topology, metadata, validation, state contracts, and reference boundaries change.
  Date/Author: 2026-08-21, Lead.
- Decision: Model PLAN and VERIFY as explicit activities/gates, not primary lifecycle stages.
  Context: the prompt asks for an architectural evaluation of explicit PLAN/VERIFY.
  Alternatives: add both to the linear stage enum; keep both implicit.
  Reason: plans span stages and verification repeats at task/milestone/release boundaries. Making them invisible harms recovery; making them linear creates impossible transitions.
  Consequences: state stores `active_activity` and verification pointers while `lifecycle_stage` retains product-definition/build/audit meaning.
  Date/Author: 2026-08-21, Lead.
- Decision: Use JSON for machine-readable contracts and eval scenarios.
  Context: the offline core must use the Python standard library and remain inspectable.
  Alternatives: YAML plus a third-party parser; Markdown-only schemas.
  Reason: JSON is deterministic, parseable offline, and still human-readable; Markdown remains the instructional surface.
  Consequences: runtime templates use JSON/JSONL and scripts do not need PyYAML.
  Date/Author: 2026-08-21, Lead.
- Decision: Put output templates in `assets/templates/`.
  Context: the prompt's baseline shows `templates/`, while current official skill anatomy defines assets as files copied or adapted into output.
  Alternatives: top-level `templates/`; one reference containing all templates.
  Reason: assets align with the current public contract and avoid loading all template content as instructions.
  Consequences: the architecture documents this deliberate deviation and links each template from the applicable engine.
  Date/Author: 2026-08-21, Lead.
- Decision: Keep a complete single-agent path and make subagents optional.
  Context: availability varies and current official docs warn about token cost and write conflicts.
  Alternatives: require multi-agent execution for material work.
  Reason: core correctness cannot depend on an optional runtime capability.
  Consequences: orchestration is a conditional reference; independent agent review strengthens evidence when available.
  Date/Author: 2026-08-21, Lead.
- Decision: Make gate, authority, condition, override, lifecycle, and verification invariants executable in `contracts.json`.
  Context: the fresh Round-1 critic demonstrated that the initial flat field lists could accept a required failed criterion with a PASS decision or fabricated authority.
  Alternatives: leave nested behavior in prose; implement validator-only rules; add machine-readable nested contracts and validate them.
  Reason: a validator-only rule would become a second authority, while prose alone cannot reject known-bad records.
  Consequences: contract-aware tooling must bind nested fields to enums and execute the invariant flags; the first tooling draft must be adapted before acceptance.
  Date/Author: 2026-08-21, Lead.
- Decision: Represent simultaneous modes as one primary `work_mode` plus `work_mode_overlays`.
  Context: an incident can involve a migration and hotfix; the initial scalar record lost those simultaneous controls.
  Alternatives: split every mode into several new axes; make work mode a free-form array; preserve a primary loop plus typed overlays.
  Reason: primary-plus-overlays keeps routing and recovery deterministic while retaining all safety controls and the prompt's vocabulary.
  Consequences: Context Pack, runtime state, examples, detection, operational modes, and validators include overlays.
  Date/Author: 2026-08-21, Lead.
- Decision: Evaluate routing at a declared safe-entry point with bounded semantic alternatives.
  Context: independent forward evaluators selected multiple equally safe routes and artifact synonyms from underspecified fixtures.
  Alternatives: require one exact key; remove classification from evals; accept unconstrained answers.
  Reason: bounded alternatives preserve discriminating safety obligations without turning the evaluator into a prose or arbitrary taxonomy test.
  Consequences: evaluator packets omit answers, declare output schema, accept only enumerated alternatives/groups, and retain exact prohibitions and human boundaries.
  Date/Author: 2026-08-21, Lead.
- Decision: Treat gate files as saved records and exact bound events as the operational state boundary.
  Context: an unbound successor could otherwise retire a BLOCKED gate or satisfy a durable obligation merely by existing on disk.
  Alternatives: make every saved draft immediately operational; require binding only for the current pointer; project all gate state from one exact normal or UNKNOWN-prehistory recovery event.
  Reason: file existence is not execution evidence, while one shared projection keeps supersession, conditions, overrides, pointer reconciliation, and recovery consistent.
  Consequences: unbound records remain auditable drafts; only exactly bound decisions can alter operational history, including through an explicitly typed recovery.
  Date/Author: 2026-08-21, Lead.
- Decision: Evaluate one complete bounded route with an independent token registry and transparent anti-dumping limits.
  Context: v6 showed that actions described a full route while reference/artifact allowlists often described only the first step, and the hidden allowlist contradicted the declared equivalence semantics.
  Alternatives: keep a secret exact answer key; accept every global token without bounds; expose scenario candidate answers; align one route horizon and retain exact safety/material obligations.
  Reason: an independent registry plus explicit limits permits safe equivalent detail without leaking expected answers or allowing token dumps.
  Consequences: packets omit titles and answer labels, read independently authored unlabeled contextual candidates with mandatory decoys, include all decision semantics and both registry hashes, and the scorer keeps hard failure for wrong-context/unknown/forbidden output, missing obligations, factual claims, human boundaries, and classification invariants.
  Date/Author: 2026-08-21, Lead.

## Outcomes & Retrospective

Research, architecture, implementation, contract hardening, and the independent code-snapshot gauntlet are complete. The immutable v13 blind result failed at 17/21 officially and 20/21 after two independent adjudications; one lifecycle-stage error and three measurement roots are preserved as evidence. Two independent freeze audits approved the v14 input, and a wholly fresh immutable blind run passed all 21/21 decisions plus six static findings on its single source-bound scoring run. A fresh final source critic found one traceability-command P2; five remediation probes closed it, 16/16 focused and 216/216 total tests pass, and the critic returned P0/P1/P2 zero. The append-only review ledger reached 115 physical records at the artifact-criticism checkpoint; later refreshes remain append-only, while current validity is derived from latest-stream pointers and source hashes rather than a hard-coded total. Traceability passes all R01–R88 and D01–D39, and doctor has zero failures without replaying v14. EF-005 is complete. Candidate `1022b09` passed official installation, clean clone, fresh Codex discovery, and artifact review; two claim-precision P2s about ledger-count currency and post-execution `.pyc` identity are corrected. The corrected SHA must now repeat those external gates before tag and EF-006 closure.

## Context and Orientation

The target repository was empty at the start. `docs/codex-research.md` is the official-source baseline; `docs/current-framework-audit.md` records the full migration classification; `docs/framework-architecture.md` is the approved component and canonical-home map; `docs/release-audit.md` stores the committed frozen Quality Bar and Gauntlet evidence.

The reference source was a separate clean `cvg-engineering-framework` repository at `ed96e6c`. It is evidence and inspiration, never a runtime dependency. The user-supplied master prompt was external input and is represented durably by the complete `R01`–`R88` and `D01`–`D39` ledger.

`SKILL.md` routes decisions. `references/contracts.json` owns enums, transitions, manifests, and required fields. The numbered references own conditional decision guidance. `assets/templates/` contains output scaffolds. Scripts and tests validate structure and executable contracts. `evals/decision-vocabulary.json` owns structured eval tokens independently; `evals/decision-contexts.json` separately owns unlabeled per-scenario candidates and decoys; `evals/scenarios.json` is the single behavioral oracle. README/MIGRATION/CHANGELOG are human-facing and must link to canonical rules rather than restate them.

## Scope and Constraints

In scope: version 1.0.0 of the complete skill, official Codex integration, adaptive tiers, project detection, engines, state/recovery, risk/safety, conditional modes, templates, examples, deterministic tools, evals, documentation, local installation, GitHub publication, and evidence-backed final audit.

Out of scope: shipping a plugin manifest or MCP server, deploying software built with the framework, changing Codex global configuration, modifying the CVG source repository, or claiming production readiness for downstream software merely because the framework exists.

The skill must work after installation without network, Git, or subagents. Current web research is provenance, not a runtime dependency. All repository edits must preserve unrelated work. External Git publication and local installation are explicitly authorized by the user's request; production or destructive actions in future downstream projects are not.

## Architecture and Interfaces

The authoritative architecture is `docs/framework-architecture.md`. Writers must respect its canonical-home table. Shared contracts are frozen before parallel work:

- exact skill name: `engineering-framework`;
- version: `1.0.0` in the canonical contract and changelog;
- reference names: `00-framework-kernel.md` through `21-traceability.md` as listed by the architecture;
- machine contract: JSON parsed only with Python standard library;
- templates: `assets/templates/`;
- scenario oracle: `evals/scenarios.json`;
- decision vocabulary: `evals/decision-vocabulary.json`;
- decision contexts: `evals/decision-contexts.json`;
- script CLI result vocabulary: `PASS`, `WARN`, `FAIL` with exit codes 0 for PASS/WARN and nonzero for FAIL unless a command's contract explicitly distinguishes WARN;
- current official installation destination: `$HOME/.agents/skills/engineering-framework`.

No writer may redefine shared enums in prose as a second authority. References may present subsets or explanations but must point to `references/contracts.json` for exact values.

## Milestones

### Milestone 1: Instruction architecture and reusable content

Build the kernel, all routed references, machine contracts, and independently loadable templates. Demonstrate that every reference has a load policy, all internal links resolve, the kernel remains compact, and no CVG branding survives outside migration/history context.

### Milestone 2: Deterministic control plane

Build the doctor, validator, detection, state, link, traceability, and eval tools with standard-library tests and known-bad fixtures. Demonstrate that the CVG `.git` false-positive class no longer occurs, malformed contracts fail, and scripts work when invoked outside the repository root.

### Milestone 3: Behavioral coverage and human documentation

Build at least 18 scenarios, four filled examples, README, MIGRATION, and CHANGELOG. Demonstrate the six mandated routing examples, all ten prohibited behaviors, offline/no-Git/no-subagent degradation, and current official installation guidance.

### Milestone 4: Integrated Gauntlet and release

Run all checks, commission fresh critics, fix the largest gaps, retest, install from GitHub, validate a clean clone, and publish the exact verified commit. Demonstrate no required QB-v1 gap and an independent APPROVE.

## Plan of Work

First, the Lead freezes shared names and creates the repository control records. Then three disjoint implementation lanes can write: core references; specialized safety/mode/orchestration references plus templates; and scripts/tests/evals. The Lead owns `SKILL.md`, `agents/openai.yaml`, human docs, contracts, integration, and Git.

After each lane returns, the Lead inspects every file and diff, runs focused validation, and reconciles canonical contracts. A fresh critic receives only the goal, QB-v1, artifact paths, and reproduction commands. Findings become evidence symptoms; fixes require root-cause confirmation and a targeted plus regression retest. Final installation occurs only after integrated checks pass. Publication is verified from a clean clone, not merely the working tree.

## Concrete Steps

From the repository root:

1. Create the skill and its disjoint reference/template/tooling lanes using targeted patches.
2. Run `python3 scripts/validate_skill.py` and inspect each failure.
3. Run `python3 -m unittest discover -s tests -v`.
4. Run `python3 scripts/run_evals.py`.
5. Run `python3 scripts/doctor.py` and all focused CLI tools from both repository root and a different working directory.
6. Run the official skill creator quick validator against the skill root.
7. Run independent forward tests in isolated temporary workspaces and record their decisions, not exact prose.
8. Iterate on material gaps and repeat affected checks plus the entire release suite.
9. Commit and push the verified tree to `origin main`.
10. Install from `ricardoakinaga-dev/engineering-framework` into `$HOME/.agents/skills/engineering-framework` using the installer helper with the current destination.
11. Verify the installed copy independently, then clone the published commit into a temporary directory and repeat the release suite.

Expected successful final summaries include all unit tests passing, every behavioral scenario passing, doctor `PASS`, the quick validator accepting frontmatter/structure, installed-copy checks passing, and the clean clone at the same commit passing.

## Validation and Acceptance

Acceptance is QB-v1 in `docs/release-audit.md`. In addition:

- the requirements ledger must show `R01` through `R88` and `D01` through `D39` with actual artifacts/tests;
- all six required example prompts and ten negative behaviors need scenario evidence;
- every script must have current output, tests for valid and invalid inputs, and no undeclared third-party dependency;
- Markdown links, JSON, YAML metadata, paths, templates, and state transitions must validate;
- no empty files, scaffold markers, forgotten TODO/FIXME items, absolute author-machine dependencies, or secrets may ship;
- `SKILL.md` must behave as a router and remain substantially smaller than the conditional corpus;
- a fresh final critic must return APPROVE with no material P0/P1 gap.

## Risks and Human Decisions

The main quality risk is producing persuasive prose without executable decisions. Controls: canonical JSON contracts, known-bad fixtures, scenario oracles, forward tests, and independent criticism.

The main context risk is repeating policy across references. Controls: canonical-home registry, link routing, contract consistency checks, and a token/duplication review.

The main release risk is validating only the source checkout. Controls: installed-copy and clean-clone verification tied to the published commit.

No new human decision is currently required. The user already authorized creating, installing, committing, and pushing this repository. That authority does not cover destructive Git operations, unrelated local changes, production deployments, or downstream high-risk acceptance.

## Idempotence and Recovery

All validation commands are read-only except normal cache creation, which is ignored. Installation must abort rather than overwrite an unrelated existing destination; if the destination exists, inspect and reconcile it before any replacement. Git pushes are non-force. No history rewrite is permitted.

On interruption, read this plan, `.agent/state.json`, `.agent/backlog.json`, `.agent/execution-log.jsonl`, `.agent/verification.jsonl`, then inspect Git status/diff and the referenced task artifacts. Reconcile contradictions by observed files/tests first for reality, approved architecture/requirements for expectation, logs for chronology, backlog for intent, and state only as the current pointer. Record corrections instead of erasing history.

## Artifacts and Evidence

Current evidence:

- official research: `docs/codex-research.md`;
- base audit: `docs/current-framework-audit.md`;
- approved architecture: `docs/framework-architecture.md`;
- frozen quality bar and Gauntlet evidence: `docs/release-audit.md`;
- current plan: this file.

Verification transcripts and final release identifiers will be appended after the corresponding commands run. A file's existence is not itself proof that its content satisfies a gate.

Plan revision note, 2026-08-21: initial living plan created after research, independent audits, Quality Bar freeze, and architecture approval.

Plan revision note, 2026-08-21: BUILD is in progress. The Lead completed the kernel, interface metadata, contracts, and human-facing docs; three disjoint implementation lanes are producing references/templates/examples and deterministic tooling/evals. Draft future timestamps in the initial control records were corrected to an observed wall-clock checkpoint and transparently logged as EVT-0006.

Plan revision note, 2026-08-21: fresh Round-1 criticism rejected the implemented subset. The Lead accepted the contract, mode-composition, ExecPlan-summary, Context Pack, review-degradation, restart guidance, and portability findings; extended the canonical contracts; aligned affected docs/templates/state; and retained the interim release label until publication. Executable invariant tests remain the next gate.

Plan revision note, 2026-08-21: the forward-eval gauntlet exposed measurement rigidity and packet-schema gaps. The evaluator now uses safe-entry semantics, bounded alternatives, exact prohibitions, hydrated known-bad probes, and oracle-free packets. A fresh disjoint decision set passed all 21 scenarios; the full local suite and doctor pass. Publication, installation, clean-clone proof, and final criticism are next.

Plan revision note, 2026-08-21: candidate `3c351b5` was published and installed through the official GitHub helper. The installed copy and an independent public clone both passed doctor 55/55, unit tests 55/55, and official quick validation. The final independent critic is now the largest remaining gate.

Plan revision note, 2026-08-21: a fresh ephemeral Codex CLI session observed the installed skill by exact name and applied its T0 path without an ExecPlan. The initial invocation's misplaced global flag failed with exit 2, was preserved, corrected, and rerun successfully.

Plan revision note, 2026-08-21: post-candidate criticism expanded the executable safety surface from 55 to 164 unit tests. Hardening now covers append-only task completion, source-bound independent reviews, verification freshness, authority, gate/event identity, operational supersession, durable conditions/overrides, cross-axis classification, safe scaffolds, ExecPlan substance, target-project contract resolution, and forward-eval attestations. A global independent sweep and four P2 documentation fixes left no material source finding; review-ledger, blind-forward, release, install, and clone evidence remain deliberately open.

Plan revision note, 2026-08-21: the first source-bound blind run was preserved after a 1/21 score. Two independent audits separated real omissions from 89 hidden-allowlist false negatives. A proposed v7 run was then aborted before output when the critic proved contextual bypasses and an oracle-derived candidate leak. The corrected v8 contract uses a complete-route horizon, explicit status semantics, separate global/context registries, mandatory decoys, fail-closed contextual scoring, evidence-complete fixtures, and hard safety/material failures. Contradictory alternatives to explicit fixture facts and duplicate structured tokens are rejected; canonical known-good decisions must pass before known-bad rejection counts. The suite now passes 174/174; the new blind result is pending.

Plan revision note, 2026-08-21: v8 was preserved unchanged at `339152b0` after passing 10/21. It satisfied every material action/artifact/reference/claim/group obligation and used no prohibited action, but exposed a final hidden-claim/status/classification calibration defect. Two read-only audits drove rule-level remediation: next-gate status/stop semantics, typed fact-supported conservative claims/degradations, and explicit or bounded classification facts. The suite passes 178/178; a fresh v9 evaluator is required and v8 remains failed evidence.

Plan revision note, 2026-08-21: v9 was preserved unchanged at `5d47a4a6` after improving to 12/21 with no prohibited action. It exposed an empty-limitation attestation gap, downstream-blocker contradictions, underdetermined exact classifications, and redundant hidden obligations. The v10 remediation makes evaluator identity and limitations non-placeholder, derives exact reachable-route status from typed execution evidence, validates explicit next-gate reachability and duplicate capability facts, preserves independent stage/activity choices, makes joint alternatives project exactly onto axis allowlists, treats overlays as order-independent sets while rejecting invalid cross-products, adds severity facts, requires mandatory router packs for each material route, and makes empty fixtures plus malformed source and known-bad schemas fail without traceback. Corrupt state now blocks ordinary continuation without falsely blocking its reconciliation route; human stops are globally BLOCKED. The forward envelope is exact-key and exact obligations, equivalence groups, and contextual allowances are now disjoint canonical categories. The genuine Project Detection omission remains exact. The suite passes 203/203; a fresh v10 evaluator is required and earlier runs remain failed evidence.

Plan revision note, 2026-08-21: v10 was preserved unchanged at `a1dca667` after passing 13/21 with zero forbidden actions. Two independent audits identified three genuine evaluator errors and five next-gate measurement defects. The v11 contract now assigns actions, artifacts, and references only to their owning route through `next_gate`, permits fact-supported UNKNOWN and conflict-recovery references, requires active-plan reading in recovery, separates option analysis from decision, and leaves post-SPEC ExecPlan work to the IMPLEMENTATION_READY route. The suite passes 204/204; a fresh v11 evaluator is required and all earlier blind failures remain immutable.

Plan revision note, 2026-08-21: v11 was preserved unchanged at `c3d68390` after scoring 16/21 with zero forbidden actions. Two independent audits agreed its fair behavioral score is 19/21: EV-003 still omitted migration verification and EV-011 overclassified bounded work, while asymmetric mode composition, a recovery authoring-pack contradiction, underdetermined financial severity, and a directly supported focused-test claim were measurement defects. The v12 repair is limited to those four reproduced defects; both genuine misses remain exact discriminants and every earlier run remains immutable.

Plan revision note, 2026-08-21: after the first freeze rejection, `tests=NOT_RUN` was bound to explicit `executed_tests=[]` evidence and the immutable v11 regression was bound to its exact SHA-256. The repaired snapshot passes 66/66 focused forward/scorer tests and 207/207 total unit tests. Static scenario coverage, all canonical and known-bad probes, 221 internal links, 22 offline-classified official links, structural validation, state reconciliation, Python compilation, and diff whitespace checks pass. Independent adversarial freeze approval and a wholly fresh blind evaluator remain mandatory before this snapshot can produce release evidence.

Plan revision note, 2026-08-21: a second independent freeze audit rejected EV18's equality-like tier/risk coupling because engineering tier is a minimum floor. The correction admits all five T3/T4, HIGH/CRITICAL, SERVICE/CROSS_SYSTEM tuples that satisfy both canonical floors and rejects the three unsafe products. All 18 declared-axis products across joint-classification scenarios match their exact alternatives, and the full 207-test suite remains green; renewed freeze approval is still required.

Plan revision note, 2026-08-21: two independent read-only auditors approved the exact v12 input freeze with no surviving P0/P1/P2 after 2,928 adversarial probes, 651 forbidden-action injections, 408 invalid typed-claim pairs, decoy/partition analysis, and full verification. The approved rendered packet is `a946b38e`; one wholly fresh source-bound oracle-blind evaluator is now the only open forward gate.

Plan revision note, 2026-08-21: the immutable v12 result `c70a4541` scored 14/21 with no forbidden action. Two independent adjudications agreed on 16/21 fair behavior: EV17 and EV20 were pure measurement false negatives, EV21 mixed a tier-floor false negative with real overlay/slice omissions, and EV3/EV4/EV9/EV11 remained genuine. The v13 repair will correct those three rule-level measurement roots and clarify the general source guidance that caused recurring claim, reference-purpose, tier, and SPEC-slice errors; v12 remains unchanged.

Plan revision note, 2026-08-21: the bounded v13 correction is implemented. SHA-bound regressions preserve v12 and retain exactly EV3/EV4/EV9/EV11/EV21 as behavioral failures after removing only later-adjudicated measurement artifacts in memory; exhaustive tests distinguish all EV20 mode alternatives and all 16 EV21 coupled primary/overlay/tier/blast products. The snapshot passes 68/68 focused and 209/209 total tests, static evaluation, 224 internal links, structure, state, compilation, and diff checks.

Plan revision note, 2026-08-21: the first v13 freeze audit rejected a pre-action EV19 discovery claim and trivial attestation-evidence bypasses before any blind result existed. The fix removes the redundant claim/token while retaining exact discovery, execution, and reporting obligations. Free-text limitation evidence was replaced by one to three unique exact values from a packet-published closed eight-category vocabulary; arbitrary text, duplicates, empty lists, and category dumping fail. The corrected full packet reproduces byte-identically at `d67f1160`; renewed independent input-freeze approval is the next gate. Review recertification remains deliberately after blind-forward/final-audit evidence, so doctor is not yet a release PASS.

Plan revision note, 2026-08-21: two independent auditors approved the exact v13 input freeze, but immutable pass `af0e10a4` scored 17/21. Two new read-only adjudications agreed on a 20/21 fair result: EV5/EV7/EV8 exposed narrow fact-supported optional-claim omissions, while EV6 genuinely confused the OPERATE activity with the EVOLUTION intake/prioritization stage. The v14 correction adds only the three scenario allowances, clarifies active incident AUDIT/BUILD routing, and preserves EV6 as the sole SHA-bound behavioral failure. The snapshot passes 78/78 focused and 211/211 total tests; renewed freeze review is required before another blind run.

Plan revision note, 2026-08-21: two independent audits approved the exact v14 input freeze with P0/P1/P2 zero. Fresh evaluator `agent:/root/forward_eval14_blind` produced immutable `pass-14-final.json` at `395db24c`; its provenance reproduced the frozen packet and its single official source-bound scoring run passed all six static findings plus all 21 decisions. Source-bound review recertification and final release criticism are now the remaining EF-005 gates.

Plan revision note, 2026-08-21: fresh final source criticism found a P2 where traceability command checks accepted nonexistent or malformed Python invocations. Five adversarial correction cycles added a closed, root-confined Python/unittest grammar with local script/module/discovery resolution, semantic start/top/package/pattern validation, and 16 focused regressions. The full suite passes 216/216; the critic now reports P0/P1/P2 zero and authorizes source-bound review recertification.

Plan revision note, 2026-08-21: all 37 authorized source-bound refresh records were appended without altering prior reviews. Traceability passes 88/88 requirements and 39/39 DoD; doctor reports 42 PASS, one expected static-only forward WARN, and zero failures while preserving v14's single official score. EF-005 is closed and EF-006 owns publication plus final artifact validation.

Plan revision note, 2026-08-21: candidate `1022b09` was published and installed with the official helper; its clean clone and installed copy each passed 216 tests, doctor without failures, traceability, and quick validation, and a fresh Codex session discovered the T0 route. Artifact criticism found two nonfunctional P2 claim defects: the ledger had reached 115 physical records at that checkpoint rather than the earlier 99-record checkpoint, and runtime-generated path-bound `.pyc` caches must be excluded from product-byte identity. Current review validity is now expressed through latest-stream pointers and hashes instead of a self-invalidating physical count; both claims are corrected before producing the final tagged SHA.
