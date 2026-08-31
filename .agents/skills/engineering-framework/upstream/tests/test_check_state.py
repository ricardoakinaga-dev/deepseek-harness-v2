from __future__ import annotations

from copy import deepcopy
from datetime import timedelta
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from scripts import check_state
from tests.support import copy_fixture, make_valid_root, write_json


def canonical_criteria(root: Path, gate_id: str) -> list[dict[str, object]]:
    contracts = check_state.load_contracts(root)
    evidence_refs = (
        [".agent/verification.jsonl#VER-001"]
        if gate_id in {"VERIFIED", "RELEASE_READY"}
        else ["references/contracts.json"]
    )
    return [
        {
            "id": identifier,
            "description": f"Canonical {gate_id} criterion {identifier}",
            "required": True,
            "status": "PASS",
            "evidence_refs": evidence_refs,
            "confidence": "HIGH",
            "limitations": "No limitations observed in the isolated contract fixture.",
        }
        for identifier in contracts["gate_required_criteria"][gate_id]
    ]


def confirm_authority(
    root: Path,
    gate: dict,
    *,
    actor: str = "Release authority",
    decision: str = "Approved the governed gate scope",
) -> None:
    gate["authority"].update({
        "required": True,
        "state": "CONFIRMED",
        "actor": actor,
        "scope": gate["scope"],
        "decision": decision,
        "evidence_ref": ".agent/authority.jsonl#AUTH-001",
    })
    record = {
        "id": "AUTH-001",
        "timestamp": "2026-08-21T11:30:00+00:00",
        "actor": actor,
        "scope": gate["scope"],
        "scope_ref": gate["scope_ref"],
        "subject_type": "GATE",
        "subject_id": gate["record_id"],
        "decision": decision,
        "status": "CONFIRMED",
        "evidence": "Recorded explicit authority decision for this isolated fixture",
        "limitations": "Synthetic unit-test authority record only",
        "expires_at": None,
    }
    (root / ".agent/authority.jsonl").write_text(json.dumps(record) + "\n", encoding="utf-8")


def confirm_override_authority(root: Path, gate: dict) -> None:
    override = gate["override"]
    authority = override["authority"]
    authority.update({
        "required": True,
        "state": "CONFIRMED",
        "actor": "Override authority",
        "scope": override["scope"],
        "decision": "Approved only the bounded reduced entry path",
        "evidence_ref": ".agent/authority.jsonl#AUTH-OVERRIDE",
    })
    record = {
        "id": "AUTH-OVERRIDE",
        "timestamp": "2026-08-21T11:30:00+00:00",
        "actor": authority["actor"],
        "scope": override["scope"],
        "scope_ref": override["scope_ref"],
        "subject_type": "OVERRIDE",
        "subject_id": override["override_id"],
        "decision": authority["decision"],
        "status": "CONFIRMED",
        "evidence": "Explicit fixture authority for the time-limited reduced path",
        "limitations": "Synthetic unit-test approval only",
        "expires_at": "2026-08-21T14:00:00+00:00",
    }
    (root / ".agent/authority.jsonl").write_text(json.dumps(record) + "\n", encoding="utf-8")


def bind_gate_event(
    root: Path,
    source: str,
    gate: dict,
    *,
    event_id: str = "EVT-GATE",
    recovery: bool = False,
    task: str | None = None,
) -> None:
    gate_time = check_state.parse_iso8601(gate["timestamp"])
    assert gate_time is not None
    timestamp = (gate_time + timedelta(seconds=1)).isoformat()
    event = {
        "event_id": event_id,
        "timestamp": timestamp,
        "type": "RECOVERY" if recovery else (
            "GATE_PASSED"
            if gate["decision"] in {"PASS", "PASS_WITH_CONDITIONS"}
            else "GATE_REQUESTED" if gate["decision"] == "PENDING" else "GATE_FAILED"
        ),
        "task": task or gate.get("scope_ref"),
        "action": "Bound the canonical gate record to the execution history",
        "result": "PASS" if gate["decision"] in {"PASS", "PASS_WITH_CONDITIONS"} else gate["decision"],
        "verification": f"{source}#{gate['record_id']}",
        "decision": "Reconcile the exact gate identity",
        "next_state": "Continue from the governed gate decision",
        "gate_ref": source,
        "gate_record_id": gate["record_id"],
        "gate_decision": gate["decision"],
        "gate_fingerprint": check_state.gate_fingerprint(gate),
    }
    if recovery:
        event["prehistory_state"] = "UNKNOWN"
    log_path = root / ".agent/execution-log.jsonl"
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event) + "\n")
    state_path = root / ".agent/state.json"
    state = json.loads(state_path.read_text(encoding="utf-8"))
    state.update({"last_event_id": event_id, "updated_at": timestamp})
    write_json(state_path, state)


def bind_override_event(
    root: Path,
    source: str,
    gate: dict,
    *,
    event_id: str = "EVT-OVERRIDE",
) -> None:
    override = gate["override"]
    gate_time = check_state.parse_iso8601(gate["timestamp"])
    assert gate_time is not None
    timestamp = (gate_time + timedelta(seconds=2)).isoformat()
    event = {
        "event_id": event_id,
        "timestamp": timestamp,
        "type": "OVERRIDE",
        "task": gate["scope_ref"],
        "action": "Activated the bounded override with compensating controls",
        "result": "PASS",
        "verification": f"{source}#{gate['record_id']} override {override['override_id']}",
        "decision": "Use the reduced path within its recorded scope and expiry",
        "next_state": "Continue under the active override",
        "gate_ref": source,
        "gate_record_id": gate["record_id"],
        "gate_decision": gate["decision"],
        "gate_fingerprint": check_state.gate_fingerprint(gate),
        "override_id": override["override_id"],
        "override_fingerprint": check_state.override_fingerprint(override),
    }
    with (root / ".agent/execution-log.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event) + "\n")
    state_path = root / ".agent/state.json"
    state = json.loads(state_path.read_text(encoding="utf-8"))
    state.update({"last_event_id": event_id, "updated_at": timestamp})
    write_json(state_path, state)


class CheckStateTests(unittest.TestCase):
    def test_valid_canonical_state_passes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_corrupt_state_fails_without_rewrite(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            copy_fixture("state/corrupt-state.json", root / ".agent/state.json")
            before = (root / ".agent/state.json").read_bytes()
            report = check_state.check(root)
            after = (root / ".agent/state.json").read_bytes()
            self.assertEqual("FAIL", report.result)
            self.assertEqual(before, after)

    def test_unknown_state_and_backlog_schema_versions_fail_closed(self) -> None:
        for relative, code in (
            (".agent/state.json", "STATE_SCHEMA"),
            (".agent/backlog.json", "BACKLOG_SCHEMA"),
        ):
            for version in (0, 2, 999, True):
                with self.subTest(path=relative, version=version), tempfile.TemporaryDirectory() as directory:
                    root = make_valid_root(Path(directory))
                    path = root / relative
                    payload = json.loads(path.read_text(encoding="utf-8"))
                    payload["schema_version"] = version
                    write_json(path, payload)
                    report = check_state.check(root)
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(any(item.code == code for item in report.findings), report.render())

    def test_arbitrary_verification_result_and_fake_pass_fail(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            bad_record = {
                "id": "VER-BAD",
                "timestamp": "2026-08-21T12:00:00+00:00",
                "scope": "fixture",
                "procedure": "NOT_RUN",
                "procedure_status": "NOT_EXECUTED",
                "evidence_kind": "PREDICTION",
                "environment": "local",
                "result": "SUCCESSISH",
                "exit_status": 0,
                "evidence": "prediction only",
                "artifacts": [],
                "limitations": "none",
                "observed_at": "2026-08-21T12:00:00+00:00",
                "freshness": "CURRENT"
            }
            (root / ".agent/verification.jsonl").write_text(json.dumps(bad_record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "VERIFY_RESULT" for item in report.findings))

    def test_manual_pass_may_use_null_exit_status_but_string_is_invalid(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / ".agent/verification.jsonl"
            record = json.loads(path.read_text(encoding="utf-8").splitlines()[0])
            record.update({
                "procedure": "Manually inspect the rendered isolated artifact",
                "evidence_kind": "MANUAL_OBSERVATION",
                "result": "PASS",
                "exit_status": None,
                "evidence": "Observed expected heading and content in the fixture"
            })
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())
            record["exit_status"] = "0"
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "VERIFY_EXIT_STATUS" for item in report.findings))

    def test_command_pass_requires_explicit_zero_exit_status(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / ".agent/verification.jsonl"
            record = json.loads(path.read_text(encoding="utf-8").splitlines()[0])
            self.assertEqual("COMMAND", record["evidence_kind"])
            record["exit_status"] = None
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "VERIFY_PASS_CLAIM" for item in report.findings))

    def test_invalid_declared_backlog_transition_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
            event["status_from"] = "TODO"
            event["status_to"] = "DONE"
            log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "LOG_TRANSITION" for item in report.findings))

    def test_invalid_lifecycle_transition_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
            event["lifecycle_from"] = "DISCOVERY"
            event["lifecycle_to"] = "BUILD"
            log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "LOG_LIFECYCLE_TRANSITION" for item in report.findings))

    def test_required_failed_criterion_cannot_receive_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            gate["criteria"][0]["status"] = "FAIL"
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "GATE_REQUIRED_FAILURE" for item in report.findings))

    def test_invalid_authority_condition_and_override_fail(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            gate["authority"].update({"required": True, "state": "CONFIRMED", "actor": "TBD", "evidence_ref": "PENDING"})
            gate["decision"] = "PASS_WITH_CONDITIONS"
            gate["conditions"] = [{"id": "COND-BAD", "description": "Missing most contract fields", "status": "OPEN"}]
            gate["override"] = {"override_id": "OVR-BAD", "status": "ACTIVE", "type": "MIGRATION"}
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result)
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue({"GATE_AUTHORITY", "GATE_CONDITION", "GATE_OVERRIDE"}.issubset(codes))

    def test_unreferenced_authority_ledger_is_always_validated(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / ".agent/authority.jsonl"
            path.write_text(
                json.dumps({
                    "id": "AUTH-FABRICATED",
                    "timestamp": "2026-08-21T11:30:00+00:00",
                    "status": "CONFIRMED",
                }) + "\n",
                encoding="utf-8",
            )
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "AUTHORITY_LEDGER_FIELDS" for item in report.findings),
                report.render(),
            )

    def test_empty_or_well_formed_unreferenced_authority_ledger_passes(self) -> None:
        for case in ("empty", "valid"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / ".agent/authority.jsonl"
                if case == "empty":
                    path.write_text("", encoding="utf-8")
                else:
                    path.write_text(json.dumps({
                        "id": "AUTH-UNREFERENCED",
                        "timestamp": "2026-08-21T11:30:00+00:00",
                        "actor": "Independent release authority",
                        "scope": "A bounded future gate",
                        "scope_ref": "TASK-001",
                        "subject_type": "GATE",
                        "subject_id": "GATE-FUTURE",
                        "decision": "Approval recorded but not yet consumed",
                        "status": "CONFIRMED",
                        "evidence": "Explicit fixture decision",
                        "limitations": "Not yet referenced by a gate",
                        "expires_at": "2026-08-21T13:00:00+00:00",
                    }) + "\n", encoding="utf-8")
                report = check_state.check(root)
                self.assertNotEqual("FAIL", report.result, report.render())

    def test_open_condition_requires_real_boolean_non_blocking(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            gate["decision"] = "PASS_WITH_CONDITIONS"
            gate["conditions"] = [{
                "id": "COND-001",
                "description": "A bounded follow-up remains after this transition.",
                "non_blocking": "true",
                "impact": "No effect on current correctness; required before release.",
                "owner": "fixture owner",
                "due_or_trigger": "Before RELEASE_READY",
                "due_at": "2026-08-22T12:00:00+00:00",
                "verification_method": "Run the recorded follow-up check.",
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "LOW",
                "authority_state": "NOT_REQUIRED"
            }]
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "GATE_CONDITION" and "boolean" in item.message for item in report.findings))

    def test_condition_cannot_forge_confirmed_authority(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["decision"] = "PASS_WITH_CONDITIONS"
            gate["conditions"] = [{
                "id": "COND-APPROVAL",
                "description": "Claim that a human approved the follow-up.",
                "non_blocking": True,
                "impact": "Low impact follow-up.",
                "owner": "fixture owner",
                "due_or_trigger": "Before release",
                "due_at": "2026-08-22T12:00:00+00:00",
                "verification_method": "Inspect the authority record.",
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "LOW",
                "authority_state": "CONFIRMED",
            }]
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_CONDITION_AUTHORITY" for item in report.findings),
                report.render(),
            )

            denied = deepcopy(gate)
            denied["conditions"][0]["authority_state"] = "DENIED"
            report = check_state.Report()
            check_state.validate_gate_record(
                denied, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_CONDITION_AUTHORITY" for item in report.findings),
                report.render(),
            )

            confirm_authority(root, gate)
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_closed_conditions_require_evidence_and_cannot_hide_expiry(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            base = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            condition = {
                "id": "COND-CLOSED",
                "description": "A previously open release condition.",
                "non_blocking": True,
                "impact": "Must be resolved before this PASS.",
                "owner": "fixture owner",
                "due_or_trigger": "Before this gate",
                "due_at": None,
                "verification_method": "Inspect canonical contract evidence.",
                "evidence_refs": [],
                "status": "SATISFIED",
                "residual_risk": "LOW",
                "authority_state": "NOT_REQUIRED",
            }

            missing_evidence = deepcopy(base)
            missing_evidence["conditions"] = [deepcopy(condition)]
            report = check_state.Report()
            check_state.validate_gate_record(
                missing_evidence, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_CONDITION_EVIDENCE" for item in report.findings))

            for status in ("EXPIRED", "CANCELLED"):
                with self.subTest(status=status):
                    invalid = deepcopy(base)
                    invalid_condition = deepcopy(condition)
                    invalid_condition.update({
                        "status": status,
                        "authority_state": "PENDING",
                    })
                    invalid["conditions"] = [invalid_condition]
                    report = check_state.Report()
                    check_state.validate_gate_record(
                        invalid, check_state.load_contracts(root), report, root=root
                    )
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(
                        any(item.code == "GATE_CONDITION_INVARIANT" for item in report.findings),
                        report.render(),
                    )

            satisfied = deepcopy(base)
            condition["evidence_refs"] = ["references/contracts.json"]
            satisfied["conditions"] = [condition]
            report = check_state.Report()
            check_state.validate_gate_record(
                satisfied, check_state.load_contracts(root), report, root=root
            )
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_high_risk_conditional_pass_requires_confirmed_authority(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            gate["gate_id"] = "RELEASE_READY"
            gate["decision"] = "PASS_WITH_CONDITIONS"
            gate["residual_risk"] = "HIGH"
            gate["conditions"] = [{
                "id": "COND-DELETE",
                "description": "Delete legacy data after the retention window.",
                "non_blocking": True,
                "impact": "Deferred cleanup only.",
                "owner": "release owner",
                "due_or_trigger": "After retention expires",
                "due_at": "2026-08-22T12:00:00+00:00",
                "verification_method": "Inspect the deletion audit record.",
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "LOW",
                "authority_state": "PENDING",
            }]
            gate["authority"].update({
                "required": False,
                "state": "PENDING",
                "actor": "deletion authority",
                "evidence_ref": "PENDING",
            })
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "GATE_AUTHORITY" for item in report.findings))

    def test_active_override_binds_risk_gates_controls_and_expiry(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            gate["override"] = {
                "override_id": "OVR-001",
                "type": "HOTFIX",
                "scope": "",
                "reduced_gates": ["NOT_A_GATE"],
                "reason": "",
                "risk_level": "SEVERE",
                "residual_risk": "ALMOST_LOW",
                "compensating_controls": [],
                "authority": {
                    "required": True,
                    "state": "PENDING",
                    "actor": "TBD",
                    "scope": "fixture",
                    "decision": "pending",
                    "evidence_ref": "PENDING",
                    "expires_or_revalidates": "pending"
                },
                "status": "ACTIVE",
                "expires_or_revalidates": "",
                "follow_up": [],
                "evidence_refs": []
            }
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result)
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue({"GATE_OVERRIDE", "GATE_OVERRIDE_ENUM", "GATE_AUTHORITY"}.issubset(codes))

    def test_valid_nested_gate_record_passes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_saved_gate_requires_a_concrete_revalidation_trigger(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["revalidation_triggers"] = []
            report = check_state.Report()
            check_state.validate_gate_record(gate, check_state.load_contracts(root), report, root=root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_REVALIDATION" for item in report.findings))

    def test_passing_gate_cannot_hide_blocking_gaps(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["gaps"] = ["Required migration rollback remains unverified and blocking"]
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_GAPS" for item in report.findings))

    def test_release_ready_requires_canonical_semantic_coverage(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["gate_id"] = "RELEASE_READY"
            gate["criteria"] = [{
                "id": "README-EXISTS",
                "description": "README exists but release behavior was not tested.",
                "required": True,
                "status": "PASS",
                "evidence_refs": ["README.md"],
                "confidence": "HIGH",
                "limitations": "Build, configuration, migration, deploy, observability, rollback, and authority were not tested.",
            }]
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_CRITERIA_COVERAGE" for item in report.findings),
                report.render(),
            )

            gate["criteria"] = canonical_criteria(root, "RELEASE_READY")
            gate["scope"] = "fixture construction"
            gate["authority"]["scope"] = "fixture construction"
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_release_ready_criteria_reject_normative_file_as_fake_execution_evidence(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "record_id": "FAKE-RELEASE",
                "gate_id": "RELEASE_READY",
                "scope": "production release",
                "criteria": [
                    {
                        "id": identifier,
                        "description": f"{identifier} passed",
                        "required": True,
                        "status": "PASS",
                        "evidence_refs": ["references/contracts.json"],
                        "confidence": "HIGH",
                        "limitations": "None observed",
                    }
                    for identifier in check_state.load_contracts(root)["gate_required_criteria"]["RELEASE_READY"]
                ],
                "evidence": ["references/contracts.json"],
            })
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_CRITERION_TYPED_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_prediction_stale_or_empty_scope_cannot_receive_verification_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / ".agent/verification.jsonl"
            record = json.loads(path.read_text(encoding="utf-8").splitlines()[0])
            record.update({
                "scope": "",
                "procedure": "Prediction that the command would pass",
                "procedure_status": "EXECUTED",
                "evidence_kind": "PREDICTION",
                "evidence": "Prediction only; no runtime observation",
                "freshness": "STALE",
                "result": "PASS",
            })
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue({"VERIFY_PASS_EVIDENCE_KIND", "VERIFY_PASS_FRESHNESS", "VERIFY_PASS_CLAIM"}.issubset(codes))

    def test_t3_build_implementation_requires_applicable_gate_record(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["engineering_tier"] = "T3_SYSTEM"
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "RECONCILE_GATE_REQUIRED" for item in report.findings))

    def test_referenced_blocked_entry_gate_governs_t2_and_risk_must_reconcile(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            source = ".agent/gates/implementation-blocked.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({"decision": "BLOCKED", "residual_risk": "HIGH"})
            gate["criteria"][0]["status"] = "NOT_EVALUATED"
            write_json(root / source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"engineering_tier": "T2_FEATURE", "risk_level": "LOW", "last_gate_record": source})
            write_json(state_path, state)
            bind_gate_event(root, source, gate, event_id="EVT-GATE-BLOCKED")

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"RECONCILE_GATE_DECISION", "RECONCILE_GATE_RISK"}.issubset(codes),
                report.render(),
            )

    def test_t2_pointer_cannot_hide_a_current_blocked_entry_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            fixture_path = Path(__file__).parent / "fixtures/gates/valid-gate.json"
            blocked = json.loads(fixture_path.read_text(encoding="utf-8"))
            blocked.update({"record_id": "GATE-IR-BLOCKED", "decision": "BLOCKED"})
            blocked["criteria"][0]["status"] = "NOT_EVALUATED"
            blocked_source = ".agent/gates/implementation-blocked.json"
            write_json(root / blocked_source, blocked)

            product = json.loads(fixture_path.read_text(encoding="utf-8"))
            product.update({
                "record_id": "GATE-PRODUCT-PASS",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
            })
            product_source = ".agent/gates/product-defined.json"
            write_json(root / product_source, product)

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"engineering_tier": "T2_FEATURE", "last_gate_record": product_source})
            write_json(state_path, state)
            bind_gate_event(root, blocked_source, blocked, event_id="EVT-IR-BLOCKED")
            bind_gate_event(root, product_source, product, event_id="EVT-PRODUCT-PASS")

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"RECONCILE_GATE_REQUIRED", "RECONCILE_GATE_DECISION"}.issubset(codes),
                report.render(),
            )

    def test_unbound_successor_cannot_retire_a_bound_blocked_entry_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            fixture_path = Path(__file__).parent / "fixtures/gates/valid-gate.json"
            blocked = json.loads(fixture_path.read_text(encoding="utf-8"))
            blocked.update({"record_id": "GATE-BLOCKED", "decision": "BLOCKED"})
            blocked["criteria"][0]["status"] = "NOT_EVALUATED"
            blocked_source = ".agent/gates/blocked.json"
            write_json(root / blocked_source, blocked)
            bind_gate_event(root, blocked_source, blocked, event_id="EVT-GATE-BLOCKED")

            inert = deepcopy(blocked)
            inert.update({
                "record_id": "GATE-INERT",
                "timestamp": "2026-08-21T12:05:00+00:00",
                "version": 2,
                "decision": "PASS",
                "criteria": canonical_criteria(root, "IMPLEMENTATION_READY"),
                "supersedes": "GATE-BLOCKED",
            })
            inert_source = ".agent/gates/inert-successor.json"
            write_json(root / inert_source, inert)

            product = json.loads(fixture_path.read_text(encoding="utf-8"))
            product.update({
                "record_id": "GATE-PRODUCT-PASS",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
            })
            product_source = ".agent/gates/product-defined.json"
            write_json(root / product_source, product)
            bind_gate_event(root, product_source, product, event_id="EVT-PRODUCT-PASS")

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"engineering_tier": "T2_FEATURE", "last_gate_record": product_source})
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"RECONCILE_GATE_REQUIRED", "RECONCILE_GATE_DECISION"}.issubset(codes),
                report.render(),
            )

    def test_recovered_blocked_entry_gate_remains_operational(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            fixture_path = Path(__file__).parent / "fixtures/gates/valid-gate.json"
            blocked = json.loads(fixture_path.read_text(encoding="utf-8"))
            blocked.update({"record_id": "GATE-RECOVERED-BLOCKED", "decision": "BLOCKED"})
            blocked["criteria"][0]["status"] = "NOT_EVALUATED"
            blocked_source = ".agent/gates/recovered-blocked.json"
            write_json(root / blocked_source, blocked)
            bind_gate_event(
                root,
                blocked_source,
                blocked,
                event_id="EVT-RECOVERED-BLOCKED",
                recovery=True,
            )

            product = json.loads(fixture_path.read_text(encoding="utf-8"))
            product.update({
                "record_id": "GATE-PRODUCT-PASS",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
            })
            product_source = ".agent/gates/product-defined.json"
            write_json(root / product_source, product)
            bind_gate_event(root, product_source, product, event_id="EVT-PRODUCT-PASS")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"engineering_tier": "T2_FEATURE", "last_gate_record": product_source})
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"RECONCILE_GATE_REQUIRED", "RECONCILE_GATE_DECISION"}.issubset(codes),
                report.render(),
            )

    def test_material_activity_stage_mismatches_cannot_bypass_controls(self) -> None:
        cases = (
            ("SPEC", "IMPLEMENT"),
            ("AUDIT", "IMPLEMENT"),
            ("DISCOVERY", "RUN"),
            ("PRD", "OPERATE"),
        )
        for stage, activity in cases:
            with self.subTest(stage=stage, activity=activity), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "engineering_tier": "T3_SYSTEM",
                    "lifecycle_stage": stage,
                    "active_activity": activity,
                })
                write_json(state_path, state)
                backlog_path = root / ".agent/backlog.json"
                backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
                backlog["items"][0]["stage"] = stage
                write_json(backlog_path, backlog)
                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == "STATE_ACTIVITY_STAGE" for item in report.findings))
                if activity == "IMPLEMENT":
                    self.assertTrue(any(item.code == "RECONCILE_GATE_REQUIRED" for item in report.findings))

    def test_risk_and_blast_radius_impose_canonical_tier_floor(self) -> None:
        cases = (
            ({"engineering_tier": "T0_MICRO", "risk_level": "HIGH"}, "risk_level=HIGH"),
            ({"engineering_tier": "T2_FEATURE", "risk_level": "CRITICAL"}, "risk_level=CRITICAL"),
            ({"engineering_tier": "T0_MICRO", "blast_radius": "CROSS_SYSTEM"}, "blast_radius=CROSS_SYSTEM"),
            ({"engineering_tier": "T2_FEATURE", "blast_radius": "SYSTEM"}, "blast_radius=SYSTEM"),
        )
        for update, expected in cases:
            with self.subTest(update=update), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update(update)
                write_json(state_path, state)
                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "STATE_TIER_FLOOR" and expected in item.message for item in report.findings),
                    report.render(),
                )

    def test_unknown_runtime_axes_are_representable_but_fail_safe(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            state = json.loads((root / ".agent/state.json").read_text(encoding="utf-8"))
            state.update({
                "lifecycle_stage": "UNKNOWN",
                "active_activity": "INSPECT",
                "engineering_tier": "UNKNOWN",
                "risk_level": "UNKNOWN",
                "blast_radius": "UNKNOWN",
                "status": "UNKNOWN",
                "active_task": None,
            })
            report = check_state.Report()
            check_state._check_state(root, state, contracts, report)
            self.assertNotEqual("FAIL", report.result, report.render())

            write_json(root / ".agent/state.json", state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["status"] = "UNKNOWN"
            write_json(backlog_path, backlog)
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

            shallow = dict(state)
            shallow.update({"engineering_tier": "T0_MICRO", "active_activity": "PLAN"})
            report = check_state.Report()
            check_state._check_state(root, shallow, contracts, report)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "STATE_TIER_FLOOR" for item in report.findings))

            material = dict(state)
            material["active_activity"] = "IMPLEMENT"
            report = check_state.Report()
            check_state._check_state(root, material, contracts, report)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "STATE_UNKNOWN_CLASSIFICATION" for item in report.findings))

    def test_unknown_profile_or_primary_mode_blocks_material_runtime_activity(self) -> None:
        for field in ("project_profile", "work_mode"):
            with self.subTest(field=field), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                source = ".agent/gates/implementation-ready.json"
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                write_json(root / source, gate)
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "engineering_tier": "T3_SYSTEM",
                    "last_gate_record": source,
                    field: "UNKNOWN",
                })
                write_json(state_path, state)
                bind_gate_event(root, source, gate)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "STATE_UNKNOWN_CLASSIFICATION" for item in report.findings),
                    report.render(),
                )

    def test_t3_build_implementation_accepts_current_passing_gate_record(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["engineering_tier"] = "T3_SYSTEM"
            state["last_gate_record"] = ".agent/gates/implementation-ready.json"
            write_json(state_path, state)
            gate = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            write_json(root / state["last_gate_record"], gate)
            bind_gate_event(root, state["last_gate_record"], gate)
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_referenced_gate_requires_exact_event_or_explicit_unknown_prehistory_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            source = ".agent/gates/implementation-ready.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            write_json(root / source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"last_gate_record": source, "updated_at": "2026-08-21T12:00:01+00:00"})
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "RECONCILE_GATE_EVENT" for item in report.findings))

            bind_gate_event(root, source, gate, recovery=True)
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_reopened_gate_cannot_continue_governing_and_reopen_requires_binding(self) -> None:
        for case, expected in (
            ("bound", "RECONCILE_GATE_REOPENED"),
            ("unbound", "LOG_GATE_BINDING"),
        ):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                source = ".agent/gates/implementation-ready.json"
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                write_json(root / source, gate)
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({"engineering_tier": "T3_SYSTEM", "last_gate_record": source})
                write_json(state_path, state)
                bind_gate_event(root, source, gate, event_id="EVT-GATE-PASS")
                reopen = {
                    "event_id": "EVT-GATE-REOPEN",
                    "timestamp": "2026-08-21T12:00:02+00:00",
                    "type": "GATE_REOPENED",
                    "task": "TASK-001",
                    "action": "Reopened the gate after a material specification change",
                    "result": "PASS",
                    "verification": "The prior decision is no longer current",
                    "decision": "Require a superseding gate decision",
                    "next_state": "SPEC",
                }
                if case == "bound":
                    reopen.update({
                        "gate_ref": source,
                        "gate_record_id": gate["record_id"],
                        "gate_decision": gate["decision"],
                        "gate_fingerprint": check_state.gate_fingerprint(gate),
                    })
                with (root / ".agent/execution-log.jsonl").open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(reopen) + "\n")
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({"last_event_id": reopen["event_id"], "updated_at": reopen["timestamp"]})
                write_json(state_path, state)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == expected for item in report.findings), report.render())

    def test_reopen_before_original_binding_still_requires_a_successor(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            source = ".agent/gates/implementation-ready.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            write_json(root / source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"engineering_tier": "T3_SYSTEM", "last_gate_record": source})
            write_json(state_path, state)
            binding = {
                "task": gate["scope_ref"],
                "action": "Bind the exact gate identity",
                "result": "PASS",
                "verification": f"{source}#{gate['record_id']}",
                "decision": "Record the gate lifecycle fact",
                "next_state": "Require a successor after reopen",
                "gate_ref": source,
                "gate_record_id": gate["record_id"],
                "gate_decision": gate["decision"],
                "gate_fingerprint": check_state.gate_fingerprint(gate),
            }
            reopen = {
                **binding,
                "event_id": "EVT-REOPEN-EARLY",
                "timestamp": "2026-08-21T12:00:00.500000+00:00",
                "type": "GATE_REOPENED",
            }
            decision = {
                **binding,
                "event_id": "EVT-ORIGINAL-BINDING-LATE",
                "timestamp": "2026-08-21T12:00:01+00:00",
                "type": "GATE_PASSED",
            }
            with (root / ".agent/execution-log.jsonl").open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(reopen) + "\n")
                handle.write(json.dumps(decision) + "\n")
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"last_event_id": decision["event_id"], "updated_at": decision["timestamp"]})
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_REOPENED" for item in report.findings),
                report.render(),
            )

    def test_noncurrent_reopened_gate_still_requires_superseding_decision(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            source = ".agent/gates/orphan-reopen.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            write_json(root / source, gate)
            bind_gate_event(root, source, gate, event_id="EVT-ORPHAN-PASS")
            reopen = {
                "event_id": "EVT-ORPHAN-REOPEN",
                "timestamp": "2026-08-21T12:00:02+00:00",
                "type": "GATE_REOPENED",
                "task": "TASK-001",
                "action": "Reopened a gate that is no longer the runtime pointer",
                "result": "PASS",
                "verification": "Material decision invalidated",
                "decision": "Require a superseding gate decision",
                "next_state": "SPEC",
                "gate_ref": source,
                "gate_record_id": gate["record_id"],
                "gate_decision": gate["decision"],
                "gate_fingerprint": check_state.gate_fingerprint(gate),
            }
            with (root / ".agent/execution-log.jsonl").open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(reopen) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "last_gate_record": None,
                "last_event_id": reopen["event_id"],
                "updated_at": reopen["timestamp"],
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_REOPENED" for item in report.findings),
                report.render(),
            )

    def test_gate_event_result_must_agree_with_bound_decision(self) -> None:
        for decision, bad_result in (("PASS", "FAIL"), ("BLOCKED", "PASS")):
            with self.subTest(decision=decision), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                source = ".agent/gates/result-coherence.json"
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                if decision == "BLOCKED":
                    gate.update({"decision": "BLOCKED", "gaps": ["Required evidence is absent"]})
                    gate["criteria"][0].update({
                        "status": "NOT_EVALUATED",
                        "limitations": "Blocked pending required evidence",
                    })
                write_json(root / source, gate)
                bind_gate_event(root, source, gate, event_id="EVT-RESULT")
                log_path = root / ".agent/execution-log.jsonl"
                events = [json.loads(line) for line in log_path.read_text(encoding="utf-8").splitlines()]
                events[-1]["result"] = bad_result
                log_path.write_text(
                    "".join(json.dumps(event) + "\n" for event in events), encoding="utf-8"
                )
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state["last_gate_record"] = source
                write_json(state_path, state)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "RECONCILE_GATE_EVENT_RESULT" for item in report.findings),
                    report.render(),
                )

    def test_change_after_observation_but_before_verification_record_invalidates_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            verification_path = root / ".agent/verification.jsonl"
            record = json.loads(verification_path.read_text(encoding="utf-8"))
            record.update({
                "timestamp": "2026-08-21T12:10:00+00:00",
                "observed_at": "2026-08-21T12:00:00+00:00",
                "scope": "fixture construction",
            })
            verification_path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            log_path = root / ".agent/execution-log.jsonl"
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({
                    "event_id": "EVT-MUTATED",
                    "timestamp": "2026-08-21T12:05:00+00:00",
                    "type": "CHECKPOINT",
                    "task": "TASK-001",
                    "action": "Changed the artifact after it was observed",
                    "result": "PASS",
                    "verification": "The older observation no longer represents the artifact",
                    "decision": "Require a new observation",
                    "next_state": "VERIFY",
                }) + "\n")
            source = ".agent/gates/verified.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T12:20:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            gate["authority"]["scope"] = "fixture construction"
            write_json(root / source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"verification_state": "PASS", "last_gate_record": source})
            write_json(state_path, state)
            bind_gate_event(root, source, gate)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"GATE_CRITERION_TYPED_EVIDENCE", "RECONCILE_VERIFICATION_EVIDENCE"}.issubset(codes),
                report.render(),
            )

    def test_t3_stage_entry_rejects_unrelated_gate_scope_ref(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "last_gate_record": ".agent/gates/unrelated.json",
            })
            write_json(state_path, state)
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({"scope": "different project", "scope_ref": "OTHER-TASK"})
            gate["authority"]["scope"] = "different project"
            write_json(root / state["last_gate_record"], gate)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "RECONCILE_GATE_SCOPE" for item in report.findings))

    def test_reopened_gate_requires_explicit_linear_supersession(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            first = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            second = dict(first)
            second.update({
                "record_id": "GATE-002",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "version": 2,
                "supersedes": None,
            })
            write_json(root / ".agent/gates/first.json", first)
            write_json(root / ".agent/gates/second.json", second)
            bind_gate_event(root, ".agent/gates/first.json", first, event_id="EVT-GATE-FIRST")
            bind_gate_event(root, ".agent/gates/second.json", second, event_id="EVT-GATE-SECOND")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["updated_at"] = "2026-08-21T13:00:01+00:00"
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "GATE_HISTORY_REOPEN" for item in report.findings))

    def test_changed_scope_wording_cannot_bypass_stable_scope_ref_history(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            first = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            first["scope"] = "TASK-001 initial wording"
            first["authority"]["scope"] = first["scope"]
            second = deepcopy(first)
            second.update({
                "record_id": "GATE-002",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "scope": "TASK-001 changed wording",
                "version": 2,
                "supersedes": None,
            })
            second["authority"]["scope"] = second["scope"]
            write_json(root / ".agent/gates/first.json", first)
            write_json(root / ".agent/gates/second.json", second)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_HISTORY_REOPEN" for item in report.findings))

    def test_valid_gate_supersession_chain_passes_and_old_state_pointer_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            first = json.loads((Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8"))
            second = dict(first)
            second.update({
                "record_id": "GATE-002",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "version": 2,
                "supersedes": "GATE-001",
            })
            write_json(root / ".agent/gates/first.json", first)
            write_json(root / ".agent/gates/second.json", second)
            bind_gate_event(root, ".agent/gates/first.json", first, event_id="EVT-GATE-FIRST")
            bind_gate_event(root, ".agent/gates/second.json", second, event_id="EVT-GATE-SECOND")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "updated_at": "2026-08-21T13:00:01+00:00",
                "last_gate_record": ".agent/gates/second.json",
            })
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["last_gate_record"] = ".agent/gates/first.json"
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_LATEST" for item in report.findings),
                report.render(),
            )

    def test_legacy_gate_migration_preserves_old_record_and_requires_superseding_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            old = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            old.pop("scope_ref")
            old["authority"]["scope"] = "legacy authority wording"
            current = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            current.update({
                "record_id": "GATE-002",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "version": 2,
                "supersedes": old["record_id"],
            })
            old_source = ".agent/gates/legacy.json"
            current_source = ".agent/gates/current.json"
            write_json(root / old_source, old)
            write_json(root / current_source, current)
            bind_gate_event(root, old_source, old, event_id="EVT-LEGACY", recovery=True, task="TASK-001")
            reopen = {
                "event_id": "EVT-LEGACY-REOPEN",
                "timestamp": "2026-08-21T12:05:00+00:00",
                "type": "GATE_REOPENED",
                "task": "TASK-001",
                "action": "Reopened the recovered legacy decision before supersession",
                "result": "PASS",
                "verification": f"{old_source}#{old['record_id']}",
                "decision": "Require a later canonical superseding decision",
                "next_state": "SPEC",
                "gate_ref": old_source,
                "gate_record_id": old["record_id"],
                "gate_decision": old["decision"],
                "gate_fingerprint": check_state.gate_fingerprint(old),
            }
            with (root / ".agent/execution-log.jsonl").open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(reopen) + "\n")
            bind_gate_event(root, current_source, current, event_id="EVT-CURRENT")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["last_gate_record"] = current_source
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_gate_pointer_always_binds_active_task_even_outside_entry_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            other = deepcopy(backlog["items"][0])
            other.update({"id": "TASK-OTHER", "status": "TODO"})
            backlog["items"].append(other)
            write_json(backlog_path, backlog)
            source = ".agent/gates/other.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["scope_ref"] = "TASK-OTHER"
            write_json(root / source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "lifecycle_stage": "SPEC",
                "active_activity": "REVIEW",
                "last_gate_record": source,
            })
            write_json(state_path, state)
            bind_gate_event(root, source, gate)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "RECONCILE_GATE_SCOPE" for item in report.findings))

    def test_stale_state_pointer_fails_reconciliation(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["last_event_id"] = "EVT-MISSING"
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "RECONCILE_LAST_EVENT" for item in report.findings))

    def test_state_timestamp_must_cover_log_tail_and_referenced_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
            event.update({"event_id": "EVT-002", "timestamp": "2026-08-21T14:00:00+00:00"})
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(event) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"last_event_id": "EVT-002", "updated_at": "2026-08-21T13:00:00+00:00"})
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "RECONCILE_STATE_ORDER" for item in report.findings))

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "last_gate_record": ".agent/gates/implementation-ready.json",
                "updated_at": "2026-08-21T12:00:00+00:00",
            })
            write_json(state_path, state)
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["timestamp"] = "2026-08-21T13:00:00+00:00"
            write_json(root / state["last_gate_record"], gate)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "RECONCILE_GATE_ORDER" for item in report.findings))

    def test_done_verification_is_invalidated_by_later_task_change(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0].update({
                "status": "DONE",
                "evidence_refs": [".agent/verification.jsonl#VER-001"],
            })
            write_json(backlog_path, backlog)

            event = {
                "event_id": "EVT-002",
                "timestamp": "2026-08-21T14:00:00+00:00",
                "type": "CHECKPOINT",
                "task": "TASK-001",
                "action": "Changed implementation after the cited verification",
                "result": "PASS",
                "verification": "Change recorded; verification not rerun",
                "decision": "Reverify before completion",
                "next_state": "DONE",
            }
            log_path = root / ".agent/execution-log.jsonl"
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(event) + "\n")

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "active_task": None,
                "status": "DONE",
                "last_event_id": "EVT-002",
                "updated_at": "2026-08-21T15:00:00+00:00",
            })
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_FRESHNESS" for item in report.findings),
                report.render(),
            )

    def test_done_fails_closed_on_same_timestamp_later_failure(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0].update({
                "status": "DONE",
                "evidence_refs": [".agent/verification.jsonl#VER-001"],
            })
            write_json(backlog_path, backlog)
            log_path = root / ".agent/execution-log.jsonl"
            events = (
                {
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T11:59:59+00:00",
                    "type": "CHECKPOINT",
                    "task": "TASK-001",
                    "action": "Moved the task to verification",
                    "result": "PASS",
                    "verification": "Verification will run next",
                    "decision": "Verify",
                    "next_state": "VERIFY",
                    "status_from": "IN_PROGRESS",
                    "status_to": "VERIFY",
                },
                {
                    "event_id": "EVT-003",
                    "timestamp": "2026-08-21T12:00:00+00:00",
                    "type": "FAILURE",
                    "task": "TASK-001",
                    "action": "Appended a failure at the PASS timestamp",
                    "result": "FAIL",
                    "verification": "Cross-ledger order is ambiguous",
                    "decision": "Fail closed",
                    "next_state": "VERIFY",
                },
                {
                    "event_id": "EVT-004",
                    "timestamp": "2026-08-21T12:01:00+00:00",
                    "type": "COMPLETE",
                    "task": "TASK-001",
                    "action": "Attempted to complete without re-verification",
                    "result": "PASS",
                    "verification": ".agent/verification.jsonl#VER-001",
                    "decision": "This completion must be rejected",
                    "next_state": "DONE",
                    "status_from": "VERIFY",
                    "status_to": "DONE",
                },
            )
            with log_path.open("a", encoding="utf-8") as handle:
                for event in events:
                    handle.write(json.dumps(event) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "active_task": None,
                "status": "DONE",
                "last_event_id": "EVT-004",
                "updated_at": "2026-08-21T12:01:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_FRESHNESS" for item in report.findings),
                report.render(),
            )

    def test_later_failed_review_test_or_release_invalidates_done(self) -> None:
        for event_type in ("REVIEW", "TEST", "RELEASE"):
            with self.subTest(event_type=event_type), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                backlog_path = root / ".agent/backlog.json"
                backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
                backlog["items"][0].update({
                    "status": "DONE",
                    "evidence_refs": [".agent/verification.jsonl#VER-001"],
                })
                write_json(backlog_path, backlog)

                event = {
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T14:00:00+00:00",
                    "type": event_type,
                    "task": "TASK-001",
                    "action": "Fresh check discovered a blocker",
                    "result": "FAIL",
                    "verification": "The cited PASS is no longer sufficient",
                    "decision": "Reopen and reverify",
                    "next_state": "DONE",
                }
                log_path = root / ".agent/execution-log.jsonl"
                with log_path.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(event) + "\n")

                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "active_task": None,
                    "status": "DONE",
                    "last_event_id": "EVT-002",
                    "updated_at": "2026-08-21T15:00:00+00:00",
                })
                write_json(state_path, state)
                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(
                        item.code == "RECONCILE_VERIFICATION_FRESHNESS"
                        for item in report.findings
                    ),
                    report.render(),
                )

    def test_gate_rejects_empty_criteria_dangling_evidence_and_fake_authority(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            valid = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            mutations = {
                "empty criterion id": lambda gate: gate["criteria"][0].update({"id": ""}),
                "empty criterion description": lambda gate: gate["criteria"][0].update({"description": "   "}),
                "empty criterion limitations": lambda gate: gate["criteria"][0].update({"limitations": ""}),
                "non-string criterion limitations": lambda gate: gate["criteria"][0].update({"limitations": {}}),
                "dangling criterion evidence": lambda gate: gate["criteria"][0].update(
                    {"evidence_refs": ["does/not/exist"]}
                ),
                "dangling gate evidence": lambda gate: gate.update({"evidence": ["does/not/exist"]}),
                "fabricated optional confirmation": lambda gate: gate["authority"].update(
                    {"required": False, "state": "CONFIRMED", "actor": "TBD", "evidence_ref": "NONE"}
                ),
                "required authority marked unnecessary": lambda gate: gate["authority"].update(
                    {"required": True, "state": "NOT_REQUIRED"}
                ),
            }
            for label, mutate in mutations.items():
                with self.subTest(case=label):
                    gate = deepcopy(valid)
                    mutate(gate)
                    report = check_state.Report()
                    check_state.validate_gate_record(gate, contracts, report, root=root)
                    self.assertEqual("FAIL", report.result, report.render())

    def test_active_override_rejects_ineligible_type_high_residual_risk_and_empty_follow_up(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            valid = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            valid_override = {
                "override_id": "OVR-001",
                "type": "HOTFIX",
                "scope": "isolated fixture",
                "scope_ref": "TASK-001",
                "reduced_gates": ["IMPLEMENTATION_READY"],
                "reason": "Urgent reversible correction",
                "risk_level": "LOW",
                "residual_risk": "LOW",
                "compensating_controls": ["Run focused regression"],
                "authority": deepcopy(valid["authority"]),
                "status": "ACTIVE",
                "expires_or_revalidates": "At the next release gate",
                "expires_at": "2026-08-22T12:00:00+00:00",
                "follow_up": ["Reopen RELEASE_READY"],
                "evidence_refs": [],
            }
            for label, mutation, expected_code in (
                ("feature label", {"type": "FEATURE"}, "GATE_OVERRIDE_TYPE"),
                ("critical residual", {"residual_risk": "CRITICAL"}, "GATE_OVERRIDE_RISK"),
                ("unknown residual", {"residual_risk": "UNKNOWN"}, "GATE_OVERRIDE_RISK"),
                ("unknown risk", {"risk_level": "UNKNOWN"}, "GATE_OVERRIDE_RISK"),
                ("empty follow-up", {"follow_up": []}, "GATE_OVERRIDE"),
                ("critical risk without authority", {"risk_level": "CRITICAL"}, "GATE_AUTHORITY"),
                ("disconnected gate", {"reduced_gates": ["RELEASE_READY"]}, "GATE_OVERRIDE_BINDING"),
                ("unrelated override scope", {"scope": "other system"}, "GATE_OVERRIDE_BINDING"),
            ):
                with self.subTest(case=label):
                    gate = deepcopy(valid)
                    gate["override"] = deepcopy(valid_override)
                    gate["override"].update(mutation)
                    report = check_state.Report()
                    check_state.validate_gate_record(gate, contracts, report, root=root)
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(any(item.code == expected_code for item in report.findings), report.render())

    def test_unknown_residual_risk_cannot_pass_a_gate_or_open_condition(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            valid = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate = deepcopy(valid)
            gate["residual_risk"] = "UNKNOWN"
            report = check_state.Report()
            check_state.validate_gate_record(gate, contracts, report, root=root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_RESIDUAL_RISK" for item in report.findings))

            conditional = deepcopy(valid)
            conditional["decision"] = "PASS_WITH_CONDITIONS"
            conditional["conditions"] = [{
                "id": "COND-UNKNOWN-RISK",
                "description": "A condition whose impact is not yet bounded",
                "non_blocking": True,
                "impact": "Unknown until risk analysis completes",
                "owner": "fixture owner",
                "due_or_trigger": "Before the next stage",
                "due_at": "2026-08-22T12:00:00+00:00",
                "verification_method": "Complete risk analysis",
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "UNKNOWN",
                "authority_state": "NOT_REQUIRED",
            }]
            report = check_state.Report()
            check_state.validate_gate_record(conditional, contracts, report, root=root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_CONDITION_RISK" for item in report.findings))

    def test_terminal_override_cannot_close_another_scope(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["override"] = {
                "override_id": "OVR-CROSS-SCOPE",
                "type": "HOTFIX",
                "scope": "unrelated scope",
                "scope_ref": "OTHER-TASK",
                "reduced_gates": [gate["gate_id"]],
                "reason": "Attempt to close another task's override.",
                "risk_level": "LOW",
                "residual_risk": "LOW",
                "compensating_controls": ["None applicable"],
                "authority": {
                    **deepcopy(gate["authority"]),
                    "scope": "unrelated scope",
                },
                "status": "SATISFIED",
                "expires_or_revalidates": "Purportedly closed",
                "expires_at": "2026-08-22T12:00:00+00:00",
                "follow_up": ["None"],
                "evidence_refs": ["references/contracts.json"],
            }
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_OVERRIDE_BINDING" for item in report.findings),
                report.render(),
            )

    def test_confirmed_authority_cannot_be_reused_across_gate_scope(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({"residual_risk": "HIGH"})
            gate["authority"].update({
                "required": True,
                "state": "CONFIRMED",
                "actor": "Alice",
                "scope": "unrelated system",
                "decision": "Approved only the unrelated system",
                "evidence_ref": "references/contracts.json",
            })
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "GATE_AUTHORITY_SCOPE" for item in report.findings))

    def test_confirmed_authority_rejects_arbitrary_existing_file_as_evidence(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["residual_risk"] = "HIGH"
            gate["authority"].update({
                "required": True,
                "state": "CONFIRMED",
                "actor": "Alice Example",
                "decision": "Approved this high-risk gate",
                "evidence_ref": "references/contracts.json",
            })
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_AUTHORITY_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_confirmed_authority_accepts_one_exact_typed_scope_bound_record(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["residual_risk"] = "HIGH"
            confirm_authority(root, gate, actor="Alice Example", decision="Approved this high-risk gate")
            report = check_state.Report()
            check_state.validate_gate_record(
                gate, check_state.load_contracts(root), report, root=root
            )
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_confirmed_authority_is_bound_to_one_gate_record(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            first = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            first["residual_risk"] = "HIGH"
            confirm_authority(root, first, actor="Alice Example")
            first_report = check_state.Report()
            check_state.validate_gate_record(
                first, check_state.load_contracts(root), first_report, root=root
            )
            self.assertNotEqual("FAIL", first_report.result, first_report.render())

            second = deepcopy(first)
            second.update({
                "record_id": "GATE-002",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "gate_id": "AUDIT_RESOLVED",
                "criteria": canonical_criteria(root, "AUDIT_RESOLVED"),
            })
            second_report = check_state.Report()
            check_state.validate_gate_record(
                second, check_state.load_contracts(root), second_report, root=root
            )
            self.assertEqual("FAIL", second_report.result, second_report.render())
            self.assertTrue(
                any(item.code == "GATE_AUTHORITY_EVIDENCE" for item in second_report.findings),
                second_report.render(),
            )

    def test_referenced_gate_authority_must_remain_unexpired_at_current_state(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["residual_risk"] = "HIGH"
            confirm_authority(root, gate, actor="Alice Example")
            authority_path = root / ".agent/authority.jsonl"
            authority_record = json.loads(authority_path.read_text(encoding="utf-8"))
            authority_record["expires_at"] = "2026-08-21T12:30:00+00:00"
            authority_path.write_text(json.dumps(authority_record) + "\n", encoding="utf-8")
            gate_path = root / ".agent/gates/implementation-ready.json"
            write_json(gate_path, gate)

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "last_gate_record": ".agent/gates/implementation-ready.json",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_AUTHORITY_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_later_authority_decision_invalidates_an_older_confirmation(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["residual_risk"] = "HIGH"
            confirm_authority(root, gate, actor="Alice Example")
            authority_path = root / ".agent/authority.jsonl"
            confirmed = json.loads(authority_path.read_text(encoding="utf-8"))
            denied = deepcopy(confirmed)
            denied.update({
                "id": "AUTH-002",
                "timestamp": "2026-08-21T12:30:00+00:00",
                "status": "DENIED",
                "decision": "Revoked the prior governed approval",
                "evidence": "Recorded explicit revocation for the fixture",
            })
            authority_path.write_text(
                json.dumps(confirmed) + "\n" + json.dumps(denied) + "\n",
                encoding="utf-8",
            )
            write_json(root / ".agent/gates/implementation-ready.json", gate)

            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "last_gate_record": ".agent/gates/implementation-ready.json",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(
                    item.code == "GATE_AUTHORITY_EVIDENCE"
                    and "latest applicable" in item.message
                    for item in report.findings
                ),
                report.render(),
            )

    def test_due_open_condition_reopens_current_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate["decision"] = "PASS_WITH_CONDITIONS"
            gate["conditions"] = [{
                "id": "COND-001",
                "description": "Complete the bounded follow-up.",
                "non_blocking": True,
                "impact": "No impact until the recorded due time.",
                "owner": "fixture owner",
                "due_or_trigger": "At the typed due time",
                "due_at": "2026-08-21T12:30:00+00:00",
                "verification_method": "Inspect the completed follow-up evidence.",
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "LOW",
                "authority_state": "NOT_REQUIRED",
            }]
            source = ".agent/gates/implementation-ready.json"
            write_json(root / source, gate)
            bind_gate_event(root, source, gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "last_gate_record": ".agent/gates/implementation-ready.json",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_CONDITION" for item in report.findings),
                report.render(),
            )

    def test_prior_gate_obligations_cannot_disappear_when_pointer_advances(self) -> None:
        for case, expected_code in (
            ("condition", "RECONCILE_GATE_CONDITION"),
            ("override", "RECONCILE_OVERRIDE_EXPIRY"),
        ):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                old = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                old.update({
                    "record_id": "GATE-OLD",
                    "gate_id": "PRODUCT_DEFINED",
                    "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                })
                if case == "condition":
                    old["decision"] = "PASS_WITH_CONDITIONS"
                    old["conditions"] = [{
                        "id": "COND-OLD",
                        "description": "Complete the older gate follow-up.",
                        "non_blocking": True,
                        "impact": "The obligation becomes blocking at its due time.",
                        "owner": "fixture owner",
                        "due_or_trigger": "At the typed due time",
                        "due_at": "2026-08-21T12:30:00+00:00",
                        "verification_method": "Inspect closure evidence.",
                        "evidence_refs": [],
                        "status": "OPEN",
                        "residual_risk": "LOW",
                        "authority_state": "NOT_REQUIRED",
                    }]
                else:
                    old["override"] = {
                        "override_id": "OVR-OLD",
                        "type": "HOTFIX",
                        "scope": old["scope"],
                        "scope_ref": old["scope_ref"],
                        "reduced_gates": [old["gate_id"]],
                        "reason": "Exercise a bounded prior override.",
                        "risk_level": "LOW",
                        "residual_risk": "LOW",
                        "compensating_controls": ["Run focused regression"],
                        "authority": deepcopy(old["authority"]),
                        "status": "ACTIVE",
                        "expires_or_revalidates": "At the typed expiry time",
                        "expires_at": "2026-08-21T12:30:00+00:00",
                        "follow_up": ["Close the override explicitly"],
                        "evidence_refs": [],
                    }
                write_json(root / ".agent/gates/old.json", old)
                bind_gate_event(root, ".agent/gates/old.json", old, event_id="EVT-GATE-OLD")
                if case == "override":
                    bind_override_event(root, ".agent/gates/old.json", old, event_id="EVT-OVERRIDE-OLD")

                current = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                current.update({
                    "record_id": "GATE-CURRENT",
                    "timestamp": "2026-08-21T12:45:00+00:00",
                })
                write_json(root / ".agent/gates/current.json", current)
                bind_gate_event(root, ".agent/gates/current.json", current, event_id="EVT-GATE-CURRENT")
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "last_gate_record": ".agent/gates/current.json",
                    "updated_at": "2026-08-21T13:00:00+00:00",
                })
                write_json(state_path, state)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == expected_code for item in report.findings),
                    report.render(),
                )

    def test_unbound_terminal_update_cannot_close_an_operational_obligation(self) -> None:
        for kind, expected_code in (
            ("condition", "RECONCILE_GATE_CONDITION"),
            ("override", "RECONCILE_OVERRIDE_EXPIRY"),
        ):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                fixture_path = Path(__file__).parent / "fixtures/gates/valid-gate.json"
                old = json.loads(fixture_path.read_text(encoding="utf-8"))
                old.update({
                    "record_id": "GATE-OBLIGATION",
                    "gate_id": "PRODUCT_DEFINED",
                    "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                })
                if kind == "condition":
                    old["decision"] = "PASS_WITH_CONDITIONS"
                    old["conditions"] = [{
                        "id": "COND-X",
                        "description": "Complete the operational follow-up.",
                        "non_blocking": True,
                        "impact": "The obligation becomes blocking at its due time.",
                        "owner": "fixture owner",
                        "due_or_trigger": "At the typed due time",
                        "due_at": "2026-08-21T12:30:00+00:00",
                        "verification_method": "Inspect closure evidence.",
                        "evidence_refs": [],
                        "status": "OPEN",
                        "residual_risk": "LOW",
                        "authority_state": "NOT_REQUIRED",
                    }]
                else:
                    old["override"] = {
                        "override_id": "OVR-X",
                        "type": "HOTFIX",
                        "scope": old["scope"],
                        "scope_ref": old["scope_ref"],
                        "reduced_gates": [old["gate_id"]],
                        "reason": "Exercise a bounded operational exception.",
                        "risk_level": "LOW",
                        "residual_risk": "LOW",
                        "compensating_controls": ["Run focused regression"],
                        "authority": deepcopy(old["authority"]),
                        "status": "ACTIVE",
                        "expires_or_revalidates": "At the typed expiry",
                        "expires_at": "2026-08-21T12:30:00+00:00",
                        "follow_up": ["Close the exception explicitly"],
                        "evidence_refs": [],
                    }
                old_source = ".agent/gates/obligation.json"
                write_json(root / old_source, old)
                bind_gate_event(root, old_source, old, event_id="EVT-OBLIGATION")
                if kind == "override":
                    bind_override_event(root, old_source, old, event_id="EVT-OVERRIDE-X")

                inert = json.loads(fixture_path.read_text(encoding="utf-8"))
                inert.update({
                    "record_id": "GATE-INERT-CLOSURE",
                    "timestamp": "2026-08-21T12:40:00+00:00",
                    "gate_id": "TECHNICALLY_SPECIFIED",
                    "criteria": canonical_criteria(root, "TECHNICALLY_SPECIFIED"),
                })
                if kind == "condition":
                    inert["conditions"] = [{
                        **deepcopy(old["conditions"][0]),
                        "status": "SATISFIED",
                        "due_at": None,
                        "evidence_refs": ["references/contracts.json"],
                    }]
                else:
                    inert["override"] = deepcopy(old["override"])
                    inert["override"].update({
                        "status": "SATISFIED",
                        "expires_at": None,
                        "compensating_controls": [],
                        "follow_up": [],
                        "evidence_refs": ["references/contracts.json"],
                    })
                write_json(root / ".agent/gates/inert-closure.json", inert)

                current = json.loads(fixture_path.read_text(encoding="utf-8"))
                current.update({
                    "record_id": "GATE-CURRENT",
                    "timestamp": "2026-08-21T12:50:00+00:00",
                    "gate_id": "TECHNICALLY_SPECIFIED",
                    "criteria": canonical_criteria(root, "TECHNICALLY_SPECIFIED"),
                })
                current_source = ".agent/gates/current.json"
                write_json(root / current_source, current)
                bind_gate_event(root, current_source, current, event_id="EVT-GATE-CURRENT")

                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "work_mode": "HOTFIX" if kind == "override" else state["work_mode"],
                    "lifecycle_stage": "SPEC",
                    "active_activity": "INSPECT",
                    "last_gate_record": current_source,
                })
                write_json(state_path, state)
                backlog_path = root / ".agent/backlog.json"
                backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
                backlog["items"][0]["stage"] = "SPEC"
                write_json(backlog_path, backlog)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == expected_code for item in report.findings),
                    report.render(),
                )

    def test_recovered_open_condition_survives_pointer_advance(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            fixture_path = Path(__file__).parent / "fixtures/gates/valid-gate.json"
            old = json.loads(fixture_path.read_text(encoding="utf-8"))
            old.update({
                "record_id": "GATE-RECOVERED-CONDITION",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                "decision": "PASS_WITH_CONDITIONS",
                "conditions": [{
                    "id": "COND-RECOVERED",
                    "description": "Complete the imported operational follow-up.",
                    "non_blocking": True,
                    "impact": "The obligation becomes blocking at its due time.",
                    "owner": "fixture owner",
                    "due_or_trigger": "At the typed due time",
                    "due_at": "2026-08-21T12:30:00+00:00",
                    "verification_method": "Inspect closure evidence.",
                    "evidence_refs": [],
                    "status": "OPEN",
                    "residual_risk": "LOW",
                    "authority_state": "NOT_REQUIRED",
                }],
            })
            old_source = ".agent/gates/recovered-condition.json"
            write_json(root / old_source, old)
            bind_gate_event(
                root,
                old_source,
                old,
                event_id="EVT-RECOVERED-CONDITION",
                recovery=True,
            )

            current = json.loads(fixture_path.read_text(encoding="utf-8"))
            current.update({
                "record_id": "GATE-CURRENT",
                "timestamp": "2026-08-21T12:50:00+00:00",
                "gate_id": "TECHNICALLY_SPECIFIED",
                "criteria": canonical_criteria(root, "TECHNICALLY_SPECIFIED"),
            })
            current_source = ".agent/gates/current.json"
            write_json(root / current_source, current)
            bind_gate_event(root, current_source, current, event_id="EVT-GATE-CURRENT")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "lifecycle_stage": "SPEC",
                "active_activity": "INSPECT",
                "last_gate_record": current_source,
            })
            write_json(state_path, state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["stage"] = "SPEC"
            write_json(backlog_path, backlog)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_CONDITION" for item in report.findings),
                report.render(),
            )

    def test_later_terminal_records_close_prior_gate_obligations(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            old = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            old.update({
                "record_id": "GATE-OLD",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                "decision": "PASS_WITH_CONDITIONS",
                "conditions": [{
                    "id": "COND-CARRY",
                    "description": "Complete the carried follow-up.",
                    "non_blocking": True,
                    "impact": "The obligation becomes blocking at its due time.",
                    "owner": "fixture owner",
                    "due_or_trigger": "At the typed due time",
                    "due_at": "2026-08-21T12:30:00+00:00",
                    "verification_method": "Inspect closure evidence.",
                    "evidence_refs": [],
                    "status": "OPEN",
                    "residual_risk": "LOW",
                    "authority_state": "NOT_REQUIRED",
                }],
            })
            old["override"] = {
                "override_id": "OVR-CARRY",
                "type": "HOTFIX",
                "scope": old["scope"],
                "scope_ref": old["scope_ref"],
                "reduced_gates": [old["gate_id"]],
                "reason": "Exercise a bounded prior override.",
                "risk_level": "LOW",
                "residual_risk": "LOW",
                "compensating_controls": ["Run focused regression"],
                "authority": deepcopy(old["authority"]),
                "status": "ACTIVE",
                "expires_or_revalidates": "At the typed expiry time",
                "expires_at": "2026-08-21T12:30:00+00:00",
                "follow_up": ["Close the override explicitly"],
                "evidence_refs": [],
            }
            write_json(root / ".agent/gates/old.json", old)
            bind_gate_event(root, ".agent/gates/old.json", old, event_id="EVT-GATE-OLD")
            bind_override_event(root, ".agent/gates/old.json", old, event_id="EVT-OVERRIDE-OLD")

            current = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            current.update({
                "record_id": "GATE-CURRENT",
                "timestamp": "2026-08-21T12:45:00+00:00",
                "conditions": [{
                    "id": "COND-CARRY",
                    "description": "The carried follow-up is complete.",
                    "non_blocking": True,
                    "impact": "No remaining impact.",
                    "owner": "fixture owner",
                    "due_or_trigger": "Closed before its typed due time",
                    "due_at": None,
                    "verification_method": "Inspect canonical contract evidence.",
                    "evidence_refs": ["references/contracts.json"],
                    "status": "SATISFIED",
                    "residual_risk": "LOW",
                    "authority_state": "NOT_REQUIRED",
                }],
            })
            current["override"] = deepcopy(old["override"])
            current["override"].update({
                "status": "SATISFIED",
                "expires_or_revalidates": "Closed explicitly in this later record",
                "evidence_refs": ["references/contracts.json"],
            })
            write_json(root / ".agent/gates/current.json", current)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "last_gate_record": ".agent/gates/current.json",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)
            bind_gate_event(root, ".agent/gates/current.json", current)

            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_nonresolution_terminal_condition_and_override_remain_blocking(self) -> None:
        for kind, expected in (
            ("condition", "RECONCILE_GATE_CONDITION"),
            ("override", "RECONCILE_OVERRIDE_TERMINAL"),
        ):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                initial = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                initial.update({
                    "record_id": "GATE-INITIAL",
                    "gate_id": "PRODUCT_DEFINED",
                    "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                })
                terminal = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                terminal.update({
                    "record_id": "GATE-TERMINAL",
                    "timestamp": "2026-08-21T12:30:00+00:00",
                    "gate_id": "TECHNICALLY_SPECIFIED",
                    "criteria": canonical_criteria(root, "TECHNICALLY_SPECIFIED"),
                    "decision": "FAIL",
                    "gaps": ["The routed obligation is not resolved"],
                })
                if kind == "condition":
                    initial.update({
                        "decision": "PASS_WITH_CONDITIONS",
                        "conditions": [{
                            "id": "COND-X",
                            "description": "Complete a bounded follow-up",
                            "non_blocking": True,
                            "impact": "Becomes blocking when due",
                            "owner": "fixture owner",
                            "due_or_trigger": "At the typed due time",
                            "due_at": "2026-08-21T12:20:00+00:00",
                            "verification_method": "Inspect completion evidence",
                            "evidence_refs": [],
                            "status": "OPEN",
                            "residual_risk": "LOW",
                            "authority_state": "NOT_REQUIRED",
                        }],
                    })
                    terminal["conditions"] = [
                        {**initial["conditions"][0], "status": "EXPIRED", "evidence_refs": ["references/contracts.json"]}
                    ]
                else:
                    initial["override"] = {
                        "override_id": "OVR-X",
                        "type": "HOTFIX",
                        "scope": initial["scope"],
                        "scope_ref": initial["scope_ref"],
                        "reduced_gates": [initial["gate_id"]],
                        "reason": "Exercise a bounded recovery path",
                        "risk_level": "LOW",
                        "residual_risk": "LOW",
                        "compensating_controls": ["Run focused regression"],
                        "authority": deepcopy(initial["authority"]),
                        "status": "ACTIVE",
                        "expires_or_revalidates": "At the typed expiry",
                        "expires_at": "2026-08-21T12:20:00+00:00",
                        "follow_up": ["Restore the reduced gate"],
                        "evidence_refs": [],
                    }
                    terminal["override"] = deepcopy(initial["override"])
                    terminal["override"].update({
                        "scope": terminal["scope"],
                        "status": "REVOKED",
                        "evidence_refs": ["references/contracts.json"],
                    })
                    terminal["override"]["authority"]["scope"] = terminal["scope"]
                current = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                current.update({"record_id": "GATE-CURRENT", "timestamp": "2026-08-21T12:45:00+00:00"})
                for source, gate in (
                    (".agent/gates/initial.json", initial),
                    (".agent/gates/terminal.json", terminal),
                    (".agent/gates/current.json", current),
                ):
                    write_json(root / source, gate)
                    bind_gate_event(root, source, gate, event_id=f"EVT-{gate['record_id']}")
                    if kind == "override" and source == ".agent/gates/initial.json":
                        bind_override_event(root, source, gate, event_id="EVT-OVERRIDE-X")
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state["last_gate_record"] = ".agent/gates/current.json"
                write_json(state_path, state)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == expected for item in report.findings), report.render())

    def test_terminal_obligation_debt_cannot_be_hidden_or_reactivated(self) -> None:
        for kind in ("condition", "override"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                state = json.loads((root / ".agent/state.json").read_text(encoding="utf-8"))
                state.update({"work_mode": "HOTFIX", "updated_at": "2026-08-21T13:00:00+00:00"})
                base = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                terminal = deepcopy(base)
                terminal.update({"record_id": "GATE-TERMINAL", "timestamp": "2026-08-21T12:10:00+00:00"})
                later = deepcopy(base)
                later.update({"record_id": "GATE-LATER", "timestamp": "2026-08-21T12:20:00+00:00"})
                if kind == "condition":
                    condition = {
                        "id": "COND-STICKY",
                        "description": "Complete the durable obligation",
                        "non_blocking": True,
                        "impact": "Becomes blocking at its due time",
                        "owner": "fixture owner",
                        "due_or_trigger": "At the typed due time",
                        "due_at": "2026-08-21T14:00:00+00:00",
                        "verification_method": "Inspect closure evidence",
                        "evidence_refs": ["references/contracts.json"],
                        "status": "OPEN",
                        "residual_risk": "LOW",
                        "authority_state": "NOT_REQUIRED",
                    }
                    base["conditions"] = [condition]
                    terminal["conditions"] = [{**condition, "status": "CANCELLED"}]
                    later["conditions"] = [{**condition, "status": "OPEN"}]
                else:
                    override = {
                        "override_id": "OVR-STICKY",
                        "type": "HOTFIX",
                        "scope": base["scope"],
                        "scope_ref": base["scope_ref"],
                        "reduced_gates": [base["gate_id"]],
                        "reason": "Exercise a bounded reduced path",
                        "risk_level": "LOW",
                        "residual_risk": "LOW",
                        "compensating_controls": ["Run focused regression"],
                        "authority": deepcopy(base["authority"]),
                        "status": "ACTIVE",
                        "expires_or_revalidates": "At expiry or scope change",
                        "expires_at": "2026-08-21T14:00:00+00:00",
                        "follow_up": ["Close the exception"],
                        "evidence_refs": ["references/contracts.json"],
                    }
                    base["override"] = override
                    terminal["override"] = {**deepcopy(override), "status": "REVOKED"}
                    later["override"] = deepcopy(override)
                records = [
                    (".agent/gates/base.json", base),
                    (".agent/gates/terminal.json", terminal),
                    (".agent/gates/later.json", later),
                ]
                for index, (source, gate) in enumerate(records, start=1):
                    write_json(root / source, gate)
                    bind_gate_event(root, source, gate, event_id=f"EVT-OBLIGATION-{index}")
                log = [
                    json.loads(line)
                    for line in (root / ".agent/execution-log.jsonl").read_text(encoding="utf-8").splitlines()
                ]
                report = check_state.Report()
                check_state._check_open_gate_obligations(
                    root,
                    state,
                    log,
                    records,
                    check_state.load_contracts(root),
                    report,
                )
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "GATE_OBLIGATION_HISTORY" for item in report.findings),
                    report.render(),
                )

    def test_active_override_requires_current_mode_and_unexpired_window(self) -> None:
        for case, expected_code in (
            ("mode-mismatch", "RECONCILE_OVERRIDE_MODE"),
            ("expired", "RECONCILE_OVERRIDE_EXPIRY"),
        ):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                gate["override"] = {
                    "override_id": "OVR-001",
                    "type": "HOTFIX",
                    "scope": gate["scope"],
                    "scope_ref": gate["scope_ref"],
                    "reduced_gates": [gate["gate_id"]],
                    "reason": "Exercise the bounded emergency path.",
                    "risk_level": "LOW",
                    "residual_risk": "LOW",
                    "compensating_controls": ["Run focused regression"],
                    "authority": deepcopy(gate["authority"]),
                    "status": "ACTIVE",
                    "expires_or_revalidates": "At the typed expiry time",
                    "expires_at": (
                        "2026-08-21T12:30:00+00:00"
                        if case == "expired"
                        else "2026-08-21T14:00:00+00:00"
                    ),
                    "follow_up": ["Reopen the reduced gate"],
                    "evidence_refs": [],
                }
                source = ".agent/gates/implementation-ready.json"
                write_json(root / source, gate)
                bind_gate_event(root, source, gate)
                bind_override_event(root, source, gate)
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "work_mode": "HOTFIX" if case == "expired" else "FEATURE",
                    "last_gate_record": ".agent/gates/implementation-ready.json",
                    "updated_at": "2026-08-21T13:00:00+00:00",
                })
                write_json(state_path, state)

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == expected_code for item in report.findings),
                    report.render(),
                )

    def test_active_condition_and_override_risk_cannot_be_hidden_by_runtime(self) -> None:
        for kind in ("condition", "override"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                if kind == "condition":
                    gate.update({"decision": "PASS_WITH_CONDITIONS"})
                    gate["conditions"] = [{
                        "id": "COND-RISK",
                        "description": "Retain the material follow-up",
                        "non_blocking": True,
                        "impact": "Risk remains until the follow-up closes",
                        "owner": "fixture owner",
                        "due_or_trigger": "Before the recorded deadline",
                        "due_at": "2026-08-21T14:00:00+00:00",
                        "verification_method": "Inspect closure evidence",
                        "evidence_refs": [],
                        "status": "OPEN",
                        "residual_risk": "MEDIUM",
                        "authority_state": "NOT_REQUIRED",
                    }]
                else:
                    gate["override"] = {
                        "override_id": "OVR-RISK",
                        "type": "FEATURE",
                        "scope": gate["scope"],
                        "scope_ref": gate["scope_ref"],
                        "reduced_gates": [gate["gate_id"]],
                        "reason": "Exercise obligation risk reconciliation",
                        "risk_level": "MEDIUM",
                        "residual_risk": "MEDIUM",
                        "compensating_controls": ["Run focused verification"],
                        "authority": deepcopy(gate["authority"]),
                        "status": "ACTIVE",
                        "expires_or_revalidates": "At expiry or scope change",
                        "expires_at": "2026-08-21T14:00:00+00:00",
                        "follow_up": ["Close the bounded exception"],
                        "evidence_refs": ["references/contracts.json"],
                    }
                state = json.loads((root / ".agent/state.json").read_text(encoding="utf-8"))
                state.update({"risk_level": "LOW", "updated_at": "2026-08-21T13:00:00+00:00"})
                source = ".agent/gates/risk.json"
                write_json(root / source, gate)
                bind_gate_event(root, source, gate)
                log = [
                    json.loads(line)
                    for line in (root / ".agent/execution-log.jsonl").read_text(encoding="utf-8").splitlines()
                ]
                report = check_state.Report()
                check_state._check_open_gate_obligations(
                    root,
                    state,
                    log,
                    [(source, gate)],
                    check_state.load_contracts(root),
                    report,
                )
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == "RECONCILE_GATE_RISK" for item in report.findings))

    def test_active_override_can_authorize_a_bounded_reduced_entry_but_not_a_failed_criterion(self) -> None:
        for case, should_pass in (
            ("deferred", True),
            ("failed", False),
            ("activation_failed", False),
        ):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                source = ".agent/gates/reduced-entry.json"
                gate = json.loads(
                    (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                )
                gate.update({
                    "decision": "BLOCKED",
                    "gaps": ["One normal-path criterion is explicitly deferred"],
                })
                gate["criteria"][0].update({
                    "status": "FAIL" if case == "failed" else "NOT_EVALUATED",
                    "limitations": "Known required failure" if case == "failed" else "Deferred only within the typed HOTFIX override",
                })
                gate["override"] = {
                    "override_id": "OVR-REDUCED-ENTRY",
                    "type": "HOTFIX",
                    "scope": gate["scope"],
                    "scope_ref": gate["scope_ref"],
                    "reduced_gates": [gate["gate_id"]],
                    "reason": "Restore a reversible known-good path before normal ceremony completes",
                    "risk_level": "LOW",
                    "residual_risk": "LOW",
                    "compensating_controls": ["Run the focused regression before every change"],
                    "authority": deepcopy(gate["authority"]),
                    "status": "ACTIVE",
                    "expires_or_revalidates": "At the typed expiry or any scope expansion",
                    "expires_at": "2026-08-21T14:00:00+00:00",
                    "follow_up": ["Evaluate the deferred criterion and supersede this gate"],
                    "evidence_refs": ["references/contracts.json"],
                }
                confirm_override_authority(root, gate)
                write_json(root / source, gate)
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({
                    "engineering_tier": "T3_SYSTEM",
                    "work_mode": "HOTFIX",
                    "last_gate_record": source,
                })
                write_json(state_path, state)
                bind_gate_event(root, source, gate, event_id="EVT-REDUCED-GATE")
                bind_override_event(root, source, gate, event_id="EVT-REDUCED-OVERRIDE")
                if case == "activation_failed":
                    log_path = root / ".agent/execution-log.jsonl"
                    events = [
                        json.loads(line)
                        for line in log_path.read_text(encoding="utf-8").splitlines()
                    ]
                    events[-1]["result"] = "FAIL"
                    log_path.write_text(
                        "".join(json.dumps(event) + "\n" for event in events),
                        encoding="utf-8",
                    )

                report = check_state.check(root)
                if should_pass:
                    self.assertNotEqual("FAIL", report.result, report.render())
                else:
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(
                        any(item.code == "RECONCILE_GATE_DECISION" for item in report.findings),
                        report.render(),
                    )
                    if case == "activation_failed":
                        self.assertTrue(
                            any(item.code == "RECONCILE_OVERRIDE_EVENT" for item in report.findings),
                            report.render(),
                        )

    def test_terminal_override_update_in_a_later_gate_revokes_reduced_entry(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            source = ".agent/gates/reduced-entry.json"
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({"decision": "BLOCKED", "gaps": ["One criterion is deferred"]})
            gate["criteria"][0].update({
                "status": "NOT_EVALUATED",
                "limitations": "Deferred only within the bounded HOTFIX override",
            })
            gate["override"] = {
                "override_id": "OVR-DURABLE-LATEST",
                "type": "HOTFIX",
                "scope": gate["scope"],
                "scope_ref": gate["scope_ref"],
                "reduced_gates": [gate["gate_id"]],
                "reason": "Restore a reversible path while one criterion is deferred",
                "risk_level": "LOW",
                "residual_risk": "LOW",
                "compensating_controls": ["Run the focused regression before every change"],
                "authority": deepcopy(gate["authority"]),
                "status": "ACTIVE",
                "expires_or_revalidates": "At expiry or scope expansion",
                "expires_at": "2026-08-21T14:00:00+00:00",
                "follow_up": ["Evaluate the deferred criterion"],
                "evidence_refs": ["references/contracts.json"],
            }
            confirm_override_authority(root, gate)
            write_json(root / source, gate)
            bind_gate_event(root, source, gate, event_id="EVT-DURABLE-GATE")
            bind_override_event(root, source, gate, event_id="EVT-DURABLE-OVERRIDE")

            terminal_source = ".agent/gates/product-defined.json"
            terminal = deepcopy(gate)
            terminal.update({
                "record_id": "GATE-TERMINAL-OVERRIDE",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "gate_id": "PRODUCT_DEFINED",
                "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                "decision": "PASS",
                "gaps": [],
            })
            terminal["override"].update({
                "status": "SATISFIED",
                "expires_at": None,
                "compensating_controls": [],
                "follow_up": [],
                "evidence_refs": ["references/contracts.json#override-closed"],
                "authority": {
                    "required": False,
                    "state": "NOT_REQUIRED",
                    "actor": "Framework policy",
                    "scope": terminal["scope"],
                    "decision": "The bounded exception is closed",
                    "evidence_ref": "references/contracts.json",
                    "expires_or_revalidates": "Reopen only through a new authority decision",
                },
            })
            write_json(root / terminal_source, terminal)
            bind_gate_event(root, terminal_source, terminal, event_id="EVT-TERMINAL-OVERRIDE")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "work_mode": "HOTFIX",
                "last_gate_record": source,
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_GATE_DECISION" for item in report.findings),
                report.render(),
            )

    def test_gate_semantic_scalars_must_be_strings(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            valid = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            authority = deepcopy(valid)
            authority["authority"].update({
                "actor": {},
                "scope": {},
                "decision": {},
                "expires_or_revalidates": {},
            })
            condition = deepcopy(valid)
            condition["decision"] = "PASS_WITH_CONDITIONS"
            condition["conditions"] = [{
                "id": "COND-001",
                "description": {},
                "non_blocking": True,
                "impact": {},
                "owner": {},
                "due_or_trigger": {},
                "due_at": {},
                "verification_method": {},
                "evidence_refs": [],
                "status": "OPEN",
                "residual_risk": "LOW",
                "authority_state": "NOT_REQUIRED",
            }]
            override = deepcopy(valid)
            override["override"] = {
                "override_id": "OVR-001",
                "type": "HOTFIX",
                "scope": {},
                "reduced_gates": ["IMPLEMENTATION_READY"],
                "reason": {},
                "risk_level": "LOW",
                "residual_risk": "LOW",
                "compensating_controls": ["Focused regression"],
                "authority": deepcopy(valid["authority"]),
                "status": "ACTIVE",
                "expires_or_revalidates": {},
                "expires_at": {},
                "follow_up": ["Reopen the gate"],
                "evidence_refs": [],
            }
            for label, gate, code in (
                ("authority", authority, "GATE_AUTHORITY"),
                ("condition", condition, "GATE_CONDITION"),
                ("override", override, "GATE_OVERRIDE"),
            ):
                with self.subTest(case=label):
                    report = check_state.Report()
                    check_state.validate_gate_record(gate, contracts, report, root=root)
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(any(item.code == code for item in report.findings), report.render())

    def test_log_and_done_backlog_require_complete_nonempty_resolved_records(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            item = backlog["items"][0]
            item.update({
                "status": "DONE",
                "id": "",
                "title": "",
                "priority": "",
                "origin": "",
                "owner": "",
                "acceptance_summary": "",
                "next_action": "",
                "evidence_refs": ["missing-evidence"],
            })
            write_json(backlog_path, backlog)
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
            for field in ("action", "result", "verification", "decision", "next_state"):
                event.pop(field)
            log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue({"BACKLOG_VALUE", "BACKLOG_EVIDENCE_REF", "LOG_FIELDS"}.issubset(codes))

    def test_passing_runtime_verification_requires_exact_cited_matching_scope_record(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["verification_state"] = "PASS"
            state["last_gate_record"] = ".agent/gates/verified.json"
            state["updated_at"] = "2026-08-21T13:00:00+00:00"
            write_json(state_path, state)
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            gate["authority"]["scope"] = "fixture construction"
            write_json(root / state["last_gate_record"], gate)
            bind_gate_event(root, state["last_gate_record"], gate)
            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

            verification_path = root / ".agent/verification.jsonl"
            record = json.loads(verification_path.read_text(encoding="utf-8").splitlines()[0])
            record["scope"] = "unrelated subsystem"
            verification_path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_EVIDENCE" for item in report.findings),
                report.render(),
            )

            record["scope"] = "fixture construction"
            record["timestamp"] = "2026-08-21T14:00:00+00:00"
            record["observed_at"] = "2026-08-21T12:00:00+00:00"
            verification_path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_later_verification_failure_invalidates_cited_runtime_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            verification_path = root / ".agent/verification.jsonl"
            first = json.loads(verification_path.read_text(encoding="utf-8"))
            failed = deepcopy(first)
            failed.update({
                "id": "VER-002",
                "timestamp": "2026-08-21T12:30:00+00:00",
                "observed_at": "2026-08-21T12:30:00+00:00",
                "result": "FAIL",
                "exit_status": 1,
                "evidence": "A later applicable verification failed",
            })
            verification_path.write_text(
                json.dumps(first) + "\n" + json.dumps(failed) + "\n",
                encoding="utf-8",
            )
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            gate["authority"]["scope"] = "fixture construction"
            write_json(root / ".agent/gates/verified.json", gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "verification_state": "PASS",
                "last_gate_record": ".agent/gates/verified.json",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_later_pass_supersedes_failure_without_rewriting_history(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            verification_path = root / ".agent/verification.jsonl"
            first = json.loads(verification_path.read_text(encoding="utf-8"))
            failed = deepcopy(first)
            failed.update({
                "id": "VER-002",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "observed_at": "2026-08-21T12:10:00+00:00",
                "result": "FAIL",
                "exit_status": 1,
                "evidence": "An intermediate verification failed",
            })
            recovered = deepcopy(first)
            recovered.update({
                "id": "VER-003",
                "timestamp": "2026-08-21T12:20:00+00:00",
                "observed_at": "2026-08-21T12:20:00+00:00",
                "evidence": "The corrected artifact passed the same applicable procedure",
            })
            verification_path.write_text(
                "\n".join(json.dumps(record) for record in (first, failed, recovered)) + "\n",
                encoding="utf-8",
            )
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0].update({
                "status": "DONE",
                "evidence_refs": [".agent/verification.jsonl#VER-003"],
            })
            write_json(backlog_path, backlog)
            log_path = root / ".agent/execution-log.jsonl"
            events = [
                {
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T12:15:00+00:00",
                    "type": "CHECKPOINT",
                    "task": "TASK-001",
                    "action": "Moved the corrected task to verification",
                    "result": "PASS",
                    "verification": "Verification is about to run",
                    "decision": "Verify the corrected artifact",
                    "next_state": "VERIFY",
                    "status_from": "IN_PROGRESS",
                    "status_to": "VERIFY",
                },
                {
                    "event_id": "EVT-003",
                    "timestamp": "2026-08-21T12:21:00+00:00",
                    "type": "COMPLETE",
                    "task": "TASK-001",
                    "action": "Completed the freshly verified task",
                    "result": "PASS",
                    "verification": ".agent/verification.jsonl#VER-003",
                    "decision": "Accept the latest PASS as effective",
                    "next_state": "DONE",
                    "status_from": "VERIFY",
                    "status_to": "DONE",
                },
            ]
            with log_path.open("a", encoding="utf-8") as handle:
                for event in events:
                    handle.write(json.dumps(event) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "active_task": None,
                "status": "DONE",
                "verification_state": "PASS",
                "last_event_id": "EVT-003",
                "updated_at": "2026-08-21T12:21:00+00:00",
            })
            write_json(state_path, state)

            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T12:22:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-003"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            gate["criteria"] = [
                {**criterion, "evidence_refs": [".agent/verification.jsonl#VER-003"]}
                for criterion in gate["criteria"]
            ]
            gate["authority"]["scope"] = "fixture construction"
            source = ".agent/gates/verified.json"
            write_json(root / source, gate)
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["last_gate_record"] = source
            write_json(state_path, state)
            bind_gate_event(root, source, gate, event_id="EVT-GATE-VERIFIED")

            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_same_timestamp_later_failure_conservatively_invalidates_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            failure = {
                "event_id": "EVT-002",
                "timestamp": "2026-08-21T12:00:00+00:00",
                "type": "FAILURE",
                "task": "TASK-001",
                "action": "Recorded an ambiguous same-timestamp failure",
                "result": "FAIL",
                "verification": "Ordering cannot prove the PASS came later",
                "decision": "Fail closed and reverify",
                "next_state": "IN_PROGRESS",
            }
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(failure) + "\n")
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T12:10:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            gate["authority"]["scope"] = "fixture construction"
            write_json(root / ".agent/gates/verified.json", gate)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "verification_state": "PASS",
                "last_gate_record": ".agent/gates/verified.json",
                "last_event_id": "EVT-002",
                "updated_at": "2026-08-21T12:10:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "GATE_CRITERION_TYPED_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_control_ledgers_cannot_advance_beyond_runtime_state(self) -> None:
        for ledger in ("verification", "authority", "gate"):
            with self.subTest(ledger=ledger), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                if ledger == "verification":
                    path = root / ".agent/verification.jsonl"
                    record = json.loads(path.read_text(encoding="utf-8"))
                    record.update({
                        "id": "VER-LATE",
                        "timestamp": "2026-08-21T13:30:00+00:00",
                        "observed_at": "2026-08-21T13:30:00+00:00",
                    })
                    path.write_text(json.dumps(record) + "\n", encoding="utf-8")
                    expected = "RECONCILE_VERIFICATION_ORDER"
                elif ledger == "authority":
                    gate = json.loads(
                        (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                    )
                    gate["residual_risk"] = "HIGH"
                    confirm_authority(root, gate, actor="Alice Example")
                    path = root / ".agent/authority.jsonl"
                    confirmed = json.loads(path.read_text(encoding="utf-8"))
                    denied = deepcopy(confirmed)
                    denied.update({
                        "id": "AUTH-LATE",
                        "timestamp": "2026-08-21T13:30:00+00:00",
                        "status": "DENIED",
                        "decision": "Revoked after the stale state snapshot",
                    })
                    path.write_text(
                        json.dumps(confirmed) + "\n" + json.dumps(denied) + "\n",
                        encoding="utf-8",
                    )
                    write_json(root / ".agent/gates/implementation-ready.json", gate)
                    state_path = root / ".agent/state.json"
                    state = json.loads(state_path.read_text(encoding="utf-8"))
                    state["last_gate_record"] = ".agent/gates/implementation-ready.json"
                    write_json(state_path, state)
                    expected = "RECONCILE_AUTHORITY_ORDER"
                else:
                    gate = json.loads(
                        (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                    )
                    gate.update({
                        "record_id": "GATE-LATE",
                        "gate_id": "PRODUCT_DEFINED",
                        "criteria": canonical_criteria(root, "PRODUCT_DEFINED"),
                        "timestamp": "2026-08-21T13:30:00+00:00",
                    })
                    write_json(root / ".agent/gates/late.json", gate)
                    expected = "RECONCILE_GATE_ORDER"

                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == expected for item in report.findings),
                    report.render(),
                )

    def test_passing_gate_rejects_verification_invalidated_before_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T12:30:00+00:00",
                    "type": "TEST",
                    "task": "TASK-001",
                    "action": "Observed a regression after the cited verification",
                    "result": "FAIL",
                    "verification": "Regression command failed",
                    "decision": "Reopen verification",
                    "next_state": "IN_PROGRESS",
                }) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "verification_state": "PASS",
                "last_gate_record": ".agent/gates/verified.json",
                "last_event_id": "EVT-002",
                "updated_at": "2026-08-21T13:00:00+00:00",
            })
            write_json(state_path, state)
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            write_json(root / state["last_gate_record"], gate)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"GATE_CRITERION_TYPED_EVIDENCE", "RECONCILE_VERIFICATION_EVIDENCE"}.issubset(codes),
                report.render(),
            )

    def test_current_pass_rejects_verification_invalidated_after_historical_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "verification_state": "PASS",
                "last_gate_record": ".agent/gates/verified.json",
                "last_event_id": "EVT-002",
                "updated_at": "2026-08-21T13:30:00+00:00",
            })
            write_json(state_path, state)
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({
                "gate_id": "VERIFIED",
                "scope": "fixture construction",
                "timestamp": "2026-08-21T13:00:00+00:00",
                "evidence": [".agent/verification.jsonl#VER-001"],
                "criteria": canonical_criteria(root, "VERIFIED"),
            })
            write_json(root / state["last_gate_record"], gate)
            log_path = root / ".agent/execution-log.jsonl"
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T13:15:00+00:00",
                    "type": "TEST",
                    "task": "TASK-001",
                    "action": "Observed a regression after the VERIFIED gate",
                    "result": "FAIL",
                    "verification": "Regression command failed",
                    "decision": "Reopen current verification",
                    "next_state": "IN_PROGRESS",
                }) + "\n")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_VERIFICATION_EVIDENCE" for item in report.findings),
                report.render(),
            )

    def test_parseable_shape_fuzz_returns_fail_without_exceptions(self) -> None:
        cases = (
            ("state schema bool", ".agent/state.json", lambda value: value.update({"schema_version": True})),
            ("state empty project", ".agent/state.json", lambda value: value.update({"project": ""})),
            ("state numeric execplan", ".agent/state.json", lambda value: value.update({"active_execplan": 123})),
            ("state list gate ref", ".agent/state.json", lambda value: value.update({"last_gate_record": []})),
            ("state empty approval", ".agent/state.json", lambda value: value.update({"human_approval_required": [""]})),
            ("backlog list status", ".agent/backlog.json", lambda value: value["items"][0].update({"status": []})),
            ("backlog mapping dependency", ".agent/backlog.json", lambda value: value["items"][0].update({"dependencies": [{}]})),
            ("log mapping task", ".agent/execution-log.jsonl", lambda value: value.update({"task": {}})),
            ("verification list result", ".agent/verification.jsonl", lambda value: value.update({"result": []})),
        )
        for label, relative, mutate in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / relative
                raw = path.read_text(encoding="utf-8")
                value = json.loads(raw.splitlines()[0] if path.suffix == ".jsonl" else raw)
                mutate(value)
                if path.suffix == ".jsonl":
                    path.write_text(json.dumps(value) + "\n", encoding="utf-8")
                else:
                    write_json(path, value)
                report = check_state.check(root)
                self.assertEqual("FAIL", report.result, report.render())

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            gate = json.loads(
                (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
            )
            gate.update({"gate_id": [], "scope": {}})
            gate["criteria"][0]["status"] = []
            write_json(root / ".agent/gates/malformed.json", gate)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())

    def test_t3_requires_execplan_outside_build_entry_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "lifecycle_stage": "AUDIT",
                "active_activity": "REVIEW",
                "active_execplan": None,
            })
            write_json(state_path, state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["stage"] = "AUDIT"
            write_json(backlog_path, backlog)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "STATE_EXECPLAN_REQUIRED" for item in report.findings))

    def test_t3_rejects_an_arbitrary_file_as_active_execplan(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "lifecycle_stage": "AUDIT",
                "active_activity": "REVIEW",
                "active_execplan": "README.md",
            })
            write_json(state_path, state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["stage"] = "AUDIT"
            write_json(backlog_path, backlog)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "STATE_EXECPLAN_REQUIRED" for item in report.findings))

    def test_t3_rejects_a_headings_only_execplan(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            empty_plan = root / ".agent/plans/empty.md"
            empty_plan.write_text(
                "# Empty\n\n"
                + "\n\n".join(f"## {section}" for section in contracts["execplan_invariants"]["required_sections"])
                + "\n",
                encoding="utf-8",
            )
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "engineering_tier": "T3_SYSTEM",
                "lifecycle_stage": "AUDIT",
                "active_activity": "REVIEW",
                "active_execplan": ".agent/plans/empty.md",
            })
            write_json(state_path, state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["stage"] = "AUDIT"
            write_json(backlog_path, backlog)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "STATE_EXECPLAN_REQUIRED" for item in report.findings))

    def test_active_task_status_and_pointer_must_reconcile(self) -> None:
        for status in ("VERIFY", "BLOCKED"):
            with self.subTest(status=status), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                backlog_path = root / ".agent/backlog.json"
                backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
                backlog["items"][0]["status"] = status
                write_json(backlog_path, backlog)
                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state["active_task"] = None
                state["status"] = status
                write_json(state_path, state)
                report = check_state.check(root)
                self.assertEqual("FAIL", report.result)
                self.assertTrue(any(item.code == "RECONCILE_ACTIVE_TASK" for item in report.findings))

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["status"] = "DONE"
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "RECONCILE_STATUS" for item in report.findings))

    def test_blocked_runtime_state_requires_a_concrete_blocker(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "status": "BLOCKED",
                "blocked_by": [],
                "human_approval_required": [],
                "next_action": "Continue implementation",
            })
            write_json(state_path, state)
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["status"] = "BLOCKED"
            write_json(backlog_path, backlog)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "STATE_BLOCKER" for item in report.findings))

    def test_declared_log_transitions_must_match_backlog_and_state(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8").splitlines()[0])
            event.update({
                "status_from": "VERIFY",
                "status_to": "DONE",
                "lifecycle_from": "BUILD",
                "lifecycle_to": "AUDIT",
            })
            log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue({"RECONCILE_LOG_STATUS", "RECONCILE_LOG_LIFECYCLE"}.issubset(codes))

    def test_non_initial_backlog_status_requires_a_declared_transition(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            event = json.loads(log_path.read_text(encoding="utf-8"))
            event.pop("status_from")
            event.pop("status_to")
            log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")

            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "RECONCILE_LOG_STATUS" for item in report.findings),
                report.render(),
            )

    def test_append_only_correction_recovers_a_false_terminal_transition(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            events = (
                {
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T12:10:00+00:00",
                    "type": "FAILURE",
                    "task": "TASK-001",
                    "action": "Incorrectly recorded cancellation",
                    "result": "FAIL",
                    "verification": "Operator later confirmed the transition was erroneous",
                    "decision": "Preserve and correct the bad event",
                    "next_state": "CANCELLED",
                    "status_from": "IN_PROGRESS",
                    "status_to": "CANCELLED",
                },
                {
                    "event_id": "EVT-003",
                    "timestamp": "2026-08-21T12:20:00+00:00",
                    "type": "CORRECTION",
                    "task": "TASK-001",
                    "action": "Corrected the false cancellation without deleting it",
                    "result": "PASS",
                    "verification": "Backlog and source evidence show work returned to READY",
                    "decision": "Treat EVT-002 as IN_PROGRESS to READY",
                    "next_state": "READY",
                    "status_from": "IN_PROGRESS",
                    "status_to": "READY",
                    "corrects_event_id": "EVT-002",
                    "corrected_event_type": "RECOVERY",
                    "correction_reason": "EVT-002 declared a transition that did not occur",
                },
            )
            with log_path.open("a", encoding="utf-8") as handle:
                for event in events:
                    handle.write(json.dumps(event) + "\n")
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0]["status"] = "READY"
            write_json(backlog_path, backlog)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "active_task": None,
                "status": "READY",
                "last_event_id": "EVT-003",
                "updated_at": "2026-08-21T12:20:00+00:00",
            })
            write_json(state_path, state)

            report = check_state.check(root)
            self.assertNotEqual("FAIL", report.result, report.render())

            correction = dict(events[1])
            correction["corrects_event_id"] = "EVT-001"
            log_path.write_text(
                log_path.read_text(encoding="utf-8").splitlines()[0]
                + "\n"
                + json.dumps(events[0])
                + "\n"
                + json.dumps(correction)
                + "\n",
                encoding="utf-8",
            )
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "LOG_CORRECTION" for item in report.findings))

    def test_override_activation_event_cannot_be_retyped_by_correction(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            contracts = check_state.load_contracts(root)
            log_path = root / ".agent/execution-log.jsonl"
            records = [json.loads(line) for line in log_path.read_text(encoding="utf-8").splitlines()]
            records.extend([
                {
                    "event_id": "EVT-OVERRIDE-TRANSITION",
                    "timestamp": "2026-08-21T12:00:01+00:00",
                    "type": "OVERRIDE",
                    "task": "TASK-001",
                    "action": "Activated a bounded override",
                    "result": "PASS",
                    "verification": "Typed gate and override binding",
                    "decision": "Proceed only under the bounded exception",
                    "next_state": "BLOCKED",
                    "status_from": "IN_PROGRESS",
                    "status_to": "BLOCKED",
                    "gate_ref": ".agent/gates/example.json",
                    "gate_record_id": "GATE-EXAMPLE",
                    "gate_decision": "BLOCKED",
                    "gate_fingerprint": "gate-fingerprint",
                    "override_id": "OVR-EXAMPLE",
                    "override_fingerprint": "override-fingerprint",
                },
                {
                    "event_id": "EVT-CORRECT-OVERRIDE",
                    "timestamp": "2026-08-21T12:00:02+00:00",
                    "type": "CORRECTION",
                    "task": "TASK-001",
                    "action": "Attempted to erase override activation semantics",
                    "result": "PASS",
                    "verification": "Prior event should have been a test",
                    "decision": "Retype the prior activation",
                    "next_state": "VERIFY",
                    "corrects_event_id": "EVT-OVERRIDE-TRANSITION",
                    "corrected_event_type": "TEST",
                    "correction_reason": "The prior event did not activate an override",
                    "status_from": "IN_PROGRESS",
                    "status_to": "VERIFY",
                },
            ])
            report = check_state.Report()
            check_state._check_log(
                records,
                {"TASK-001": {"status": "VERIFY"}},
                contracts,
                report,
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "LOG_CORRECTION" for item in report.findings))

    def test_done_requires_post_verification_complete_transition(self) -> None:
        for case in ("missing", "before-pass", "valid"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                backlog_path = root / ".agent/backlog.json"
                backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
                backlog["items"][0].update({
                    "status": "DONE",
                    "evidence_refs": [".agent/verification.jsonl#VER-001"],
                })
                write_json(backlog_path, backlog)

                state_path = root / ".agent/state.json"
                state = json.loads(state_path.read_text(encoding="utf-8"))
                state.update({"active_task": None, "status": "DONE", "verification_state": "PASS"})
                write_json(state_path, state)

                log_path = root / ".agent/execution-log.jsonl"
                event = json.loads(log_path.read_text(encoding="utf-8"))
                if case == "missing":
                    event.pop("status_from")
                    event.pop("status_to")
                else:
                    event.update({
                        "type": "COMPLETE",
                        "status_from": "VERIFY",
                        "status_to": "DONE",
                        "timestamp": (
                            "2026-08-21T11:59:00+00:00"
                            if case == "before-pass"
                            else "2026-08-21T12:00:00+00:00"
                        ),
                    })
                log_path.write_text(json.dumps(event) + "\n", encoding="utf-8")

                if case == "valid":
                    gate = json.loads(
                        (Path(__file__).parent / "fixtures/gates/valid-gate.json").read_text(encoding="utf-8")
                    )
                    gate.update({
                        "gate_id": "VERIFIED",
                        "scope": "fixture construction",
                        "timestamp": "2026-08-21T12:00:01+00:00",
                        "evidence": [".agent/verification.jsonl#VER-001"],
                        "criteria": canonical_criteria(root, "VERIFIED"),
                    })
                    gate["authority"]["scope"] = "fixture construction"
                    source = ".agent/gates/verified.json"
                    write_json(root / source, gate)
                    state = json.loads(state_path.read_text(encoding="utf-8"))
                    state["last_gate_record"] = source
                    write_json(state_path, state)
                    bind_gate_event(root, source, gate, event_id="EVT-GATE-DONE")

                report = check_state.check(root)
                if case == "valid":
                    self.assertNotEqual("FAIL", report.result, report.render())
                    for field, value in (
                        ("blocked_by", ["unresolved security finding"]),
                        ("human_approval_required", ["production release authority pending"]),
                    ):
                        terminal_state = json.loads(state_path.read_text(encoding="utf-8"))
                        terminal_state[field] = value
                        write_json(state_path, terminal_state)
                        pending_report = check_state.check(root)
                        self.assertEqual("FAIL", pending_report.result, pending_report.render())
                        self.assertTrue(
                            any(item.code == "STATE_DONE_PENDING" for item in pending_report.findings),
                            pending_report.render(),
                        )
                        terminal_state[field] = []
                        write_json(state_path, terminal_state)
                else:
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(
                        any(item.code == "RECONCILE_DONE_TRANSITION" for item in report.findings),
                        report.render(),
                    )

    def test_cli_validates_a_target_project_with_contracts_from_the_installed_skill(self) -> None:
        with tempfile.TemporaryDirectory() as fixture_directory, tempfile.TemporaryDirectory() as target_directory:
            fixture = make_valid_root(Path(fixture_directory))
            target = Path(target_directory)
            shutil.copytree(fixture / ".agent", target / ".agent")
            shutil.copy2(fixture / "AGENTS.md", target / "AGENTS.md")
            self.assertFalse((target / "references/contracts.json").exists())
            result = subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).resolve().parents[1] / "scripts/check_state.py"),
                    str(target),
                    "--quiet",
                ],
                text=True,
                capture_output=True,
                check=False,
            )
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("RESULT PASS", result.stdout)

    def test_declared_log_transitions_must_form_continuous_chains(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            log_path = root / ".agent/execution-log.jsonl"
            events = (
                {
                    "event_id": "EVT-002",
                    "timestamp": "2026-08-21T13:00:00+00:00",
                    "type": "CHECKPOINT",
                    "task": "TASK-001",
                    "action": "Declare the first transition",
                    "result": "PASS",
                    "verification": "Transition record only",
                    "decision": "Continue",
                    "next_state": "VERIFY and AUDIT",
                    "status_from": "IN_PROGRESS",
                    "status_to": "VERIFY",
                    "lifecycle_from": "BUILD",
                    "lifecycle_to": "AUDIT",
                },
                {
                    "event_id": "EVT-003",
                    "timestamp": "2026-08-21T14:00:00+00:00",
                    "type": "CHECKPOINT",
                    "task": "TASK-001",
                    "action": "Declare disconnected but individually valid transitions",
                    "result": "PASS",
                    "verification": "Transition record only",
                    "decision": "Continue",
                    "next_state": "IN_PROGRESS and BUILD",
                    "status_from": "READY",
                    "status_to": "IN_PROGRESS",
                    "lifecycle_from": "SPEC",
                    "lifecycle_to": "BUILD",
                },
            )
            with log_path.open("a", encoding="utf-8") as handle:
                for event in events:
                    handle.write(json.dumps(event) + "\n")
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({
                "last_event_id": "EVT-003",
                "updated_at": "2026-08-21T15:00:00+00:00",
            })
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result, report.render())
            codes = {item.code for item in report.findings if item.level == "FAIL"}
            self.assertTrue(
                {"LOG_TRANSITION_CONTINUITY", "LOG_LIFECYCLE_CONTINUITY"}.issubset(codes),
                report.render(),
            )

    def test_done_backlog_rejects_untyped_existing_file_as_evidence(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            backlog_path = root / ".agent/backlog.json"
            backlog = json.loads(backlog_path.read_text(encoding="utf-8"))
            backlog["items"][0].update({"status": "DONE", "evidence_refs": ["README.md"]})
            write_json(backlog_path, backlog)
            state_path = root / ".agent/state.json"
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state.update({"active_task": None, "status": "DONE", "verification_state": "NOT_RUN"})
            write_json(state_path, state)
            report = check_state.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "BACKLOG_DONE_VERIFICATION" for item in report.findings))


if __name__ == "__main__":
    unittest.main()
