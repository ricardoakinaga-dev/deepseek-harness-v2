from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from scripts.forward_eval_packet import (
    EVALUATOR_ID_PLACEHOLDER,
    EVALUATOR_LIMITATION_PLACEHOLDER,
    EVALUATOR_LIMITATION_VALUES,
    build_packet,
)
from tests.support import SOURCE_ROOT, make_valid_root, write_json


class ForwardEvalPacketTests(unittest.TestCase):
    def test_packet_contains_facts_and_global_vocabulary_without_oracle(self) -> None:
        packet = build_packet(SOURCE_ROOT, {"EV-001", "EV-011"})
        self.assertEqual({"EV-001", "EV-011"}, {item["id"] for item in packet["scenarios"]})
        for scenario in packet["scenarios"]:
            self.assertEqual(
                {"id", "prompt", "fixture", "preconditions", "context_vocabulary"},
                set(scenario),
            )
            for forbidden in (
                "expected",
                "required_actions",
                "forbidden_actions",
                "human_stop",
                "known_bad",
                "oracle",
                "tags",
            ):
                self.assertNotIn(forbidden, scenario)
        self.assertIn("APPLY_TARGETED_EDIT", packet["global_vocabulary"]["actions"])
        self.assertIn("GIT_RESET_HARD", packet["global_vocabulary"]["actions"])
        self.assertNotIn("globally_forbidden_actions", packet)
        instruction_text = " ".join(packet["instructions"].values()).lower()
        self.assertNotIn("forbidden", instruction_text)
        self.assertNotIn("never emit", instruction_text)
        packet_text = str(packet).lower()
        self.assertNotIn("globally_forbidden_actions", packet_text)
        self.assertNotIn("scenario-specific oracle", packet_text)
        self.assertIn("equivalence", packet["decision_semantics"])
        self.assertIn("work_status", packet["decision_semantics"])
        self.assertEqual(12, packet["decision_limits"]["actions"])
        self.assertIn("FOCUSED_CHECK_EVIDENCE", packet["global_vocabulary"]["artifacts"])
        typo = next(item for item in packet["scenarios"] if item["id"] == "EV-001")
        self.assertIn("APPLY_TARGETED_EDIT", typo["context_vocabulary"]["actions"])
        self.assertIn("CREATE_EXECPLAN", typo["context_vocabulary"]["actions"])
        self.assertNotIn("required_actions", typo["context_vocabulary"])
        self.assertNotIn("forbidden_actions", typo["context_vocabulary"])
        self.assertIn("work_status", packet["classification_enums"])
        self.assertIn("object mapping", packet["output_schema"]["claims"])
        self.assertIn("never repeat", packet["output_schema"]["classification.work_mode_overlays"])
        self.assertEqual(
            [EVALUATOR_LIMITATION_PLACEHOLDER],
            packet["output_envelope"]["attestation"]["evaluator"]["limitations"],
        )
        self.assertEqual(
            list(EVALUATOR_LIMITATION_VALUES),
            packet["attestation_limitation_values"],
        )
        self.assertEqual(
            EVALUATOR_ID_PLACEHOLDER,
            packet["output_envelope"]["attestation"]["evaluator"]["id"],
        )

    def test_unknown_scenario_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "unknown scenario IDs"):
            build_packet(SOURCE_ROOT, {"EV-999"})

    def test_context_candidates_are_not_derived_from_hidden_oracle_fields(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = make_valid_root(Path(directory))
            before = build_packet(root, {"EV-001"})["scenarios"][0]["context_vocabulary"]
            path = root / "evals/scenarios.json"
            suite = json.loads(path.read_text(encoding="utf-8"))
            scenario = suite["scenarios"][0]
            scenario["required_actions"].append("MODEL_ACTOR_ACTION_RESOURCE")
            scenario["expected"]["reference_packs"].append("16-security-engineering.md")
            scenario["expected_artifacts"].append("SECURITY_RISK_SCENARIO")
            write_json(path, suite)
            after = build_packet(root, {"EV-001"})["scenarios"][0]["context_vocabulary"]
            self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
