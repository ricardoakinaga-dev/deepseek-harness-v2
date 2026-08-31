from __future__ import annotations

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from tests.support import SOURCE_ROOT, make_valid_root


class CliMatrixTests(unittest.TestCase):
    def test_all_read_only_clis_resolve_explicit_root_from_any_cwd(self) -> None:
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as caller:
            root = make_valid_root(Path(directory))
            commands = {
                "validate_skill.py": [str(root), "--quiet"],
                "doctor.py": ["--root", str(root), "--quiet"],
                "check_links.py": [str(root), "--quiet"],
                "check_state.py": [str(root), "--quiet"],
                "traceability_check.py": [str(root), "--quiet"],
                "run_evals.py": [str(root), "--quiet"],
                "detect_project.py": [
                    "--root",
                    str(root),
                    "--fact",
                    "repository.is_empty=true",
                    "--fact",
                    "request.work_mode=FEATURE",
                    "--fact",
                    "request.work_mode_overlays=[]",
                    "--fact",
                    "documentation.lifecycle_stage=DISCOVERY",
                    "--fact",
                    "execution.activity=DEFINE",
                    "--fact",
                    "execution.status=READY",
                    "--fact",
                    "request.engineering_tier=T2_FEATURE",
                    "--fact",
                    "risk.level=LOW",
                    "--fact",
                    "risk.blast_radius=MODULE",
                    "--compact",
                ],
            }
            for script, arguments in commands.items():
                with self.subTest(script=script):
                    result = subprocess.run(
                        [sys.executable, str(SOURCE_ROOT / "scripts" / script), *arguments],
                        cwd=caller,
                        text=True,
                        capture_output=True,
                        check=False,
                    )
                    self.assertEqual(0, result.returncode, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
