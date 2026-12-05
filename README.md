# History Lens

History Lens is a local-first Chrome extension for exploring browser history by
time range, domain, URL, visit count, and last visited time.

The project focuses on making Chrome history easier to understand than the
default chronological list. It groups browsing activity by domain, shows recent
URLs under each domain, supports search, and lets you switch between day, week,
and month views.

Optional **Ask Grok** turns a natural-language memory into ranked history
matches using your own xAI API key. It is disabled by default.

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
- Optional Ask Grok natural-language history search (opt-in)

## Ask Grok

Ask Grok helps with fuzzy recall such as "that Rust article I read last week".

1. Open the dashboard (extension options page).
2. Open **Settings** and paste your xAI API key. Optionally set a model id
   (default: `grok-4.7`).
3. Select a time range as usual.
4. Type a natural-language question in the Ask panel or search box.
5. Click **Ask Grok** and confirm the privacy prompt.
6. Grok ranks candidate pages from the selected range. Results show match score
   and a short reason.

Ask Grok uses the OpenAI-compatible Chat Completions endpoint at
`https://api.x.ai/v1/chat/completions`. The model id is configurable so you can
follow current xAI docs without waiting on an extension update.

## Privacy

History Lens is local-first.

- Core browsing exploration never leaves your browser.
- Ask Grok is disabled until you save an API key in Settings.
- The API key is stored only in `chrome.storage.local` on this device.
- Each Ask request requires an explicit confirm dialog.
- When confirmed, History Lens sends only page titles, URLs, domains, visit
  counts, and last-visited timestamps from the selected time range to
  `https://api.x.ai`.
- Page content, cookies, DOM snapshots, screenshots, and history outside the
  selected range are never sent.
- Favicon loading uses each site's own origin, for example
  `https://example.com/favicon.ico`, and falls back to a letter icon if loading
  fails.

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

Run the syntax check and unit tests:

```bash
npm run check
npm test
```

Main files:

- `manifest.json`: Chrome extension manifest
- `popup.html` / `popup.js`: compact popup view
- `dashboard.html` / `dashboard.js`: full history dashboard + Ask Grok UI
- `shared.js`: history loading, date ranges, URL normalization, settings helpers
- `grok.js`: prompt building, response parsing, and xAI API client
- `styles.css`: dark and light theme styles
- `test/grok.test.js`: lightweight Node tests for Grok helpers

## Current Scope

This version focuses on browsing frequency, visit count analysis, and optional
natural-language recall with Grok. It does not archive page content, convert
pages to Markdown, or build a full-text index.
