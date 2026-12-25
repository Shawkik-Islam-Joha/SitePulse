# SitePulse website

The site is built from `website/public` and published to GitHub Pages. The browser never queries the GitHub API for version information.

Edits to `website/` on `main` publish without a new extension release. Internal page and license links include a content revision so they refresh when the text changes. If an open tab still shows older text after deployment, use a hard refresh.

The root README uses the unmodified [Microsoft Edge Add-ons badge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/add-ons-badge) from [Microsoft's documentation](https://github.com/MicrosoftDocs/edge-developer/blob/main/microsoft-edge/extensions/publish/add-ons-badge-images/microsoft-edge-add-ons-badge.png).

## Publishing a release

1. Set the extension version in the root manifest. Publish a stable GitHub release with the same tag, such as `v1.3.0` or `1.3.0`.
2. Optionally attach `SitePulse-1.3.0.zip`, `SitePulse-v1.3.0.zip`, or `SitePulse.zip`. These names are checked in that order, ignoring case. The ZIP should contain the packaged extension. Without a matching uploaded ZIP, the download uses GitHub's tagged source archive.
3. Check **Actions → Publish SitePulse website**. The build reads GitHub’s latest stable release and verifies the tagged manifest before updating the homepage, installation guide and changelog. The first changelog entry always uses that same release. After deployment, check the version badge, ZIP link and first changelog entry together.

## Changelog

Write a short list of changes at the start of each GitHub release. The site shows up to four bullets or a short introductory paragraph and links to the full notes. It reads the latest release plus the first 100 release records, skips drafts and previews, and keeps one entry per version. The curated summaries in `public/changelog.html` are used when available. New versions require no HTML edits.

## Setup and recovery

Select **Settings → Pages → GitHub Actions** as the publishing source. Run **Actions → Publish SitePulse website → Run workflow** on `main` for the first deployment or to retry a failed update. No personal token is needed. Releases created by another workflow using its built-in token, or from tags predating the release workflow, can need a manual run.

The release notification runs without repository permissions. Publishing runs from `main` and reads neither release code nor artifacts from the notification workflow. Failed validation keeps the previous deployment. Editing the website on `main` also triggers a build.

## Local checks

Run `python3 -B -m unittest discover -s website -v` from the repository root. To create a fresh preview with live metadata, run `python3 -B website/build.py` with an authenticated GitHub CLI and an unused `build/sitepulse` directory. The files in `website/public` retain a working fallback for direct local previews.
