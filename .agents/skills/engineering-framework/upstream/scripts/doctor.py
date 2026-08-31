#!/usr/bin/env python3
"""Run the complete deterministic offline health check.

Doctor aggregates package/metadata validation, internal links, runtime state,
template-to-contract consistency, requirements traceability, and static
behavioral evals. It does not contact the network and does not mutate files.

Result contract: ``RESULT PASS|WARN|FAIL``. PASS/WARN exit 0; FAIL exits 1.
WARN is used for an explicit limitation such as forward-model evals not being
provided; it never masks a required failure.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any, Mapping, Sequence

try:
    from . import check_links, check_state, run_evals, traceability_check, validate_skill
    from ._framework import Report, emit, load_contracts, load_json_object, load_jsonl, require_fields, resolve_root
except ImportError:
    import check_links
    import check_state
    import run_evals
    import traceability_check
    import validate_skill
    from _framework import Report, emit, load_contracts, load_json_object, load_jsonl, require_fields, resolve_root


def _check_templates(root: Path) -> Report:
    report = Report()
    try:
        contracts = load_contracts(root)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("CONTRACTS", str(exc))
        return report
    base = root / "assets" / "templates"
    runtime_path = base / "runtime-state.json"
    backlog_path = base / "backlog.json"
    log_path = base / "execution-event.json"
    verification_path = base / "verification-record.json"
    authority_path = base / "authority-record.json"
    runtime: dict[str, Any] | None = None
    backlog: dict[str, Any] | None = None
    log_record: dict[str, Any] | None = None
    verification_record: dict[str, Any] | None = None
    authority_record: dict[str, Any] | None = None

    try:
        runtime = load_json_object(runtime_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("RUNTIME_TEMPLATE", str(exc), runtime_path.relative_to(root))
    else:
        missing = require_fields(runtime, contracts["runtime_state_required_fields"])
        if missing:
            report.fail("RUNTIME_TEMPLATE", f"missing canonical fields: {', '.join(missing)}")
        else:
            report.pass_("RUNTIME_TEMPLATE", "runtime-state template contains every canonical field")

    try:
        backlog = load_json_object(backlog_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("BACKLOG_TEMPLATE", str(exc), backlog_path.relative_to(root))
    else:
        items = backlog.get("items")
        if not isinstance(items, list):
            report.fail("BACKLOG_TEMPLATE", "safe scaffold requires an items list")
        elif not items:
            report.pass_("BACKLOG_TEMPLATE", "safe scaffold starts with no invented work items")
        elif not isinstance(items[0], Mapping):
            report.fail("BACKLOG_TEMPLATE", "template example item must be an object")
        else:
            missing = require_fields(items[0], contracts["backlog_item_required_fields"])
            if missing:
                report.fail("BACKLOG_TEMPLATE", f"example item missing canonical fields: {', '.join(missing)}")
            else:
                report.pass_("BACKLOG_TEMPLATE", "backlog example contains every canonical item field")

    try:
        log_record = load_json_object(log_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("LOG_TEMPLATE", str(exc), log_path.relative_to(root))
    else:
        required = set(contracts["execution_log_required_fields"])
        missing = sorted(required - set(log_record))
        if missing:
            report.fail("LOG_TEMPLATE", f"record template missing fields: {', '.join(missing)}")
        else:
            report.pass_("LOG_TEMPLATE", "execution-event template contains the append-event structure")

    try:
        verification_record = load_json_object(verification_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("VERIFICATION_TEMPLATE", str(exc), verification_path.relative_to(root))
    else:
        missing = sorted(set(contracts["verification_record_required_fields"]) - set(verification_record))
        if missing:
            report.fail("VERIFICATION_TEMPLATE", f"record template missing fields: {', '.join(missing)}")
        else:
            report.pass_("VERIFICATION_TEMPLATE", "verification-record template contains every canonical field")

    try:
        authority_record = load_json_object(authority_path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("AUTHORITY_TEMPLATE", str(exc), authority_path.relative_to(root))
    else:
        missing = sorted(
            set(contracts["authority_evidence_record_required_fields"])
            - set(authority_record)
        )
        if missing:
            report.fail("AUTHORITY_TEMPLATE", f"record template missing fields: {', '.join(missing)}")
        elif authority_record.get("status") not in contracts["enums"]["authority_state"]:
            report.fail("AUTHORITY_TEMPLATE", "record status is not a canonical authority_state")
        else:
            report.pass_("AUTHORITY_TEMPLATE", "authority-record template contains every canonical field")

    if all(value is not None for value in (runtime, backlog, log_record, verification_record)):
        control = Report()
        assert runtime is not None and backlog is not None
        assert log_record is not None and verification_record is not None
        check_state._check_state(root, runtime, contracts, control)
        template_items = check_state._check_backlog(
            root, backlog, [], contracts, control
        )
        record_task = log_record.get("task")
        record_items = (
            {str(record_task): {"status": "TODO"}}
            if isinstance(record_task, str) and record_task
            else {}
        )
        check_state._check_log([log_record], record_items, contracts, control)
        check_state._check_verification(
            root, [verification_record], template_items, contracts, control
        )
        check_state._check_reconciliation(
            root,
            runtime,
            template_items,
            [],
            [],
            [],
            contracts,
            control,
        )
        report.extend(control, "control-template")

    for name in contracts.get("template_manifest", []):
        if not isinstance(name, str) or not name.endswith(".md"):
            continue
        path = base / name
        if not path.is_file():
            continue
        try:
            first = next((line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()), "")
        except (OSError, UnicodeError) as exc:
            report.fail("MARKDOWN_TEMPLATE", str(exc), path.relative_to(root))
            continue
        if not first.startswith("#"):
            report.fail("MARKDOWN_TEMPLATE", "Markdown template must start with a heading", path.relative_to(root))
    if not any(item.level == "FAIL" and item.code == "MARKDOWN_TEMPLATE" for item in report.findings):
        report.pass_("MARKDOWN_TEMPLATE", "Markdown templates have independently loadable document roots")
    return report


def check(root: Path, decisions: Path | Sequence[Path] | None = None) -> Report:
    report = Report()
    report.extend(validate_skill.check(root), "skill")
    report.extend(check_links.check(root), "links")
    report.extend(check_state.check(root), "state")
    report.extend(_check_templates(root), "templates")
    report.extend(traceability_check.check(root), "trace")
    report.extend(run_evals.check(root, decisions), "evals")
    return report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "root",
        nargs="?",
        help="Skill root; defaults to the parent of this script. Kept for positional compatibility.",
    )
    parser.add_argument(
        "--root",
        dest="root_option",
        help="Skill root; the explicit form used by the public skill contract.",
    )
    parser.add_argument(
        "--decisions",
        type=Path,
        action="append",
        help="Optional structured forward-model decisions JSON; repeat to merge disjoint files.",
    )
    parser.add_argument("--quiet", action="store_true", help="Hide individual PASS findings.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.root is not None and args.root_option is not None:
        parser.error("provide the skill root either positionally or with --root, not both")
    try:
        root = resolve_root(args.root_option if args.root_option is not None else args.root, __file__)
    except ValueError as exc:
        report = Report()
        report.fail("ROOT", str(exc))
        return emit(report)
    decisions = [path.expanduser().resolve() for path in args.decisions] if args.decisions else None
    return emit(check(root, decisions), include_passes=not args.quiet)


if __name__ == "__main__":
    raise SystemExit(main())
