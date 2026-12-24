"""Render the static site with one consistent, verified GitHub release."""

import json
import re
import shutil
import subprocess
import time
from pathlib import Path

REPO = "Shawkik-Islam-Joha/Sitepulse"
WEB = f"https://github.com/{REPO}"
SOURCE = Path(__file__).resolve().parent / "public"
OUTPUT = SOURCE.parents[1] / "build" / "sitepulse"


def api(path, *, raw=False):
    """Use the runner's short-lived read-only GitHub CLI connection."""
    args = ["gh", "api", f"repos/{REPO}/{path}"]
    if raw:
        args.extend(["-H", "Accept: application/vnd.github.raw+json"])
    for attempt in range(3):
        try:
            return json.loads(subprocess.check_output(args, timeout=20))
        except (subprocess.SubprocessError, json.JSONDecodeError):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def version_of(release):
    if release.get("draft") is not False or release.get("prerelease") is not False:
        raise ValueError("Expected a published stable release")
    tag = release.get("tag_name", "")
    match = re.fullmatch(r"[vV]?([0-9]{1,5}(?:\.[0-9]{1,5}){1,3})", tag)
    if not match:
        raise ValueError("Use a version tag such as v1.2.1 or 1.2.1")
    return match.group(1)


def resolve(release, manifest):
    version = version_of(release)
    tag = release["tag_name"]
    if manifest.get("manifest_version") != 3 or manifest.get("version") != version:
        raise ValueError("Release tag and tagged extension manifest do not match")

    # Avoid unrelated assets such as QA, backups, debug packages or other releases.
    names = [f"sitepulse-{version}.zip", f"sitepulse-v{version}.zip", "sitepulse.zip"]
    download = f"{WEB}/archive/refs/tags/{tag}.zip"
    for wanted in names:
        for asset in release.get("assets", []):
            name = asset.get("name", "")
            if not name.isascii() or name.lower() != wanted:
                continue
            if asset.get("state") == "uploaded" and asset.get("size", 0) > 0:
                download = f"{WEB}/releases/download/{tag}/{name}"
                return "v" + version, download, f"{WEB}/releases/tag/{tag}"
    return "v" + version, download, f"{WEB}/releases/tag/{tag}"


def render(html, info, *, notes):
    """Only change marked fields. Historical notes keep their original links."""
    label, download, release_page = info
    for pattern, value, expected in (
        (r"(<span data-release-version>)[^<]*", label, 1),
        (r'(data-release-download href=")[^"]*', download, 1),
        (r'(data-release-notes href=")[^"]*', release_page, int(notes)),
    ):
        html, count = re.subn(pattern, lambda m: m[1] + value, html)
        if count != expected:
            raise ValueError(f"Unexpected release fields for {pattern}: {count}")
    return html


def build(release, manifest, output):
    info = resolve(release, manifest)
    pages = {}
    for name in ("index.html", "install.html", "changelog.html"):
        html = (SOURCE / name).read_text(encoding="utf-8")
        pages[name] = render(html, info, notes=name != "index.html")
    # Use a fresh output directory. A failed build never deploys partial output.
    shutil.copytree(SOURCE, output)
    for name, html in pages.items():
        (output / name).write_text(html, encoding="utf-8")
    return info


if __name__ == "__main__":
    latest = api("releases/latest")
    version_of(latest)  # Validate the tag before it becomes part of the request.
    extension = api("contents/manifest.json?ref=" + latest["tag_name"], raw=True)
    label, download, _ = build(latest, extension, OUTPUT)
    print(f"SitePulse {label} — {download}")
