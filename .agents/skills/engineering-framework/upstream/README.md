# Engineering Framework

`engineering-framework` is an adaptive Engineering Operating System for Codex. It turns an engineering request into an inspected, planned, implemented, and verified outcome while scaling ceremony to the actual scope and risk.

The framework is designed for greenfield systems, substantial features, brownfield and legacy changes, refactors, migrations, experiments, incidents, audits, and long-running work. A truly local, reversible edit stays small: the framework explicitly supports a T0 path without manufacturing project state or documents.

Current release: **1.0.0**.

## Why it exists

Coding speed is not the same as engineering confidence. Substantial work must retain product intent, repository instructions, architecture decisions, current state, evidence, and recovery information. This package provides that control plane without requiring its source repository, Git, network access, subagents, or an external service after installation.

It is a reconstruction of the earlier CVG Engineering Framework. The principles that survived, the contracts that changed, and the reasons are documented in [MIGRATION.md](MIGRATION.md).

## Install

The offline tooling requires Python 3.10 or newer and uses only the Python standard library. The skill's Markdown guidance remains readable without executing the tools.

For one user, copy or clone the package into the current Codex user skill directory:

```bash
mkdir -p "$HOME/.agents/skills"
git clone https://github.com/ricardoakinaga-dev/engineering-framework.git \
  "$HOME/.agents/skills/engineering-framework"
```

For one repository, place the package at `.agents/skills/engineering-framework` in that repository. Codex also recognizes the legacy compatibility location `$CODEX_HOME/skills`, but `.agents/skills` is the current location used by this release.

Codex detects skill changes automatically. If an installed skill does not appear, restart Codex as a fallback. The core remains usable offline after the files are present.

## Use

Invoke it explicitly when you want the complete adaptive workflow:

```text
Use $engineering-framework to design and build an account recovery feature.
```

Other representative requests:

```text
Use $engineering-framework to continue this interrupted migration from the durable project state.
Use $engineering-framework to audit whether this service matches its PRD and production behavior.
Use $engineering-framework to contain this incident, restore service, and structure the follow-up.
```

The skill may also be selected implicitly for substantial engineering work. Its router first establishes the goal and authorization boundary, discovers applicable repository instructions and current state, then classifies the work before loading the smallest relevant reference pack.

## Operating model

The model keeps independent concerns independent:

- project profile: greenfield, brownfield, legacy, or unknown;
- work mode: one primary mode plus simultaneous overlays, such as an incident involving a migration and hotfix;
- lifecycle stage: idea, discovery, PRD, SPEC, build, audit, or evolution;
- current activity: inspect, research, design, plan, implement, test, verify, review, operate, and related actions;
- engineering depth: T0 Micro through T4 Critical;
- risk, blast radius, status, evidence status, claim type, and confidence.

The outcome flow is:

```text
INTENT → DETECT → DISCOVERY? → PRD? → SPEC? → PLAN
       → BUILD ↔ VERIFY → DELIVERY / OPERATE → AUDIT → EVOLUTION ↺
```

PLAN and VERIFY are cross-cutting, persistible activities. They are not artificial product phases. T3–T4 work requires a persistent ExecPlan; T2 uses one when continuity, cross-boundary coordination, or recovery risk warrants it. T0–T1 still plan and verify without creating ceremony for its own sake.

Semantic gates decide readiness using evidence, typed condition deadlines, exact and current authority decisions, residual risk, and a next action. A required failure cannot be averaged away, and the framework never synthesizes or reuses human approval.

The full design and ownership map are in [docs/framework-architecture.md](docs/framework-architecture.md). The machine-readable enums, transitions, manifests, and record fields are canonical in [references/contracts.json](references/contracts.json).

## Persistent state and recovery

For system-scale, critical, or interruption-prone work, the target project can use:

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

State is updated last. Recovery reconciles these records with current instructions, the working tree, code/runtime behavior, tests, and the active ExecPlan. Contradictions become recorded drift; they are never silently erased.

Reusable scaffolds are under [assets/templates](assets/templates), and four worked modes are under [examples](examples). The control-plane scaffold is deliberately neutral: classification and repository facts start `UNKNOWN`, pointers are `null`, and backlog items are empty. Non-empty JSON assets describe one appendable execution, verification, or authority record; they are not pre-filled target ledgers. Initialize target JSONL ledgers with zero records and replace every record-template marker only after observation. Filled examples are demonstrations, not copyable initial facts.

## Validate

Run the full offline diagnostic from any directory:

```bash
python3 /path/to/engineering-framework/scripts/doctor.py \
  --root /path/to/engineering-framework
```

Individual checks are available for package structure, internal links, runtime state, traceability, project detection, and behavioral eval contracts. The doctor and unit suite validate the framework package; they do not claim that an arbitrary target project works without building and observing that project's real artifact.

Validate a target project's control plane from the installed skill without copying the canonical contract into that project:

```bash
python3 /path/to/engineering-framework/scripts/check_state.py /path/to/target-project
```

The target supplies `.agent/*`; the installed skill supplies `references/contracts.json`. Use `--contracts-root` only when deliberately selecting another installed contract owner.

Project-level semantic review checks resolve exact records in `evals/reviews.jsonl`. Each record binds the reviewer, producers, independence, executed procedure, subjects, evidence, and a content hash; source changes or a later failed review invalidate the prior PASS.

Development validation:

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
python3 scripts/run_evals.py .
```

The behavioral suite includes positive and negative scenarios, human-stop cases, degraded environments, corrupted state, conflicting documents, and a known-bad fixture for the false-positive validator behavior found in the previous framework. Its safe-entry decision semantics and bounded-alternative rules are documented in [evals/README.md](evals/README.md).

## Repository map

- `SKILL.md` — entry contract, invariants, routing, and exit behavior.
- `references/` — progressively loaded engine manuals plus the canonical machine contract.
- `assets/templates/` — independently loadable output scaffolds.
- `scripts/` — standard-library diagnostics and deterministic checks.
- `evals/` and `tests/` — scenario oracle, requirements trace, and regression suite.
- `examples/` — filled greenfield, brownfield, small-change, and incident examples.
- `docs/` — research, architecture, audit, and verification evidence for this release.
- `.agent/` — this repository's own living plan and recovery state.

## Safety and compatibility

The framework preserves user work and native Codex instruction precedence. It does not expand sandbox permissions, infer authority from Goal mode, require optional multi-agent execution, perform network operations on its own, or convert absent evidence into PASS. Destructive, production, credential, security-sensitive, irreversible, material financial, regulatory, and comparable actions remain explicit human boundaries.

See [CHANGELOG.md](CHANGELOG.md) for release history and [docs/codex-research.md](docs/codex-research.md) for the official Codex sources used in the design.
