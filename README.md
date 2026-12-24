# SitePulse 1.1.0

A local website time tracker for desktop Chrome and Microsoft Edge, built with Manifest V3. This is an unpacked release candidate. Browser installation, native notifications, focus handling, and overnight behavior still need verification on the target devices.

## Try the candidate safely

1. In version 1.0.0, open **Settings → Export JSON Backup**. Save a copy of the original extension folder too. Keep the backup private.
2. Extract this archive to a new folder. Use a separate test browser profile so two running copies do not compete for the same tab.
3. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, select **Load unpacked**, then select the folder that directly contains `manifest.json`. There is no build step.
4. Pin SitePulse. Browse two ordinary web pages, switch between them, and open the popup to save a checkpoint. Review **Dashboard → Fix Problems**. Test a one-minute limit on a nonessential page. Strict mode disables snoozing.
5. To bring data into a fresh profile, use **Settings → Backup import mode**. **Replace everything** restores backed-up preferences, exclusions, assignments, categories, limits, and history after confirmation. **Merge missing history** keeps current settings, keeps local site/day entries on overlap, skips excluded history, and adds missing entries and compatible rules. Merge does not reconstruct activity within an overlapping site/day.

The manifest specifies Chrome 120 or later. Use a current Chromium-based Edge. This package does not include a Firefox background-page build.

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
