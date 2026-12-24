# SitePulse

SitePulse tracks time spent on websites in Chrome and Microsoft Edge. Review browsing patterns, set daily limits, and export your history without creating an account.

**Version 1.1.0 · Release candidate · Manifest V3**
Target browsers are Chrome 120+ and current desktop Edge. Firefox is not supported by this build. Native notifications, window focus, overnight tracking and installation still need verification on both target browsers.

## Features

- See today’s active site, session counts and time by website in the toolbar popup.
- Explore hourly and daily trends, filter by category and compare date ranges.
- Set site or category budgets for selected weekdays. Choose strict mode or a five-minute snooze.
- Exclude domains, delete individual site histories and export a recap with names hidden.
- Back up data as JSON or export a filtered CSV for analysis.

## Install from GitHub

1. Choose **Code → Download ZIP** on [GitHub](https://github.com/Shawkik-Islam-Joha/Sitepulse) and extract it to a permanent location. Alternatively, clone the repository with the command below.
2. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. A GitHub ZIP usually extracts to `Sitepulse-main`. A clone defaults to `Sitepulse`. No build step is required.
4. Pin SitePulse, visit two websites and check the popup. Open **Dashboard → Fix Problems** if time does not appear.

```sh
git clone https://github.com/Shawkik-Islam-Joha/Sitepulse.git
```

## Restore a backup

Export any current data before restoring. Under **Settings → Data & Privacy**, choose an import mode and select **Import JSON Backup**.

- **Merge missing history** keeps existing settings and overlapping site/day records. It skips excluded sites. Use it to fill gaps.
- **Replace everything** overwrites current history, preferences and rules with the backup after confirmation. Use it to restore a complete snapshot.

## Updating an existing unpacked copy

Back up before changing files. After testing in a separate profile, close all old SitePulse tabs and popups. To keep the existing unpacked extension ID, update the original folder in place, then choose **Reload** on the existing extension card. A different folder can get a different extension ID and separate storage. Do not uninstall the original to update it.

The worker moves v1 usage into one storage key per day and clears legacy full URL and favicon metadata. It preserves valid site time, category assignments, settings, limits and recent sessions. An ambiguous or malformed legacy site record can halt migration. A newer schema is left alone. If the upgrade fails, preserve both data and files. The old build cannot read v2 day keys. Use your pre-upgrade v1 backup in a separate clean v1 profile for rollback. Never repeatedly merge that backup in version 1.0.0.

## Tracking and limits

- Count HTTP and HTTPS activity in one eligible tab. Browser pages, extension pages, discarded pages, and private browsing are excluded. A non-muted audible active tab in the last focused browser window can keep counting when another application has focus. Turn this off in Settings.
- The idle timeout determines when to pause. Unknown activity, browser downtime or gaps longer than three minutes are handled conservatively. Short delays and browser scheduling can affect accuracy.
- A session starts on its first credited interval. Returning inside the configured gap resumes the same site session, excluding time spent elsewhere. A zero gap counts switches between tabs. A local midnight starts a new daily session segment. The recent list holds up to 500 visits. Historical v1 sessions may lack precise hourly counts.
- Website limits match a single normalized hostname. A leading www is ignored. Other subdomains are distinct. Exclusions apply to a domain and its subdomains. Custom category assignments also apply to child domains unless overridden.
- A limit pauses the current matching page on a check. Alarm scheduling can be late. A snooze lasts up to five minutes or midnight, whichever comes first. Strict mode is a personal self-control feature. The user can still change settings or disable the extension.
- Excluding a site stops future collection and limit checks. **Website Details → Delete history** removes all dates for that exact host and preserves rules. **Clear Usage History** preserves settings, assignments and limits. **Factory Reset** restores defaults, including tracking enabled.

## Privacy

SitePulse stores domain names, activity times and counts, settings, categories and rules in local extension storage. It asks the browser for local favicons and uses initials as a fallback. It has no content scripts, host permissions, telemetry, or backend. Its pages restrict images and network connections by content security policy.

For a paused page, the complete web destination, with credentials stripped, is temporarily held in browser session storage to support a return after snoozing. It is removed on use, departure, tab closure, applicable history deletion, a later date cleanup or browser restart. The pause address contains a random reference. The regular dashboard deep link can include a domain and day. Browser history and previously downloaded backups are separate from SitePulse storage.

JSON and CSV exports identify domains. Regular PNG recap cards identify top sites and categories. **Save PNG without names** removes those labels while keeping times, rankings, site counts and percentages. Review any exported file before sharing. Notification titles may reveal website or category names. Disable limit notifications for shared screens.

## Permissions and support

| Permission | Purpose |
|---|---|
| tabs | Read the active URL and redirect the current tab when a limit applies |
| storage | Keep local time records and temporary pause destinations |
| alarms | Schedule checkpoints and budget checks |
| idle | Detect idle and locked states |
| notifications | Submit limit reminders and user-requested notification tests |
| favicon | Display icons using the browser’s extension favicon endpoint |

A red exclamation mark reports a worker or storage interruption. Open **Fix Problems**. Export before repairing or clearing anything. Repair can recompute totals from surviving site records. It cannot recreate missing timestamps or lost browsing activity.

## Development and feedback

The extension runs directly from the repository. The worker lives in `src/background/`. The popup, dashboard and pause page have separate directories under `src/`. Shared code lives in `src/shared/`.

After editing, reload the extension and reopen its pages. Check tab switching, idle handling, a one-minute limit and JSON restore in a disposable profile. Use synthetic history for tests and screenshots.

[Report a bug](https://github.com/Shawkik-Islam-Joha/Sitepulse/issues) with the extension version, browser version, operating system, reproduction steps, expected behavior and actual behavior. Keep personal browsing records, backups, signing keys and full URLs out of public issues and commits.

## License

SitePulse is distributed under the [MIT License](LICENSE).
