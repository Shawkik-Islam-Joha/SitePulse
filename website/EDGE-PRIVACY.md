# SitePulse privacy policy for Microsoft Edge

Applies to SitePulse – Website Time Tracker v1.2.2 through v1.5.0. Updated December 27, 2026.

SitePulse helps you see and manage the time you spend on websites. Your usage history is stored locally in this Microsoft Edge profile. SitePulse has no developer-operated server, account, advertising, analytics, or extension data sync. It does not upload, share, or sell your browsing records.

## Your choice

On a new installation, tracking starts off. Select **Enable tracking** to begin. You can leave tracking off, close the welcome tab, or use the switch in the popup or dashboard at any time. In-place upgrades preserve the existing setting. Pausing stops new timing and enforcement of limits. It leaves earlier records intact.

## What the extension uses

- Edge provides tab events, which may include a URL, and signals about focus, audio and idle state. When tracking is enabled, SitePulse uses the active tab’s address to identify its hostname, count visits and apply your limits. It tracks one eligible tab at a time. InPrivate windows and internal browser pages are excluded. It does not read page contents, forms or keystrokes.
- The timer pauses when Edge reports that you are idle or locked. By default an audible, unmuted active tab in the last focused window can count while you use another app. You can change this in Settings.
- Local extension storage holds hostnames, dates, visit counts, durations, hourly totals, recent sessions, categories, exclusions, settings, limits, revision history and local diagnostics. These support your dashboard, reports, alerts, limits and troubleshooting. SitePulse uses Edge’s built-in favicon service to display site icons. Notifications may show a site or category name. Dashboard links can include a hostname and date.
- At a time limit, SitePulse may replace the active site with its own pause screen. For the return action it temporarily saves the destination URL, including any path, query or fragment, with embedded username and password removed, in Edge session storage. The pause screen uses a random reference. Destinations are cleared on use, departure, tab closure, applicable history deletion, cleanup or browser restart. Retention previews also temporarily store counts and dates in session storage.

## Optional local files since v1.3.0

**Settings → Tracking & Display → Track local files** is off by default. Upgrades preserve your choice. Both tracking switches must be on. For a local file opened in an eligible browser tab, SitePulse checks the file extension in memory and records usage by broad type (PDF, HTML, image, video, audio, text or other). It does not read the file contents or save file names, paths, URLs or tab titles. It does not monitor other apps or scan folders. Website limits do not apply to files.

File type groups and their timing can appear in history, exports and recaps. Turning the option off stops new file timing and keeps past records. Select a file type in Dashboard and choose **Delete history** to remove its records. Backups cannot enable this setting.

In v1.4.0 you can select which file types to track, exclude file time from the daily goal or use **Delete all local file history** in Settings. This keeps website records. File tracking preferences stay in this browser profile.

## Insights, timed pauses and reminders in v1.4.0

Smart Insights calculates patterns from local records on your device. A timed pause stores its start and end times locally. Tracking and limit enforcement resume automatically when the timer expires and Edge is active. Choose **Stay paused** to cancel the timer.

The optional backup reminder is off by default. SitePulse saves the date you request a JSON export, the next reminder date and the last reminder attempt locally. If enabled, a dashboard message and a generic browser notification, when permitted, remind you after 30 days. You can postpone for seven days. SitePulse cannot confirm that you saved a download. It never automatically exports or uploads your data.

## Focus Mode and website blocking in v1.5.0

Focus Mode stores the active timer and today’s completed session count and minutes locally. The timer measures elapsed time even when the browser is closed. Completion alerts use your notification settings. Pausing tracking leaves focus timers and website blocks running.

Active website rules check the current website even when tracking is off or the site is excluded. A matching tab is redirected and may begin loading first. A website block temporarily stores the site origin (scheme, hostname and port) in Edge session storage to reopen the homepage. It omits the path, query and fragment. Temporary breaks also use session storage.

Quick Actions checks the current website when opened and again before applying a site action. This does not enable tracking. Rules, exceptions and dashboard preferences stay in this browser profile. JSON backups include these preferences and rules but omit focus sessions, totals and temporary breaks. Replacing your data restores the backed-up rules and layout and clears focus sessions. Merging keeps your existing rules, layout and sessions.

## Review, remove and export

Review your information in Dashboard. Use **Settings → Excluded Websites** to skip a domain and its subdomains going forward. To erase a site's past records, open that site in the dashboard and choose **Delete history**.

The default is to keep usage history until you clear it. Up to 500 recent sessions are kept. **Settings → History retention** offers rolling 30, 90 or 365 day windows. Review the preview before confirming deletion. **Clear Usage History** clears usage, historical revisions, focus timers and focus totals while preserving current rules. **Factory Reset** clears SitePulse records and preferences and turns tracking off.

Exports are saved when you request them. JSON backups and CSV reports include site names. Recap images may show websites and categories. **Save PNG without names** hides those labels but keeps totals and counts. Treat backups as private. Importing a backup while paused leaves tracking off. Clearing SitePulse records does not delete downloaded copies or Edge’s own browsing history.

## Contact

Use [SitePulse support](https://github.com/Shawkik-Islam-Joha/SitePulse/issues) for questions. Issues are public. Please omit private URLs, browsing records, screenshots of personal activity and backups. GitHub processes requests to its website under its [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
