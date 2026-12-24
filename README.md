# SitePulse

SitePulse tracks time spent on websites in Chrome and Microsoft Edge. Review browsing patterns, set daily limits, and export your history without creating an account.

**Version 1.2.1 · Release candidate · Manifest V3**
Target browsers are Chrome 120+ and current desktop Edge. Firefox is not supported by this build. Native notifications, window focus, overnight tracking and installation still need verification on both target browsers.

## Features

- See today’s active site, session counts and time by website in the toolbar popup.
- Explore hourly and daily trends, filter by category and compare date ranges.
- Set site or category budgets for selected weekdays. Choose strict mode or a five-minute snooze.
- Exclude domains, delete individual site histories and export a recap with names hidden.
- Review past limits by date and compare revisions after editing a rule.
- Keep all history by default, or choose a rolling window of 30, 90 or 365 days.
- Back up data as JSON or export a filtered CSV for analysis.

## Install from GitHub

1. Choose **Code → Download ZIP** on [GitHub](https://github.com/Shawkik-Islam-Joha/Sitepulse) and extract it to a permanent location. Alternatively, clone the repository with the command below.
2. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. A GitHub ZIP usually extracts to `Sitepulse-main`. A clone defaults to `Sitepulse`. No build step is required.
4. Pin SitePulse, visit two websites and check the popup. Open **Dashboard → Fix Problems** if time does not appear.

```sh
git clone https://github.com/Shawkik-Islam-Joha/Sitepulse.git
```

## Annual recap

**Recap** stays in the sidebar all year. A seasonal banner opens the current year's recap in December and the previous year's recap in January. It is hidden from February through November. For example, December 2026 and January 2027 both open the 2026 recap. The dates follow the browser's local calendar.

Use **×** to hide the banner for that entire season on this browser. It returns the following December. This preference survives browser restarts and backup imports. Factory Reset clears the preference. You can still select the previous year in **Recap** during January or whenever records from that year are available.

Annual totals, the year-end streak and both PNG exports use the selected year's available records. The streak counts consecutive days with at least one recorded minute through December 31 for a completed year. If you use a short retention period, the recap can only include the history you have kept.

## History retention

**Settings → History retention** starts at **Keep everything**. A new installation or upgrade from 1.0 or 1.1 never enables automatic deletion. Choose **Last 30 days**, **Last 90 days** or **Last 365 days** and select **Review change**. Check the cutoff, expand the affected dates and export a JSON backup before confirming. Cancel or press Escape to leave your current policy in place. A review expires after ten minutes, at local midnight or when another preview supersedes it.

Today counts as one day. For example, on 24 December a 30-day window keeps 25 November through 24 December. Confirmation immediately removes earlier daily records, recent visits and limit revisions. SitePulse checks again on its first tracking event each local day, including after sleep or while tracking is paused. It uses the browser's local date, so check the system clock before enabling deletion.

Changing to **Keep everything** stops future cleanup. Widening a window cannot bring deleted data back. Saved settings, assignments, exclusions, active rules, downloaded backups and browser history are separate from usage cleanup.

## Review past limits

Open **Dashboard → Usage Limits → Limit history** and choose a date. You can also open the popup's limits tab and move to a past date. Historical records are read-only. Live controls apply to today.

SitePulse saves the local observation time, target, name, schedule, warning, threshold, strict mode, status and cumulative daily usage. Use the revision menu to compare changes within one day. Earlier revisions show the daily total at the time of a change. The latest revision shows the last recorded total. Do not sum the revisions. A category rename, removal or reassignment on a later day does not rewrite earlier records. The history records configured rules and usage, without a log of every warning, snooze or redirect.

Days with usage from before the upgrade are labeled **Estimate only** when no rule record exists. These estimates use current rules. **Partial history** means the first recorded rule set came after some of that day's usage. Days with no records are shown separately. Deleting a site's history removes its past site limits and hides category totals that may include its activity. Deliberately saved current limits remain.

## Restore a backup

Version 1.2 exports schema 3 JSON with limit history and accepts SitePulse backup schemas 1, 2 and 3. The automatic deletion setting stays local to this browser. Export any current data before restoring. Under **Settings → Data & Privacy**, choose an import mode and select **Import JSON Backup**.

- **Merge missing history** keeps existing settings and overlapping site/day records. It skips excluded sites and data outside the local retention window. Historical rule sets are imported only for complete new dates, to avoid mixing different timelines. Use it to fill gaps.
- **Replace everything** overwrites current history, preferences and rules with the backup after confirmation. Automatic deletion turns off. Re-enable it after checking restored dates. Use this mode to restore a complete snapshot.

## Updating an existing unpacked copy

Back up before changing files. After testing in a separate profile, close all old SitePulse tabs and popups. To keep the existing unpacked extension ID, update the original folder in place, then choose **Reload** on the existing extension card. A different folder can get a different extension ID and separate storage. Do not uninstall the original to update it.

Upgrading from 1.1 preserves existing daily storage keys. Upgrading from 1.0 moves usage into daily keys and removes legacy URL and favicon metadata. Ambiguous or malformed legacy records can halt migration. Newer schemas are left alone. For rollback, keep your previous extension files and a backup made by that version. Earlier releases cannot open schema 3. Restore the pre-upgrade backup in a clean profile running its matching version.

## Tracking and limits

- Count HTTP and HTTPS activity in one eligible tab. Browser pages, extension pages, discarded pages, and private browsing are excluded. A non-muted audible active tab in the last focused browser window can keep counting when another application has focus. Turn this off in Settings.
- The idle timeout determines when to pause. Unknown activity, browser downtime or gaps longer than three minutes are handled conservatively. Short delays and browser scheduling can affect accuracy.
- A session starts on its first credited interval. Returning inside the configured gap resumes the same site session, excluding time spent elsewhere. A zero gap counts switches between tabs. A local midnight starts a new daily session segment. The recent list holds up to 500 visits. Historical v1 sessions may lack precise hourly counts.
- Website limits match a single normalized hostname. A leading www is ignored. Other subdomains are distinct. Exclusions apply to a domain and its subdomains. Custom category assignments also apply to child domains unless overridden.
- A limit pauses the current matching page on a check. Alarm scheduling can be late. A snooze lasts up to five minutes or midnight, whichever comes first. Strict mode is a personal self-control feature. The user can still change settings or disable the extension.
- Excluding a site stops future collection and limit checks. **Website Details → Delete history** removes all dates for that exact host and preserves rules. **Clear Usage History** preserves settings, assignments and limits. **Factory Reset** restores defaults, including tracking enabled.

## Privacy

SitePulse stores domain names, activity times and counts, settings, categories and dated rule revisions in local extension storage. A pending retention review temporarily holds dates and counts in browser session storage. It asks the browser for local favicons and uses initials as a fallback. It has no content scripts, host permissions, telemetry, or backend. Its pages restrict images and network connections by content security policy.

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
