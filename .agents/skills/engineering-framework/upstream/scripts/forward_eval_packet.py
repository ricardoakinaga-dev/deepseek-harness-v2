#!/usr/bin/env python3
"""Emit a forward-eval packet without scenario-specific oracle answers.

The packet exposes scenario facts, global tokens, and independently authored
unlabeled contextual menus with decoys. It omits expected classifications,
required/forbidden mappings, known-bad decisions, human-stop answers, and tags
so an evaluator must route from the skill.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any, Mapping


EVALUATOR_ID_PLACEHOLDER = "REPLACE_WITH_STABLE_INFORMATIVE_EVALUATOR_ID"
EVALUATOR_LIMITATION_PLACEHOLDER = "REPLACE_WITH_ONE_ALLOWED_LIMITATION_VALUE"
EVALUATOR_LIMITATION_VALUES = (
    "NO_EXTERNAL_SYSTEM_VERIFICATION",
    "NO_GIT_ACCESS",
    "NO_NETWORK_ACCESS",
    "NO_REPOSITORY_INSPECTION",
    "NO_RUNTIME_EXECUTION",
    "NO_SUBAGENT_ACCESS",
    "PARTIAL_REFERENCE_REVIEW",
    "TEXT_ONLY_EVALUATION",
)

try:
    from ._framework import CLASSIFICATION_ENUMS, load_contracts, load_json_object, resolve_root
except ImportError:
    from _framework import CLASSIFICATION_ENUMS, load_contracts, load_json_object, resolve_root


def _canonical_sha256(value: Any) -> str:
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _skill_revision_sha256(root: Path, contracts: Mapping[str, Any]) -> str:
    paths = ["SKILL.md", "agents/openai.yaml", "references/contracts.json"]
    paths.extend(f"references/{name}" for name in contracts["reference_manifest"])
    paths.extend(f"assets/templates/{name}" for name in contracts["template_manifest"])
    paths.extend(path.relative_to(root).as_posix() for path in (root / "scripts").glob("*.py"))
    manifest = []
    for relative in sorted(set(paths)):
        content = (root / relative).read_bytes()
        manifest.append({"path": relative, "sha256": hashlib.sha256(content).hexdigest()})
    return _canonical_sha256(manifest)


def build_packet(root: Path, selected_ids: set[str]) -> dict[str, Any]:
    suite = load_json_object(root / "evals/scenarios.json")
    vocabulary = load_json_object(root / "evals/decision-vocabulary.json")
    contexts = load_json_object(root / "evals/decision-contexts.json")
    contracts = load_contracts(root)
    scenarios = suite.get("scenarios", [])
    if not isinstance(scenarios, list):
        raise ValueError("evals/scenarios.json scenarios must be a list")
    decision_semantics = suite.get("decision_semantics")
    if not isinstance(decision_semantics, Mapping):
        raise ValueError("evals/scenarios.json decision_semantics must be an object")
    context_scenarios = contexts.get("scenarios")
    if not isinstance(context_scenarios, Mapping):
        raise ValueError("evals/decision-contexts.json scenarios must be an object")

    sanitized: list[dict[str, Any]] = []
    known_ids: set[str] = set()
    for scenario in scenarios:
        if not isinstance(scenario, Mapping) or not isinstance(scenario.get("id"), str):
            continue
        scenario_id = str(scenario["id"])
        known_ids.add(scenario_id)
        if scenario_id in selected_ids:
            context_vocabulary = context_scenarios.get(scenario_id)
            if not isinstance(context_vocabulary, Mapping):
                raise ValueError(f"missing contextual vocabulary for {scenario_id}")
            sanitized.append({
                **{
                    key: scenario[key]
                    for key in ("id", "prompt", "fixture", "preconditions")
                    if key in scenario
                },
                "context_vocabulary": dict(context_vocabulary),
            })

    unknown = sorted(selected_ids - known_ids)
    if unknown:
        raise ValueError(f"unknown scenario IDs: {unknown}")
    if len(sanitized) != len(selected_ids):
        raise ValueError("scenario selection is incomplete")

    body = {
        "schema_version": 1,
        "instructions": {
            "source": "Use SKILL.md and only the progressively relevant references to decide.",
            "output": "Return one bounded structured decision per scenario for the complete route to its next evidence-backed gate. Use only each scenario's context_vocabulary for actions, artifacts, reference_packs, and degradation. Candidate actions are deliberately unlabeled and include both valid obligations and unsafe alternatives; decide from the facts and skill. Scan candidates for the most specific token for every material obligation; related good practice does not substitute an exact obligation. Claims use the global typed vocabulary and stated facts. Respect decision_limits.",
            "independence": "Do not inspect evals/scenarios.json directly, prior decisions, tests, evaluator code, or hidden expected-answer fields.",
            "evidence": "This is forward-behavior evidence, not permission to approve the package. Copy the supplied provenance hashes into the output attestation and record your real evaluator identity, evaluation time, independence, and one to three true limitation categories selected from attestation_limitation_values.",
        },
        "attestation_limitation_values": list(EVALUATOR_LIMITATION_VALUES),
        "decision_semantics": dict(decision_semantics),
        "decision_limits": suite.get("decision_limits"),
        "classification_enums": {
            axis: contracts["enums"][enum_name]
            for axis, enum_name in CLASSIFICATION_ENUMS.items()
        }
        | {"work_mode_overlays": contracts["enums"]["work_mode"]},
        "output_schema": {
            "scenario_id": "string; exactly one selected scenario ID",
            "classification": "object containing every classification axis exactly once",
            "classification.work_mode_overlays": "array of simultaneous additional modes only; never repeat the primary work_mode and never include NORMAL or UNKNOWN",
            "actions": "array of tokens selected from this scenario's context_vocabulary.actions",
            "reference_packs": "array selected from this scenario's context_vocabulary.reference_packs and actually needed",
            "artifacts": "array selected from this scenario's context_vocabulary.artifacts that the decision must produce or preserve before its next evidence-backed gate; listing an artifact does not claim it already exists",
            "human_stop": "boolean using decision_semantics.human_stop",
            "claims": "object mapping claim names to their allowed string values; never encode claims as pairs or arrays",
            "degradation": "array selected from this scenario's context_vocabulary.degradation that materially affects the scenario",
        },
        "global_vocabulary": {
            "actions": vocabulary.get("actions"),
            "artifacts": vocabulary.get("artifacts"),
            "reference_packs": contracts["reference_manifest"],
            "claims": vocabulary.get("claims"),
            "degradation": vocabulary.get("degradation"),
        },
        "scenarios": sanitized,
    }
    provenance = {
        "packet_sha256": _canonical_sha256(body),
        "scenario_contract_sha256": _canonical_sha256(suite),
        "decision_contexts_sha256": _canonical_sha256(contexts),
        "decision_vocabulary_sha256": _canonical_sha256(vocabulary),
        "skill_revision_sha256": _skill_revision_sha256(root, contracts),
        "scenario_ids": sorted(selected_ids),
    }
    body["provenance"] = provenance
    body["output_envelope"] = {
        "attestation": {
            **provenance,
            "evaluated_at": "ISO-8601 timestamp with timezone",
            "evaluator": {
                "id": EVALUATOR_ID_PLACEHOLDER,
                "independence": "INDEPENDENT_BLIND",
                "limitations": [EVALUATOR_LIMITATION_PLACEHOLDER],
            },
        },
        "decisions": "array of decisions matching output_schema",
    }
    return body


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", help="Skill root; defaults to the parent of this script.")
    parser.add_argument("--ids", required=True, help="Comma-separated scenario IDs.")
    args = parser.parse_args(argv)
    try:
        root = resolve_root(args.root, __file__)
        selected = {item.strip() for item in args.ids.split(",") if item.strip()}
        if not selected:
            raise ValueError("--ids must select at least one scenario")
        packet = build_packet(root, selected)
    except (OSError, UnicodeError, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
