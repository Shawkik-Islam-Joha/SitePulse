"""Render the static site with one consistent, verified GitHub release."""

import hashlib
import json
import re
import shutil
import subprocess
import time
from html import escape
from pathlib import Path

REPO = "Shawkik-Islam-Joha/SitePulse"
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
        (r"(<span data-release-version>)[^<]*", label, 1 if notes else 2),
        (r'(data-release-download href=")[^"]*', download, 1),
        (r'(data-release-notes href=")[^"]*', release_page, int(notes)),
    ):
        html, count = re.subn(pattern, lambda m: m[1] + value, html)
        if count != expected:
            raise ValueError(f"Unexpected release fields for {pattern}: {count}")
    return html


def release_summary(release):
    """Extract a short, plain-text preview. Never publish release HTML as markup."""
    lines = (release.get("body") or "").splitlines()
    bullets = []
    paragraph = ""
    for line in lines:
        line = line.strip()
        if line.startswith("```") or (line.startswith("#") and (bullets or paragraph)):
            break
        if not line or line.startswith("#"):
            continue
        line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line)
        line = line.replace("**", "").replace("`", "")
        if re.match(r"^[-*+]\s+", line):
            bullets.append(line[2:].strip())
            if len(bullets) == 4:
                break
        elif not paragraph:
            paragraph = line
    items = bullets or ([paragraph] if paragraph else [])
    return [escape(item if len(item) <= 300 else item[:297].rstrip() + "…") for item in items]


def render_history(html, latest, history):
    """Pin the exact release used for downloads, even if GitHub lists another first."""
    before, start, rest = html.partition("<!-- release history -->")
    template, end, after = rest.partition("<!-- end release history -->")
    if not start or not end:
        raise ValueError("Missing changelog markers")
    # Keep hand-written summaries where available. New releases need no HTML edits.
    summaries = dict(re.findall(
        r'<section class="version"><a class="tag" href="[^"]+">v([\d.]+)</a>(.*?)</section>',
        template, re.S))
    entries = {}
    for release in [latest, *history]:
        try:
            version = version_of(release)
        except ValueError:
            continue  # Skip drafts, previews and non-extension tags in the archive.
        if version in entries:
            continue
        url = f"{WEB}/releases/tag/{release['tag_name']}"
        content = summaries.get(version)
        if not content:
            title = (release.get("name") or "").strip()
            if not title or title.lower() in (version, "v" + version, "sitepulse v" + version):
                title = "What’s new"
            content = f"<h2>{escape(title)}</h2>"
            items = release_summary(release)
            if items:
                content += "<ul>" + "".join(f"<li>{item}</li>" for item in items) + "</ul>"
            content += f'<p><a href="{url}">Full release notes on GitHub</a></p>'
        entries[version] = (f'<section class="version"><a class="tag" href="{url}">'
                            f'v{version}</a>{content}</section>')
    return before + "\n".join(entries.values()) + "\n" + after


def version_links(html, label, revision):
    """Refresh internal links for site edits as well as extension releases."""
    return re.sub(
        r'href="(?:(?:/SitePulse/)?(?:(?:index|install|changelog|privacy)\.html|assets/LICENSE\.txt)'
        r'|\./|/SitePulse/)(?=["#])',
        lambda match: f'{match[0]}?release={label}&amp;site={revision}',
        html,
    )


def build(release, manifest, output, *, history):
    info = resolve(release, manifest)
    pages = {path.name: path.read_text(encoding="utf-8") for path in SOURCE.glob("*.html")}
    for name in ("index.html", "install.html", "changelog.html"):
        pages[name] = render(pages[name], info, notes=name != "index.html")
    pages["changelog.html"] = render_history(pages["changelog.html"], release, history)
    # Share one revision across navigation. Identical content keeps the same URLs.
    digest = hashlib.sha256(json.dumps(pages, sort_keys=True).encode("utf-8"))
    digest.update((SOURCE / "assets" / "LICENSE.txt").read_bytes())
    revision = digest.hexdigest()[:12]
    # Use a fresh output directory. A failed build never deploys partial output.
    shutil.copytree(SOURCE, output)
    for name, html in pages.items():
        (output / name).write_text(version_links(html, info[0], revision), encoding="utf-8")
    return info


if __name__ == "__main__":
    latest = api("releases/latest")
    version_of(latest)  # Validate the tag before it becomes part of the request.
    extension = api("contents/manifest.json?ref=" + latest["tag_name"], raw=True)
    history = api("releases?per_page=100")
    label, download, _ = build(latest, extension, OUTPUT, history=history)
    print(f"SitePulse {label} — {download}")
