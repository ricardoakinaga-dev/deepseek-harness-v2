# Current Framework Audit

Baseline: a separate local [`cvg-engineering-framework` source checkout at commit `ed96e6cbc528b0a7340a5148b47fbd093a41fec1`](https://github.com/ricardoakinaga-dev/cvg-engineering-framework/tree/ed96e6cbc528b0a7340a5148b47fbd093a41fec1) on 2026-08-21. The checkout path is intentionally not a runtime dependency.

Verdict: `APPROVE` as an intellectual baseline; `REJECT` as an implementation to rename or copy. The new generation is a reconstruction around Codex-native instruction discovery, orthogonal classification, ExecPlans, a Verification Engine, executable contracts, and behavioral evals.

## Inventory and classifications

| Concept or material | Decision | Evidence | Destination and reason |
| --- | --- | --- | --- |
| `SKILL.md` as router | IMPROVE | `SKILL.md` routing and invariants | Keep the short router shape; replace branding and route by profile, work mode, tier, activity, and need. |
| Lifecycle | SPLIT | `references/00-framework.md` §2 | Separate persistent product stages from transverse PLAN/VERIFY activities and semantic gates. |
| Stage model | IMPROVE | framework and project detection | Retain IDEA/DISCOVERY/PRD/SPEC/BUILD/AUDIT/EVOLUTION concepts; make entry/exit tier-aware. |
| ExecPlan | REPLACE | SPEC build plan and PHASE→SPRINT→TASK | Add a living, self-contained plan; do not treat sprint hierarchy as universal. |
| Verification and DoD | SPLIT | Build, Gates, Quality, Agent Loop | Create one canonical Verification Engine with dynamic DoD and evidence records. |
| Gates | IMPROVE | `references/08-gates.md` | Preserve required evidence, conditions, override, and authority; unify names and use semantic gates. |
| Runtime state | IMPROVE | `references/06-runtime-controller.md` | Add tier, mode, active ExecPlan, verification state, instruction scope, revisions, and deterministic checking. |
| Session recovery | IMPROVE | `references/10-session-recovery.md` | Keep repository-first recovery; add ExecPlan, verification, instruction scope, external-effect safety, and drift reconciliation. |
| Project detection | SPLIT | `references/07-project-detection.md` | Separate repository profile, work mode, lifecycle stage/activity, tier, risk, and blast radius. |
| Project Context Pack | IMPROVE | Framework §5 and Runtime §8 | Add repository state, requirements, assumptions, dependencies, active plan/task, and verification state; keep it reconstructible. |
| Discovery | IMPROVE | `references/01-discovery-engine.md` | Preserve problem-before-solution and falsification; separate claim type from evidence status and confidence. |
| PRD | IMPROVE | `references/02-prd-engine.md` | Preserve WHAT/acceptance; add explicit workflows, permissions, states, edge cases, and analytics where relevant. |
| SPEC | SPLIT | `references/03-spec-engine.md` | Preserve technical breadth; move execution planning out and strengthen failure-first/testing architecture. |
| Build | SPLIT | `references/04-build-engine.md` | Preserve inspect/change/run/test loop; move long plan and final verdict to canonical homes. |
| Audit | KEEP | `references/05-audit-engine.md` | EXPECTED vs ACTUAL, stable GAP IDs, evidence, severity, and remediating at the right stage are strong. |
| Evolution | REPLACE | Stage 6 summaries only | Add explicit intake, prioritization, routing, revalidation, and closure behavior. |
| Quality System | MERGE | Quality and Agent Loop | Merge quality bar, critique, gauntlet, review, DoD, and stop rules under Verification/Quality. |
| Testing Strategy | IMPROVE | `references/12-testing-strategy.md` | Preserve risk-based selection; add static, formatting, type, component, database, UI, visual, load, regression, and manual checks. |
| Risk Model | IMPROVE | `references/13-risk-model.md` | Preserve residual risk and human authority; formalize detectability, reversibility, and blast radius without false precision. |
| Agent Loop | MERGE | `references/14-agent-loop.md` | Keep one bounded evidence loop; place optional orchestration in its own conditional reference. |
| Multi-agent behavior | IMPROVE | Agent Loop §8 | Align with current Codex capabilities, add single-agent degradation, disjoint ownership, integration, and fresh criticism. |
| Traceability | SPLIT | Framework §7 and templates | Add ExecPlan and RESULT, proportional levels, canonical relationships, and a deterministic checker. |
| Drift detection | IMPROVE | Recovery §6 and Audit §4 | Make PRD/SPEC/CODE/TESTS/RUNTIME drift explicit and independently invocable. |
| Backlog | REPLACE | SPEC, Build, Runtime | Remove three mutable backlog surfaces; keep one authoritative backlog plus derived views. |
| Execution log | IMPROVE | Runtime §4 and templates | Keep append-only corrections; unify event vocabulary and validate IDs/order/references. |
| Evidence model | SPLIT | Framework §4 | Separate claim type, evidence status, and confidence instead of overloading four labels. |
| Proportionality | REPLACE | SKILL, Framework, Detection | Replace LOW–CRITICAL as one axis with T0–T4 depth plus independent risk and blast radius. |
| Brownfield strategy | KEEP | Detection §6 | Preserve observation, behavior recovery, change-surface mapping, and regression evidence. |
| Legacy strategy | KEEP | Detection §6 | Preserve characterization and stabilization before evolution; rewrite is never the default. |
| Experiment strategy | KEEP | Detection §7 | Preserve hypothesis, isolated implementation, measurement, decision, and no automatic production promotion. |
| Hotfix path | IMPROVE | Build §12 and Gates §9 | Keep reduced ceremony and controls; make follow-up debt and operational validation explicit. |
| Incident path | IMPROVE | Build and Gates | Add feature-work interruption, containment, restore, observation, RCA, remediation, and post-incident actions. |
| Security and data safety | SPLIT | SPEC, Audit, Testing, Risk | Create conditional security and migration references so the checks load only when exposure exists. |
| Codex instruction model | REPLACE | generic instruction-reading only | Add an official-source-based AGENTS/override/nesting/scope model. |
| Document templates | SPLIT | `references/09-document-templates.md` | Move individually loadable output files to `assets/templates/` and validate them against canonical contracts. |
| Package structure | REPLACE | current 18-file tree | Add human docs, research, architecture, ExecPlan, assets, schemas/contracts, scripts, tests, evals, and examples. |
| `agents/openai.yaml` | REPLACE | current CVG metadata | Create current UI metadata and implicit invocation policy; do not confuse it with subagent configuration. |
| Validator | REPLACE | `scripts/validate_skill.py` | Replace exact-tree/keyword checks with repository-aware structure, contracts, known-bad fixtures, scripts, and behavioral scenario validation. |
| Offline core | KEEP | SKILL and validator | Essential behavior remains self-contained after installation; source citations are provenance, not runtime dependencies. |

## Deterministic baseline evidence

The base contains 18 tracked product files, 15 references, roughly 5,100 lines, and about 152 KB in `SKILL.md` plus references. Its declared BUILD pack is roughly 72 KB before project context.

The command:

```bash
cd <cvg-source-checkout>
python3 scripts/validate_skill.py .
```

returned `Validation: FAIL (13/14 checks)`. The failure is a false positive: the validator treats `.git/**` as forbidden extra files. Its remaining routing/coverage checks depend heavily on required phrases. Internal Markdown links did pass (45 checked), and no empty resource files were found.

This known-bad baseline is a required regression fixture for the new validation philosophy: repository metadata must not fail a skill, and words alone must not prove behavioral correctness.

## Highest-impact gaps

1. No Codex instruction model for AGENTS, overrides, nesting, or scope.
2. No living ExecPlan and no clean ownership boundary for planning versus verification.
3. Complexity, risk, project nature, and work mode are conflated.
4. The validator produces a false failure in the real checkout and does not test decisions.
5. There are no behavioral or negative evals.
6. State has no ExecPlan/verification/tier contract and no checker.
7. EVOLUTION is a route, not an engine.
8. Multiple backlogs create competing truths.
9. Security, migrations, instruction handling, and operations are dispersed.
10. The structure has no README, installation guidance, versioning, migration guide, examples, doctor, or eval suite.

## Migration rule

Preserve principles, not file topology. Every retained idea receives one canonical home in the new architecture. Summaries link to that home instead of rewriting the rule. The migration guide will name each preserved, changed, removed, and renamed concept for users of the CVG version.
