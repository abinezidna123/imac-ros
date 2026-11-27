# iMacRos — Chrome MV3 Macro Recorder & Player for macOS

Classic iMacros-inspired Manifest V3 Chrome extension with a Side Panel workbench for recording, editing, replaying, CSV-looping, and extracting web data directly inside Google Chrome on macOS.

## Quick Install on macOS

### Prerequisites
- **Node.js 20+** and **npm**
- **Google Chrome** installed at `/Applications/Google Chrome.app`

### Build & Load Unpacked Extension
```bash
npm install
npm run build
```

1. Open `chrome://extensions` in Google Chrome.
2. Toggle **Developer mode** ON (top-right corner).
3. Click **Load unpacked** and select the generated `dist/` directory in this repository.
4. Pin **iMacRos** to the Chrome toolbar (optional) and open the Side Panel by:
   - Clicking the **iMacRos** toolbar icon, or
   - Pressing **`⌘⇧M`** (`Command+Shift+M`).

> After rebuilding (`npm run build`), click the reload icon on the iMacRos card in `chrome://extensions`.

---

## Feature Overview

- **Play Tab**: Folder-based macro explorer (seeded with `Demos/` and `My Macros/`), live search filter, `.iim` import/export, local folder sync, Play / Play (Loop) / Pause / Stop controls, progress bar, and live execution console.
- **Record Tab**: Live DOM recorder supporting both **TAG** (classic iMacros attribute/position selectors) and **EVENT** (CSS selector + keyboard/mouse events) modes, with real-time `.iim` preview, step deletion, and one-click save.
- **Edit Tab**: Syntax-highlighted `.iim` editor with line numbers, active-line execution highlight, real-time parser diagnostics, snippet insertion buttons, `⌘S` save shortcut, Save As, and `.iim` export.
- **Data Tab**: Upload or paste CSV/TSV/semicolon datasources (`contacts.csv` pre-seeded) with `{{!COL1..N}}` preview table, plus live `!EXTRACT` capture table with Copy CSV / Download CSV / Clear controls.
- **Settings Tab**: Replay speed (`FAST` / `MEDIUM` / `SLOW`), default `!TIMEOUT_STEP` & `!TIMEOUT_PAGE`, `!ERRORIGNORE`, element highlight toggle, default recording mode, and Light / Dark / System theme.

---

## Supported `.iim` Commands

| Command | Syntax Example | Behavior |
| --- | --- | --- |
| `VERSION` | `VERSION BUILD=1011 RECORDER=CR` | Macro header metadata (accepted as no-op) |
| `URL GOTO` | `URL GOTO=https://example.com` | Navigates active web tab and waits for page load (`!TIMEOUT_PAGE`) |
| `TAG` | `TAG POS=1 TYPE=INPUT:TEXT FORM=ID:f ATTR=NAME:q CONTENT=hello` | Locates DOM elements (`POS=1`, `-1`, `R1`, `R-1`; wildcards `*`; `&&` attributes), fills inputs/selects/checkboxes/radios, or clicks |
| `EXTRACT` | `TAG POS=1 TYPE=H1 ATTR=* EXTRACT=TXT` | Extracts `TXT`, `TXTALL`, `HTM`, `HREF`, `ALT`, `TITLE`, `CHECKED`, or custom attributes into `!EXTRACT` (missing elements record `#EANF#`) |
| `EVENT` / `EVENTS` | `EVENT TYPE=CLICK SELECTOR="#btn" BUTTON=0` | Dispatches synthetic mouse/keyboard/focus events via CSS `SELECTOR`, `XPATH`, or `POINT`/`POINTS` |
| `WAIT` | `WAIT SECONDS=1.5` | Interruptible wait (supports Pause / Resume / Stop) |
| `TAB` | `TAB T=1` / `TAB OPEN URL=...` / `TAB CLOSE` / `TAB CLOSEALLOTHERS` | Selects 1-based web tabs, opens new tabs, or closes tabs |
| `FRAME` | `FRAME F=1` / `FRAME NAME=sidebar` / `FRAME F=0` | Targets same-origin iframes by 1-based index or name (`F=0` resets to top document) |
| `SET` | `SET !VAR1 EVAL("10 + 5")` | Assigns variables, runtime controls, or CSP-safe `EVAL(...)` expressions (zero `eval()` / `new Function()`) |
| `ADD` | `ADD !VAR1 1` | Numeric addition when both operands are numbers, string concatenation otherwise, or `[EXTRACT]` append for `!EXTRACT` |
| `SAVEAS` | `SAVEAS TYPE=EXTRACT FOLDER=* FILE=out_{{!NOW:yyyymmdd}}.csv` | Saves `EXTRACT` (CSV + updates Data tab), `PNG` (visible tab screenshot), `HTM`/`CPL` (page HTML), or `TXT` (page text) via Chrome Downloads |
| `PROMPT` | `PROMPT "Enter code:" !VAR1 "default"` | Prompts the user in the active tab and stores the response |
| `PAUSE` | `PAUSE` | Pauses playback until resumed from the Side Panel |
| `REFRESH` | `REFRESH` | Reloads the active tab and waits for completion |
| `BACK` | `BACK` | Navigates back in active tab history and waits for completion |
| `CLEAR` | `CLEAR` | Clears active tab cookies, `localStorage`, and `sessionStorage` |
| `ONDIALOG` | `ONDIALOG POS=1 BUTTON=OK CONTENT=Confirm` | Registers dialog handling policy metadata for subsequent steps |

Inline escapes `<SP>` (space), `<BR>` (newline), and `<TAB>` (tab) are decoded automatically, and lines starting with `'` are treated as comments.

---

## Built-in Variables & CSV Workflow

| Variable | Description |
| --- | --- |
| `{{!LOOP}}` | Current 1-based loop iteration counter during **Play (Loop)** |
| `{{!DATASOURCE}}` | Filename of a CSV saved in the **Data** tab (e.g. `contacts.csv`) |
| `{{!DATASOURCE_LINE}}` | 1-based data row index to bind from `!DATASOURCE` (typically `{{!LOOP}}`) |
| `{{!COL1}}` .. `{{!COLn}}` | Column values from the currently bound CSV row |
| `{{!EXTRACT}}` | Accumulated extracted values joined by `[EXTRACT]` (`SET !EXTRACT NULL` clears it) |
| `{{!NOW:...}}` | Current timestamp formatted with `yyyy`, `yy`, `mm`, `dd`, `hh`, `nn`, `ss` (e.g. `{{!NOW:yyyymmdd_hhnnss}}`) |
| `{{!ERRORIGNORE}}` | `YES` to log warnings and continue on command errors, `NO` to stop immediately |
| `{{!TIMEOUT_STEP}}` | Seconds to retry DOM element lookup before failing / returning `#EANF#` (default `6`) |
| `{{!TIMEOUT_PAGE}}` | Seconds to wait for page navigations (`URL GOTO`, `REFRESH`, `BACK`) (default `60`) |
| `{{!REPLAYSPEED}}` | Step pacing delay: `FAST` (0ms), `MEDIUM` (200ms), `SLOW` (800ms) |
| `{{!VAR0}}` .. `{{!VAR9}}` | General-purpose user variables (plus arbitrary custom variables via `SET`) |

### CSV Loop Example
1. Open the **Data** tab to inspect the pre-seeded `contacts.csv` (4 rows) or upload your own `.csv` file.
2. Reference it in any macro:
   ```iim
   VERSION BUILD=1011 RECORDER=CR
   SET !DATASOURCE contacts.csv
   SET !DATASOURCE_LINE {{!LOOP}}
   TAB T=1
   URL GOTO=https://httpbin.org/forms/post
   TAG POS=1 TYPE=INPUT:TEXT FORM=ACTION:* ATTR=NAME:custname CONTENT={{!COL1}}
   TAG POS=1 TYPE=INPUT:EMAIL FORM=ACTION:* ATTR=NAME:custemail CONTENT={{!COL2}}
   ```
3. In the **Play** tab, set **Max** loops to `4` and click **Play (Loop)**.

---

## Local `.iim` Folder Sync & Chrome MV3 Limitations

### Local Folder Sync (File System Access API)
- Click **Sync Local Folder** in the **Play** tab to pick a macOS directory containing `.iim` files (`window.showDirectoryPicker`).
- All `.iim` files in that directory (and subdirectories) are imported into `My Macros`.
- While the directory handle is active in the current session, clicking **Export** writes directly back to that synced folder; otherwise Export downloads a standard `.iim` file.
- You can also use **Import** (`<input type="file">`) for one-off `.iim` imports without granting directory access.

### Chrome Manifest V3 Limitations
- **Restricted browser pages**: Chrome blocks content script injection and recording on `chrome://`, `chrome-extension://`, `edge://`, `about:`, `devtools://`, `view-source:`, and the Chrome Web Store (`chromewebstore.google.com`). Open a standard `http://` or `https://` tab first.
- **Downloads path (`SAVEAS`)**: Under MV3, extensions cannot write to arbitrary macOS filesystem paths. `SAVEAS` saves files inside Chrome's configured Downloads folder (with optional relative subdirectories via `FOLDER=...`).
- **Cross-origin iframes**: `FRAME F=n` / `FRAME NAME=...` accesses same-origin frames directly; cross-origin frames are isolated by Chrome's same-origin policy.
- **Strict MV3 CSP**: No `eval()` or `new Function()` is used anywhere. `SET ... EVAL(...)` runs through a built-in pure TypeScript recursive-descent evaluator supporting arithmetic and safe string/regex methods (`.trim()`, `.toLowerCase()`, `.toUpperCase()`, `.replace()`, `.replaceAll()`, `.slice()`, `.substring()`, `.length`).

---

## Development & Test Commands

```bash
# Type-check all TypeScript sources and tests
npm run typecheck

# Build production MV3 bundle into dist/ (sidepanel, background SW, IIFE content script)
npm run build

# Run all Vitest unit & component tests (shared, engine, background, content, sidepanel)
npm test

# Run real Google Chrome MV3 end-to-end verification against a local HTTP fixture
npm run test:e2e
```
