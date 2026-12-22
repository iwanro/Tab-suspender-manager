# Chrome Web Store listing — Tab Suspender & Manager

## Store listing

**Name (45 max)**
Tab Suspender & Manager

**Short description (132 max)**
Suspend inactive tabs to save memory, group tabs by domain, and save or restore sessions.

**Category**
Productivity

**Language**
English

**Detailed description**

Tab Suspender & Manager frees memory by suspending tabs you are not using, helps you organize them into groups, and saves sessions you can restore later.

FEATURES

- Auto-suspension after 30 seconds to 1 hour of inactivity, configurable in Settings.
- Suspends tabs only after they have been inactive for the chosen period; skips the active tab, pinned tabs, discarded tabs, audible tabs, tabs marked non-discardable, and whitelisted domains.
- Whitelist domains: manage the list in Settings or toggle the current site directly from the popup.
- Suspend All, suspend selected tabs, or suspend a single tab from the popup.
- Tab list with search by title, URL or domain, favicons, and status labels (Active, Pinned, Suspended, Playing audio, Whitelisted).
- Click a tab in the list to switch to it.
- Group Tabs by domain, reusing existing groups with the same name; Ungroup All removes grouping from the current window.
- Find Duplicate Tabs from the popup or the keyboard shortcut; duplicates are highlighted in the list.
- Save named sessions with an inline form and restore them in the current window or in a new window.
- Automatic session snapshot saved when the browser closes and promoted to a saved session on the next start, limited by the configured maximum.
- Dark mode, compact view, statistics dashboard (tabs, suspended tabs, sites) and optional suspension notifications.
- Keyboard shortcuts: Ctrl+Shift+S (suspend all), Ctrl+Shift+D (find duplicates), Alt+Shift+D (toggle dark mode).

PRIVACY

All data stays in your browser. Tab URLs, titles, settings and saved sessions are stored in chrome.storage.local; activity timestamps and the duplicate-search flag use chrome.storage.session. The extension has no server, no analytics and sends nothing over the network.

PERMISSIONS

- tabs — read tab titles/URLs for the list, search, duplicate detection, sessions and suspension.
- tabGroups — create, update and remove tab groups.
- storage — save settings, saved sessions, the auto-save snapshot and temporary session state.
- alarms — run automatic suspension on a schedule.
- notifications — optional notification when tabs are suspended or duplicates are found.

## Privacy practices

**Single purpose**
Suspend inactive tabs to reduce memory usage, organize tabs into groups, and save or restore tab sessions.

**Permission justification: tabs**
Reads tab titles and URLs to display the tab list, search and detect duplicates, save sessions, and decide which tabs can be suspended. Data is stored locally only.

**Permission justification: tabGroups**
Creates groups by domain, reuses existing groups and removes grouping on request.

**Permission justification: storage**
Stores settings, whitelist domains, saved sessions and the automatic session snapshot locally in chrome.storage.local, and short-lived activity data in chrome.storage.session.

**Permission justification: alarms**
Schedules the periodic check that suspends inactive tabs after the configured interval.

**Permission justification: notifications**
Shows an optional notification after tabs are suspended or when duplicate detection runs from a shortcut.

**Remote code**
No. All code is bundled in the extension package.

**Data usage**
- Web history: yes — tab URLs and titles are stored locally in saved sessions and the automatic snapshot; they are never transmitted.
- No personally identifiable information, health, financial, authentication, personal communications, location, or user content is collected or transmitted.

**Certifications**
Data is not sold; data is not used for purposes unrelated to the single purpose; data is not used to determine creditworthiness.

**Privacy policy URL**
Privacy policy URL: https://iwanro.github.io/Privacy_Pages/TabSuspenderManager/privacy.html

## Screenshots

- `store/screenshots/01-popup.png` — 1280×800, popup with seeded tabs and sessions.

## What's new in 1.1.0

- Suspend selected tabs, per-tab suspend button, tab search and favicons.
- Quick whitelist toggle for the current site.
- Group Tabs reuses existing groups; added Ungroup All.
- Find Duplicates shortcut opens the popup with highlighted duplicates.
- Restore sessions in a new window.
- Automatic session snapshot on browser close with configurable limit.
- Unit tests for tab utilities, settings, grouping and service worker.
