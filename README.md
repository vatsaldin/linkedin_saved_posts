# LinkedIn Saved Posts Exporter (v4.2 — DOM Extraction Edition)

A Chrome Extension (Manifest V3) with an optional local Node.js/SQLite backend for extracting, caching, viewing, and exporting your saved LinkedIn posts directly from the LinkedIn Saved Posts page using DOM element extraction.

> **Note:** This open-source release preserves the **DOM element extraction** architecture (`v1.0.0` through `v4.2`) with personal export dumps scrubbed from git history.

> **Maintenance Status: Released As-Is (No Active Maintenance)**
> This repository is shared as a working reference/utility under the MIT License. Issues and pull requests are not monitored or accepted. Because LinkedIn periodically changes its DOM structure, if a selector breaks or you want new features, please **fork this repository** and adapt it for your own setup.

---

## Features

- **DOM-Based Extraction (`extraction.js`, `popup.js`)**: Extracts author details, profile URLs, post text, post URLs, hashtags, external links, and social counts directly from LinkedIn's saved-posts DOM (`ul[role="list"] > li`).
- **Auto-Scroll & Post Expansion**: Automatically scrolls through `/my-items/saved-posts/`, expands truncated posts (`See more` / `View more`), and removes processed DOM nodes periodically to reduce browser memory crashes on large collections.
- **Local Browser Storage (`db.js`)**: Caches extracted posts in **IndexedDB** (`LinkedInPostsDB`) with deduplication, chunked batch commits, and auto-resume support via `background.js`.
- **Optional Local SQLite Backend (`backend/server.js`)**: Stores posts, authors, extracted links, raw HTML snapshots, and debug logs in a local SQLite database (`backend/linkedin_posts.db`) with a built-in web viewer at `http://localhost:3000/viewer`.
- **Multiple Export Formats**: Export locally cached posts as **JSON**, **CSV**, or **Markdown**.
- **Event Logging & Memory Profiling**: Built-in extension event logs panel and Playwright memory profiling scripts (`playwright_tests/`).

---

## Prerequisites

- **Google Chrome** (or any Chromium-based browser supporting Manifest V3 extensions)
- **Node.js** (v14 or higher recommended) and **npm** — *required only if you want to use the local SQLite backend or Playwright tests*

---

## Quick Start (Extension Only — Browser Cache & Export)

If you only want to extract visible posts and export them as JSON, CSV, or Markdown using IndexedDB in your browser:

1. **Clone or download this repository**:
   ```bash
   git clone <your-repo-url>
   cd linkedin-saved-posts-exporter-v4.2-oss
   ```
2. **Load the extension in Chrome**:
   - Open `chrome://extensions/`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked** and select the root folder of this repository
3. **Open LinkedIn Saved Posts**:
   - Sign in to LinkedIn and navigate to `https://www.linkedin.com/my-items/saved-posts/`
4. **Extract & Export**:
   - Click the **LinkedIn Saved Posts Exporter** icon in your Chrome toolbar
   - Click **Extract Visible Posts** to capture posts currently loaded on the page into IndexedDB
   - Click **Export as JSON**, **Export as CSV**, or **Export as Markdown**

---

## Full Setup (With Local SQLite Backend — Recommended for Large Lists)

For scrolling through hundreds or thousands of saved posts, run the local Node.js/SQLite server so posts are persisted directly to disk as scrolling progresses.

### 1. Start the Backend Server

```bash
cd backend
npm install
npm start
```

The server starts on `http://localhost:3000` and initializes `backend/linkedin_posts.db` automatically.

- **Web Viewer**: Open [http://localhost:3000/viewer](http://localhost:3000/viewer) in your browser to browse saved posts.
- **API Endpoints**:
  - `POST /posts` — Save an extracted post
  - `GET /posts` — Retrieve saved posts
  - `GET /posts/urls` — Retrieve already-saved post URLs
  - `GET /viewer` — Built-in HTML post viewer
  - `POST /raw-html-posts` / `GET /raw-html-posts/count` — Raw HTML snapshot endpoints
  - `POST /logs` / `GET /logs` / `GET /logs/stats` / `DELETE /logs` — Extension diagnostic logging

### 2. Run Extraction in Chrome

1. Ensure the extension is loaded (`chrome://extensions/`) and the backend server is running (`http://localhost:3000`).
2. Open `https://www.linkedin.com/my-items/saved-posts/`.
3. Click the extension icon and choose an extraction mode:
   - **Extract Visible Posts**: Scrapes currently visible posts into local IndexedDB.
   - **Extract Visible & Scroll**: Auto-scrolls with floating controls and streams extracted posts to the backend (`http://localhost:3000`).
   - **Extract Visible & Scroll & Remove HTML**: Saves raw HTML snapshots (`/raw-html-posts`) and removes off-screen post HTML while scrolling.
   - **New Extraction Approach**: Incrementally loads posts, expands `See more` / `View more` text, cleans up the DOM, and saves posts individually to SQLite.

---

## Running Memory Profiling Tests (Optional)

Playwright tests are located in `playwright_tests/` for profiling browser memory during infinite scroll:

```bash
npm install
cd playwright_tests
npx playwright test tests/profile_memory.spec.ts --headed
```

*(On first run, log in manually in the persistent Chromium window if prompted by LinkedIn.)*

---

## Project Structure

- `manifest.json` — Chrome Extension Manifest V3 configuration
- `popup.html` / `popup.js` — Extension popup UI, extraction triggers, and JSON/CSV/Markdown exporters
- `extraction.js` — Core DOM selectors, post parser, `"See more"` expansion, and floating scroll controls
- `content.js` — Page-context helper, floating export button, and DOM cleanup utilities
- `background.js` — Manifest V3 service worker for batch storage, backend relay, and auto-resume after reload
- `db.js` — IndexedDB wrapper (`LinkedInPostsDB`) with chunked commits and deduplication
- `utils.js` — Text normalization helpers (`cleanText`, `cleanOneLine`)
- `logging.js` — Event/performance logging helpers
- `backend/server.js` — Express + SQLite server (`http://localhost:3000`)
- `backend/viewer.html` — Web interface for browsing saved posts
- `playwright_tests/` — Playwright memory profiling test suite
- `linkedin-infinite-scroll-analysis.md` / `linkedin-tracking-analysis.md` — Technical notes on LinkedIn's DOM, infinite scroll, and client-side tracking

---

## Troubleshooting

- **0 posts extracted**: Make sure you are on `https://www.linkedin.com/my-items/saved-posts/`. LinkedIn periodically updates its DOM classes; check DevTools Console (`F12`) and update selectors in `extraction.js` / `popup.js` if needed.
- **Backend connection errors**: Confirm `npm start` is running inside `backend/` and reachable at `http://localhost:3000`.
- **"Aw, Snap!" out-of-memory crash**: LinkedIn's saved posts list keeps rendered items in the DOM. Use the backend-backed scroll modes with DOM cleanup, or export in smaller batches.
- **Corrupted IndexedDB**: Use the extension's reset database option or clear `LinkedInPostsDB` in Chrome DevTools → Application → IndexedDB.

---

## License

MIT — see [LICENSE](LICENSE).
