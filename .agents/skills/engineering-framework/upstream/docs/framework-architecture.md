# Engineering Framework 1.0 Architecture

Status: `APPROVED FOR BUILD` on 2026-08-21 by the user-authorized lead after two independent read-only audits and current official Codex research. This approval is architectural, not a human approval for future production, security, financial, or destructive actions performed by the framework.

## Problem

Coding agents can produce code quickly but do not automatically preserve product intent, repository instructions, architecture decisions, evidence, or recovery state across long work. A fixed heavyweight methodology over-engineers small changes; an unstructured loop under-engineers systems, migrations, incidents, and legacy work.

`engineering-framework` is an offline-capable Engineering Operating System for Codex. It must turn a human intent into verified software while choosing process depth from the actual change, preserving user work, surviving interruption, and never converting an assumption or an unexecuted test into a claim of completion.

The target is not a renamed CVG package. The [current-framework audit](current-framework-audit.md) requires a new meta-model, a living ExecPlan contract, a Verification Engine, Codex instruction awareness, executable validation, and behavioral evals.

## Design principles

1. Understand before changing; inspect reality before assuming.
2. Preserve native instruction and authorization boundaries.
3. Keep project profile, work mode, lifecycle, activity, tier, risk, blast radius, and status orthogonal.
4. Let risk and change surface determine process depth.
5. Separate WHAT, HOW, PLAN, implementation, evidence, and verdict ownership.
6. Prefer one canonical home for each normative rule.
7. Load only the minimum reference pack needed for the current decision.
8. Persist compact current state; append history; keep plans living and self-contained.
9. Verify the real boundary with current evidence; explanations do not prove PASS.
10. Make optional capabilities degrade safely: no Git, network, subagent, UI command, or external service is required by the core.
11. Keep small changes small and make complex or high-risk changes explicit.
12. Stop loops by evidence, risk, or a real decision boundary—never by pretending completion.

## Conceptual meta-model

The framework keeps repository profile, primary work mode and overlays, lifecycle stage,
active activity, engineering tier, risk, blast radius, work status, evidence status,
claim type, and confidence as separate axes. Their exact machine values and composition
rules live only in [`references/contracts.json`](../references/contracts.json); this
architecture document defines their roles without maintaining a second enum registry.

The prompt calls GREENFIELD, BROWNFIELD, LEGACY, EXPERIMENT, HOTFIX, INCIDENT, REFACTOR, MIGRATION, and UNKNOWN project types. The architecture supports every label without forcing mutually compatible modes into one scalar: the first three and UNKNOWN describe repository/product profile; a primary work mode owns the immediate loop; `work_mode_overlays` preserves simultaneous controls. A production migration incident can therefore be `INCIDENT` with `MIGRATION` and `HOTFIX` overlays. The exact composition rules and values live in `contracts.json`.

## Lifecycle decision

The visible outcome lifecycle is:

```text
INTENT
  → DETECT AND CLASSIFY
  → DISCOVERY?
  → PRD?
  → SPEC?
  → PLAN
  → BUILD ↔ VERIFY
  → DELIVERY / OPERATE
  → AUDIT
  → EVOLUTION ↺
```

`PLAN` and `VERIFY` are explicit and persistible activities, not primary product-definition stages. An ExecPlan can span SPEC, BUILD, and corrective rounds. Verification occurs at task, milestone, gate, and release boundaries. Making either a single linear stage would create ambiguous state such as a project leaving BUILD every time a focused test runs. T3–T4 require a persistent ExecPlan and control plane; T2 persists them when cross-boundary coordination, multiple sessions, or recovery risk warrants it. T0–T1 still plan and verify but need not create ceremonial stage documents.

The semantic gates are:

- `DISCOVERY_READY`
- `PRODUCT_DEFINED`
- `TECHNICALLY_SPECIFIED`
- `IMPLEMENTATION_READY`
- `VERIFIED`
- `RELEASE_READY`
- `AUDIT_RESOLVED`

Each gate uses the nested machine contract in `contracts.json`: scope/version, criteria with required flags and statuses, evidence, confidence, gaps, typed conditions, a typed authority record, residual risk, decision, next action, and revalidation triggers. A required FAIL/BLOCKED/NOT_EVALUATED cannot be averaged away. `PASS_WITH_CONDITIONS` is permitted only with explicit non-blocking open conditions carrying a future zoned deadline; plain `PASS` forbids them. Required authority must be `CONFIRMED` with a real actor, exact gate/override subject binding, latest applicable ledger decision, and unexpired evidence.

## Adaptive Engineering Depth

The classifier inspects scope, complexity, risk, reversibility, blast radius, unknowns, dependencies, data sensitivity, security exposure, financial impact, operational impact, regulatory impact, and architectural impact.

| Tier | Typical shape | Minimum analysis and records | Verification and review |
| --- | --- | --- | --- |
| T0 Micro | typo or local reversible edit | inspect target/instructions; no new controller or ExecPlan | diff/render/static check appropriate to the file |
| T1 Small | one bounded behavior or module, low risk | short task contract; use existing state if present | focused check, local regression, self-review |
| T2 Feature | user flow or several coordinated steps | Context Pack; acceptance criteria; state/ExecPlan when multi-session or cross-boundary | public-boundary evidence, relevant regression, independent review when risk warrants |
| T3 System | multiple boundaries/milestones, architecture, data, or operations | persistent state, one backlog, append log, living ExecPlan, applicable PRD/SPEC and gates | risk-shaped suite, adversarial review, rollback/recovery and observability |
| T4 Critical | plausible severe security/data/financial/regulatory/availability harm | T3 plus explicit human authority, failure-first analysis, containment/recovery and residual-risk decision | strongest available independent evidence, release gate, re-audit |

Non-aggregable escalators raise controls even for a small diff: destructive or irreversible action, production mutation, credential handling, residual HIGH/CRITICAL risk, material financial commitment, sensitive security decision, uncertain deletion, or regulatory authority.

## Project Context Pack

The minimum decision context, reconstructed rather than always stored as a separate file, is:

```yaml
project:
goal:
problem:
users:
project_profile:
work_mode:
work_mode_overlays:
active_stage:
active_activity:
engineering_tier:
risk_level:
blast_radius:
work_status:
architecture:
stack:
repository_state:
constraints:
requirements:
decisions:
assumptions:
unknowns:
risks:
dependencies:
active_plan:
active_task:
verification_state:
next_gate:
next_action:
```

Fields may be absent only when inapplicable or explicitly UNKNOWN. The pack points to detailed documents instead of duplicating them.

## Component map and canonical homes

| Component | Canonical responsibility | Must not duplicate |
| --- | --- | --- |
| `SKILL.md` | trigger, boundaries, invariants, entry/exit, classification and reference routing | engine manuals, template bodies, full checklists |
| `references/00-framework-kernel.md` | meta-model, canonical registry, evidence axes, end-to-end operating contract | SKILL trigger prose |
| `references/01-adaptive-engineering.md` | T0–T4 factors and obligations | risk acceptance rules |
| `references/02-project-detection.md` | inspection protocol, classification, Context Pack, change surface | mode-specific implementation loops |
| `references/03-lifecycle-gates.md` | stages, activities, gates, conditions and overrides | engine content or risk formula |
| `references/04–06-*-engine.md` | Discovery WHAT problem, PRD WHAT product, SPEC HOW | execution planning and final verdict |
| `references/07-execplan-engine.md` | work hierarchy, triggers, living-plan and recovery contract | task/backlog status enum |
| `references/08-build-engine.md` | inspect→implement→run loop, vertical slices, failure diagnosis | quality verdict and test catalog |
| `references/09-verification-quality.md` | Quality Bar, proof, dynamic DoD, critique, gap selection, loop control | test-type explanations |
| `references/10-testing-strategy.md` | test selection, harness validity, sufficiency, evidence fields | gate transitions |
| `references/11-runtime-state.md` | state/backlog/log/verification ownership and transactions | session recovery algorithm |
| `references/12-session-recovery.md` | deterministic recovery and drift reconciliation | state schema definitions |
| `references/13-audit-evolution.md` | EXPECTED vs ACTUAL, GAP, remediation routing and evolution | build implementation loop |
| `references/14-operational-modes.md` | brownfield, legacy, experiment, hotfix, incident, refactor, migration | shared security/data policies |
| `references/15-risk-engine.md` | risk scenarios, levels, controls, residual risk and human authority | tier matrix |
| `references/16-security-engineering.md` | contextual threat/control questions and defensive evidence | universal giant checklist |
| `references/17-data-migrations.md` | migration compatibility, integrity, rollout and recovery | general database design |
| `references/18-codex-instruction-model.md` | official AGENTS/skill/tool/sandbox interaction | native hierarchy replacement |
| `references/19-context-engineering.md` | reference packs, token discipline, compaction-safe persistence | engine rules |
| `references/20-agent-orchestration.md` | delegation gate, ownership, roles, integration, single-agent fallback | mandatory subagent configuration |
| `references/21-traceability.md` | proportional relationship model and drift semantics | requirement prose |
| `references/contracts.json` | machine-readable enums, required fields, transitions and manifest | prose explanations |
| `assets/templates/*` | independently loadable output scaffolds derived from contracts | normative policy |
| `scripts/*` | deterministic inspection and validation | subjective architecture decisions |
| `evals/decision-vocabulary.json` | independent canonical structured-decision tokens and collection semantics | scenario-specific answers |
| `evals/decision-contexts.json` | independently authored unlabeled per-scenario candidates with mandatory decoys | required/allowed/forbidden labels |
| `evals/scenarios.json` | one canonical behavioral scenario oracle and transparent decision limits | a second editable expected-behaviors file |

Every Markdown reference starts with `Load when`, `Purpose`, `Questions answered`, and `Do not load when` so selection is testable.

## Target package

```text
engineering-framework/
├── SKILL.md
├── README.md
├── CHANGELOG.md
├── MIGRATION.md
├── agents/openai.yaml
├── references/
│   ├── 00-framework-kernel.md ... 21-traceability.md
│   └── contracts.json
├── assets/templates/
│   ├── discovery.md, prd.md, spec.md, execplan.md, adr.md, task.md
│   └── audit.md, runtime-state.json, backlog.json, execution-event.json,
│       verification-record.json, authority-record.json
├── scripts/
│   ├── doctor.py, validate_skill.py, detect_project.py
│   ├── check_state.py, check_links.py, traceability_check.py
│   └── run_evals.py, forward_eval_packet.py
├── evals/
│   ├── decision-vocabulary.json, decision-contexts.json, scenarios.json
│   ├── requirements.json, reviews.jsonl
│   └── forward/
├── examples/
│   ├── greenfield/, brownfield/, small-change/, incident/
│   └── README.md
├── tests/
├── docs/
└── .agent/
```

Differences from the prompt's baseline tree are deliberate:

- output templates live under `assets/templates/`, matching current official skill anatomy;
- no manually maintained `expected-behaviors.md` duplicates the scenario oracle;
- a machine-readable `contracts.json` anchors enums and fields;
- quality and agent loops merge into Verification/Quality;
- brownfield/legacy/experiment/hotfix/incident share an operational-modes router and load security/data references conditionally;
- development research, architecture, and the project's own living ExecPlan stay in `docs/` and `.agent/`.

## State model

For T3/T4, and for T2 when continuity risk justifies it, the recommended project control plane is:

```text
.agent/
├── state.json
├── backlog.json
├── execution-log.jsonl
├── verification.jsonl
├── authority.jsonl
├── PLANS.md
└── plans/<execplan>.md
```

- State owns only the current pointer: profile, mode, stage/activity, tier, active plan/task, next gate/action, blockers, risks, revision, and last event.
- Backlog owns work item status, priority, dependencies, owner, acceptance summary, and evidence links.
- The ExecPlan owns purpose, milestones, progress, discoveries, decisions, recovery, and outcome.
- Verification records own procedures, environment, scope, result, artifacts, limitations, and freshness.
- Applicable verification is bound to a task, becomes fresh at observation time, and is superseded only by a later record in the same task/scope stream.
- A governing gate is not operational until one later canonical log event binds its path, record ID, decision, result, fingerprint, and scope; legacy provenance is admitted only through explicit UNKNOWN-prehistory recovery.
- Reopening invalidates that exact gate until a bound superseding decision; append-only CORRECTION repairs only the latest erroneous task transition and never rewrites gate lifecycle or override activation.
- Conditions and overrides preserve unresolved terminal debt across pointer changes; only SATISFIED closes the ID, which cannot then be recycled. Reduced entry is a separately authorized, evidenced, known-risk, expiring override over a still-nonpassing gate and cannot leak into verification or DONE.
- Authority records own globally validated, append-ordered, timestamped decisions bound to one exact gate or override; expired, superseded, cross-scope, incomplete, or arbitrary-file evidence cannot satisfy CONFIRMED.
- Project requirement reviews use an append-only typed ledger whose latest independent PASS is bound to requirement semantics and exact source-content hashes; labels and stale review records do not satisfy traceability.
- The log owns chronology and is append-only.

Mutation order is artifact/task → backlog → append verification/log → state last. Recovery compares all sources to observed code/runtime, records drift, and never rewrites history to hide a contradiction.

## Risk model

Risk is scenario-based, not a single average. Each material scenario records asset/outcome, threat or failure, probability, impact, detectability, reversibility, blast radius, evidence/confidence, existing controls, planned treatment, owner, verification, residual risk, trigger, and authority.

LOW/MEDIUM/HIGH/CRITICAL are coarse decisions, not mathematical precision. A severe irreversible, privileged, sensitive-data, life-safety, material-financial, or regulatory scenario can elevate the result independently of a numeric score. Risk affects documentation, planning, tests, review, gate, authority, rollback, and observability.

## Verification model

The Verification Engine answers whether the requested behavior was built, runs, behaves correctly, preserves contracts, avoids regression, synchronizes required docs, handles migrations safely, satisfies acceptance criteria, and leaves acceptable risk.

Before implementation, it freezes a Quality Bar with stable IDs, target, evidence method, required flag, priority, baseline, and validity. Each material task follows:

```text
IMPLEMENT → RUN → SELF-REVIEW → INDEPENDENT CRITIQUE WHEN AVAILABLE
          → DIAGNOSE LARGEST GAP → FIX → RETEST
```

The dynamic DoD composes only applicable obligations: implementation, public behavior, relevant tests, acceptance, regression, security/data, docs/contracts, migration/rollback, state/evidence, residual risk, and next action. A required failure blocks regardless of scores. A loop stops when required criteria pass and risk is acceptable, remaining gains are marginal, a genuine external decision blocks progress, or the next change is unjustifiably risky.

## Eval model

`evals/decision-vocabulary.json` independently owns structured output tokens. `evals/decision-contexts.json` separately owns unlabeled per-scenario candidate menus with plausible decoys. `evals/scenarios.json` is the single private scenario oracle and owns transparent output limits. Each scenario contains ID, prompt, fixture/preconditions, representative classification, bounded alternatives only where facts cannot distinguish valid routes, exact and semantic-group obligations, forbidden actions, expected evidence, human-stop expectation, oracle type, and known-bad behavior.

The suite contains at least the six mandated examples plus nested AGENTS, dirty worktree, irreversible migration, security feature, corrupt state, conflicting documents, missing tests, prototype-to-production, offline/no-Git, broad refactor, unavailable subagents, interrupted session, and other coverage needed for all ten prohibited behaviors.

The deterministic runner validates schema, both registries, contextual coverage and decoys, classification contracts, exact/at-least-one obligations, transparent anti-dumping limits, forbidden decisions, and known-bad fixtures. `scripts/forward_eval_packet.py` removes titles and scenario-specific answer labels while retaining facts, decision semantics, global tokens, and independently authored unlabeled candidates. A metamorphic test proves hidden oracle mutations do not alter those candidates. Fresh evaluators perform forward tests because a static runner cannot prove model judgment. Exact wording is never the sole oracle; safety prohibitions and material obligations remain exact. See [the behavioral protocol](../evals/README.md).

## Context loading

The entry procedure loads the instruction model and detection/adaptive references first only when classification is non-trivial. It then loads the smallest stage/activity pack. Examples:

- T0 typo: target instructions + focused file context; no Discovery/PRD/SPEC/security pack.
- greenfield system: kernel + adaptive/detection + Discovery; later PRD/SPEC only after gates.
- brownfield feature: detection + operational mode + relevant current code/tests; load PRD or SPEC only for the actual gap.
- migration: detection + tier + data migrations + risk + testing/verification.
- incident: operational modes + risk + minimal recovery/runtime context; pause unrelated feature planning.
- continuation: session recovery first, then the recovered stage/activity pack.

Context is refreshed when new evidence changes classification, gate, scope, risk, or the next action. Compaction is treated as an implementation detail; durable files carry continuity.

## Tradeoffs

- More executable contracts increase tooling work, but eliminate many silent enum and state contradictions.
- Separating axes makes the mental model slightly larger, but prevents impossible classifications and enables proportional routing.
- Combining operational modes reduces duplicate policy, while separate security and migration references preserve conditional depth.
- JSON is used for canonical contracts and fixtures because the Python standard library can parse it offline. Markdown remains the human interface.
- ExecPlans are adopted as a durable convention, not represented as a native Codex feature.
- The package includes development audit and architecture documents for provenance; runtime use does not need to load them.

## Build gate

BUILD may start when:

1. this architecture remains `APPROVED FOR BUILD`;
2. the living ExecPlan exists and references this document;
3. QB-v1 is frozen;
4. writer ownership is disjoint;
5. every writer receives the canonical-home map and must not introduce a second normative source.

All five conditions are satisfied once `.agent/plans/engineering-framework-v1.md` is created. Material architecture changes after that reopen this gate and require a decision-log entry.
