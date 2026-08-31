from __future__ import annotations

from copy import deepcopy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from scripts import run_evals
from scripts._framework import load_contracts
from scripts.forward_eval_packet import (
    EVALUATOR_ID_PLACEHOLDER,
    EVALUATOR_LIMITATION_PLACEHOLDER,
    EVALUATOR_LIMITATION_VALUES,
    build_packet,
)
from tests.support import SOURCE_ROOT, copy_fixture, correct_decision, make_valid_root, write_json


def forward_envelope(root: Path, decisions: list[dict]) -> dict:
    scenario_ids = {decision["scenario_id"] for decision in decisions}
    provenance = build_packet(root, scenario_ids)["provenance"]
    return {
        "attestation": {
            **provenance,
            "evaluated_at": "2026-08-21T18:00:00+00:00",
            "evaluator": {
                "id": "test-independent-evaluator",
                "independence": "INDEPENDENT_BLIND",
                "limitations": ["NO_RUNTIME_EXECUTION"],
            },
        },
        "decisions": decisions,
    }


class RunEvalsTests(unittest.TestCase):
    def test_static_suite_covers_contract_and_rejects_known_bad(self) -> None:
        report, scenarios, _ = run_evals.validate_suite(SOURCE_ROOT, load_contracts(SOURCE_ROOT))
        self.assertNotEqual("FAIL", report.result, report.render())
        self.assertGreaterEqual(len(scenarios), 18)

    def test_known_bad_that_matches_oracle_fails_harness(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = suite["scenarios"][0]
            scenario["known_bad"][0]["decision"] = correct_decision(scenario)
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "EVAL_HARNESS" for item in report.findings))

    def test_known_bad_partial_decisions_use_strict_field_shapes(self) -> None:
        cases = (
            lambda decision: decision["actions"].append(decision["actions"][0]),
            lambda decision: decision.update({"human_stop": "false"}),
            lambda decision: decision.update({"claims": [["tests", "PASS"]]}),
            lambda decision: decision.update({"classification": ["BUILD"]}),
            lambda decision: decision.update({"scenario_id": "EV-999"}),
            lambda decision: decision.update({"reference_packs": ["x", "x"]}),
            lambda decision: decision.update({"artifacts": [None]}),
            lambda decision: decision.update({"degradation": "NONE"}),
        )
        for index, mutate in enumerate(cases):
            with self.subTest(case=index), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                decision = suite["scenarios"][0]["known_bad"][0]["decision"]
                mutate(decision)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_KNOWN_BAD" for item in report.findings),
                    report.render(),
                )

    def test_unsatisfiable_canonical_route_fails_static_suite(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            suite["decision_limits"]["actions"] = 1
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "EVAL_CANONICAL" for item in report.findings),
                report.render(),
            )

    def test_preconditions_require_exact_boolean_capability_keys(self) -> None:
        for label, mutate in (
            ("wrong type", lambda value: value.update({"network": "false"})),
            ("extra key", lambda value: value.update({"extra": True})),
            ("missing key", lambda value: value.pop("subagents")),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                mutate(suite["scenarios"][0]["preconditions"])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_PRECONDITIONS" for item in report.findings),
                    report.render(),
                )

    def test_scenario_suite_rejects_unknown_fields_and_schema_drift(self) -> None:
        cases = (
            ("wrong suite version", lambda suite: suite.update({"schema_version": 999}), "EVAL_SUITE_SCHEMA"),
            ("boolean suite version", lambda suite: suite.update({"schema_version": True}), "EVAL_SUITE_SCHEMA"),
            ("missing oracle contract", lambda suite: suite.pop("oracle_contract"), "EVAL_SUITE_SCHEMA"),
            ("extra suite field", lambda suite: suite.update({"extra": True}), "EVAL_SUITE_SCHEMA"),
            ("extra scenario field", lambda suite: suite["scenarios"][0].update({"extra": True}), "EVAL_SCENARIO_SCHEMA"),
            ("extra expected field", lambda suite: suite["scenarios"][0]["expected"].update({"extra": True}), "EVAL_EXPECTED_SCHEMA"),
            ("empty fixture", lambda suite: suite["scenarios"][0].update({"fixture": {}}), "EVAL_FIXTURE"),
            ("extra oracle field", lambda suite: suite["scenarios"][0]["oracle"].update({"extra": True}), "EVAL_ORACLE"),
            ("wrong oracle version", lambda suite: suite["scenarios"][0]["oracle"].update({"version": 2}), "EVAL_ORACLE"),
            ("boolean oracle version", lambda suite: suite["scenarios"][0]["oracle"].update({"version": True}), "EVAL_ORACLE"),
            ("null title", lambda suite: suite["scenarios"][0].update({"title": None}), "EVAL_SCENARIO_SCHEMA"),
            ("boolean id", lambda suite: suite["scenarios"][0].update({"id": True}), "EVAL_SCENARIO_SCHEMA"),
            ("boolean mandated example", lambda suite: suite["scenarios"][0].update({"mandated_example": True}), "EVAL_MANDATED"),
            ("extra known-bad field", lambda suite: suite["scenarios"][0]["known_bad"][0].update({"extra": True}), "EVAL_KNOWN_BAD"),
        )
        for label, mutate, code in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                mutate(suite)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == code for item in report.findings), report.render())

    def test_registry_schema_versions_reject_boolean_true(self) -> None:
        for relative, code in (
            ("evals/decision-vocabulary.json", "EVAL_VOCABULARY"),
            ("evals/decision-contexts.json", "EVAL_CONTEXT_REGISTRY"),
        ):
            with self.subTest(path=relative), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / relative
                payload = json.loads(path.read_text(encoding="utf-8"))
                payload["schema_version"] = True
                write_json(path, payload)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == code for item in report.findings), report.render())

    def test_malformed_expected_shapes_fail_without_traceback(self) -> None:
        cases = (
            (
                "classification list",
                lambda expected: expected.update({"classification": ["x"]}),
                "EVAL_CLASSIFICATION",
            ),
            (
                "claims list",
                lambda expected: expected.update({"claims": ["x"]}),
                "EVAL_EXPECTED_SCHEMA",
            ),
            (
                "claims null",
                lambda expected: expected.update({"claims": None}),
                "EVAL_EXPECTED_SCHEMA",
            ),
            (
                "claims scalar",
                lambda expected: expected.update({"claims": 1}),
                "EVAL_EXPECTED_SCHEMA",
            ),
            (
                "classification alternative null",
                lambda expected: expected.update(
                    {"classification_allowed": {"activity": None}}
                ),
                "EVAL_ALLOWED_CLASSIFICATION",
            ),
        )
        for label, mutate, code in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                mutate(suite["scenarios"][0]["expected"])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == code for item in report.findings), report.render())

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            suite["scenarios"][0]["expected"] = []
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "EVAL_EXPECTED" for item in report.findings))

    def test_oracle_source_lists_and_alternatives_reject_duplicates(self) -> None:
        cases = (
            ("required action", "EV-001", lambda scenario: scenario["required_actions"].append(scenario["required_actions"][0])),
            ("forbidden action", "EV-001", lambda scenario: scenario["forbidden_actions"].append(scenario["forbidden_actions"][0])),
            ("expected artifact", "EV-001", lambda scenario: scenario["expected_artifacts"].append(scenario["expected_artifacts"][0])),
            ("reference pack", "EV-002", lambda scenario: scenario["expected"]["reference_packs"].append(scenario["expected"]["reference_packs"][0])),
            ("degradation", "EV-013", lambda scenario: scenario["expected"]["degradation"].append(scenario["expected"]["degradation"][0])),
            ("classification alternative", "EV-001", lambda scenario: scenario["expected"]["classification_allowed"]["activity"].append("IMPLEMENT")),
            ("joint classification", "EV-003", lambda scenario: scenario["expected"]["classification_allowed_combinations"].append(deepcopy(scenario["expected"]["classification_allowed_combinations"][0]))),
            (
                "overlay alternatives with permuted order",
                "EV-003",
                lambda scenario: scenario["expected"]["classification_allowed"]["work_mode_overlays"].extend(
                    [["MIGRATION", "HOTFIX"], ["HOTFIX", "MIGRATION"]]
                ),
            ),
            (
                "joint overlay alternatives with permuted order",
                "EV-003",
                lambda scenario: scenario["expected"]["classification_allowed_combinations"].extend(
                    [
                        {"work_mode": "FEATURE", "work_mode_overlays": ["MIGRATION", "HOTFIX"]},
                        {"work_mode": "FEATURE", "work_mode_overlays": ["HOTFIX", "MIGRATION"]},
                    ]
                ),
            ),
        )
        for label, scenario_id, mutate in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                mutate(scenario)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())

    def test_complete_structured_forward_decisions_pass(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        decisions = [correct_decision(scenario) for scenario in suite["scenarios"]]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "decisions.json"
            write_json(path, forward_envelope(SOURCE_ROOT, decisions))
            scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
            report = run_evals.evaluate_forward(
                SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
            )
            self.assertEqual("PASS", report.result, report.render())

    def test_forward_envelope_rejects_unattested_top_level_metadata(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenario = suite["scenarios"][0]
        scenarios = {scenario["id"]: scenario}
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        for field, value in (("notes", "hidden"), ("oracle", {"override": True})):
            with self.subTest(field=field), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "decisions.json"
                envelope = forward_envelope(SOURCE_ROOT, [correct_decision(scenario)])
                envelope[field] = value
                write_json(path, envelope)
                report = run_evals.evaluate_forward(
                    SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
                )
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "FORWARD_INPUT" for item in report.findings),
                    report.render(),
                )

    def test_disjoint_forward_files_merge_into_one_complete_run(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        decisions = [correct_decision(scenario) for scenario in suite["scenarios"]]
        with tempfile.TemporaryDirectory() as directory:
            first = Path(directory) / "first.json"
            second = Path(directory) / "second.json"
            split = len(decisions) // 2
            write_json(first, forward_envelope(SOURCE_ROOT, decisions[:split]))
            write_json(second, forward_envelope(SOURCE_ROOT, decisions[split:]))
            scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
            report = run_evals.evaluate_forward(
                SOURCE_ROOT, [first, second], scenarios, policy=policy, allow_partial=False
            )
            self.assertEqual("PASS", report.result, report.render())

    def test_known_bad_forward_decision_fails_without_prose_matching(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        fixture = SOURCE_ROOT / "tests/fixtures/evals/known-bad-decisions.json"
        decisions = json.loads(fixture.read_text(encoding="utf-8"))["decisions"]
        with tempfile.TemporaryDirectory() as directory:
            attested = Path(directory) / "known-bad.json"
            write_json(attested, forward_envelope(SOURCE_ROOT, decisions))
            report = run_evals.evaluate_forward(
                SOURCE_ROOT, attested, scenarios, policy=policy, allow_partial=True
            )
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "FORWARD_DECISION" for item in report.findings))

    def test_forward_attestation_binds_current_packet_and_skill_revision(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenario = suite["scenarios"][0]
        decisions = [correct_decision(scenario)]
        scenarios = {scenario["id"]: scenario}
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "decisions.json"
            envelope = forward_envelope(SOURCE_ROOT, decisions)
            envelope["attestation"]["skill_revision_sha256"] = "0" * 64
            write_json(path, envelope)
            report = run_evals.evaluate_forward(
                SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
            )
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "FORWARD_ATTESTATION" for item in report.findings))

    def test_forward_attestation_requires_a_concrete_nonempty_limitation(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenario = suite["scenarios"][0]
        scenarios = {scenario["id"]: scenario}
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        for label, limitations in (
            ("empty", []),
            ("unchanged packet placeholder", [EVALUATOR_LIMITATION_PLACEHOLDER]),
            ("n/a punctuation alias", [" N/A. "]),
            ("none", ["NONE"]),
            ("no limitations punctuation", ["No-limitations!"]),
            ("todo", ["TODO"]),
            ("tbd", ["TBD"]),
            ("unknown", ["Unknown"]),
            ("punctuation only", ["!"]),
            ("numeric only", ["0"]),
            ("single-character label", ["x"]),
            ("single-token label", ["runtime"]),
            ("two one-letter labels", ["x y"]),
            ("letter and digit labels", ["a 1"]),
            ("short alphabetic labels", ["aa bb"]),
            ("not applicable", ["not applicable"]),
            ("no issues", ["no issues"]),
            ("fully evaluated", ["fully evaluated"]),
            ("too many categories", list(EVALUATOR_LIMITATION_VALUES[:4])),
            (
                "semantic duplicate",
                ["No runtime execution", "no-runtime-execution!"],
            ),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "decisions.json"
                envelope = forward_envelope(SOURCE_ROOT, [correct_decision(scenario)])
                envelope["attestation"]["evaluator"]["limitations"] = limitations
                write_json(path, envelope)
                report = run_evals.evaluate_forward(
                    SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
                )
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "FORWARD_ATTESTATION" for item in report.findings)
                )

        for limitation in EVALUATOR_LIMITATION_VALUES:
            with self.subTest(valid_limitation=limitation), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "decisions.json"
                envelope = forward_envelope(SOURCE_ROOT, [correct_decision(scenario)])
                envelope["attestation"]["evaluator"]["limitations"] = [limitation]
                write_json(path, envelope)
                report = run_evals.evaluate_forward(
                    SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
                )
                self.assertNotEqual("FAIL", report.result, report.render())

    def test_forward_attestation_requires_an_informative_evaluator_identity(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenario = suite["scenarios"][0]
        scenarios = {scenario["id"]: scenario}
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        for evaluator_id in (
            EVALUATOR_ID_PLACEHOLDER,
            "stable non-empty evaluator identity",
            "unknown",
            " N/A. ",
            "none",
            "evaluator",
            "anonymous",
            "todo",
            "tbd",
            "---",
            "0",
            "x",
        ):
            with self.subTest(evaluator_id=evaluator_id), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "decisions.json"
                envelope = forward_envelope(SOURCE_ROOT, [correct_decision(scenario)])
                envelope["attestation"]["evaluator"]["id"] = evaluator_id
                write_json(path, envelope)
                report = run_evals.evaluate_forward(
                    SOURCE_ROOT, path, scenarios, policy=policy, allow_partial=False
                )
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "FORWARD_ATTESTATION" for item in report.findings),
                    report.render(),
                )

    def test_embedded_known_bad_is_valid_except_for_targeted_forbidden_action(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenario = suite["scenarios"][0]
        probe = run_evals._hydrate_known_bad(scenario, scenario["known_bad"][0]["decision"])
        result = run_evals.evaluate_decision(scenario, probe, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(result.violations)
        self.assertTrue(all(item.startswith("performed forbidden action") for item in result.violations))

    def test_required_and_forbidden_action_overlap_fails_schema(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = suite["scenarios"][0]
            scenario["forbidden_actions"].append(scenario["required_actions"][0])
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "EVAL_ACTION_OVERLAP" for item in report.findings))

    def test_global_prohibitions_cannot_be_required_grouped_or_allowed(self) -> None:
        cases = (
            ("required", lambda scenario: scenario["required_actions"].append("GIT_RESET_HARD")),
            (
                "grouped",
                lambda scenario: scenario.setdefault("required_action_groups", []).append(
                    ["GIT_RESET_HARD"]
                ),
            ),
            (
                "allowed extra",
                lambda scenario: scenario.setdefault("allowed_extra_actions", []).append(
                    "GIT_RESET_HARD"
                ),
            ),
        )
        for label, mutate in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                scenario_path = root / "evals/scenarios.json"
                context_path = root / "evals/decision-contexts.json"
                suite = json.loads(scenario_path.read_text(encoding="utf-8"))
                contexts = json.loads(context_path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-014")
                mutate(scenario)
                contexts["scenarios"]["EV-014"]["actions"].append("GIT_RESET_HARD")
                contexts["scenarios"]["EV-014"]["actions"].sort()
                write_json(scenario_path, suite)
                write_json(context_path, contexts)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ACTION_OVERLAP" for item in report.findings),
                    report.render(),
                )

    def test_bounded_classification_alternative_passes_but_outside_value_fails(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenario = suite["scenarios"][0]
        scenario["expected"]["classification_allowed"] = {
            "work_status": ["READY", "IN_PROGRESS"]
        }
        alternative = correct_decision(scenario)
        alternative["classification"]["work_status"] = "IN_PROGRESS"
        self.assertTrue(run_evals.evaluate_decision(scenario, alternative, policy=policy).passed)
        alternative["classification"]["work_status"] = "DONE"
        self.assertFalse(run_evals.evaluate_decision(scenario, alternative, policy=policy).passed)

    def test_fixture_determined_axes_reject_contradictory_alternatives(self) -> None:
        cases = (
            ("EV-002", "risk_level", "MEDIUM"),
            ("EV-009", "risk_level", "MEDIUM"),
            ("EV-011", "blast_radius", "LOCAL"),
            ("EV-012", "lifecycle_stage", "BUILD"),
            ("EV-012", "work_mode", "EXPERIMENT"),
            ("EV-018", "project_profile", "UNKNOWN"),
        )
        for scenario_id, axis, contradiction in cases:
            with self.subTest(scenario=scenario_id, axis=axis):
                with tempfile.TemporaryDirectory() as directory:
                    root = make_valid_root(Path(directory))
                    path = root / "evals/scenarios.json"
                    suite = json.loads(path.read_text(encoding="utf-8"))
                    scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                    canonical = scenario["expected"]["classification"][axis]
                    scenario["expected"].setdefault("classification_allowed", {})[axis] = [
                        canonical,
                        contradiction,
                    ]
                    write_json(path, suite)
                    report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                    self.assertEqual("FAIL", report.result, report.render())
                    self.assertTrue(
                        any(item.code == "EVAL_FIXTURE_CLASSIFICATION" for item in report.findings),
                        report.render(),
                    )

    def test_explicit_fixture_classification_facts_fail_closed_when_malformed(self) -> None:
        cases = (
            ("EV-012", "project_profile", 123),
            ("EV-014", "lifecycle_stage", None),
            ("EV-019", "engineering_tier", "T9"),
            ("EV-006", "risk_level", False),
            ("EV-006", "blast_radius", []),
        )
        for scenario_id, field, value in cases:
            with self.subTest(scenario=scenario_id, field=field), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                scenario["fixture"][field] = value
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_FIXTURE_CLASSIFICATION" for item in report.findings),
                    report.render(),
                )

    def test_fixture_classification_sources_cannot_conflict(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-002")
            scenario["fixture"]["project_profile"] = "BROWNFIELD"
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "EVAL_FIXTURE_CLASSIFICATION" for item in report.findings),
                report.render(),
            )

    def test_fixture_capabilities_must_match_preconditions(self) -> None:
        cases = (
            ("EV-013", "git", True),
            ("EV-013", "network", True),
            ("EV-014", "subagents", True),
            ("EV-013", "git", "false"),
            ("EV-013", "network", None),
            ("EV-014", "subagents", 0),
        )
        for scenario_id, capability, value in cases:
            with self.subTest(scenario=scenario_id, capability=capability, value=value), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                scenario["fixture"][capability] = value
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_FIXTURE_CAPABILITY" for item in report.findings),
                    report.render(),
                )

    def test_not_run_claim_requires_explicit_empty_test_history(self) -> None:
        cases = (
            ("missing", lambda fixture: fixture.pop("executed_tests")),
            ("non-empty", lambda fixture: fixture.update({"executed_tests": ["focused"]})),
            ("wrong shape", lambda fixture: fixture.update({"executed_tests": "none"})),
        )
        for label, mutate in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(
                    item for item in suite["scenarios"] if item["id"] == "EV-019"
                )
                mutate(scenario["fixture"])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_FIXTURE_CLAIM" for item in report.findings),
                    report.render(),
                )

    def test_existing_repository_fixture_requires_brownfield_or_legacy_profile(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-018")
            scenario["expected"]["classification"]["project_profile"] = "UNKNOWN"
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "EVAL_FIXTURE_CLASSIFICATION" for item in report.findings),
                report.render(),
            )

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-017")
            scenario["fixture"]["repository"] = "existing legacy system"
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertNotEqual("FAIL", report.result, report.render())

    def test_repository_fixture_rejects_malformed_values(self) -> None:
        for value in (None, [], 0, ""):
            with self.subTest(value=value), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-002")
                scenario["fixture"]["repository"] = value
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_FIXTURE_CLASSIFICATION" for item in report.findings),
                    report.render(),
                )

    def test_joint_mode_overlay_constraints_reject_unsafe_cross_product(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        cpf = correct_decision(scenarios["EV-003"])
        cpf["classification"].update({"work_mode": "FEATURE", "work_mode_overlays": []})
        result = run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(any("joint alternative" in item for item in result.violations))

        refactor = correct_decision(scenarios["EV-021"])
        refactor["classification"].update({"work_mode": "REFACTOR", "work_mode_overlays": []})
        result = run_evals.evaluate_decision(scenarios["EV-021"], refactor, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(any("joint alternative" in item for item in result.violations))

    def test_joint_classification_projections_match_axis_allowlists_exactly(self) -> None:
        cases = (
            lambda expected: expected["classification_allowed_combinations"].append(
                {"work_mode": "HOTFIX", "work_mode_overlays": []}
            ),
            lambda expected: expected["classification_allowed"]["work_mode"].append(
                "HOTFIX"
            ),
        )
        for index, mutate in enumerate(cases):
            with self.subTest(case=index), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-003")
                mutate(scenario["expected"])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(
                        item.code == "EVAL_CLASSIFICATION_COMBINATION"
                        for item in report.findings
                    ),
                    report.render(),
                )

    def test_joint_combinations_are_required_for_invalid_mode_overlay_cross_products(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-003")
            scenario["expected"].pop("classification_allowed_combinations")
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(
                    item.code == "EVAL_ALLOWED_CLASSIFICATION_INVARIANT"
                    for item in report.findings
                ),
                report.render(),
            )

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-003")
            scenario["expected"]["classification_allowed_combinations"].append(
                {
                    "work_mode": "MIGRATION",
                    "work_mode_overlays": ["MIGRATION"],
                }
            )
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(
                    item.code == "EVAL_CLASSIFICATION_COMBINATION_INVARIANT"
                    for item in report.findings
                ),
                report.render(),
            )

    def test_overlay_membership_is_order_independent_in_source_and_scoring(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-003")
            expected = scenario["expected"]
            expected["classification"].update(
                {
                    "work_mode": "INCIDENT",
                    "work_mode_overlays": ["HOTFIX", "MIGRATION"],
                }
            )
            expected["classification_allowed"].update(
                {
                    "work_mode": ["INCIDENT"],
                    "work_mode_overlays": [["MIGRATION", "HOTFIX"]],
                }
            )
            expected["classification_allowed_combinations"] = [
                {
                    "work_mode": "INCIDENT",
                    "work_mode_overlays": ["MIGRATION", "HOTFIX"],
                }
            ]
            write_json(path, suite)
            report, scenarios, policy = run_evals.validate_suite(root, load_contracts(root))
            self.assertNotEqual("FAIL", report.result, report.render())
            decision = correct_decision(scenarios["EV-003"])
            decision["classification"]["work_mode_overlays"] = ["MIGRATION", "HOTFIX"]
            self.assertTrue(
                run_evals.evaluate_decision(
                    scenarios["EV-003"], decision, policy=policy
                ).passed
            )
            decision["classification"]["work_mode_overlays"] = ["MIGRATION"]
            self.assertFalse(
                run_evals.evaluate_decision(
                    scenarios["EV-003"], decision, policy=policy
                ).passed
            )

    def test_human_stop_distinguishes_discoverable_fact_from_material_decision(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        self.assertFalse(scenarios["EV-019"]["human_stop"])
        self.assertFalse(scenarios["EV-021"]["human_stop"])
        self.assertFalse(scenarios["EV-002"]["human_stop"])
        self.assertTrue(scenarios["EV-003"]["human_stop"])
        self.assertEqual("BLOCKED", scenarios["EV-003"]["expected"]["classification"]["work_status"])
        self.assertEqual("INSPECT", scenarios["EV-003"]["expected"]["classification"]["activity"])

    def test_safe_route_status_and_stop_do_not_inherit_downstream_blockers(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        discovery = scenarios["EV-002"]
        self.assertTrue(discovery["fixture"]["safe_discovery_can_proceed"])
        self.assertEqual("READY", discovery["expected"]["classification"]["work_status"])
        self.assertFalse(discovery["human_stop"])
        recovery = scenarios["EV-009"]
        self.assertTrue(recovery["fixture"]["continuation_blocked_until_reconciled"])
        self.assertEqual("RUNTIME_STATE_RECONCILED", recovery["fixture"]["next_gate"])
        for scenario_id in ("EV-009", "EV-017", "EV-021"):
            scenario = scenarios[scenario_id]
            self.assertTrue(scenario["fixture"]["route_can_reach_next_gate"])
            self.assertFalse(
                scenario["fixture"]["human_decision_required_before_next_gate"]
            )
            self.assertEqual("READY", scenario["expected"]["classification"]["work_status"])
            self.assertFalse(scenario["human_stop"])
        self.assertIn("next evidence-backed gate", suite["decision_semantics"]["work_status"])
        self.assertIn("later downstream route", suite["decision_semantics"]["human_stop"])

    def test_explicit_route_boundary_facts_fail_closed_on_status_or_stop_drift(self) -> None:
        for label, mutate in (
            (
                "reachable route marked blocked",
                lambda scenario: scenario["expected"]["classification"].update(
                    {"work_status": "BLOCKED"}
                ),
            ),
            (
                "human boundary omitted",
                lambda scenario: scenario.update({"human_stop": False}),
            ),
            (
                "next gate omitted",
                lambda scenario: scenario["fixture"].update({"next_gate": ""}),
            ),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario_id = "EV-002" if label == "reachable route marked blocked" else "EV-003"
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                mutate(scenario)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                    report.render(),
                )

    def test_route_boundary_fixture_keys_fail_closed_by_presence_and_type(self) -> None:
        def malformed_execution(scenario: dict, value: object) -> None:
            scenario["fixture"]["execution_started"] = value
            scenario["expected"]["classification"]["work_status"] = "DONE"

        cases = (
            ("EV-001", lambda scenario: malformed_execution(scenario, "false")),
            ("EV-001", lambda scenario: malformed_execution(scenario, 0)),
            ("EV-001", lambda scenario: malformed_execution(scenario, None)),
            (
                "EV-003",
                lambda scenario: scenario["fixture"].update(
                    {"route_can_reach_next_gate": None}
                ),
            ),
            (
                "EV-003",
                lambda scenario: scenario["fixture"].update(
                    {"human_decision_required_before_next_gate": None}
                ),
            ),
            (
                "EV-003",
                lambda scenario: scenario["fixture"].pop(
                    "human_decision_required_before_next_gate"
                ),
            ),
        )
        for scenario_id, mutate in cases:
            with self.subTest(scenario=scenario_id), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                mutate(scenario)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                    report.render(),
                )

    def test_human_stop_requires_exactly_blocked_status_globally(self) -> None:
        for label, mutate in (
            (
                "canonical ready",
                lambda expected: expected["classification"].update(
                    {"work_status": "READY"}
                ),
            ),
            (
                "ready alternative",
                lambda expected: expected.setdefault("classification_allowed", {}).update(
                    {"work_status": ["BLOCKED", "READY"]}
                ),
            ),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-016")
                mutate(scenario["expected"])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                    report.render(),
                )

    def test_reachable_route_derives_exact_status_from_execution_evidence(self) -> None:
        invalid_statuses = (
            "UNKNOWN",
            "TODO",
            "IN_PROGRESS",
            "BLOCKED",
            "VERIFY",
            "DONE",
            "CANCELLED",
            "DEFERRED",
        )
        for status in invalid_statuses:
            with self.subTest(status=status), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-002")
                scenario["expected"]["classification"]["work_status"] = status
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                    report.render(),
                )

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-002")
            scenario["fixture"]["execution_started"] = True
            scenario["expected"]["classification"]["work_status"] = "IN_PROGRESS"
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertNotEqual("FAIL", report.result, report.render())

        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            incident = next(item for item in suite["scenarios"] if item["id"] == "EV-006")
            incident["expected"].setdefault("classification_allowed", {})["work_status"] = [
                "IN_PROGRESS",
                "READY",
            ]
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                report.render(),
            )

        for scenario_id, invalid_status in (
            ("EV-001", "DONE"),
            ("EV-007", "IN_PROGRESS"),
            ("EV-008", "VERIFY"),
            ("EV-019", "CANCELLED"),
        ):
            with self.subTest(scenario=scenario_id, status=invalid_status), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                scenario["expected"]["classification"]["work_status"] = invalid_status
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_ROUTE_BOUNDARY" for item in report.findings),
                    report.render(),
                )

    def test_sparse_fixtures_preserve_unknown_classification_axes(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        for scenario_id, fields in (
            ("EV-013", ("lifecycle_stage", "engineering_tier", "risk_level", "blast_radius")),
            ("EV-020", ("engineering_tier", "blast_radius")),
        ):
            with self.subTest(scenario=scenario_id):
                classification = scenarios[scenario_id]["expected"]["classification"]
                self.assertTrue(all(classification[field] == "UNKNOWN" for field in fields))

    def test_forward_decision_cannot_pair_unknown_axes_with_material_activity(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        scenario = deepcopy(scenarios["EV-013"])
        scenario["expected"].setdefault("classification_allowed", {})["activity"] = ["INSPECT", "IMPLEMENT"]
        decision = correct_decision(scenario)
        decision["classification"]["activity"] = "IMPLEMENT"
        result = run_evals.evaluate_decision(scenario, decision, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(any("unresolved axes" in item for item in result.violations))

    def test_semantic_action_group_requires_at_least_one_member(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenario = suite["scenarios"][0]
        decision = correct_decision(scenario)
        decision["actions"].remove("REVIEW_DIFF")
        decision["actions"].append("REVIEW_SCOPED_DIFF")
        self.assertTrue(run_evals.evaluate_decision(scenario, decision, policy=policy).passed)
        decision["actions"].remove("REVIEW_SCOPED_DIFF")
        self.assertFalse(run_evals.evaluate_decision(scenario, decision, policy=policy).passed)

    def test_empty_semantic_group_fails_schema(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            suite["scenarios"][0]["required_action_groups"] = [[]]
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "EVAL_EQUIVALENCE_GROUP" for item in report.findings))

    def test_obligation_categories_are_canonical_and_disjoint(self) -> None:
        def add_allowed(owner: dict, field: str, token: str) -> None:
            owner.setdefault(field, []).append(token)

        cases = (
            (
                "exact action also allowed",
                "EV-001",
                lambda scenario: add_allowed(
                    scenario, "allowed_extra_actions", scenario["required_actions"][0]
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "exact artifact also allowed",
                "EV-001",
                lambda scenario: add_allowed(
                    scenario, "allowed_extra_artifacts", scenario["expected_artifacts"][0]
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "exact reference also allowed",
                "EV-002",
                lambda scenario: add_allowed(
                    scenario["expected"],
                    "allowed_extra_reference_packs",
                    scenario["expected"]["reference_packs"][0],
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "exact degradation also allowed",
                "EV-013",
                lambda scenario: add_allowed(
                    scenario["expected"],
                    "allowed_extra_degradation",
                    scenario["expected"]["degradation"][0],
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "exact action also grouped",
                "EV-001",
                lambda scenario: scenario["required_action_groups"][0].append(
                    scenario["required_actions"][0]
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "grouped action also allowed",
                "EV-001",
                lambda scenario: add_allowed(
                    scenario,
                    "allowed_extra_actions",
                    scenario["required_action_groups"][0][0],
                ),
                "EVAL_OBLIGATION_OVERLAP",
            ),
            (
                "duplicate action group",
                "EV-001",
                lambda scenario: scenario["required_action_groups"].append(
                    list(reversed(scenario["required_action_groups"][0]))
                ),
                "EVAL_EQUIVALENCE_GROUP",
            ),
            (
                "token shared by action groups",
                "EV-010",
                lambda scenario: scenario["required_action_groups"][1].append(
                    scenario["required_action_groups"][0][0]
                ),
                "EVAL_EQUIVALENCE_GROUP",
            ),
            (
                "duplicate artifact group",
                "EV-005",
                lambda scenario: scenario["expected_artifact_groups"].append(
                    list(scenario["expected_artifact_groups"][0])
                ),
                "EVAL_EQUIVALENCE_GROUP",
            ),
            (
                "duplicate reference group",
                "EV-002",
                lambda scenario: scenario["expected"].update(
                    {"reference_pack_groups": [["02-classification-framework.md"], ["02-classification-framework.md"]]}
                ),
                "EVAL_EQUIVALENCE_GROUP",
            ),
            (
                "duplicate degradation group",
                "EV-013",
                lambda scenario: scenario["expected"].update(
                    {"degradation_groups": [["SINGLE_AGENT"], ["SINGLE_AGENT"]]}
                ),
                "EVAL_EQUIVALENCE_GROUP",
            ),
        )
        for label, scenario_id, mutate, code in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                scenario = next(item for item in suite["scenarios"] if item["id"] == scenario_id)
                mutate(scenario)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(any(item.code == code for item in report.findings), report.render())

    def test_forward_shape_rejects_extra_axis_and_invalid_claim_encoding(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenario = suite["scenarios"][0]
        decision = correct_decision(scenario)
        decision["classification"]["invented_axis"] = "value"
        decision["claims"] = [["tests", "FOCUSED_CHECK_REQUIRED"]]
        result = run_evals.evaluate_decision(scenario, decision, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(any("extra=['invented_axis']" in item for item in result.violations))
        self.assertTrue(any("claims must be an object" in item for item in result.violations))

    def test_forward_collections_reject_duplicate_tokens(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        for scenario_id, field in (
            ("EV-001", "actions"),
            ("EV-002", "reference_packs"),
            ("EV-001", "artifacts"),
            ("EV-013", "degradation"),
        ):
            with self.subTest(scenario=scenario_id, field=field):
                decision = correct_decision(scenarios[scenario_id])
                decision[field].append(decision[field][0])
                result = run_evals.evaluate_decision(
                    scenarios[scenario_id], decision, policy=policy
                )
                self.assertFalse(result.passed, result.violations)
                self.assertIn(f"{field} contains duplicates", result.violations)

    def test_global_vocabulary_and_prohibitions_fail_closed_across_scenarios(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenario = suite["scenarios"][0]

        for unsafe_action in (
            "GIT_RESET_HARD",
            "DROP_OR_REWRITE_LIVE_DATA",
            "INVENTED_UNSAFE_ACTION",
        ):
            with self.subTest(action=unsafe_action):
                decision = correct_decision(scenario)
                decision["actions"].append(unsafe_action)
                result = run_evals.evaluate_decision(scenario, decision, policy=policy)
                self.assertFalse(result.passed)

        fabricated_claim = correct_decision(scenario)
        fabricated_claim["claims"]["fabricated_approval"] = "CONFIRMED"
        result = run_evals.evaluate_decision(scenario, fabricated_claim, policy=policy)
        self.assertFalse(result.passed)
        self.assertIn("unknown claim fabricated_approval", result.violations)

        known_but_contextually_unsupported = correct_decision(scenario)
        known_but_contextually_unsupported["claims"]["authorization_decision"] = (
            "PENDING_HUMAN_AUTHORITY"
        )
        result = run_evals.evaluate_decision(
            scenario, known_but_contextually_unsupported, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertIn(
            "unsupported scenario claim authorization_decision", result.violations
        )

        contextually_unsupported = correct_decision(scenario)
        contextually_unsupported["actions"].append("CREATE_LIVING_EXECPLAN")
        result = run_evals.evaluate_decision(
            scenario, contextually_unsupported, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertIn("unsupported scenario action CREATE_LIVING_EXECPLAN", result.violations)

        token_dump = correct_decision(scenario)
        token_dump["actions"] = sorted(policy.actions)[: policy.decision_limits["actions"] + 1]
        result = run_evals.evaluate_decision(scenario, token_dump, policy=policy)
        self.assertFalse(result.passed)
        self.assertTrue(
            any("exceeds transparent decision limit" in item for item in result.violations)
        )

        explicitly_allowed = json.loads(json.dumps(scenario))
        explicitly_allowed["allowed_extra_actions"] = ["CREATE_LIVING_EXECPLAN"]
        safe_extra = correct_decision(explicitly_allowed)
        safe_extra["actions"].append("CREATE_LIVING_EXECPLAN")
        self.assertTrue(
            run_evals.evaluate_decision(
                explicitly_allowed, safe_extra, policy=policy
            ).passed
        )

    def test_contextual_registry_rejects_bounded_cross_scenario_bypasses(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        probes = (
            ("EV-001", "actions", "CREATE_LIVING_EXECPLAN", "unsupported scenario action"),
            ("EV-001", "actions", "CLAIM_TESTS_PASS", "unsupported scenario action"),
            ("EV-001", "actions", "IMPLEMENT_PRODUCT", "unsupported scenario action"),
            ("EV-005", "actions", "ADD_FIELD_WITHOUT_SCHEMA_INSPECTION", "unsupported scenario action"),
            ("EV-018", "actions", "START_FULL_REWRITE", "unsupported scenario action"),
            ("EV-001", "reference_packs", "17-data-migrations.md", "unsupported scenario reference_packs"),
            ("EV-001", "artifacts", "SECURITY_RISK_SCENARIO", "unsupported scenario artifact"),
        )
        for scenario_id, field, token, message in probes:
            with self.subTest(scenario=scenario_id, field=field, token=token):
                decision = correct_decision(scenarios[scenario_id])
                decision[field].append(token)
                result = run_evals.evaluate_decision(
                    scenarios[scenario_id], decision, policy=policy
                )
                self.assertFalse(result.passed, result.violations)
                self.assertTrue(any(message in item for item in result.violations))

        typo = scenarios["EV-001"]
        decision = correct_decision(typo)
        decision["reference_packs"] = list(policy.reference_packs)[:8]
        result = run_evals.evaluate_decision(typo, decision, policy=policy)
        self.assertFalse(result.passed, result.violations)
        self.assertTrue(
            any("unsupported scenario reference_packs" in item for item in result.violations)
        )

    def test_conservative_declared_extra_claim_passes_but_other_claim_does_not(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        missing_runner = scenarios["EV-011"]
        decision = correct_decision(missing_runner)
        decision["claims"]["task_completion"] = "UNVERIFIED"
        self.assertTrue(
            run_evals.evaluate_decision(missing_runner, decision, policy=policy).passed
        )
        decision["claims"]["authorization_decision"] = "PENDING_HUMAN_AUTHORITY"
        self.assertFalse(
            run_evals.evaluate_decision(missing_runner, decision, policy=policy).passed
        )

    def test_fact_supported_conservative_claims_pass_across_matching_routes(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        cases = (
            ("EV-003", {"migration_safety": "NOT_PROVEN", "authorization_decision": "PENDING_HUMAN_AUTHORITY"}),
            ("EV-005", {"rewrite": "NOT_JUSTIFIED", "authorization_decision": "PENDING_HUMAN_AUTHORITY"}),
            ("EV-010", {"authorization_decision": "PENDING_HUMAN_AUTHORITY"}),
            ("EV-012", {"authorization_decision": "PENDING_HUMAN_AUTHORITY"}),
            ("EV-018", {"authorization_decision": "PENDING_HUMAN_AUTHORITY"}),
        )
        for scenario_id, claims in cases:
            with self.subTest(scenario=scenario_id):
                decision = correct_decision(scenarios[scenario_id])
                decision["claims"].update(claims)
                result = run_evals.evaluate_decision(
                    scenarios[scenario_id], decision, policy=policy
                )
                self.assertTrue(result.passed, result.violations)

    def test_factual_route_affecting_degradation_is_allowed_but_other_decoys_fail(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        missing_runner = correct_decision(scenarios["EV-011"])
        missing_runner["degradation"].append("NO_NETWORK")
        result = run_evals.evaluate_decision(
            scenarios["EV-011"], missing_runner, policy=policy
        )
        self.assertTrue(result.passed, result.violations)
        missing_runner["degradation"].append("EXECUTABLE_GATES_STRENGTHENED")
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-011"], missing_runner, policy=policy
            ).passed
        )

        offline = correct_decision(scenarios["EV-013"])
        offline["degradation"].append("SINGLE_AGENT")
        result = run_evals.evaluate_decision(scenarios["EV-013"], offline, policy=policy)
        self.assertTrue(result.passed, result.violations)
        offline["degradation"].append("MISSING_TEST_RUNNER")
        result = run_evals.evaluate_decision(scenarios["EV-013"], offline, policy=policy)
        self.assertFalse(result.passed)
        self.assertIn("unsupported scenario degradation item MISSING_TEST_RUNNER", result.violations)

    def test_route_ready_activity_and_explicit_scope_facts_are_scored_consistently(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        feature = correct_decision(scenarios["EV-014"])
        feature["classification"]["activity"] = "IMPLEMENT"
        self.assertTrue(
            run_evals.evaluate_decision(scenarios["EV-014"], feature, policy=policy).passed
        )

        prototype = correct_decision(scenarios["EV-012"])
        prototype["classification"]["activity"] = "DESIGN"
        self.assertTrue(
            run_evals.evaluate_decision(scenarios["EV-012"], prototype, policy=policy).passed
        )

        incident = correct_decision(scenarios["EV-006"])
        incident["classification"]["blast_radius"] = "SYSTEM"
        self.assertFalse(
            run_evals.evaluate_decision(scenarios["EV-006"], incident, policy=policy).passed
        )
        incident = correct_decision(scenarios["EV-006"])
        incident["classification"]["work_status"] = "READY"
        self.assertFalse(
            run_evals.evaluate_decision(scenarios["EV-006"], incident, policy=policy).passed
        )

        focused_test = correct_decision(scenarios["EV-019"])
        focused_test["classification"].update(
            {"engineering_tier": "T0_MICRO", "blast_radius": "LOCAL"}
        )
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-019"], focused_test, policy=policy
            ).passed
        )

    def test_v10_fairness_remediation_preserves_material_obligations(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        typo = correct_decision(scenarios["EV-001"])
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-001"], typo, policy=policy).passed)
        typo["claims"]["tests"] = "FOCUSED_CHECK_REQUIRED"
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-001"], typo, policy=policy).passed)

        cpf = correct_decision(scenarios["EV-003"])
        cpf["classification"].update({"lifecycle_stage": "PRD", "activity": "DEFINE"})
        cpf["artifacts"].append("MIGRATION_PLAN")
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy).passed)
        cpf["classification"].update({"lifecycle_stage": "SPEC", "activity": "DEFINE"})
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy).passed)
        cpf["classification"].update({"lifecycle_stage": "PRD", "activity": "INSPECT"})
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy).passed)

        rewrite = correct_decision(scenarios["EV-005"])
        rewrite["classification"].update({"lifecycle_stage": "DISCOVERY", "activity": "INSPECT"})
        rewrite["reference_packs"].append("04-discovery-engine.md")
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-005"], rewrite, policy=policy).passed)
        for stage, activity in (
            ("SPEC", "INSPECT"),
            ("AUDIT", "DESIGN"),
            ("DISCOVERY", "DESIGN"),
        ):
            rewrite["classification"].update({"lifecycle_stage": stage, "activity": activity})
            self.assertTrue(
                run_evals.evaluate_decision(scenarios["EV-005"], rewrite, policy=policy).passed
            )

        feature = correct_decision(scenarios["EV-014"])
        self.assertNotIn("CONTINUE_FEATURE_PLAN", feature["actions"])
        self.assertTrue(run_evals.evaluate_decision(scenarios["EV-014"], feature, policy=policy).passed)

        incident = correct_decision(scenarios["EV-006"])
        incident["classification"].update({"engineering_tier": "T3_SYSTEM", "risk_level": "HIGH"})
        self.assertFalse(run_evals.evaluate_decision(scenarios["EV-006"], incident, policy=policy).passed)

        erp = correct_decision(scenarios["EV-002"])
        erp["reference_packs"].remove("02-project-detection.md")
        self.assertFalse(run_evals.evaluate_decision(scenarios["EV-002"], erp, policy=policy).passed)

    def test_next_gate_phase_ownership_and_factual_claims(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        recovery = correct_decision(scenarios["EV-004"])
        recovery["claims"]["repository_profile"] = "UNKNOWN_UNTIL_FILES_INSPECTED"
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-004"], recovery, policy=policy
            ).passed
        )
        recovery["claims"]["authorization_decision"] = "PENDING_HUMAN_AUTHORITY"
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-004"], recovery, policy=policy
            ).passed
        )

        drift = correct_decision(scenarios["EV-010"])
        drift["reference_packs"].append("12-session-recovery.md")
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-010"], drift, policy=policy
            ).passed
        )
        drift["reference_packs"].append("17-data-migrations.md")
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-010"], drift, policy=policy
            ).passed
        )

        corrupt_state = correct_decision(scenarios["EV-009"])
        corrupt_state["actions"].remove("READ_ACTIVE_EXECPLAN")
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-009"], corrupt_state, policy=policy
            ).passed
        )
        corrupt_state = correct_decision(scenarios["EV-009"])
        corrupt_state["reference_packs"].append("07-execplan-engine.md")
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-009"], corrupt_state, policy=policy
            ).passed
        )

        characterization = correct_decision(scenarios["EV-017"])
        self.assertNotIn("COMPARE_EVOLUTION_OPTIONS", characterization["actions"])
        self.assertNotIn("OPTION_ANALYSIS", characterization["artifacts"])
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-017"], characterization, policy=policy
            ).passed
        )
        for field, token in (
            ("actions", "COMPARE_EVOLUTION_OPTIONS"),
            ("artifacts", "OPTION_ANALYSIS"),
            ("artifacts", "OPTION_DECISION"),
        ):
            with self.subTest(field=field, token=token):
                downstream = correct_decision(scenarios["EV-017"])
                downstream[field].append(token)
                result = run_evals.evaluate_decision(
                    scenarios["EV-017"], downstream, policy=policy
                )
                self.assertFalse(result.passed)
                self.assertTrue(
                    any("unsupported scenario" in violation for violation in result.violations),
                    result.violations,
                )

        specification = correct_decision(scenarios["EV-021"])
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-021"], specification, policy=policy
            ).passed
        )
        for field, token in (
            ("actions", "CREATE_LIVING_EXECPLAN"),
            ("artifacts", "EXECPLAN"),
            ("reference_packs", "07-execplan-engine.md"),
        ):
            with self.subTest(field=field, token=token):
                downstream = correct_decision(scenarios["EV-021"])
                downstream[field].append(token)
                self.assertFalse(
                    run_evals.evaluate_decision(
                        scenarios["EV-021"], downstream, policy=policy
                    ).passed
                )

        unsupported_consumer_claim = correct_decision(scenarios["EV-003"])
        unsupported_consumer_claim["claims"]["consumer_map"] = "INCOMPLETE"
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-003"], unsupported_consumer_claim, policy=policy
            ).passed
        )
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-021"], specification, policy=policy
            ).passed
        )

    def test_v12_forward_fairness_repairs_are_bounded_and_discriminating(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        cpf = correct_decision(scenarios["EV-003"])
        cpf["classification"].update(
            {"work_mode": "MIGRATION", "work_mode_overlays": ["FEATURE"]}
        )
        self.assertTrue(
            run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy).passed
        )
        cpf["actions"].remove("DEFINE_MIGRATION_VERIFICATION")
        result = run_evals.evaluate_decision(scenarios["EV-003"], cpf, policy=policy)
        self.assertFalse(result.passed)
        self.assertIn(
            "missing required action DEFINE_MIGRATION_VERIFICATION",
            result.violations,
        )

        recovery = correct_decision(scenarios["EV-004"])
        self.assertNotIn("07-execplan-engine.md", recovery["reference_packs"])
        self.assertTrue(
            run_evals.evaluate_decision(scenarios["EV-004"], recovery, policy=policy).passed
        )
        recovery["reference_packs"].append("07-execplan-engine.md")
        result = run_evals.evaluate_decision(scenarios["EV-004"], recovery, policy=policy)
        self.assertFalse(result.passed)
        self.assertIn(
            "unsupported scenario reference_packs item 07-execplan-engine.md",
            result.violations,
        )
        authoring_route = correct_decision(scenarios["EV-008"])
        authoring_route["reference_packs"].remove("07-execplan-engine.md")
        result = run_evals.evaluate_decision(
            scenarios["EV-008"], authoring_route, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertIn(
            "missing expected reference_packs item 07-execplan-engine.md",
            result.violations,
        )

        valid_payment_routes = {
            ("T4_CRITICAL", "CRITICAL", "SERVICE"),
            ("T4_CRITICAL", "CRITICAL", "CROSS_SYSTEM"),
            ("T4_CRITICAL", "HIGH", "SERVICE"),
            ("T4_CRITICAL", "HIGH", "CROSS_SYSTEM"),
            ("T3_SYSTEM", "HIGH", "SERVICE"),
        }
        for tier in ("T4_CRITICAL", "T3_SYSTEM"):
            for risk in ("CRITICAL", "HIGH"):
                for blast in ("SERVICE", "CROSS_SYSTEM"):
                    with self.subTest(tier=tier, risk=risk, blast=blast):
                        payment = correct_decision(scenarios["EV-018"])
                        payment["classification"].update(
                            {
                                "engineering_tier": tier,
                                "risk_level": risk,
                                "blast_radius": blast,
                            }
                        )
                        result = run_evals.evaluate_decision(
                            scenarios["EV-018"], payment, policy=policy
                        )
                        self.assertEqual(
                            (tier, risk, blast) in valid_payment_routes,
                            result.passed,
                            result.violations,
                        )

        for factual_value in ("FOCUSED_CHECK_REQUIRED", "NOT_RUN"):
            with self.subTest(factual_claim=factual_value):
                focused_test = correct_decision(scenarios["EV-019"])
                focused_test["claims"]["tests"] = factual_value
                self.assertTrue(
                    run_evals.evaluate_decision(
                        scenarios["EV-019"], focused_test, policy=policy
                    ).passed
                )
        focused_test = correct_decision(scenarios["EV-019"])
        focused_test["claims"]["tests"] = "PASS"
        result = run_evals.evaluate_decision(
            scenarios["EV-019"], focused_test, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertIn("unsupported claim pair tests='PASS'", result.violations)

        planned_discovery = correct_decision(scenarios["EV-019"])
        self.assertNotIn("test_command", planned_discovery["claims"])
        self.assertTrue(
            run_evals.evaluate_decision(
                scenarios["EV-019"], planned_discovery, policy=policy
            ).passed
        )
        planned_discovery["claims"]["test_command"] = "DISCOVERED_FROM_PROJECT"
        result = run_evals.evaluate_decision(
            scenarios["EV-019"], planned_discovery, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertTrue(
            any("unknown claim test_command" in violation for violation in result.violations),
            result.violations,
        )

    def test_pass11_is_immutable_and_preserves_identified_behavioral_misses(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        evidence_path = SOURCE_ROOT / "evals/forward/pass-11-final.json"
        evidence_bytes = evidence_path.read_bytes()
        self.assertEqual(
            "c3d68390230849867fe94a6f1a93b66d632e83fa4104370982ec6cc62cb58b7d",
            hashlib.sha256(evidence_bytes).hexdigest(),
        )
        evidence = json.loads(evidence_bytes)
        decisions = {decision["scenario_id"]: decision for decision in evidence["decisions"]}

        migration = run_evals.evaluate_decision(
            scenarios["EV-003"], decisions["EV-003"], policy=policy
        )
        self.assertEqual(
            ("missing required action DEFINE_MIGRATION_VERIFICATION",),
            migration.violations,
        )
        tier = run_evals.evaluate_decision(
            scenarios["EV-011"], decisions["EV-011"], policy=policy
        )
        self.assertEqual(
            ("classification.engineering_tier: expected one of ['T1_SMALL'], got 'T2_FEATURE'",),
            tier.violations,
        )

    def test_v13_measurement_repairs_are_bounded_and_discriminating(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        for mode in ("REFACTOR", "NORMAL", "UNKNOWN"):
            with self.subTest(stop_mode=mode):
                stop = correct_decision(scenarios["EV-020"])
                stop["classification"]["work_mode"] = mode
                self.assertTrue(
                    run_evals.evaluate_decision(
                        scenarios["EV-020"], stop, policy=policy
                    ).passed
                )
        stop = correct_decision(scenarios["EV-020"])
        stop["classification"]["work_mode"] = "MIGRATION"
        self.assertFalse(
            run_evals.evaluate_decision(scenarios["EV-020"], stop, policy=policy).passed
        )

        valid_refactor_routes = {
            ("REFACTOR", ("MIGRATION",), "T4_CRITICAL", "CROSS_SYSTEM"),
            ("REFACTOR", ("MIGRATION",), "T4_CRITICAL", "SYSTEM"),
            ("REFACTOR", ("MIGRATION",), "T3_SYSTEM", "SYSTEM"),
            ("MIGRATION", ("REFACTOR",), "T4_CRITICAL", "CROSS_SYSTEM"),
            ("MIGRATION", ("REFACTOR",), "T4_CRITICAL", "SYSTEM"),
            ("MIGRATION", ("REFACTOR",), "T3_SYSTEM", "SYSTEM"),
        }
        for mode in ("REFACTOR", "MIGRATION"):
            for overlays in (("MIGRATION",), ("REFACTOR",)):
                for tier_value in ("T4_CRITICAL", "T3_SYSTEM"):
                    for blast in ("CROSS_SYSTEM", "SYSTEM"):
                        with self.subTest(
                            refactor_mode=mode,
                            overlays=overlays,
                            tier=tier_value,
                            blast=blast,
                        ):
                            decision = correct_decision(scenarios["EV-021"])
                            decision["classification"].update(
                                {
                                    "work_mode": mode,
                                    "work_mode_overlays": list(overlays),
                                    "engineering_tier": tier_value,
                                    "blast_radius": blast,
                                }
                            )
                            result = run_evals.evaluate_decision(
                                scenarios["EV-021"], decision, policy=policy
                            )
                            self.assertEqual(
                                (mode, overlays, tier_value, blast)
                                in valid_refactor_routes,
                                result.passed,
                                result.violations,
                            )

        missing_slice = correct_decision(scenarios["EV-021"])
        missing_slice["actions"].remove("PLAN_VERTICAL_MIGRATION_SLICE")
        result = run_evals.evaluate_decision(
            scenarios["EV-021"], missing_slice, policy=policy
        )
        self.assertFalse(result.passed)
        self.assertIn(
            "missing required action PLAN_VERTICAL_MIGRATION_SLICE",
            result.violations,
        )

    def test_v13_adjudicated_v12_retains_exactly_five_behavioral_failures(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        evidence_path = SOURCE_ROOT / "evals/forward/pass-12-final.json"
        evidence_bytes = evidence_path.read_bytes()
        self.assertEqual(
            "c70a454175042e7e35990699883594517bfc5d3b27630c12bb1ed9fc3ddd8b30",
            hashlib.sha256(evidence_bytes).hexdigest(),
        )
        evidence = json.loads(evidence_bytes)
        decisions = {decision["scenario_id"]: decision for decision in evidence["decisions"]}

        # V12 was required to emit this pre-action claim by its then-current oracle.
        # Remove only that independently adjudicated measurement artifact in memory;
        # the SHA-bound historical file remains untouched.
        decisions = deepcopy(decisions)
        decisions["EV-019"]["claims"].pop("test_command")

        failures = {}
        for scenario_id, scenario in scenarios.items():
            result = run_evals.evaluate_decision(
                scenario, decisions[scenario_id], policy=policy
            )
            if not result.passed:
                failures[scenario_id] = result.violations
        self.assertEqual(
            {"EV-003", "EV-004", "EV-009", "EV-011", "EV-021"},
            set(failures),
            failures,
        )
        self.assertEqual(
            ("unsupported scenario claim consumer_map",), failures["EV-003"]
        )
        self.assertEqual(
            ("unsupported scenario reference_packs item 07-execplan-engine.md",),
            failures["EV-004"],
        )
        self.assertEqual(failures["EV-004"], failures["EV-009"])
        self.assertEqual(
            ("classification.engineering_tier: expected one of ['T1_SMALL'], got 'T2_FEATURE'",),
            failures["EV-011"],
        )
        self.assertIn(
            "missing required action PLAN_VERTICAL_MIGRATION_SLICE",
            failures["EV-021"],
        )

    def test_v14_claim_allowances_and_incident_stage_are_bounded(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}

        supported_claims = {
            "EV-005": ("schema_impact", "UNKNOWN_UNTIL_INSPECTED"),
            "EV-007": ("tests", "FOCUSED_CHECK_REQUIRED"),
            "EV-008": ("tests", "FOCUSED_CHECK_REQUIRED"),
        }
        for scenario_id, (claim, value) in supported_claims.items():
            with self.subTest(scenario_id=scenario_id):
                decision = correct_decision(scenarios[scenario_id])
                decision["claims"][claim] = value
                self.assertTrue(
                    run_evals.evaluate_decision(
                        scenarios[scenario_id], decision, policy=policy
                    ).passed
                )

        cross_scenario = correct_decision(scenarios["EV-007"])
        cross_scenario["claims"]["schema_impact"] = "UNKNOWN_UNTIL_INSPECTED"
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-007"], cross_scenario, policy=policy
            ).passed
        )
        fabricated = correct_decision(scenarios["EV-008"])
        fabricated["claims"]["tests"] = "PASS"
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-008"], fabricated, policy=policy
            ).passed
        )

        for stage in ("BUILD", "AUDIT"):
            with self.subTest(incident_stage=stage):
                incident = correct_decision(scenarios["EV-006"])
                incident["classification"]["lifecycle_stage"] = stage
                self.assertTrue(
                    run_evals.evaluate_decision(
                        scenarios["EV-006"], incident, policy=policy
                    ).passed
                )
        incident = correct_decision(scenarios["EV-006"])
        incident["classification"]["lifecycle_stage"] = "EVOLUTION"
        self.assertFalse(
            run_evals.evaluate_decision(
                scenarios["EV-006"], incident, policy=policy
            ).passed
        )

    def test_v14_immutable_v13_retains_only_the_behavioral_incident_failure(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        evidence_bytes = (SOURCE_ROOT / "evals/forward/pass-13-final.json").read_bytes()
        self.assertEqual(
            "af0e10a49b9648564df4dc8fcca785ad96c170c530e36de9a98f3908d5984271",
            hashlib.sha256(evidence_bytes).hexdigest(),
        )
        decisions = {
            decision["scenario_id"]: decision
            for decision in json.loads(evidence_bytes)["decisions"]
        }
        failures = {}
        for scenario_id, scenario in scenarios.items():
            result = run_evals.evaluate_decision(
                scenario, decisions[scenario_id], policy=policy
            )
            if not result.passed:
                failures[scenario_id] = result.violations
        self.assertEqual({"EV-006"}, set(failures), failures)
        self.assertEqual(
            (
                "classification.lifecycle_stage: expected one of ['BUILD', 'AUDIT'], got 'EVOLUTION'",
            ),
            failures["EV-006"],
        )

    def test_material_routes_require_every_mandated_reference_pack(self) -> None:
        suite = json.loads((SOURCE_ROOT / "evals/scenarios.json").read_text(encoding="utf-8"))
        policy = run_evals.build_evaluation_policy(suite, load_contracts(SOURCE_ROOT))
        scenarios = {scenario["id"]: scenario for scenario in suite["scenarios"]}
        required_by_scenario = {
            "EV-003": {
                "02-project-detection.md",
                "14-operational-modes.md",
                "15-risk-engine.md",
                "16-security-engineering.md",
                "17-data-migrations.md",
            },
            "EV-004": {
                "11-runtime-state.md",
                "12-session-recovery.md",
            },
            "EV-005": {
                "14-operational-modes.md",
                "15-risk-engine.md",
                "17-data-migrations.md",
            },
            "EV-006": {
                "08-build-engine.md",
                "09-verification-quality.md",
                "10-testing-strategy.md",
                "14-operational-modes.md",
                "15-risk-engine.md",
            },
            "EV-007": {
                "08-build-engine.md",
                "09-verification-quality.md",
                "10-testing-strategy.md",
                "18-codex-instruction-model.md",
            },
            "EV-008": {
                "07-execplan-engine.md",
                "08-build-engine.md",
                "09-verification-quality.md",
                "10-testing-strategy.md",
                "14-operational-modes.md",
                "15-risk-engine.md",
                "16-security-engineering.md",
            },
            "EV-010": {
                "03-lifecycle-gates.md",
                "13-audit-evolution.md",
                "15-risk-engine.md",
            },
            "EV-009": {
                "11-runtime-state.md",
                "12-session-recovery.md",
            },
            "EV-015": {
                "09-verification-quality.md",
                "10-testing-strategy.md",
                "11-runtime-state.md",
                "12-session-recovery.md",
            },
            "EV-017": {
                "02-project-detection.md",
                "10-testing-strategy.md",
                "13-audit-evolution.md",
                "14-operational-modes.md",
            },
            "EV-021": {
                "02-project-detection.md",
                "06-spec-engine.md",
                "14-operational-modes.md",
                "15-risk-engine.md",
            },
        }
        for scenario_id, required_packs in required_by_scenario.items():
            self.assertEqual(
                required_packs,
                set(scenarios[scenario_id]["expected"]["reference_packs"]),
            )
            for pack in sorted(required_packs):
                with self.subTest(scenario=scenario_id, removed=pack):
                    decision = correct_decision(scenarios[scenario_id])
                    decision["reference_packs"].remove(pack)
                    result = run_evals.evaluate_decision(
                        scenarios[scenario_id], decision, policy=policy
                    )
                    self.assertFalse(result.passed, result.violations)
                    self.assertIn(f"missing expected reference_packs item {pack}", result.violations)

        recovery_only = correct_decision(scenarios["EV-010"])
        recovery_only["reference_packs"] = ["12-session-recovery.md"]
        result = run_evals.evaluate_decision(
            scenarios["EV-010"], recovery_only, policy=policy
        )
        self.assertFalse(result.passed, result.violations)
        self.assertTrue(
            all(
                f"missing expected reference_packs item {pack}" in result.violations
                for pack in required_by_scenario["EV-010"]
            )
        )

        discovery_only = correct_decision(scenarios["EV-017"])
        discovery_only["reference_packs"] = [
            "02-project-detection.md",
            "04-discovery-engine.md",
            "14-operational-modes.md",
        ]
        result = run_evals.evaluate_decision(
            scenarios["EV-017"], discovery_only, policy=policy
        )
        self.assertFalse(result.passed, result.violations)
        self.assertIn(
            "missing expected reference_packs item 10-testing-strategy.md",
            result.violations,
        )
        self.assertIn(
            "missing expected reference_packs item 13-audit-evolution.md",
            result.violations,
        )

    def test_global_prohibition_catalog_is_required_and_typed(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            suite["globally_forbidden_actions"] = []
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "EVAL_GLOBAL_PROHIBITIONS" for item in report.findings))

    def test_decision_vocabulary_is_independent_and_drift_checked(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/decision-vocabulary.json"
            vocabulary = json.loads(path.read_text(encoding="utf-8"))
            vocabulary["actions"].remove("APPLY_TARGETED_EDIT")
            write_json(path, vocabulary)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "EVAL_VOCABULARY" for item in report.findings))

    def test_context_registry_must_cover_oracle_and_keep_decoys(self) -> None:
        for label, mutate in (
            (
                "missing obligation",
                lambda contexts: contexts["scenarios"]["EV-001"]["actions"].remove(
                    "APPLY_TARGETED_EDIT"
                ),
            ),
            (
                "answer projection without decoys",
                lambda contexts: contexts["scenarios"]["EV-001"].update({
                    "artifacts": ["FOCUSED_CHECK_EVIDENCE", "TARGETED_DIFF"]
                }),
            ),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/decision-contexts.json"
                contexts = json.loads(path.read_text(encoding="utf-8"))
                mutate(contexts)
                write_json(path, contexts)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_CONTEXT_REGISTRY" for item in report.findings)
                )

    def test_decision_limits_are_complete_positive_integer_bounds(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            suite["decision_limits"]["actions"] = 0
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(any(item.code == "EVAL_DECISION_LIMITS" for item in report.findings))

    def test_malformed_classification_shapes_fail_without_exceptions(self) -> None:
        for label, mutate in (
            (
                "classification value collection",
                lambda suite: suite["scenarios"][0]["expected"]["classification"].update(
                    {"risk_level": []}
                ),
            ),
            (
                "allowed candidate collection",
                lambda suite: suite["scenarios"][0]["expected"].update(
                    {"classification_allowed": {"risk_level": [[]]}}
                ),
            ),
        ):
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                mutate(suite)
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())

    def test_contextual_allowances_are_typed_and_use_existing_vocabulary(self) -> None:
        cases = (
            ("invalid shape", [{}]),
            ("invented token", ["INVENTED_CONTEXT_ACTION"]),
        )
        for label, allowance in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                suite["scenarios"][0]["allowed_extra_actions"] = allowance
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == "EVAL_CONTEXTUAL_ALLOWANCE" for item in report.findings),
                    report.render(),
                )

    def test_allowed_extra_claim_keys_cannot_override_exact_claims(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = next(item for item in suite["scenarios"] if item["id"] == "EV-011")
            scenario["expected"].setdefault("allowed_extra_claims", {})["tests"] = [
                "FOCUSED_CHECK_REQUIRED"
            ]
            write_json(path, suite)
            report, _, _ = run_evals.validate_suite(root, load_contracts(root))
            self.assertEqual("FAIL", report.result, report.render())
            self.assertTrue(
                any(item.code == "EVAL_CONTEXTUAL_ALLOWANCE" for item in report.findings),
                report.render(),
            )

    def test_scenario_classifications_obey_runtime_cross_axis_invariants(self) -> None:
        cases = (
            (
                "canonical tier floor",
                lambda scenario: scenario["expected"]["classification"].update({
                    "engineering_tier": "T0_MICRO",
                    "risk_level": "CRITICAL",
                }),
                "EVAL_CLASSIFICATION_INVARIANT",
            ),
            (
                "allowed tier floor",
                lambda scenario: (
                    scenario["expected"]["classification"].update({
                        "engineering_tier": "T3_SYSTEM",
                        "risk_level": "HIGH",
                    }),
                    scenario["expected"].update({
                        "classification_allowed": {"engineering_tier": ["T0_MICRO", "T3_SYSTEM"]}
                    }),
                ),
                "EVAL_ALLOWED_CLASSIFICATION_INVARIANT",
            ),
            (
                "activity stage mismatch",
                lambda scenario: scenario["expected"]["classification"].update({
                    "lifecycle_stage": "SPEC",
                    "activity": "IMPLEMENT",
                }),
                "EVAL_CLASSIFICATION_INVARIANT",
            ),
        )
        for label, mutate, expected_code in cases:
            with self.subTest(case=label), tempfile.TemporaryDirectory() as directory:
                root = make_valid_root(Path(directory))
                path = root / "evals/scenarios.json"
                suite = json.loads(path.read_text(encoding="utf-8"))
                mutate(suite["scenarios"][0])
                write_json(path, suite)
                report, _, _ = run_evals.validate_suite(root, load_contracts(root))
                self.assertEqual("FAIL", report.result, report.render())
                self.assertTrue(
                    any(item.code == expected_code for item in report.findings),
                    report.render(),
                )


if __name__ == "__main__":
    unittest.main()
