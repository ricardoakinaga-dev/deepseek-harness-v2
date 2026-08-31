#!/usr/bin/env python3
"""Validate the engineering-framework package without enforcing an exact tree.

The validator checks required structure, public skill metadata, canonical
manifests, non-empty product files, and Python standard-library imports. Extra
files are allowed. Repository metadata, caches, virtual environments, and build
artifacts are ignored. This avoids the historical false positive where ``.git``
made an otherwise valid skill fail.

Result contract: ``RESULT PASS|WARN|FAIL``. PASS/WARN exit 0; FAIL exits 1.
"""

from __future__ import annotations

import argparse
import ast
from pathlib import Path
import re
import sys
from typing import Any

try:
    from ._framework import Report, emit, iter_files, load_contracts, parse_frontmatter, relative_display, resolve_root
except ImportError:  # Direct ``python scripts/validate_skill.py`` execution.
    from _framework import Report, emit, iter_files, load_contracts, parse_frontmatter, relative_display, resolve_root


REQUIRED_PACKAGE_FILES = (
    "SKILL.md",
    "README.md",
    "CHANGELOG.md",
    "MIGRATION.md",
    "agents/openai.yaml",
    "references/contracts.json",
    "evals/decision-contexts.json",
    "evals/decision-vocabulary.json",
    "evals/scenarios.json",
    "evals/requirements.json",
    "evals/reviews.jsonl",
    "scripts/validate_skill.py",
    "scripts/doctor.py",
    "scripts/detect_project.py",
    "scripts/check_state.py",
    "scripts/check_links.py",
    "scripts/traceability_check.py",
    "scripts/run_evals.py",
    "scripts/forward_eval_packet.py",
)
LOCAL_SCRIPT_MODULES = {
    "_framework",
    "check_links",
    "check_state",
    "detect_project",
    "doctor",
    "forward_eval_packet",
    "run_evals",
    "traceability_check",
    "validate_skill",
}


def _check_required_files(root: Path, report: Report) -> None:
    missing: list[str] = []
    empty: list[str] = []
    for relative in REQUIRED_PACKAGE_FILES:
        path = root / relative
        if not path.is_file():
            missing.append(relative)
        elif path.stat().st_size == 0:
            empty.append(relative)
    if missing:
        report.fail("STRUCTURE_REQUIRED", f"missing required files: {', '.join(missing)}")
    else:
        report.pass_("STRUCTURE_REQUIRED", f"all {len(REQUIRED_PACKAGE_FILES)} base files exist")
    if empty:
        report.fail("STRUCTURE_EMPTY", f"required files are empty: {', '.join(empty)}")
    else:
        report.pass_("STRUCTURE_EMPTY", "required files are non-empty")


def _check_skill_metadata(root: Path, contracts: dict[str, Any], report: Report) -> None:
    path = root / "SKILL.md"
    if not path.is_file():
        return
    try:
        metadata = parse_frontmatter(path)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("METADATA_FRONTMATTER", str(exc), relative_display(path, root))
        return
    expected_name = contracts.get("framework", {}).get("name")
    name = metadata.get("name", "").strip()
    description = metadata.get("description", "").strip()
    if name != expected_name:
        report.fail("METADATA_NAME", f"name must equal canonical framework name {expected_name!r}", "SKILL.md")
    else:
        report.pass_("METADATA_NAME", f"skill name is {name}")
    if not description:
        report.fail("METADATA_DESCRIPTION", "description is required and must be non-empty", "SKILL.md")
    elif len(description) > 1024:
        report.fail("METADATA_DESCRIPTION", "description exceeds the public 1024-character compatibility limit", "SKILL.md")
    else:
        report.pass_("METADATA_DESCRIPTION", f"description is present ({len(description)} characters)")


def _check_openai_yaml(root: Path, report: Report) -> None:
    path = root / "agents" / "openai.yaml"
    if not path.is_file():
        return
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeError) as exc:
        report.fail("METADATA_OPENAI_YAML", str(exc), "agents/openai.yaml")
        return
    syntax_errors: list[str] = []
    for number, line in enumerate(lines, 1):
        if "\t" in line[: len(line) - len(line.lstrip())]:
            syntax_errors.append(f"line {number}: tab indentation")
            continue
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if indent % 2:
            syntax_errors.append(f"line {number}: indentation is not a multiple of two")
        stripped = line.strip()
        if not (re.match(r"^[-A-Za-z_][A-Za-z0-9_-]*\s*:", stripped) or stripped.startswith("- ")):
            syntax_errors.append(f"line {number}: unsupported YAML shape")
    text = "\n".join(lines)
    required_patterns = {
        "interface": r"(?m)^interface:\s*$",
        "display_name": r"(?m)^\s{2,}display_name:\s*\S.+$",
        "short_description": r"(?m)^\s{2,}short_description:\s*\S.+$",
    }
    missing = [name for name, pattern in required_patterns.items() if not re.search(pattern, text)]
    if syntax_errors:
        report.fail("METADATA_OPENAI_YAML", "; ".join(syntax_errors), "agents/openai.yaml")
    elif missing:
        report.fail("METADATA_OPENAI_YAML", f"missing UI metadata: {', '.join(missing)}", "agents/openai.yaml")
    else:
        report.pass_("METADATA_OPENAI_YAML", "supported YAML shape and required UI metadata are present")


def _check_manifests(root: Path, contracts: dict[str, Any], report: Report) -> None:
    groups = (
        ("REFERENCE_MANIFEST", root / "references", contracts.get("reference_manifest", [])),
        ("TEMPLATE_MANIFEST", root / "assets" / "templates", contracts.get("template_manifest", [])),
    )
    for code, base, manifest in groups:
        if not isinstance(manifest, list) or not all(isinstance(item, str) and item for item in manifest):
            report.fail(code, "canonical manifest must be a non-empty string list", "references/contracts.json")
            continue
        missing = [item for item in manifest if not (base / item).is_file()]
        empty = [item for item in manifest if (base / item).is_file() and (base / item).stat().st_size == 0]
        if missing:
            report.fail(code, f"manifest targets missing: {', '.join(missing)}")
        elif empty:
            report.fail(code, f"manifest targets empty: {', '.join(empty)}")
        else:
            report.pass_(code, f"all {len(manifest)} canonical targets exist and are non-empty")


def _check_python_stdlib(root: Path, report: Report) -> None:
    stdlib = set(getattr(sys, "stdlib_module_names", ()))
    failures: list[str] = []
    parsed_count = 0
    for path in iter_files(root / "scripts", {".py"}) if (root / "scripts").is_dir() else ():
        relative = relative_display(path, root)
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=relative)
        except (OSError, UnicodeError, SyntaxError) as exc:
            failures.append(f"{relative}: cannot parse ({exc})")
            continue
        parsed_count += 1
        for node in ast.walk(tree):
            module: str | None = None
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".", 1)[0]
                    if top not in stdlib and top not in LOCAL_SCRIPT_MODULES:
                        failures.append(f"{relative}: non-stdlib import {alias.name}")
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                module = node.module.split(".", 1)[0]
                if module not in stdlib and module not in LOCAL_SCRIPT_MODULES:
                    failures.append(f"{relative}: non-stdlib import {node.module}")
    if failures:
        report.fail("PYTHON_STDLIB", "; ".join(sorted(failures)))
    else:
        report.pass_("PYTHON_STDLIB", f"parsed {parsed_count} script(s); no undeclared third-party imports")


def _check_product_files(root: Path, report: Report) -> None:
    empty: list[str] = []
    for base_name in ("references", "assets", "evals", "scripts"):
        base = root / base_name
        if not base.is_dir():
            continue
        for path in iter_files(base):
            relative = relative_display(path, root)
            if path.stat().st_size == 0:
                empty.append(relative)
    if empty:
        report.fail("PRODUCT_EMPTY", f"empty product files: {', '.join(empty)}")
    else:
        report.pass_("PRODUCT_EMPTY", "no undeclared empty product files found")


def check(root: Path) -> Report:
    report = Report()
    _check_required_files(root, report)
    try:
        contracts = load_contracts(root)
    except (OSError, UnicodeError, ValueError) as exc:
        report.fail("CONTRACTS", str(exc), "references/contracts.json")
        _check_product_files(root, report)
        return report
    report.pass_("CONTRACTS", "canonical contracts parse and contain required sections")
    _check_skill_metadata(root, contracts, report)
    _check_openai_yaml(root, report)
    _check_manifests(root, contracts, report)
    _check_python_stdlib(root, report)
    _check_product_files(root, report)
    return report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "root",
        nargs="?",
        help="Skill root. Defaults to the parent of this script, not the caller's current directory.",
    )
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
