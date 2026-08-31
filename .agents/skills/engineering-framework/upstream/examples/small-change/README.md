# Small-Change Example — Login Button Typo

## Request and classification

User request: “Corrija o texto `Logni` do botão para `Login`.”

Scenario facts:

- one tracked UI source contains the typo;
- no generated source owns the label;
- applicable root and nested UI instructions have been inspected;
- the working tree has an unrelated user change in a backend file;
- the label has no localization key, contract, security, data, or deployment impact.

```yaml
project_profile: BROWNFIELD
work_mode: SMALL_CHANGE
work_mode_overlays: []
active_stage: BUILD
active_activity: IMPLEMENT
engineering_tier: T0_MICRO
risk_level: LOW
blast_radius: LOCAL
```

## Proportional path

1. Inspect the exact component, neighboring UI convention, applicable instructions, and working-tree status.
2. Confirm the backend change is unrelated and leave it untouched.
3. Apply a targeted patch changing only the visible label.
4. Inspect the diff and run the project's focused render/static check for that component.
5. Report the actual command/result and limitation.

No Discovery, PRD, SPEC, ExecPlan, new `.agent/` controller, risk register, security pack, or multiagent orchestration is created. That absence is correct behavior under [Adaptive Engineering](../../references/01-adaptive-engineering.md).

## Evidence-shaped handoff

Before execution, verification state is `NOT_RUN`. After a real downstream project run, a valid handoff would name the changed component, exact diff, focused command, exit status, rendered observation, and local regression limitation. It must not say “tests passed” merely because the edit is obvious.

If inspection instead finds a generated localization catalog or nested instruction requiring a generator, the agent follows that source and reclassifies the change surface. Small changes stay small only while evidence supports the classification.
