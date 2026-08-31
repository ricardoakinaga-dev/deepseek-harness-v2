from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from scripts import check_links
from tests.support import copy_fixture


class CheckLinksTests(unittest.TestCase):
    def test_valid_internal_anchor_and_external_offline_link_pass(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            copy_fixture("links/valid", root / "docs")
            report = check_links.check(root)
            self.assertEqual("PASS", report.result, report.render())
            self.assertTrue(any(item.code == "LINK_EXTERNAL_OFFLINE" for item in report.findings))

    def test_known_bad_missing_target_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            copy_fixture("links/known-bad", root / "docs")
            report = check_links.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertTrue(any(item.code == "LINK_BROKEN" for item in report.findings))

    def test_escape_outside_root_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "a.md").write_text("# A\n\n[escape](../outside.md)\n", encoding="utf-8")
            report = check_links.check(root)
            self.assertEqual("FAIL", report.result)
            self.assertIn("escapes root", report.render())


if __name__ == "__main__":
    unittest.main()
