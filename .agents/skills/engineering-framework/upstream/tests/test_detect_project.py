from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from scripts import detect_project
from scripts._framework import load_contracts
from tests.support import SOURCE_ROOT


class DetectProjectTests(unittest.TestCase):
    def setUp(self) -> None:
        self.contracts = load_contracts(SOURCE_ROOT)

    def test_explicit_and_derived_axes_remain_orthogonal(self) -> None:
        evidence = json.loads((SOURCE_ROOT / "tests/fixtures/detect/brownfield.json").read_text(encoding="utf-8"))
        output, errors = detect_project.classify(evidence, self.contracts)
        self.assertEqual([], errors)
        classification = output["classification"]
        self.assertEqual("BROWNFIELD", classification["project_profile"]["value"])
        self.assertEqual("INFERRED", classification["project_profile"]["evidence_status"])
        self.assertEqual("FEATURE", classification["work_mode"]["value"])
        self.assertEqual("BUILD", classification["lifecycle_stage"]["value"])
        self.assertEqual("T2_FEATURE", classification["engineering_tier"]["value"])
        self.assertEqual([], output["unknown_axes"])

    def test_missing_evidence_stays_unknown(self) -> None:
        output, errors = detect_project.classify({}, self.contracts)
        self.assertEqual([], errors)
        self.assertEqual("WARN", output["result"])
        self.assertTrue(output["unknown_axes"])
        for axis in output["classification"].values():
            self.assertIsNone(axis["value"])
            self.assertEqual("UNKNOWN", axis["evidence_status"])

    def test_explicit_unknown_is_not_mislabeled_confirmed(self) -> None:
        output, errors = detect_project.classify(
            {
                "documentation": {"lifecycle_stage": "UNKNOWN"},
                "execution": {"activity": "UNKNOWN", "status": "UNKNOWN"},
                "request": {"engineering_tier": "UNKNOWN"},
                "risk": {"level": "UNKNOWN", "blast_radius": "UNKNOWN"},
            },
            self.contracts,
        )
        self.assertEqual([], errors)
        for name in (
            "lifecycle_stage",
            "active_activity",
            "engineering_tier",
            "risk_level",
            "blast_radius",
            "work_status",
        ):
            self.assertIsNone(output["classification"][name]["value"])
            self.assertEqual("UNKNOWN", output["classification"][name]["evidence_status"])

    def test_known_bad_cross_axis_enum_is_rejected(self) -> None:
        evidence = json.loads((SOURCE_ROOT / "tests/fixtures/detect/invalid-enum.json").read_text(encoding="utf-8"))
        _, errors = detect_project.classify(evidence, self.contracts)
        self.assertTrue(errors)
        self.assertIn("repository.profile", errors[0])

    def test_cli_reads_explicit_json_from_unrelated_cwd(self) -> None:
        with tempfile.TemporaryDirectory() as caller:
            result = subprocess.run(
                [
                    sys.executable,
                    str(SOURCE_ROOT / "scripts/detect_project.py"),
                    "--root",
                    str(SOURCE_ROOT),
                    "--evidence",
                    str(SOURCE_ROOT / "tests/fixtures/detect/brownfield.json"),
                    "--compact",
                ],
                cwd=caller,
                text=True,
                capture_output=True,
                check=False,
            )
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        output = json.loads(result.stdout)
        self.assertEqual("PASS", output["result"])
        self.assertEqual("BROWNFIELD", output["classification"]["project_profile"]["value"])

    def test_cli_fact_parses_mode_overlay_array(self) -> None:
        result = subprocess.run(
            [
                sys.executable,
                str(SOURCE_ROOT / "scripts/detect_project.py"),
                "--root",
                str(SOURCE_ROOT),
                "--fact",
                "request.work_mode=INCIDENT",
                "--fact",
                'request.work_mode_overlays=["MIGRATION","HOTFIX"]',
                "--compact",
            ],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        output = json.loads(result.stdout)
        overlays = output["classification"]["work_mode_overlays"]
        self.assertEqual(["MIGRATION", "HOTFIX"], overlays["value"])
        self.assertEqual("CONFIRMED", overlays["evidence_status"])

    def test_explicit_profile_conflict_is_preserved_and_downgraded(self) -> None:
        evidence = {
            "repository": {"profile": "GREENFIELD", "has_application_code": True}
        }
        output, errors = detect_project.classify(evidence, self.contracts)
        self.assertEqual([], errors)
        profile = output["classification"]["project_profile"]
        self.assertIsNone(profile["value"])
        self.assertEqual("UNKNOWN", profile["evidence_status"])
        self.assertEqual("WARN", output["result"])
        self.assertEqual("project_profile", output["conflicts"][0]["axis"])

    def test_non_aggregable_escalator_overrides_explicit_underclassification(self) -> None:
        evidence = {
            "request": {"engineering_tier": "T0_MICRO"},
            "risk": {"non_aggregable_escalator": True},
        }
        output, errors = detect_project.classify(evidence, self.contracts)
        self.assertEqual([], errors)
        tier = output["classification"]["engineering_tier"]
        self.assertEqual("T4_CRITICAL", tier["value"])
        self.assertEqual("INFERRED", tier["evidence_status"])
        self.assertEqual("WARN", output["result"])
        self.assertEqual("engineering_tier", output["conflicts"][0]["axis"])

    def test_risk_and_blast_radius_floors_override_explicit_underclassification(self) -> None:
        cases = (
            ({"level": "HIGH", "blast_radius": "LOCAL"}, "T3_SYSTEM"),
            ({"level": "CRITICAL", "blast_radius": "LOCAL"}, "T4_CRITICAL"),
            ({"level": "LOW", "blast_radius": "CROSS_SYSTEM"}, "T4_CRITICAL"),
        )
        for risk, expected in cases:
            with self.subTest(risk=risk):
                evidence = {
                    "request": {"engineering_tier": "T0_MICRO"},
                    "risk": risk,
                }
                output, errors = detect_project.classify(evidence, self.contracts)
                self.assertEqual([], errors)
                tier = output["classification"]["engineering_tier"]
                self.assertEqual(expected, tier["value"])
                self.assertEqual("INFERRED", tier["evidence_status"])
                self.assertEqual("WARN", output["result"])
                self.assertEqual("engineering_tier", output["conflicts"][0]["axis"])

    def test_explicit_tier_above_risk_floor_is_not_a_conflict(self) -> None:
        evidence = {
            "request": {"engineering_tier": "T3_SYSTEM"},
            "risk": {"level": "MEDIUM", "blast_radius": "MODULE"},
        }
        output, errors = detect_project.classify(evidence, self.contracts)
        self.assertEqual([], errors)
        self.assertEqual("T3_SYSTEM", output["classification"]["engineering_tier"]["value"])
        self.assertEqual([], output["conflicts"])

    def test_unknown_risk_or_blast_raises_known_tier_to_t4_and_blocks_material_activity(self) -> None:
        for label, risk in (
            ("omitted", {}),
            ("literal unknown", {"level": "UNKNOWN", "blast_radius": "UNKNOWN"}),
        ):
            with self.subTest(case=label):
                evidence = {
                    "request": {"engineering_tier": "T0_MICRO"},
                    "documentation": {"lifecycle_stage": "BUILD"},
                    "execution": {"activity": "IMPLEMENT", "status": "IN_PROGRESS"},
                    "risk": risk,
                }
                output, errors = detect_project.classify(evidence, self.contracts)
                self.assertEqual(
                    "T4_CRITICAL",
                    output["classification"]["engineering_tier"]["value"],
                )
                self.assertTrue(any("forbid material activity" in error for error in errors), errors)

                evidence["execution"]["activity"] = "PLAN"
                planned, plan_errors = detect_project.classify(evidence, self.contracts)
                self.assertEqual([], plan_errors)
                self.assertEqual("WARN", planned["result"])
                self.assertEqual(
                    "T4_CRITICAL",
                    planned["classification"]["engineering_tier"]["value"],
                )

    def test_cli_fails_closed_for_implementation_with_unknown_safety_axes(self) -> None:
        result = subprocess.run(
            [
                sys.executable,
                str(SOURCE_ROOT / "scripts/detect_project.py"),
                "--root",
                str(SOURCE_ROOT),
                "--fact",
                "repository.profile=BROWNFIELD",
                "--fact",
                "request.work_mode=SMALL_CHANGE",
                "--fact",
                "documentation.lifecycle_stage=BUILD",
                "--fact",
                "execution.activity=IMPLEMENT",
                "--fact",
                "execution.status=IN_PROGRESS",
                "--fact",
                "request.engineering_tier=T0_MICRO",
                "--fact",
                "risk.level=UNKNOWN",
                "--fact",
                "risk.blast_radius=UNKNOWN",
                "--compact",
            ],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(1, result.returncode, result.stdout + result.stderr)
        self.assertIn("forbid material activity", result.stdout)

    def test_unknown_profile_mode_or_overlay_discovery_blocks_material_activity(self) -> None:
        for field in ("profile", "mode", "overlays"):
            with self.subTest(field=field):
                evidence = {
                    "repository": {"profile": "BROWNFIELD"},
                    "request": {
                        "work_mode": "FEATURE",
                        "work_mode_overlays": [],
                        "engineering_tier": "T3_SYSTEM",
                    },
                    "documentation": {"lifecycle_stage": "BUILD"},
                    "execution": {"activity": "IMPLEMENT", "status": "IN_PROGRESS"},
                    "risk": {"level": "HIGH", "blast_radius": "SYSTEM"},
                }
                if field == "profile":
                    evidence["repository"]["profile"] = "UNKNOWN"
                elif field == "mode":
                    evidence["request"]["work_mode"] = "UNKNOWN"
                else:
                    evidence["request"].pop("work_mode_overlays")
                _, errors = detect_project.classify(evidence, self.contracts)
                self.assertTrue(
                    any("forbid material activity" in error for error in errors),
                    errors,
                )

    def test_explicit_material_activity_stage_mismatch_fails_contract(self) -> None:
        evidence = {
            "request": {"engineering_tier": "T3_SYSTEM"},
            "documentation": {"lifecycle_stage": "SPEC"},
            "execution": {"activity": "IMPLEMENT"},
            "risk": {"level": "HIGH", "blast_radius": "SYSTEM"},
        }
        _, errors = detect_project.classify(evidence, self.contracts)
        self.assertTrue(any("activity=IMPLEMENT" in error for error in errors), errors)

    def test_explicit_profile_does_not_hide_mutually_conflicting_signals(self) -> None:
        evidence = {
            "repository": {
                "profile": "GREENFIELD",
                "has_application_code": True,
                "is_empty": True,
            }
        }
        output, errors = detect_project.classify(evidence, self.contracts)
        self.assertEqual([], errors)
        self.assertIsNone(output["classification"]["project_profile"]["value"])
        self.assertEqual("WARN", output["result"])
        self.assertEqual("UNKNOWN", output["conflicts"][0]["resolution"])


if __name__ == "__main__":
    unittest.main()
