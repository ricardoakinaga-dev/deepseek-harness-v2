from __future__ import annotations

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from scripts import doctor
from scripts.forward_eval_packet import build_packet
from tests.support import SOURCE_ROOT, correct_decision, make_valid_root, write_json


class DoctorTests(unittest.TestCase):
    def test_complete_isolated_fixture_has_no_failures(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            report = doctor.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())
            self.assertEqual("WARN", report.result)  # Honest static-only eval limitation.

    def test_missing_template_is_a_real_failure(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            (root / "assets/templates/runtime-state.json").unlink()
            report = doctor.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertIn("RUNTIME_TEMPLATE", report.render())

    def test_control_plane_templates_must_be_jointly_coherent(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            import json

            path = root / "assets/templates/runtime-state.json"
            runtime = json.loads(path.read_text(encoding="utf-8"))
            runtime["status"] = "IN_PROGRESS"
            write_json(path, runtime)
            report = doctor.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertIn("control-template.RECONCILE_ACTIVE_TASK", report.render())

    def test_cli_runs_from_unrelated_cwd_and_warn_exits_zero(self) -> None:
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as caller:
            root = make_valid_root(Path(directory))
            result = subprocess.run(
                [sys.executable, str(SOURCE_ROOT / "scripts/doctor.py"), str(root), "--quiet"],
                cwd=caller,
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("RESULT WARN", result.stdout)

    def test_cli_accepts_documented_root_option_from_unrelated_cwd(self) -> None:
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as caller:
            root = make_valid_root(Path(directory))
            result = subprocess.run(
                [sys.executable, str(SOURCE_ROOT / "scripts/doctor.py"), "--root", str(root), "--quiet"],
                cwd=caller,
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("RESULT WARN", result.stdout)

    def test_cli_rejects_ambiguous_positional_and_root_option(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            result = subprocess.run(
                [
                    sys.executable,
                    str(SOURCE_ROOT / "scripts/doctor.py"),
                    str(root),
                    "--root",
                    str(root),
                    "--quiet",
                ],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(2, result.returncode)
            self.assertIn("either positionally or with --root", result.stderr)

    def test_cli_fails_cleanly_for_malformed_contract_shape(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            import json

            path = root / "references/contracts.json"
            contracts = json.loads(path.read_text(encoding="utf-8"))
            contracts["tier_obligations"] = []
            write_json(path, contracts)
            result = subprocess.run(
                [sys.executable, str(SOURCE_ROOT / "scripts/doctor.py"), "--root", str(root), "--quiet"],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(1, result.returncode, result.stdout + result.stderr)
            self.assertIn("RESULT FAIL", result.stdout)
            self.assertIn("CONTRACTS", result.stdout)
            self.assertNotIn("Traceback", result.stdout + result.stderr)

    def test_disjoint_forward_files_allow_doctor_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            import json

            suite = json.loads((root / "evals/scenarios.json").read_text(encoding="utf-8"))
            decisions = [correct_decision(scenario) for scenario in suite["scenarios"]]
            first = root / "first-decisions.json"
            second = root / "second-decisions.json"
            split = len(decisions) // 2
            def envelope(items: list[dict]) -> dict:
                provenance = build_packet(root, {item["scenario_id"] for item in items})["provenance"]
                return {
                    "attestation": {
                        **provenance,
                        "evaluated_at": "2026-08-21T18:00:00+00:00",
                        "evaluator": {
                            "id": "doctor-test-evaluator",
                            "independence": "INDEPENDENT_BLIND",
                            "limitations": ["NO_RUNTIME_EXECUTION"],
                        },
                    },
                    "decisions": items,
                }

            write_json(first, envelope(decisions[:split]))
            write_json(second, envelope(decisions[split:]))
            report = doctor.check(root, [first, second])
            self.assertEqual("PASS", report.result, report.render())


if __name__ == "__main__":
    unittest.main()
