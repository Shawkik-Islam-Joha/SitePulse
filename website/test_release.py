import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build


class WebsiteTest(unittest.TestCase):
    def setUp(self):
        self.release = dict(tag_name="v1.3.0", draft=False, prerelease=False, assets=[])
        self.manifest = dict(manifest_version=3, version="1.3.0")

    def render(self):
        return build.resolve(self.release, self.manifest)

    def test_source_zip(self):
        label, download, notes = self.render()
        self.assertEqual(label, "v1.3.0")
        self.assertEqual(download, build.WEB + "/archive/refs/tags/v1.3.0.zip")
        self.assertEqual(notes, build.WEB + "/releases/tag/v1.3.0")

    def test_bare_version_and_four_parts(self):
        self.release.update(tag_name="1.3.0.4")
        self.manifest.update(version="1.3.0.4")
        label, download, _ = self.render()
        self.assertEqual(label, "v1.3.0.4")
        self.assertTrue(download.endswith("/1.3.0.4.zip"))

    def test_package_priority(self):
        self.release["assets"] = [
            dict(name=n, size=1024, state="uploaded")
            for n in ["SitePulse-QA-1.3.0.zip", "SitePulse.zip", "SitePulse-1.3.0.zip"]
        ]
        self.assertEqual(self.render()[1], build.WEB + "/releases/download/v1.3.0/SitePulse-1.3.0.zip")

    def test_invalid_assets_fall_back_to_source(self):
        self.release["assets"] = [
            dict(name="SitePulse-1.2.1.zip", state="uploaded", size=100),
            dict(name="SitePulse-QA-1.3.0.zip", state="uploaded", size=100),
            dict(name="SitePulse-v1.3.0.zip", state="starter", size=100),
            dict(name="SitePulse.zip", state="uploaded", size=0),
        ]
        self.assertIn("/archive/refs/tags/", self.render()[1])

    def test_stable_only(self):
        for flag in ["draft", "prerelease"]:
            with self.subTest(flag=flag), self.assertRaises(ValueError):
                build.resolve({**self.release, flag: True}, self.manifest)

    def test_invalid_versions(self):
        for tag in ["", "latest", "v1.3.0-beta", "v1.3.1", "1.3.0/extra"]:
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                build.resolve({**self.release, "tag_name": tag}, self.manifest)

    def test_incomplete_templates_are_rejected(self):
        with self.assertRaises(ValueError):
            build.render("<p>Missing link</p>", self.render(), notes=False)

    def test_real_pages_and_historical_notes(self):
        with tempfile.TemporaryDirectory() as d:
            output = Path(d) / "site"
            label, download, notes = build.build(self.release, self.manifest, output)
            for page in ["index", "install", "changelog"]:
                text = (output / (page + ".html")).read_text(encoding="utf-8")
                self.assertIn(label, text)
                self.assertEqual(text.count(download), 1)
                if page != "index":
                    self.assertIn(notes, text)
            changelog = (output / "changelog.html").read_text(encoding="utf-8")
            self.assertIn("/releases/tag/v1.2.1", changelog)
            self.assertTrue((output / "assets" / "sitepulse.png").is_file())
            self.assertFalse((output / "manifest.json").exists())

    @patch("build.time.sleep")
    @patch("build.subprocess.check_output", side_effect=[b"bad data", b'{"tag_name":"v1.3.0"}'])
    def test_transient_api_error(self, call, sleep):
        self.assertEqual(build.api("releases/latest")["tag_name"], "v1.3.0")
        self.assertEqual(call.call_count, 2)
