#!/usr/bin/env python3
"""Validate the R01-R88 and D01-D39 requirements evidence ledger.

Every record must have a substantive description, source locator, existing
evidence target, and at least one typed check. Scenario checks must reference a
real scenario ID; file checks must reference a real file. Review checks resolve
through an append-only typed review ledger and are invalidated when their exact
evidence revision changes. Mere file existence is never sufficient.

Result contract: ``RESULT PASS|WARN|FAIL``. PASS/WARN exit 0; FAIL exits 1.
"""

from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
from pathlib import Path
import re
import shlex
from typing import Any, Mapping

try:
    from ._framework import (
        Report,
        emit,
        is_nonempty_string,
        load_contracts,
        load_json_object,
        load_jsonl,
        markdown_anchors,
        resolve_root,
        safe_relative_path,
        unique_duplicates,
    )
except ImportError:
    from _framework import (
        Report,
        emit,
        is_nonempty_string,
        load_contracts,
        load_json_object,
        load_jsonl,
        markdown_anchors,
        resolve_root,
        safe_relative_path,
        unique_duplicates,
    )


EXPECTED_REQUIREMENTS = [f"R{number:02d}" for number in range(1, 89)]
EXPECTED_DOD = [f"D{number:02d}" for number in range(1, 40)]
CHECK_TYPES = {"command", "file", "review", "scenario"}
REVIEW_LEDGER = "evals/reviews.jsonl"
REVIEW_REQUIRED_FIELDS = {
    "record_id",
    "review_id",
    "timestamp",
    "observed_at",
    "scope",
    "independence",
    "procedure",
    "procedure_status",
    "result",
    "freshness",
    "subject_ids",
    "source_refs",
    "source_revision_sha256",
    "reviewer_id",
    "producer_ids",
    "evidence_refs",
    "limitations",
    "supersedes",
}
REVIEW_INDEPENDENCE = {"SELF", "SEPARATED_SELF", "PEER", "INDEPENDENT"}
REVISION_EXCLUDED_PARTS = {".git", "__pycache__", ".pytest_cache", ".mypy_cache"}


def _target_path(root: Path, value: str) -> Path:
    without_fragment = value.split("#", 1)[0]
    return safe_relative_path(root, without_fragment, field_name="evidence target")


def _load_scenario_ids(root: Path, report: Report) -> set[str]:
    path = root / "evals" / "scenarios.json"
    try:
        data = load_json_object(path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("TRACE_SCENARIOS", str(exc), "evals/scenarios.json")
        return set()
    scenarios = data.get("scenarios")
    if not isinstance(scenarios, list):
        report.fail("TRACE_SCENARIOS", "scenarios must be a list", "evals/scenarios.json")
        return set()
    return {item.get("id") for item in scenarios if isinstance(item, Mapping) and isinstance(item.get("id"), str)}


def evidence_revision(
    root: Path,
    targets: list[str],
    subject: Mapping[str, Any] | None = None,
) -> str:
    """Fingerprint a requirement projection and its exact evidence files."""

    digest = hashlib.sha256()
    if subject is not None:
        checks = subject.get("checks")
        projected_checks = []
        if isinstance(checks, list):
            for check in checks:
                if not isinstance(check, Mapping):
                    continue
                projected = {"type": check.get("type")}
                if check.get("type") == "review":
                    projected["required_independence"] = check.get("required_independence")
                else:
                    projected["target"] = check.get("target")
                projected_checks.append(projected)
        projection = {
            "id": subject.get("id"),
            "source": subject.get("source"),
            "description": subject.get("description"),
            "evidence_targets": subject.get("evidence_targets"),
            "checks": projected_checks,
        }
        import json

        digest.update(
            json.dumps(
                projection,
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
            ).encode("utf-8")
        )
        digest.update(b"\0")
    for target in sorted(set(targets)):
        path = _target_path(root, target)
        digest.update(target.encode("utf-8"))
        digest.update(b"\0")
        if path.is_file():
            entries = [path]
        elif path.is_dir():
            entries = sorted(
                (
                    candidate
                    for candidate in path.rglob("*")
                    if candidate.is_file()
                    and not REVISION_EXCLUDED_PARTS.intersection(
                        candidate.relative_to(root).parts
                    )
                    and candidate.suffix not in {".pyc", ".pyo"}
                ),
                key=lambda candidate: candidate.relative_to(root).as_posix(),
            )
        else:
            raise ValueError(f"evidence target does not exist: {target}")
        for entry in entries:
            digest.update(entry.relative_to(root).as_posix().encode("utf-8"))
            digest.update(b"\0")
            digest.update(entry.read_bytes())
            digest.update(b"\0")
    return f"sha256:{digest.hexdigest()}"


def _parse_review_time(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def _review_reference_resolves(root: Path, reference: str) -> bool:
    path = _target_path(root, reference)
    if not path.exists():
        return False
    _, separator, fragment = reference.partition("#")
    if not separator:
        return True
    if not fragment or not path.is_file():
        return False
    if path.suffix.lower() == ".md":
        return fragment in markdown_anchors(path)
    if path.suffix.lower() == ".jsonl":
        try:
            records = load_jsonl(path)
        except (OSError, UnicodeError, ValueError):
            return False
        return any(
            fragment in {
                record.get("id"),
                record.get("record_id"),
                record.get("event_id"),
            }
            for record in records
        )
    return False


def _python_command_error(root: Path, value: str) -> str | None:
    """Return why a declared offline Python check is not locally resolvable."""

    try:
        argv = shlex.split(value, posix=True)
    except ValueError as exc:
        return f"command cannot be parsed: {exc}"
    if len(argv) < 2 or argv[0] != "python3":
        return "command must start with exact python3 and a local entry point"
    if any(any(character in token for character in ";|&<>`$\n\r") for token in argv):
        return "shell operators and expansion syntax are not allowed"
    if argv[1] == "-m":
        if len(argv) < 3 or argv[2] != "unittest":
            return "only the standard-library unittest module is allowed after -m"
        arguments = argv[3:]
        if arguments and arguments[0] == "discover":
            directory_options = {
                "-s": ("start", "command discovery root"),
                "--start-directory": ("start", "command discovery root"),
                "-t": ("top", "command discovery top level"),
                "--top-level-directory": ("top", "command discovery top level"),
            }
            pattern_options = {"-p", "--pattern"}
            flag_options = {"-v", "--verbose", "-q", "--quiet", "-f", "--failfast", "-c", "--catch", "-b", "--buffer"}
            directories = {"start": root}
            discovery_pattern = "test*.py"
            seen_values: set[str] = set()
            index = 1
            while index < len(arguments):
                argument = arguments[index]
                if argument in flag_options:
                    index += 1
                    continue
                if argument not in directory_options and argument not in pattern_options:
                    return f"unsupported unittest discover option or argument: {argument}"
                if index + 1 >= len(arguments):
                    return f"unittest discover {argument} requires a value"
                option_value = arguments[index + 1]
                if argument in directory_options:
                    semantic, field_name = directory_options[argument]
                    if semantic in seen_values:
                        return f"duplicate unittest discover {semantic} option"
                    try:
                        directory = safe_relative_path(
                            root,
                            option_value,
                            field_name=field_name,
                        )
                    except ValueError as exc:
                        return str(exc)
                    if not directory.is_dir():
                        return f"unittest directory does not exist: {option_value}"
                    directories[semantic] = directory
                    seen_values.add(semantic)
                else:
                    if "pattern" in seen_values:
                        return "duplicate unittest discover pattern option"
                    if (
                        not option_value
                        or option_value.startswith("-")
                        or Path(option_value).name != option_value
                    ):
                        return "unittest discovery pattern must be non-empty, non-option, and path-free"
                    discovery_pattern = option_value
                    seen_values.add("pattern")
                index += 2
            top = directories.get("top")
            start = directories["start"]
            if top is not None and not start.is_relative_to(top):
                return "unittest discovery top level must contain the start directory"
            if top is not None and start != top:
                package_path = top
                for part in start.relative_to(top).parts:
                    package_path /= part
                    if not (package_path / "__init__.py").is_file():
                        relative_package = package_path.relative_to(root).as_posix()
                        return (
                            "unittest discovery start is not importable below top level: "
                            f"{relative_package}"
                        )
            try:
                matching_tests = [
                    candidate
                    for candidate in start.rglob(discovery_pattern)
                    if candidate.is_file()
                ]
            except (OSError, ValueError) as exc:
                return f"invalid unittest discovery pattern: {exc}"
            if not matching_tests:
                return "unittest discovery pattern matches no local test files"
            return None
        flag_options = {"-v", "--verbose", "-q", "--quiet", "-f", "--failfast", "-c", "--catch", "-b", "--buffer"}
        modules: list[str] = []
        for argument in arguments:
            if argument in flag_options:
                continue
            if argument.startswith("-"):
                return f"unsupported unittest option: {argument}"
            modules.append(argument)
        if not modules:
            return "unittest command must name a local test module or discovery root"
        for module in modules:
            if re.fullmatch(r"[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+", module) is None:
                return f"malformed unittest module: {module}"
            module_path_text = module.replace(".", "/") + ".py"
            try:
                module_path = safe_relative_path(
                    root, module_path_text, field_name="command test module"
                )
            except ValueError as exc:
                return str(exc)
            if not module_path.is_file():
                return f"unittest module does not exist: {module}"
        return None
    if argv[1].startswith("-"):
        return "unsupported Python interpreter option"
    if len(argv) != 2:
        return "declared script checks do not accept unvalidated arguments"
    try:
        script = safe_relative_path(root, argv[1], field_name="command script")
    except ValueError as exc:
        return str(exc)
    if script.suffix != ".py" or not script.is_file():
        return f"Python script does not exist: {argv[1]}"
    return None


def _load_reviews(
    root: Path,
    contracts: Mapping[str, Any],
    report: Report,
) -> tuple[
    dict[str, Mapping[str, Any]],
    dict[str, Mapping[str, Any]],
    dict[str, Mapping[str, Any]],
]:
    invariants = contracts.get("review_invariants", {})
    ledger_path = str(invariants.get("ledger_path", REVIEW_LEDGER))
    path = root / ledger_path
    try:
        records = load_jsonl(path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("TRACE_REVIEW_LEDGER", str(exc), ledger_path)
        return {}, {}, {}
    latest: dict[str, Mapping[str, Any]] = {}
    latest_by_subject: dict[str, Mapping[str, Any]] = {}
    by_record_id: dict[str, Mapping[str, Any]] = {}
    record_ids: set[str] = set()
    previous_time: datetime | None = None
    previous_by_review: dict[str, str] = {}
    required_fields = set(
        contracts.get("review_record_required_fields", REVIEW_REQUIRED_FIELDS)
    )
    allowed_independence = set(
        contracts.get("enums", {}).get("review_independence", REVIEW_INDEPENDENCE)
    )
    for index, record in enumerate(records, 1):
        missing = sorted(required_fields - set(record))
        if missing:
            report.fail("TRACE_REVIEW_SCHEMA", f"record {index} missing {', '.join(missing)}")
        record_id = record.get("record_id")
        review_id = record.get("review_id")
        if not is_nonempty_string(record_id) or record_id in record_ids:
            report.fail("TRACE_REVIEW_SCHEMA", f"record {index} has missing or duplicate record_id {record_id!r}")
        else:
            record_ids.add(str(record_id))
            by_record_id[str(record_id)] = record
        timestamp = _parse_review_time(record.get("timestamp"))
        observed_at = _parse_review_time(record.get("observed_at"))
        if timestamp is None:
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: timestamp must include a timezone")
        elif previous_time is not None and timestamp <= previous_time:
            report.fail("TRACE_REVIEW_ORDER", f"{record_id or index}: append timestamps must be strictly increasing")
        if timestamp is not None:
            previous_time = timestamp
        if observed_at is None or (timestamp is not None and observed_at > timestamp):
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: observed_at must be zoned and no later than timestamp")
        for field in (
            "review_id",
            "scope",
            "procedure",
            "source_revision_sha256",
            "reviewer_id",
            "limitations",
        ):
            if not is_nonempty_string(record.get(field)):
                report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}.{field} must be non-empty")
        if record.get("independence") not in allowed_independence:
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: unknown independence classification")
        if record.get("procedure_status") not in {"EXECUTED", "NOT_EXECUTED", "BLOCKED"}:
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: invalid procedure_status")
        if record.get("result") not in {"PASS", "PARTIAL", "FAIL", "BLOCKED", "NOT_RUN"}:
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: invalid result")
        if record.get("freshness") not in {"CURRENT", "STALE", "UNKNOWN"}:
            report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}: invalid freshness")
        for field in ("subject_ids", "source_refs", "producer_ids", "evidence_refs"):
            values = record.get(field)
            if (
                not isinstance(values, list)
                or not values
                or not all(is_nonempty_string(item) for item in values)
                or len(values) != len(set(values))
            ):
                report.fail("TRACE_REVIEW_SCHEMA", f"{record_id or index}.{field} must be a non-empty unique string list")
        if is_nonempty_string(review_id):
            prior_record_id = previous_by_review.get(str(review_id))
            if record.get("supersedes") != prior_record_id:
                report.fail(
                    "TRACE_REVIEW_ORDER",
                    f"{record_id or index}: supersedes must reference the prior record in review stream {review_id}",
                )
            previous_by_review[str(review_id)] = str(record_id)
            latest[str(review_id)] = record
        for subject_id in record.get("subject_ids") or []:
            if is_nonempty_string(subject_id):
                latest_by_subject[str(subject_id)] = record
        if (
            record.get("independence") == "INDEPENDENT"
            and record.get("reviewer_id") in (record.get("producer_ids") or [])
        ):
            report.fail(
                "TRACE_REVIEW_INDEPENDENCE",
                f"{record_id or index}: independent reviewer cannot be a producer",
            )
        for reference in [
            *(record.get("source_refs") or []),
            *(record.get("evidence_refs") or []),
        ]:
            if not is_nonempty_string(reference):
                continue
            try:
                evidence_path = _target_path(root, str(reference))
            except ValueError as exc:
                report.fail("TRACE_REVIEW_EVIDENCE", f"{record_id or index}: {exc}")
            else:
                if not evidence_path.exists() or not _review_reference_resolves(
                    root, str(reference)
                ):
                    report.fail(
                        "TRACE_REVIEW_EVIDENCE",
                        f"{record_id or index}: evidence ref does not resolve: {reference}",
                    )
    if not records:
        report.fail("TRACE_REVIEW_LEDGER", "review ledger must contain at least one record", ledger_path)
    return by_record_id, latest, latest_by_subject


def _check_record(
    root: Path,
    record: Mapping[str, Any],
    scenario_ids: set[str],
    reviews_by_record: Mapping[str, Mapping[str, Any]],
    latest_reviews: Mapping[str, Mapping[str, Any]],
    latest_reviews_by_subject: Mapping[str, Mapping[str, Any]],
    contracts: Mapping[str, Any],
    report: Report,
) -> None:
    identifier = record.get("id", "<missing>")
    description = record.get("description")
    source = record.get("source")
    targets = record.get("evidence_targets")
    checks = record.get("checks")
    if not is_nonempty_string(description) or len(str(description).strip()) < 30:
        report.fail("TRACE_DESCRIPTION", f"{identifier}: description must be substantive (>=30 characters)")
    if not is_nonempty_string(source):
        report.fail("TRACE_SOURCE", f"{identifier}: source locator is required")
    if not isinstance(targets, list) or not targets:
        report.fail("TRACE_TARGET", f"{identifier}: evidence_targets must be a non-empty list")
    else:
        for target in targets:
            if not is_nonempty_string(target):
                report.fail("TRACE_TARGET", f"{identifier}: invalid evidence target {target!r}")
                continue
            try:
                path = _target_path(root, str(target))
            except ValueError as exc:
                report.fail("TRACE_TARGET", f"{identifier}: {exc}")
                continue
            if not path.exists():
                report.fail("TRACE_TARGET", f"{identifier}: evidence target does not exist: {target}")
    if not isinstance(checks, list) or not checks:
        report.fail("TRACE_CHECK", f"{identifier}: checks must be a non-empty list")
        return
    has_nonexistence_check = False
    for check in checks:
        if not isinstance(check, Mapping):
            report.fail("TRACE_CHECK", f"{identifier}: check must be an object")
            continue
        kind = check.get("type")
        target = check.get("target")
        if kind not in CHECK_TYPES or not is_nonempty_string(target):
            report.fail("TRACE_CHECK", f"{identifier}: invalid check {check!r}")
            continue
        if kind != "file":
            has_nonexistence_check = True
        if kind == "scenario" and target not in scenario_ids:
            report.fail("TRACE_CHECK", f"{identifier}: unknown scenario check target {target}")
        elif kind == "file":
            try:
                path = _target_path(root, str(target))
            except ValueError as exc:
                report.fail("TRACE_CHECK", f"{identifier}: {exc}")
            else:
                if not path.is_file():
                    report.fail("TRACE_CHECK", f"{identifier}: file check target does not exist: {target}")
        elif kind == "command":
            command_error = _python_command_error(root, str(target))
            if command_error is not None:
                report.fail("TRACE_CHECK", f"{identifier}: {command_error}")
        elif kind == "review":
            required_review_fields = set(
                contracts.get("traceability_review_check_required_fields", [])
            )
            missing_review_fields = sorted(required_review_fields - set(check))
            if missing_review_fields:
                report.fail(
                    "TRACE_REVIEW_TARGET",
                    f"{identifier}: review check missing {', '.join(missing_review_fields)}",
                )
                continue
            target_text = str(target)
            ledger_target, separator, fragment = target_text.partition("#")
            ledger_path = str(
                contracts.get("review_invariants", {}).get("ledger_path", REVIEW_LEDGER)
            )
            if not separator or ledger_target != ledger_path or not fragment:
                report.fail(
                    "TRACE_REVIEW_TARGET",
                    f"{identifier}: review target must be exact {ledger_path}#RECORD-ID",
                )
                continue
            review = reviews_by_record.get(fragment)
            if review is None:
                report.fail("TRACE_REVIEW", f"{identifier}: unresolved review record {target!r}")
                continue
            source_refs = review.get("source_refs")
            required_independence = check.get("required_independence")
            independence_rank = {"SELF": 0, "SEPARATED_SELF": 1, "PEER": 2, "INDEPENDENT": 3}
            if (
                review.get("result") != "PASS"
                or review.get("freshness") != "CURRENT"
                or review.get("procedure_status") != "EXECUTED"
                or identifier not in (review.get("subject_ids") or [])
                or not isinstance(source_refs, list)
                or set(str(item) for item in targets or []) != set(source_refs)
                or latest_reviews.get(str(review.get("review_id"))) is not review
                or latest_reviews_by_subject.get(str(identifier)) is not review
                or required_independence not in independence_rank
                or review.get("independence") not in independence_rank
                or independence_rank[str(review.get("independence"))]
                < independence_rank[str(required_independence)]
            ):
                report.fail("TRACE_REVIEW", f"{identifier}: review {target!r} is not a current PASS bound to this subject and all evidence targets")
                continue
            try:
                revision = evidence_revision(
                    root,
                    [str(item) for item in targets or []],
                    record,
                )
            except (OSError, ValueError) as exc:
                report.fail("TRACE_REVIEW", f"{identifier}: cannot fingerprint review evidence: {exc}")
            else:
                if review.get("source_revision_sha256") != revision:
                    report.fail("TRACE_REVIEW_STALE", f"{identifier}: review {target!r} does not match the current evidence revision")
    if not has_nonexistence_check:
        report.fail("TRACE_CHECK", f"{identifier}: file existence alone is insufficient evidence")


def check(root: Path) -> Report:
    report = Report()
    ledger_path = root / "evals" / "requirements.json"
    try:
        contracts = load_contracts(root)
        ledger = load_json_object(ledger_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("TRACE_LEDGER", str(exc), "evals/requirements.json")
        return report
    scenario_ids = _load_scenario_ids(root, report)
    if ledger.get("schema_version") != contracts.get("traceability_schema_version"):
        report.fail("TRACE_SCHEMA", "requirements ledger schema_version is not canonical")
    reviews_by_record, latest_reviews, latest_reviews_by_subject = _load_reviews(
        root, contracts, report
    )
    groups = (("requirements", EXPECTED_REQUIREMENTS), ("definition_of_done", EXPECTED_DOD))
    all_ids: list[str] = []
    for group_name, expected in groups:
        records = ledger.get(group_name)
        if not isinstance(records, list):
            report.fail("TRACE_GROUP", f"{group_name} must be a list")
            continue
        identifiers = [record.get("id") for record in records if isinstance(record, Mapping)]
        string_ids = [identifier for identifier in identifiers if isinstance(identifier, str)]
        all_ids.extend(string_ids)
        missing = sorted(set(expected) - set(string_ids))
        extras = sorted(set(string_ids) - set(expected))
        duplicates = unique_duplicates(string_ids)
        if missing or extras or duplicates or len(records) != len(expected):
            report.fail(
                "TRACE_ID_SET",
                f"{group_name}: expected {len(expected)} exact IDs; "
                f"missing={missing} extras={extras} duplicates={sorted(duplicates)} records={len(records)}",
            )
        else:
            report.pass_("TRACE_ID_SET", f"{group_name}: exact {len(expected)}/{len(expected)} IDs present")
        for index, record in enumerate(records):
            if not isinstance(record, Mapping):
                report.fail("TRACE_RECORD", f"{group_name}[{index}] must be an object")
                continue
            _check_record(
                root,
                record,
                scenario_ids,
                reviews_by_record,
                latest_reviews,
                latest_reviews_by_subject,
                contracts,
                report,
            )
    cross_duplicates = unique_duplicates(all_ids)
    if cross_duplicates:
        report.fail("TRACE_DUPLICATE_ID", f"duplicate IDs across ledger groups: {', '.join(sorted(cross_duplicates))}")
    if not any(item.level == "FAIL" for item in report.findings):
        report.pass_("TRACE_COVERAGE", "all 88 requirements and 39 DoD items have evidence targets and typed checks")
    return report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", help="Skill root; defaults to the parent of this script.")
    parser.add_argument("--quiet", action="store_true", help="Hide individual PASS findings.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        root = resolve_root(args.root, __file__)
    except ValueError as exc:
        report = Report()
        report.fail("ROOT", str(exc))
        return emit(report)
    return emit(check(root), include_passes=not args.quiet)


if __name__ == "__main__":
    raise SystemExit(main())
