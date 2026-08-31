#!/usr/bin/env python3
"""Classify project/work axes from explicit evidence only.

The detector never scans a repository or interprets free-form prose. Callers
provide JSON evidence and/or repeatable ``--fact dotted.key=value`` arguments.
Missing axes remain ``null`` with ``evidence_status=UNKNOWN``. Explicit enum
values are CONFIRMED; small deterministic derivations from explicit booleans or
scale signals are INFERRED and retain their evidence paths.

Example evidence JSON::

    {
      "repository": {"has_application_code": true},
      "request": {"work_mode": "FEATURE", "engineering_tier": "T2_FEATURE"},
      "documentation": {"lifecycle_stage": "BUILD"},
      "execution": {"activity": "INSPECT", "status": "READY"},
      "risk": {"level": "MEDIUM", "blast_radius": "MODULE"}
    }

Success writes one JSON object containing ``result=PASS|WARN`` and exits 0.
Invalid evidence writes ``RESULT FAIL`` and exits 1.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any, Mapping

try:
    from ._framework import (
        Report,
        assign_dotted,
        classification_invariant_violations,
        cli_failure,
        dotted_get,
        enum_values,
        load_contracts,
        load_json_object,
        parse_scalar,
        resolve_root,
    )
except ImportError:
    from _framework import (
        Report,
        assign_dotted,
        classification_invariant_violations,
        cli_failure,
        dotted_get,
        enum_values,
        load_contracts,
        load_json_object,
        parse_scalar,
        resolve_root,
    )


AXES = {
    "project_profile": ("project_profile", "repository.profile"),
    "work_mode": ("work_mode", "request.work_mode"),
    "lifecycle_stage": ("lifecycle_stage", "documentation.lifecycle_stage"),
    "active_activity": ("activity", "execution.activity"),
    "engineering_tier": ("engineering_tier", "request.engineering_tier"),
    "risk_level": ("risk_level", "risk.level"),
    "blast_radius": ("blast_radius", "risk.blast_radius"),
    "work_status": ("work_status", "execution.status"),
}


def _axis(value: Any, status: str, confidence: str, evidence: list[str], reason: str) -> dict[str, Any]:
    return {
        "value": value,
        "evidence_status": status,
        "confidence": confidence,
        "evidence": evidence,
        "reason": reason,
    }


def _explicit_axis(
    evidence: Mapping[str, Any],
    contracts: Mapping[str, Any],
    enum_name: str,
    path: str,
) -> tuple[dict[str, Any], str | None]:
    value = dotted_get(evidence, path)
    if value is None:
        return _axis(None, "UNKNOWN", "LOW", [], f"no explicit {path} evidence"), None
    if value == "UNKNOWN":
        return _axis(None, "UNKNOWN", "LOW", [f"{path}=UNKNOWN"], "caller explicitly marked this axis unknown"), None
    if not isinstance(value, str) or value not in enum_values(contracts, enum_name):
        return _axis(None, "UNKNOWN", "LOW", [f"{path}={value!r}"], "invalid explicit enum"), (
            f"{path} must be one of {sorted(enum_values(contracts, enum_name))}"
        )
    return _axis(value, "CONFIRMED", "HIGH", [f"{path}={value}"], "explicit caller evidence"), None


def _profile_from_signals(evidence: Mapping[str, Any]) -> dict[str, Any]:
    signals = {
        "repository.legacy_signals": dotted_get(evidence, "repository.legacy_signals"),
        "repository.has_application_code": dotted_get(evidence, "repository.has_application_code"),
        "repository.is_empty": dotted_get(evidence, "repository.is_empty"),
    }
    truthy = [key for key, value in signals.items() if value is True]
    if signals["repository.legacy_signals"] is True:
        if signals["repository.is_empty"] is True:
            return _axis(None, "UNKNOWN", "LOW", truthy, "conflicting legacy and empty-repository signals")
        return _axis("LEGACY", "INFERRED", "MEDIUM", truthy, "explicit legacy signal")
    if signals["repository.has_application_code"] is True:
        if signals["repository.is_empty"] is True:
            return _axis(None, "UNKNOWN", "LOW", truthy, "conflicting code and empty-repository signals")
        return _axis("BROWNFIELD", "INFERRED", "MEDIUM", truthy, "existing application code signal")
    if signals["repository.is_empty"] is True:
        return _axis("GREENFIELD", "INFERRED", "MEDIUM", truthy, "explicit empty-repository signal")
    return _axis(None, "UNKNOWN", "LOW", [], "no repository profile signals")


def _derive_profile(
    evidence: Mapping[str, Any],
    contracts: Mapping[str, Any],
) -> tuple[dict[str, Any], str | None, list[dict[str, Any]]]:
    explicit, error = _explicit_axis(evidence, contracts, "project_profile", "repository.profile")
    if error:
        return explicit, error, []
    derived = _profile_from_signals(evidence)
    if explicit["value"] is not None and derived["value"] is not None and explicit["value"] != derived["value"]:
        conflict = {
            "axis": "project_profile",
            "explicit_value": explicit["value"],
            "signal_value": derived["value"],
            "evidence": explicit["evidence"] + derived["evidence"],
            "resolution": "UNKNOWN",
        }
        return _axis(
            None,
            "UNKNOWN",
            "LOW",
            conflict["evidence"],
            "explicit profile contradicts repository signals",
        ), None, [conflict]
    if explicit["value"] is not None and derived["value"] is None and derived["evidence"]:
        conflict = {
            "axis": "project_profile",
            "explicit_value": explicit["value"],
            "signal_value": None,
            "evidence": explicit["evidence"] + derived["evidence"],
            "resolution": "UNKNOWN",
        }
        return _axis(
            None,
            "UNKNOWN",
            "LOW",
            conflict["evidence"],
            "explicit profile coexists with contradictory repository signals",
        ), None, [conflict]
    if explicit["value"] is not None:
        return explicit, None, []
    conflicts = []
    if derived["value"] is None and derived["evidence"]:
        conflicts.append({
            "axis": "project_profile",
            "explicit_value": None,
            "signal_value": None,
            "evidence": derived["evidence"],
            "resolution": "UNKNOWN",
        })
    return derived, None, conflicts


def _derive_tier(
    evidence: Mapping[str, Any],
    contracts: Mapping[str, Any],
) -> tuple[dict[str, Any], str | None, list[dict[str, Any]]]:
    explicit, error = _explicit_axis(evidence, contracts, "engineering_tier", "request.engineering_tier")
    if error:
        return explicit, error, []
    signals: list[dict[str, Any]] = []
    if dotted_get(evidence, "risk.non_aggregable_escalator") is True:
        signals.append(_axis(
            "T4_CRITICAL",
            "INFERRED",
            "MEDIUM",
            ["risk.non_aggregable_escalator=true"],
            "explicit non-aggregable risk escalator",
        ))
    scale = dotted_get(evidence, "change.scale")
    mapping = {
        "MICRO": "T0_MICRO",
        "SMALL": "T1_SMALL",
        "FEATURE": "T2_FEATURE",
        "SYSTEM": "T3_SYSTEM",
        "CRITICAL": "T4_CRITICAL",
    }
    if scale is not None:
        if not isinstance(scale, str) or scale not in mapping:
            return explicit, f"change.scale must be one of {sorted(mapping)}", []
        signals.append(_axis(
            mapping[scale],
            "INFERRED",
            "MEDIUM",
            [f"change.scale={scale}"],
            "explicit change scale",
        ))
    floor_rules = contracts.get("runtime_classification_rules", {})
    for path, field in (
        ("risk.level", "minimum_tier_by_risk"),
        ("risk.blast_radius", "minimum_tier_by_blast_radius"),
    ):
        value = dotted_get(evidence, path)
        floors = floor_rules.get(field, {})
        if (
            isinstance(value, str)
            and value != "UNKNOWN"
            and isinstance(floors, Mapping)
            and value in floors
        ):
            signals.append(_axis(
                floors[value],
                "INFERRED",
                "MEDIUM",
                [f"{path}={value}"],
                f"canonical {path} engineering-depth floor",
            ))
    selected_known_tier = explicit["value"] is not None or bool(signals)
    if selected_known_tier:
        unknown_safety_axes = [
            path
            for path in ("risk.level", "risk.blast_radius")
            if (
                dotted_get(evidence, path) is None
                or dotted_get(evidence, path) == "UNKNOWN"
            )
        ]
        if unknown_safety_axes:
            signals.append(_axis(
                "T4_CRITICAL",
                "INFERRED",
                "LOW",
                [f"{path}=UNKNOWN" for path in unknown_safety_axes],
                "unresolved risk or blast radius requires the conservative T4 control floor",
            ))
    order = list(contracts.get("enums", {}).get("engineering_tier", []))
    signal_axis = max(signals, key=lambda item: order.index(item["value"])) if signals else None
    if explicit["value"] is None:
        return signal_axis or explicit, None, []
    if (
        signal_axis is None
        or order.index(explicit["value"]) >= order.index(signal_axis["value"])
    ):
        return explicit, None, []
    resolved = signal_axis["value"]
    conflict = {
        "axis": "engineering_tier",
        "explicit_value": explicit["value"],
        "signal_value": signal_axis["value"],
        "evidence": explicit["evidence"] + signal_axis["evidence"],
        "resolution": resolved,
    }
    return _axis(
        resolved,
        "INFERRED",
        "MEDIUM",
        conflict["evidence"],
        "conflicting tier evidence resolved to the conservative higher tier",
    ), None, [conflict]


def _explicit_overlays(
    evidence: Mapping[str, Any], contracts: Mapping[str, Any], primary: Any
) -> tuple[dict[str, Any], str | None]:
    path = "request.work_mode_overlays"
    value = dotted_get(evidence, path)
    if value is None:
        return _axis(None, "UNKNOWN", "LOW", [], f"no explicit {path} evidence"), None
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        return _axis(None, "UNKNOWN", "LOW", [f"{path}={value!r}"], "invalid overlay collection"), (
            f"{path} must be a string list"
        )
    allowed = enum_values(contracts, "work_mode")
    invalid = sorted(set(value) - allowed)
    forbidden = set(contracts.get("mode_composition", {}).get("forbidden_overlay_values", []))
    if invalid or len(value) != len(set(value)) or primary in value or forbidden & set(value):
        return _axis(None, "UNKNOWN", "LOW", [f"{path}={value!r}"], "invalid mode composition"), (
            f"{path} violates canonical mode composition rules"
        )
    return _axis(list(value), "CONFIRMED", "HIGH", [f"{path}={value!r}"], "explicit caller evidence"), None


def classify(evidence: Mapping[str, Any], contracts: Mapping[str, Any]) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    conflicts: list[dict[str, Any]] = []
    axes: dict[str, Any] = {}
    profile, error, found_conflicts = _derive_profile(evidence, contracts)
    conflicts.extend(found_conflicts)
    axes["project_profile"] = profile
    if error:
        errors.append(error)
    tier, error, found_conflicts = _derive_tier(evidence, contracts)
    conflicts.extend(found_conflicts)
    axes["engineering_tier"] = tier
    if error:
        errors.append(error)
    work_mode, error = _explicit_axis(evidence, contracts, "work_mode", "request.work_mode")
    axes["work_mode"] = work_mode
    if error:
        errors.append(error)
    overlays, error = _explicit_overlays(evidence, contracts, work_mode.get("value"))
    axes["work_mode_overlays"] = overlays
    if error:
        errors.append(error)
    for output_name, (enum_name, path) in AXES.items():
        if output_name in {"project_profile", "engineering_tier", "work_mode"}:
            continue
        axis, error = _explicit_axis(evidence, contracts, enum_name, path)
        axes[output_name] = axis
        if error:
            errors.append(error)
    unknowns = [name for name, axis in axes.items() if axis["value"] is None]
    plain = {
        ("activity" if name == "active_activity" else name): (
            axis["value"] if axis["value"] is not None else "UNKNOWN"
        )
        for name, axis in axes.items()
    }
    errors.extend(
        f"classification invariant: {violation}"
        for violation in classification_invariant_violations(plain, contracts)
    )
    result = "WARN" if unknowns or conflicts else "PASS"
    return {
        "schema_version": 1,
        "result": result,
        "classification": axes,
        "unknown_axes": unknowns,
        "conflicts": conflicts,
        "input_evidence": evidence,
    }, errors


def _load_evidence(path_value: str | None, facts: list[str]) -> dict[str, Any]:
    if path_value == "-":
        value = json.load(sys.stdin)
        if not isinstance(value, dict):
            raise ValueError("stdin evidence must be a JSON object")
        evidence = value
    elif path_value:
        evidence = load_json_object(Path(path_value).expanduser().resolve())
    else:
        evidence = {}
    for raw in facts:
        if "=" not in raw:
            raise ValueError(f"fact must use dotted.key=value: {raw!r}")
        key, value = raw.split("=", 1)
        assign_dotted(evidence, key.strip(), parse_scalar(value))
    return evidence


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--evidence", help="JSON evidence path, or '-' for stdin.")
    parser.add_argument(
        "--fact",
        action="append",
        default=[],
        help="Explicit dotted.key=value evidence; repeatable. JSON arrays/objects are accepted as values.",
    )
    parser.add_argument("--root", help="Framework skill root used only to load canonical contracts.")
    parser.add_argument("--compact", action="store_true", help="Write compact rather than indented JSON.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        root = resolve_root(args.root, __file__)
        contracts = load_contracts(root)
        evidence = _load_evidence(args.evidence, args.fact)
        output, errors = classify(evidence, contracts)
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError) as exc:
        return cli_failure("DETECT_INPUT", str(exc))
    if errors:
        return cli_failure("DETECT_CONTRACT", "; ".join(errors))
    print(json.dumps(output, ensure_ascii=False, indent=None if args.compact else 2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
