import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location("changelog_notes", pathlib.Path(__file__).resolve().parents[1] / "release/changelog_notes.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class ChangelogTest(unittest.TestCase):
    def test_exact_version(self):
        self.assertEqual(module.notes("## [Unreleased]\nnot shipped\n## [1.2.0]\n- New\n## [1.1.0]\n- Past", "v1.2.0"), "- New")

    def test_no_implicit_release_or_ambiguous_tag(self):
        for text, tag in [("## [Unreleased]\nnot shipped", "v1.2.0"), ("## [1.2.0]\nA\n## [1.2.0]\nB", "v1.2.0"), ("", "community-v1.2.0")]:
            with self.assertRaises(ValueError):
                module.notes(text, tag)
