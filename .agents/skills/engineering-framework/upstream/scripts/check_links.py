#!/usr/bin/env python3
"""Check internal Markdown links without requiring network access.

Relative files and fragments are validated locally. HTTP(S) links, including
official OpenAI sources, are recorded as external and deliberately not fetched;
this keeps the installed framework usable offline. Known-bad test fixtures are
excluded from repository-wide scans.

Result contract: ``RESULT PASS|WARN|FAIL``. PASS/WARN exit 0; FAIL exits 1.
"""

from __future__ import annotations

import argparse
from pathlib import Path

try:
    from ._framework import (
        Report,
        classify_link,
        emit,
        iter_files,
        markdown_anchors,
        markdown_links,
        relative_display,
        resolve_root,
    )
except ImportError:
    from _framework import (
        Report,
        classify_link,
        emit,
        iter_files,
        markdown_anchors,
        markdown_links,
        relative_display,
        resolve_root,
    )


def _is_fixture(path: Path, root: Path) -> bool:
    relative = path.resolve().relative_to(root.resolve()).parts
    return len(relative) >= 2 and relative[0] == "tests" and relative[1] == "fixtures"


def check(root: Path, paths: list[Path] | None = None) -> Report:
    report = Report()
    if paths:
        candidates = [path if path.is_absolute() else root / path for path in paths]
    else:
        candidates = [path for path in iter_files(root, {".md"}) if not _is_fixture(path, root)]
    checked = 0
    external = 0
    official_external = 0
    broken: list[str] = []
    anchor_cache: dict[Path, set[str]] = {}

    for source in candidates:
        if not source.is_file():
            broken.append(f"{relative_display(source, root)}: source file does not exist")
            continue
        try:
            text = source.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as exc:
            broken.append(f"{relative_display(source, root)}: cannot read ({exc})")
            continue
        for raw_link in markdown_links(text):
            checked += 1
            kind, target_text, fragment = classify_link(raw_link)
            if kind == "official-external":
                official_external += 1
                continue
            if kind == "external":
                external += 1
                continue

            if target_text:
                target = (source.parent / target_text).resolve()
            else:
                target = source.resolve()
            try:
                target.relative_to(root.resolve())
            except ValueError:
                broken.append(f"{relative_display(source, root)}: link escapes root: {raw_link}")
                continue
            if not target.exists():
                broken.append(f"{relative_display(source, root)}: missing target {raw_link}")
                continue
            if fragment:
                if not target.is_file() or target.suffix.lower() != ".md":
                    broken.append(f"{relative_display(source, root)}: fragment target is not Markdown: {raw_link}")
                    continue
                anchors = anchor_cache.setdefault(target, markdown_anchors(target))
                if fragment not in anchors:
                    broken.append(f"{relative_display(source, root)}: missing anchor #{fragment} in {relative_display(target, root)}")

    if broken:
        for item in broken:
            report.fail("LINK_BROKEN", item)
    else:
        report.pass_("LINK_INTERNAL", f"validated {checked - external - official_external} internal link(s)")
    report.pass_(
        "LINK_EXTERNAL_OFFLINE",
        f"skipped network access for {official_external} official and {external} other external link(s)",
    )
    return report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", help="Skill root; defaults to the parent of this script.")
    parser.add_argument(
        "--path",
        action="append",
        default=[],
        help="Check one Markdown path relative to root. Repeatable; default scans the repository.",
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
    return emit(check(root, [Path(item) for item in args.path] or None), include_passes=not args.quiet)


if __name__ == "__main__":
    raise SystemExit(main())
