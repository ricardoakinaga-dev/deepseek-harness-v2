from __future__ import annotations

import json
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from scripts import validate_skill
from tests.support import SOURCE_ROOT, make_valid_root


class ValidateSkillTests(unittest.TestCase):
    def test_valid_fixture_and_git_metadata_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            git_object = root / ".git/objects/aa/object"
            git_object.parent.mkdir(parents=True)
            git_object.write_text("repository metadata", encoding="utf-8")
            (root / "developer-notes.txt").write_text("allowed extra file", encoding="utf-8")
            report = validate_skill.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_known_bad_metadata_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            (root / "SKILL.md").write_text("---\nname: wrong\n---\n", encoding="utf-8")
            report = validate_skill.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code in {"METADATA_NAME", "METADATA_DESCRIPTION"} for item in report.findings))

    def test_missing_manifest_target_fails_without_exact_tree_rule(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            (root / "references/03-lifecycle-gates.md").unlink()
            report = validate_skill.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "REFERENCE_MANIFEST" for item in report.findings))

    def test_incomplete_machine_contract_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "references/contracts.json"
            contracts = json.loads(path.read_text(encoding="utf-8"))
            contracts.pop("lifecycle_transitions")
            path.write_text(json.dumps(contracts), encoding="utf-8")
            report = validate_skill.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "CONTRACTS" for item in report.findings))

    def test_malformed_or_safety_disabled_contract_fails_closed(self) -> None:
        mutations = (
            ("tier obligations wrong shape", lambda contracts: contracts.update({"tier_obligations": []})),
            ("gate enum mapping truncated", lambda contracts: contracts.update({"gate_field_enums": {}})),
            (
                "runtime tier gate disabled",
                lambda contracts: contracts["runtime_gate_rules"].update(
                    {"tiers_requiring_stage_entry_gate": ["BOGUS"]}
                ),
            ),
            (
                "active reconciliation disabled",
                lambda contracts: contracts["runtime_reconciliation_rules"].update(
                    {"active_backlog_statuses": ["BOGUS"]}
                ),
            ),
            (
                "passing gate semantics disabled",
                lambda contracts: contracts["gate_invariants"].update(
                    {"pass_decisions": ["BOGUS"]}
                ),
            ),
            (
                "override eligibility disabled",
                lambda contracts: contracts["override_invariants"].update(
                    {"eligible_active_types": ["BOGUS"]}
                ),
            ),
        )
        for label, mutate in mutations:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "references/contracts.json"
                contracts = json.loads(path.read_text(encoding="utf-8"))
                mutate(contracts)
                path.write_text(json.dumps(contracts), encoding="utf-8")
                report = validate_skill.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == "CONTRACTS" for item in report.findings))

    def test_relational_contract_validation_is_exercised_behind_integrity_guard(self) -> None:
        cases = (
            (
                "wrong tier shape",
                lambda contracts: contracts.update({"tier_obligations": []}),
                "tier_obligations must be an object",
            ),
            (
                "unknown gated tier",
                lambda contracts: contracts["runtime_gate_rules"].update(
                    {"tiers_requiring_stage_entry_gate": ["BOGUS"]}
                ),
                "contains unknown values",
            ),
            (
                "truncated enum field bindings",
                lambda contracts: contracts.update({"gate_field_enums": {}}),
                "missing field bindings",
            ),
            (
                "removed authority subject binding",
                lambda contracts: contracts["authority_evidence_record_required_fields"].remove(
                    "subject_id"
                ),
                "missing safety fields",
            ),
            (
                "truncated transition reconciliation",
                lambda contracts: contracts["runtime_reconciliation_rules"].update(
                    {"statuses_requiring_declared_transition": ["READY"]}
                ),
                "must include every non-initial work status",
            ),
            (
                "disabled current authority check",
                lambda contracts: contracts["runtime_gate_rules"].update(
                    {"confirmed_authority_must_remain_current": False}
                ),
                "must be true",
            ),
        )
        for label, mutate, expected_message in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "references/contracts.json"
                contracts = json.loads(path.read_text(encoding="utf-8"))
                mutate(contracts)
                path.write_text(json.dumps(contracts), encoding="utf-8")
                canonical = json.dumps(
                    contracts, ensure_ascii=False, sort_keys=True, separators=(",", ":")
                ).encode("utf-8")
                fingerprint = hashlib.sha256(canonical).hexdigest()
                with patch("scripts._framework.SUPPORTED_CONTRACT_FINGERPRINT", fingerprint):
                    report = validate_skill.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertIn(expected_message, report.render())

    def test_duplicate_json_key_fails_machine_contract(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "references/contracts.json"
            path.write_text('{"framework": {}, "framework": {}}\n', encoding="utf-8")
            report = validate_skill.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertIn("duplicate JSON key", report.render())

    def test_third_party_import_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            (root / "scripts/extra.py").write_text("import imaginary_dependency\n", encoding="utf-8")
            report = validate_skill.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "PYTHON_STDLIB" for item in report.findings))

    def test_cli_runs_from_unrelated_cwd(self) -> None:
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as caller:
            root = make_valid_root(Path(directory))
            result = subprocess.run(
                [sys.executable, str(SOURCE_ROOT / "scripts/validate_skill.py"), str(root), "--quiet"],
                cwd=caller,
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("RESULT PASS", result.stdout)


if __name__ == "__main__":
    unittest.main()
