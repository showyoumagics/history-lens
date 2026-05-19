# History Lens

History Lens is a local-first Chrome extension for exploring browser history by
time range, domain, URL, visit count, and last visited time.

The project focuses on making Chrome history easier to understand than the
default chronological list. It groups browsing activity by domain, shows recent
URLs under each domain, supports search, and lets you switch between day, week,
and month views.

## Features

- Local-only history analysis through the official `chrome.history` API
- Day, week, and month time dimensions
- Click a time block to query a single period
- Long-press and drag across time blocks to query a continuous range
- Search by title, URL, or domain within the selected time range
- Domain grouping with nested URL rows
- Visit count and last visited time for each domain and URL
- Query-parameter normalization for grouping similar URLs
- Favicon display with a local `/favicon.ico` fallback strategy
- Light and dark themes following the browser or system color preference

## Privacy

History Lens runs entirely inside the extension page.

It does not upload browsing history, page content, cookies, DOM snapshots, or
network requests to any remote server. Favicon loading uses each site's own
origin, for example `https://example.com/favicon.ico`, and falls back to a letter
icon if loading fails.

## Chrome History Limits

This prototype reads data from Chrome's local history API. Chrome's own history
surface is generally limited to recent history, so the extension currently uses
day, week, and month dimensions instead of a year view.

If longer-term retention is needed, a future version should record visits into a
local extension database from the time the extension is installed.

## Load The Extension

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.
5. Open the extension popup or the options page for the full dashboard.

## Development

No build step is required. This is a vanilla Manifest V3 extension.

Run the syntax check:

```bash
npm run check
```

Main files:

- `manifest.json`: Chrome extension manifest
- `popup.html` / `popup.js`: compact popup view
- `dashboard.html` / `dashboard.js`: full history dashboard
- `shared.js`: history loading, date ranges, URL normalization, utilities
- `styles.css`: dark and light theme styles

## Current Scope

This version is intentionally narrow. It focuses on browsing frequency and visit
count analysis. It does not archive page content, convert pages to Markdown, or
build a full-text index.
