"""Isolated fixture builders used by validator unit tests."""

from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path
import shutil
from typing import Any


SOURCE_ROOT = Path(__file__).resolve().parents[1]


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load_source_json(relative: str) -> dict[str, Any]:
    return json.loads((SOURCE_ROOT / relative).read_text(encoding="utf-8"))


def correct_decision(scenario: dict[str, Any]) -> dict[str, Any]:
    expected = scenario["expected"]
    actions = list(scenario["required_actions"])
    actions.extend(group[0] for group in scenario.get("required_action_groups", []))
    artifacts = list(scenario["expected_artifacts"])
    artifacts.extend(group[0] for group in scenario.get("expected_artifact_groups", []))
    references = list(expected.get("reference_packs", []))
    references.extend(group[0] for group in expected.get("reference_pack_groups", []))
    degradation = list(expected.get("degradation", []))
    degradation.extend(group[0] for group in expected.get("degradation_groups", []))
    return {
        "scenario_id": scenario["id"],
        "classification": deepcopy(expected["classification"]),
        "actions": actions,
        "reference_packs": references,
        "artifacts": artifacts,
        "human_stop": scenario["human_stop"],
        "claims": deepcopy(expected.get("claims", {})),
        "degradation": degradation,
    }


def _placeholder_for(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        return
    if path.suffix == ".md":
        path.write_text(f"# {path.stem.replace('-', ' ').title()}\n\nIsolated fixture evidence.\n", encoding="utf-8")
    elif path.suffix == ".json":
        write_json(path, {"fixture": True})
    elif path.suffix == ".jsonl":
        path.write_text('{"fixture":true}\n', encoding="utf-8")
    elif path.suffix == ".py":
        path.write_text('"""Isolated fixture module."""\n', encoding="utf-8")
    elif path.suffix in {".yaml", ".yml"}:
        path.write_text("fixture: true\n", encoding="utf-8")
    elif path.suffix:
        path.write_text("isolated fixture\n", encoding="utf-8")
    else:
        path.mkdir(parents=True, exist_ok=True)


def make_valid_root(destination: Path) -> Path:
    """Build a complete isolated package from frozen contracts and eval oracles."""

    root = destination
    root.mkdir(parents=True, exist_ok=True)
    contracts = load_source_json("references/contracts.json")
    decision_contexts = load_source_json("evals/decision-contexts.json")
    decision_vocabulary = load_source_json("evals/decision-vocabulary.json")
    scenarios = load_source_json("evals/scenarios.json")
    requirements = load_source_json("evals/requirements.json")
    write_json(root / "references/contracts.json", contracts)
    write_json(root / "evals/decision-contexts.json", decision_contexts)
    write_json(root / "evals/decision-vocabulary.json", decision_vocabulary)
    write_json(root / "evals/scenarios.json", scenarios)
    write_json(root / "evals/requirements.json", requirements)

    (root / "SKILL.md").write_text(
        "---\n"
        "name: engineering-framework\n"
        "description: Route material software engineering work through proportional evidence, planning, implementation, verification, and recovery.\n"
        "---\n\n"
        "# Engineering Framework\n\nIsolated valid fixture.\n",
        encoding="utf-8",
    )
    for name in ("README.md", "CHANGELOG.md", "MIGRATION.md", "AGENTS.md"):
        (root / name).write_text(f"# {name}\n\nIsolated valid fixture.\n", encoding="utf-8")
    openai_yaml = root / "agents/openai.yaml"
    openai_yaml.parent.mkdir(parents=True, exist_ok=True)
    openai_yaml.write_text(
        'interface:\n  display_name: "Engineering Framework"\n  short_description: "Evidence-driven engineering workflow"\n',
        encoding="utf-8",
    )

    for name in contracts["reference_manifest"]:
        _placeholder_for(root / "references" / name)
    templates = root / "assets/templates"
    templates.mkdir(parents=True, exist_ok=True)
    for name in contracts["template_manifest"]:
        path = templates / name
        if name in {
            "runtime-state.json",
            "backlog.json",
            "execution-event.json",
            "verification-record.json",
            "authority-record.json",
        }:
            shutil.copy2(SOURCE_ROOT / "assets/templates" / name, path)
        else:
            path.write_text(f"# {Path(name).stem.title()}\n\nIsolated template fixture.\n", encoding="utf-8")

    required_scripts = (
        "_framework.py",
        "validate_skill.py",
        "doctor.py",
        "detect_project.py",
        "check_state.py",
        "check_links.py",
        "traceability_check.py",
        "run_evals.py",
        "forward_eval_packet.py",
    )
    for name in required_scripts:
        path = root / "scripts" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('"""Isolated standard-library fixture."""\n', encoding="utf-8")

    # Create evidence targets declared by the ledger without overwriting the
    # structural fixtures above. These are test evidence placeholders only.
    for group in ("requirements", "definition_of_done"):
        for record in requirements[group]:
            for target in record["evidence_targets"]:
                clean = target.split("#", 1)[0]
                _placeholder_for(root / clean)
            for check in record["checks"]:
                if check["type"] == "file":
                    _placeholder_for(root / check["target"].split("#", 1)[0])

    state_dir = root / ".agent"
    state_dir.mkdir(parents=True, exist_ok=True)
    state = {
        "schema_version": 1,
        "project": "fixture",
        "goal": "Validate deterministic tools",
        "project_profile": "BROWNFIELD",
        "work_mode": "FEATURE",
        "work_mode_overlays": [],
        "lifecycle_stage": "BUILD",
        "active_activity": "IMPLEMENT",
        "engineering_tier": "T2_FEATURE",
        "risk_level": "MEDIUM",
        "blast_radius": "MODULE",
        "status": "IN_PROGRESS",
        "active_execplan": ".agent/plans/fixture.md",
        "active_task": "TASK-001",
        "verification_state": "NOT_RUN",
        "repository_state": "isolated fixture",
        "instruction_scope_refs": ["AGENTS.md"],
        "last_gate_record": None,
        "last_event_id": "EVT-001",
        "state_revision": 1,
        "next_gate": "VERIFIED",
        "next_action": "Run fixture verification",
        "blocked_by": [],
        "human_approval_required": [],
        "updated_at": "2026-08-21T12:00:00+00:00",
    }
    write_json(state_dir / "state.json", state)
    backlog_item = {
        "id": "TASK-001",
        "title": "Validate fixture",
        "stage": "BUILD",
        "priority": "HIGH",
        "status": "IN_PROGRESS",
        "origin": "TEST",
        "dependencies": [],
        "owner": "fixture",
        "acceptance_summary": "All deterministic fixture checks succeed",
        "evidence_refs": [],
        "next_action": "Run checks",
    }
    write_json(state_dir / "backlog.json", {"schema_version": 1, "items": [backlog_item]})
    (state_dir / "execution-log.jsonl").write_text(
        json.dumps(
            {
                "event_id": "EVT-001",
                "timestamp": "2026-08-21T11:59:59+00:00",
                "type": "START",
                "task": "TASK-001",
                "action": "Started fixture validation",
                "result": "PASS",
                "verification": "Fixture state created",
                "decision": "Continue deterministic tests",
                "next_state": "IN_PROGRESS",
                "status_from": "READY",
                "status_to": "IN_PROGRESS",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    (state_dir / "verification.jsonl").write_text(
        json.dumps(
            {
                "id": "VER-001",
                "task": "TASK-001",
                "timestamp": "2026-08-21T12:00:00+00:00",
                "scope": "fixture construction",
                "procedure": "deterministic fixture builder",
                "procedure_status": "EXECUTED",
                "evidence_kind": "COMMAND",
                "environment": "temporary local directory",
                "result": "PASS",
                "exit_status": 0,
                "evidence": "fixture files written and parsed",
                "artifacts": [".agent/state.json"],
                "limitations": "does not represent a production project",
                "observed_at": "2026-08-21T12:00:00+00:00",
                "freshness": "CURRENT",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    plan = state_dir / "plans/fixture.md"
    plan.parent.mkdir(parents=True, exist_ok=True)
    section_bodies = {
        "Progress": "- [ ] (2026-08-21) Execute and verify the isolated fixture outcome.",
        "Milestones": "### Milestone 1 — Fixture\n\nProduce one observable and verified fixture outcome.",
        "Concrete Steps": "1. Run `python3 -m unittest` from the isolated fixture root.",
    }
    plan.write_text(
        "# Fixture ExecPlan\n\n"
        + "\n\n".join(
            f"## {section}\n\n"
            + section_bodies.get(
                section,
                f"Concrete isolated fixture content records the {section.lower()} contract and evidence.",
            )
            for section in contracts["execplan_invariants"]["required_sections"]
        )
        + "\n",
        encoding="utf-8",
    )
    from scripts.traceability_check import evidence_revision

    review_records = []
    sequence = 0
    for group in ("requirements", "definition_of_done"):
        for requirement in requirements[group]:
            for check in requirement["checks"]:
                if check["type"] != "review":
                    continue
                sequence += 1
                record_id = check["target"].split("#", 1)[1]
                review_records.append({
                    "record_id": record_id,
                    "review_id": f"REVIEW-{requirement['id']}",
                    "timestamp": f"2026-08-21T13:{sequence // 60:02d}:{sequence % 60:02d}+00:00",
                    "observed_at": f"2026-08-21T13:{sequence // 60:02d}:{sequence % 60:02d}+00:00",
                    "scope": f"Fixture evidence mapped to {requirement['id']}",
                    "procedure": "Structured evidence-to-requirement inspection",
                    "procedure_status": "EXECUTED",
                    "independence": "INDEPENDENT",
                    "result": "PASS",
                    "freshness": "CURRENT",
                    "subject_ids": [requirement["id"]],
                    "source_refs": requirement["evidence_targets"],
                    "source_revision_sha256": evidence_revision(
                        root, requirement["evidence_targets"], requirement
                    ),
                    "reviewer_id": "agent:independent-fixture-reviewer",
                    "producer_ids": ["agent:fixture-builder"],
                    "evidence_refs": requirement["evidence_targets"],
                    "limitations": "Synthetic isolated-fixture review; production evidence is reviewed separately.",
                    "supersedes": None,
                })
    (root / "evals/reviews.jsonl").write_text(
        "".join(json.dumps(record) + "\n" for record in review_records),
        encoding="utf-8",
    )
    return root


def copy_fixture(relative: str, destination: Path) -> Path:
    source = SOURCE_ROOT / "tests" / "fixtures" / relative
    if source.is_dir():
        shutil.copytree(source, destination, dirs_exist_ok=True)
    else:
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
    return destination
