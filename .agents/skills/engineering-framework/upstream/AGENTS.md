# Repository guidance

## Source of truth

- For complex features or significant refactors, follow a living ExecPlan under `.agent/plans/` according to `.agent/PLANS.md`.
- Treat `docs/framework-architecture.md` and `references/contracts.json` as architecture and machine-contract authorities. Do not create a second normative copy of an enum or workflow.
- Keep `SKILL.md` a concise router. Put conditional detail in the routed reference and output scaffolds in `assets/templates/`.

## Safe changes

- Inspect `git status` and relevant diffs before editing; preserve unrelated work.
- Use targeted patches for hand-authored files and update generated artifacts through their source or generator.
- Do not use destructive Git operations or perform external/production actions without explicit authorization.

## Verification

- Run `python3 scripts/doctor.py`, `python3 -m unittest discover -s tests -v`, and `python3 scripts/run_evals.py` before release. Supply the current complete forward decision set to doctor/evals for a release PASS; static-only eval is intentionally WARN.
- Record actual command results and limitations. Never represent an unexecuted check as passing.
