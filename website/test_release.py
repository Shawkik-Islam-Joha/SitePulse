import re
import shutil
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
            older = [dict(self.release, tag_name=tag) for tag in ("v1.2.2", "v1.2.1")]
            self.release.update(body="## Changes\n\n- **New feature**\n- Faster charts\n\n## Install\n- Setup")
            label, download, notes = build.build(self.release, self.manifest, output,
                                                 history=[*older, self.release])
            for page in ["index", "install", "changelog"]:
                text = (output / (page + ".html")).read_text(encoding="utf-8")
                labels = re.findall(r'<span data-release-version>([^<]+)</span>', text)
                self.assertEqual(labels, [label] * (2 if page == "index" else 1))
                self.assertEqual(text.count(download), 1)
                if page != "index":
                    self.assertIn(notes, text)
            changelog = (output / "changelog.html").read_text(encoding="utf-8")
            self.assertEqual(re.findall(r'class="tag" href="([^"]+)"', changelog),
                             [notes, build.WEB + "/releases/tag/v1.2.2",
                              build.WEB + "/releases/tag/v1.2.1"])
            self.assertIn("<li>New feature</li><li>Faster charts</li>", changelog)
            self.assertNotIn("Setup", changelog)
            self.assertIn("Choose when tracking starts", changelog)
            self.assertIn("Seasonal recaps", changelog)
            query = re.search(r'\?release=v1\.3\.0&amp;site=[0-9a-f]{12}', changelog)[0]
            self.assertIn(f'href="install.html{query}#updating"', changelog)
            home = (output / "index.html").read_text(encoding="utf-8")
            self.assertIn(f'class="release" href="changelog.html{query}"', home)
            self.assertIn(f'href="install.html{query}"', home)
            self.assertIn(f'href="privacy.html{query}"', home)
            self.assertIn(f'href="assets/LICENSE.txt{query}"', home)
            self.assertIn('href="#features"', home)
            self.assertIn('href="' + download + '"', home)
            privacy = (output / "privacy.html").read_text(encoding="utf-8")
            self.assertIn(f'href="index.html{query}#faq"', privacy)
            self.assertIn(f'href="./{query}"', privacy)
            missing = (output / "404.html").read_text(encoding="utf-8")
            self.assertIn(f'href="/SitePulse/changelog.html{query}"', missing)
            self.assertTrue((output / "assets" / "sitepulse.png").is_file())
            self.assertFalse((output / "manifest.json").exists())

    def test_site_edits_refresh_links_without_a_release(self):
        with tempfile.TemporaryDirectory() as d:
            source = shutil.copytree(build.SOURCE, Path(d) / "public")

            def privacy_link(name):
                output = Path(d) / name
                build.build(self.release, self.manifest, output, history=[])
                home = (output / "index.html").read_text(encoding="utf-8")
                return re.search(r'href="(privacy\.html\?[^"]+)"', home)[1]

            with patch.object(build, "SOURCE", source):
                initial = privacy_link("first")
                self.assertEqual(initial, privacy_link("unchanged"))
                page = source / "privacy.html"
                html = page.read_text(encoding="utf-8")
                page.write_text(html.replace("©", "Copyright"), encoding="utf-8")
                edited = privacy_link("edited")
                self.assertNotEqual(initial, edited)
                with (source / "assets" / "LICENSE.txt").open("a", encoding="utf-8") as f:
                    f.write("\n")
                self.assertNotEqual(edited, privacy_link("license"))

    def test_edge_listing_stays_primary_across_github_releases(self):
        listing = ("https://microsoftedge.microsoft.com/addons/detail/"
                   "sitepulse-website-time-/hpnkaidpkhcfnllooaiidhbmbkmbmhac")
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "site"
            _, download, _ = build.build(self.release, self.manifest, output, history=[])
            for page in ("index", "install", "changelog"):
                text = (output / (page + ".html")).read_text(encoding="utf-8")
                self.assertIn(f'class="button primary edge-install" href="{listing}"', text)
                self.assertIn(f'data-release-download href="{download}"', text)
                self.assertLess(text.index(listing), text.index(download))
                self.assertEqual(text.count("Add to Microsoft Edge"), 1)
            guide = (output / "install.html").read_text(encoding="utf-8")
            self.assertIn('id="manual"', guide)
            self.assertIn('id="updating"', guide)
            self.assertIn('href="#updating"', guide)
            self.assertIn("Export JSON Backup", guide)
            self.assertIn("Import JSON Backup", guide)

    def test_122_matches_packaged_zip_and_first_changelog_entry(self):
        current = dict(self.release, tag_name="v1.2.2", assets=[
            dict(name="SitePulse-1.2.2.zip", state="uploaded", size=122249)])
        previous = dict(self.release, tag_name="v1.2.1")
        with tempfile.TemporaryDirectory() as d:
            output = Path(d) / "site"
            build.build(current, dict(self.manifest, version="1.2.2"), output,
                        history=[previous, current])
            for page in ("index.html", "install.html", "changelog.html"):
                text = (output / page).read_text(encoding="utf-8")
                self.assertIn(build.WEB + "/releases/download/v1.2.2/SitePulse-1.2.2.zip", text)
            changelog = (output / "changelog.html").read_text(encoding="utf-8")
            self.assertEqual(re.findall(r'class="tag" href="[^"]+">([^<]+)</a>', changelog),
                             ["v1.2.2", "v1.2.1"])

    def test_archive_filters_nonstable_releases_and_handles_rollback(self):
        template = (build.SOURCE / "changelog.html").read_text(encoding="utf-8")
        current = dict(self.release, tag_name="1.2.1")
        history = [dict(self.release, draft=True), dict(self.release, prerelease=True),
                   dict(self.release, tag_name="unrelated"), dict(self.release, tag_name="v1.2.1")]
        text = build.render_history(template, current, history)
        self.assertEqual(re.findall(r'class="tag" href="([^"]+)"', text),
                         [build.WEB + "/releases/tag/1.2.1"])
        self.assertIn("Seasonal recaps", text)

    def test_new_release_uses_escaped_text_or_links_to_github(self):
        template = (build.SOURCE / "changelog.html").read_text(encoding="utf-8")
        self.release.update(name="Tools & <tips>", body="Read [the guide](https://example.org) <today>")
        text = build.render_history(template, self.release, [])
        self.assertIn("Tools &amp; &lt;tips&gt;", text)
        self.assertIn("Read the guide &lt;today&gt;", text)
        self.assertNotIn("example.org", text)
        empty = build.render_history(template, dict(self.release, body=None), [])
        self.assertIn("/releases/tag/v1.3.0", empty)
        self.assertIn("Full release notes on GitHub", empty)
        with self.assertRaises(ValueError):
            build.render_history("<main></main>", self.release, [])

    @patch("build.time.sleep")
    @patch("build.subprocess.check_output", side_effect=[b"bad data", b'{"tag_name":"v1.3.0"}'])
    def test_transient_api_error(self, call, sleep):
        self.assertEqual(build.api("releases/latest")["tag_name"], "v1.3.0")
        self.assertEqual(call.call_count, 2)
