from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from scripts import traceability_check
from tests.support import make_valid_root, write_json


class TraceabilityTests(unittest.TestCase):
    def test_exact_requirements_and_dod_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            report = traceability_check.check(root)
            self.assertEqual("PASS", report.result, report.render())

    def test_duplicate_and_missing_id_fail(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][1]["id"] = "R01"
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "TRACE_ID_SET" for item in report.findings))

    def test_unknown_evidence_target_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["evidence_targets"] = ["missing/evidence.md"]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "TRACE_TARGET" for item in report.findings))

    def test_file_existence_alone_is_not_sufficient(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"] = [{"type": "file", "target": "SKILL.md"}]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertIn("file existence alone", report.render())

    def test_command_check_requires_an_existing_local_script(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"] = [
                {"type": "command", "target": "python3 scripts/does-not-exist.py"}
            ]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertIn("Python script does not exist", report.render())

    def test_command_check_rejects_shell_chaining(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"] = [
                {
                    "type": "command",
                    "target": "python3 scripts/validate_skill.py && python3 scripts/doctor.py",
                }
            ]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertIn("shell operators", report.render())

    def test_command_check_requires_an_existing_unittest_module(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"] = [
                {"type": "command", "target": "python3 -m unittest tests.missing -v"}
            ]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertIn("unittest module does not exist", report.render())

    def test_command_check_rejects_unvalidated_options_and_escaping_arguments(self) -> None:
        invalid_commands = {
            "python3 -m unittest discover -s tests -t ../": "escapes root",
            "python3 -m unittest discover -s tests --definitely-invalid": "unsupported unittest discover",
            "python3 -m unittest discover -s tests -t assets": "must contain the start directory",
            "python3 -m unittest discover -s tests -p -v": "must be non-empty, non-option, and path-free",
            "python3 -m unittest discover -s tests -p ''": "must be non-empty, non-option, and path-free",
            "python3 -m unittest discover -s assets -t .": "not importable below top level",
            "python3 -m unittest discover -s tests -p 'definitely-no-match-*.py'": "matches no local test files",
            "python3 -m unittest tests.test_traceability --definitely-invalid": "unsupported unittest option",
            "python3 -m unittest tests..test_traceability": "malformed unittest module",
            "python3 scripts/validate_skill.py --root ../": "unvalidated arguments",
        }
        for command, expected in invalid_commands.items():
            with self.subTest(command=command), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/requirements.json"
                ledger = json.loads(path.read_text(encoding="utf-8"))
                ledger["requirements"][0]["checks"] = [
                    {"type": "command", "target": command}
                ]
                write_json(path, ledger)
                report = traceability_check.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertIn(expected, report.render())

    def test_command_check_rejects_nonimportable_discovery_start(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            nonpackage = root / "nonpkg"
            nonpackage.mkdir()
            (nonpackage / "test_ok.py").write_text(
                "import unittest\n\nclass Ok(unittest.TestCase):\n    pass\n",
                encoding="utf-8",
            )
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"] = [
                {
                    "type": "command",
                    "target": "python3 -m unittest discover -s nonpkg -t .",
                }
            ]
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertIn("not importable below top level", report.render())

    def test_free_text_review_without_a_typed_record_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["checks"][0]["target"] = "arbitrary-unperformed-review"
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW_TARGET" for item in report.findings))

    def test_review_is_invalidated_when_covered_evidence_changes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            with (root / "SKILL.md").open("a", encoding="utf-8") as handle:
                handle.write("\nChanged after review.\n")
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW_STALE" for item in report.findings))

    def test_self_review_cannot_satisfy_independent_review_check(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/reviews.jsonl"
            records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            records[0]["independence"] = "SELF"
            path.write_text("".join(json.dumps(record) + "\n" for record in records), encoding="utf-8")
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW" for item in report.findings))

    def test_review_fingerprint_includes_requirement_semantics(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/requirements.json"
            ledger = json.loads(path.read_text(encoding="utf-8"))
            ledger["requirements"][0]["description"] += " Materially changed after review."
            write_json(path, ledger)
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW_STALE" for item in report.findings))

    def test_old_pass_superseded_by_failure_cannot_satisfy_review(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/reviews.jsonl"
            records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            prior = records[0]
            later = dict(prior)
            later.update({
                "record_id": "REVREC-R01-002",
                "timestamp": "2026-08-21T14:00:00+00:00",
                "observed_at": "2026-08-21T13:59:00+00:00",
                "result": "FAIL",
                "freshness": "CURRENT",
                "supersedes": prior["record_id"],
            })
            records.append(later)
            path.write_text(
                "".join(json.dumps(record) + "\n" for record in records),
                encoding="utf-8",
            )
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW" for item in report.findings))

    def test_failure_in_a_new_review_stream_still_invalidates_subject_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/reviews.jsonl"
            records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            prior = records[0]
            later = dict(prior)
            later.update({
                "record_id": "REVREC-R01-FAIL-NEWSTREAM",
                "review_id": "REVIEW-R01-REAUDIT",
                "timestamp": "2026-08-21T14:00:00+00:00",
                "observed_at": "2026-08-21T13:59:00+00:00",
                "result": "FAIL",
                "freshness": "CURRENT",
                "supersedes": None,
            })
            records.append(later)
            path.write_text(
                "".join(json.dumps(record) + "\n" for record in records),
                encoding="utf-8",
            )
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "TRACE_REVIEW" for item in report.findings))

    def test_review_evidence_fragment_must_resolve(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/reviews.jsonl"
            records = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            records[0]["evidence_refs"] = ["SKILL.md#does-not-exist"]
            path.write_text(
                "".join(json.dumps(record) + "\n" for record in records),
                encoding="utf-8",
            )
            report = traceability_check.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "TRACE_REVIEW_EVIDENCE" for item in report.findings),
                report.render(),
            )


if __name__ == "__main__":
    unittest.main()
