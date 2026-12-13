# Changelog

## [0.1.7] — 2026-12-13

### Fixed
- **Location scrape now mirrors the working iMacros recording** (`scrapelokasi.iim`): type `judul tes`, type `Rp 900`, click the category control, pick `Lain-lain`, click outside, then type the location keyword.
  - Inputs are found by label first, then by position/`inputmode` when FB provides no labels (`_r_3u_`-style React inputs).
  - Category falls back to any clickable labeled “Kategori”, clicks its popup option, and commits with an outside click.
  - Location field is detected by label or as the newly appeared autocomplete input.
  - Suggestions are read from `role="option"` menus, or from plain FB divs containing `·`/region text when the popup exposes no option roles; labels are cleaned of glued type suffixes (`...IndonesiaKota`) and distance snippets.
- Tests reproduce the recorded DOM flow (unlabeled inputs, category menu, role-less suggestions).

---

## [0.1.6] — 2026-12-13

### Changed
- **Location scrape auto-fills the form with short probe values** (`dom-poster.ts`, `FbVariationPanel.tsx`): on the create page the extension now fills empty **Judul** with `judul tes`, **Harga** with `900`, and **Kategori** with `Lain-Lain` so FB renders the Location field, then scrapes the keyword and clears the temporary values again. The Generator no longer sends its long title/price as probe context.
- Tests cover the short defaults and form restoration.

---

## [0.1.5] — 2026-12-13

### Fixed
- **Location scrape now works on a fresh create page** (`dom-poster.ts`): Facebook only renders the Location field after **Judul**, **Harga**, and **Kategori** are filled. `SEARCH_LOCATIONS` now fills any empty prerequisite with a temporary value (using the Generator's title/price/category when available), waits for the Location field to appear, scrapes the suggestions, then restores the original field values so a half-drafted listing is not altered.
  - Clearer error when the Location field never appears, explaining the prerequisites.
  - `SEARCH_LOCATIONS` accepts optional `title`/`price`/`category` context; the Generator panel forwards its current values.
  - Tests: reveals the field after prerequisites, restores the form, and errors helpfully when it never appears.

---

## [0.1.4] — 2026-12-13

### Added
- **Optional AI title/description drafting** (`FbVariationPanel.tsx`, `ai-generator.ts`, `ai-settings.ts`): Market → Generator gains an AI section where you configure **Base URL**, **API Key**, and **Model** for any OpenAI-compatible endpoint (OpenAI, DeepSeek, OpenRouter, or local Ollama/LM Studio). Clicking **Buatkan Judul & Deskripsi dengan AI** appends the model's ideas to the title-pattern/description boxes for review — nothing posts automatically.
  - Key can be left empty for local servers without auth; settings persist only in local browser storage and the key is sent solely to your Base URL.
  - Existing price/category/target locations are passed as context; responses are parsed leniently (fenced/prose-wrapped JSON).
  - The manual token generator remains the default and works fully offline.
- **Tests** for endpoint normalization, config validation, response parsing, authenticated/unauthenticated requests, HTTP error surfacing, settings persistence, and the panel AI flow.

---

## [0.1.3] — 2026-12-13

### Added
- **Cek & Rekap Lokasi Terdaftar di FB** (`FbVariationPanel.tsx`, `location-search.ts`): New section in Market → Generator. Type a keyword (e.g. `bogor`) and **Scrape dari FB** opens the Marketplace create page, types the keyword into the Location autocomplete, and collects every registered suggestion containing it.
  - Results are checkable; **Pakai sebagai Target Lokasi** merges them into the Generator's target locations (so they flow into generated listings and CSV export), and **Unduh CSV Lokasi** saves the recap (`formatLocationsToCsv`).
  - Hand-typed locations missing from the scrape are flagged as likely unregistered on FB (`validateManualLocations`).
- **`SEARCH_LOCATIONS` content action** (`searchMarketplaceLocations` in `dom-poster.ts`): scrapes the location autocomplete, de-duplicates and keyword-filters options, and clears its probe keyword afterwards.
- **Tests** for location filtering/merging/validation/CSV round-trip, the content-script scrape, and the panel scrape flow.

### Fixed
- **CSV export now includes `photo_ids`** (`formatListingsToCsv`): previously the photo association was lost on export, so a re-imported CSV produced photo-less listings. The column lists the local media-store photo IDs in order (first = cover); `parseListingsCsv` reads it back. Note photos are stored inside the extension (IndexedDB), not as local file paths — posting uploads them by ID.
- Files exported before 0.1.3 (e.g. `fb-listings-2026-12-12.csv`) have no `photo_ids` column; re-export to get it.

---

## [0.1.2] — 2026-12-12

### Added
- **Generator Variasi Listing** (`FbVariationPanel.tsx`, `variation-generator.ts`): New **Generator** sub-tab in the Marketplace view that turns one listing template into many variants at once.
  - Title patterns and description templates with `{n}`, `{kota}`/`{lokasi}`, `{judul}`, and `{harga}` tokens.
  - Unique title × location combinations, shuffled deterministically from a fixed seed so previews are reproducible.
  - Rotating description templates and gallery photo order per variant.
  - Unique cover image per variant from a cover pool, with warnings when the pool is too small.
  - One-click cover generation from a single photo (`cover-variants.ts`): zoom, flip, slight rotation, and colour grading via canvas.
  - SKU auto-numbering (`PREFIX-01`, `PREFIX-02`, …), tags, target groups, condition, and availability applied to every variant.
  - Live preview with cover thumbnails and actionable warnings before anything is queued.
- **CSV export for listing drafts**: `Ekspor CSV` button in the poster toolbar using `formatListingsToCsv` (RFC-4180, includes `target_groups`, `status`, and `published_url`).
- **Listing link toggle**: **Simpan link** switch in the poster toolbar (`capturePublishedLink`) stores the published Marketplace URL on each draft.
- **Published-link capture**: New `CAPTURE_PUBLISHED_LINK` content action (`capturePublishedListingLink`) that finds a just-published listing URL by normalized title, with a first-listing fallback. Enable the **Simpan link** toggle to store it on the draft automatically after publishing.
- **Tests** for the variation generator, template expansion, deterministic ordering, cover-variant plans, CSV serialization, and published-link capture.

### Fixed
- Removed the duplicated `formatListingsToCsv` implementation in `csv-import.ts` and restored the missing `serializeCsvRow` import.
- Implemented the missing `CAPTURE_PUBLISHED_LINK` handler, fixing the `never` exhaustiveness error in the content script.

---

## [0.1.1] — 2026-12-08

### Added
- **FB Marketplace Perbarui Cepat (Loop)** (`FbUpdaterPanel.tsx`, `updater-agent.ts`, `dom-updater.ts`): Added reload-loop automation for `/marketplace/selling/renew_listings/?is_routable_dialog=true` with configurable `Jumlah Loop` (reload count, presets `1x`/`3x`/`5x`/`10x`), `Klik / Loop` (default `20`), `Jeda (detik)` (default `3`), `Simulasi (tanpa klik)` dry-run mode, Play/Jeda/Stop controls, live loop progress, and `.iim` macro export (`exportRenewLoopToIim`).
- **Tutorial & Panduan feature**: Full HTML/CSS/JS tutorial page (`public/tutorial.html`, `tutorial.css`, `tutorial.js`) accessible via a new button in the Header, Settings tab, and Marketplace sub-navigation.
- **Tutorial utility**: `src/sidepanel/utils/openTutorialPage()` to open the tutorial in a new tab via `chrome.tabs.create` or `window.open` fallback.
- **Unit tests** for `RENEW_NEXT_DIALOG_LISTING`, `runRenewDialogLoop`, `exportRenewLoopToIim`, `Perbarui Cepat (Loop)` UI, the tutorial utility (`tests/sidepanel/open-tutorial.test.ts`), and CSV parsing.
- **End-to-end tests** for the tutorial feature (`tests/e2e/tutorial.e2e.mjs`) using Playwright with real Google Chrome.

### Changed
- **Host adapter navigation** (`fb-adapter.ts`): Added `forceReload` support using `NAV_REFRESH` when reloading the active renew listings URL.
- **Header component** (`Header.tsx`): Added "Buka Tutorial & Panduan" button with book icon and dark/light theme support.
- **Settings tab** (`SettingsTab.tsx`): Added tutorial button at the bottom of the settings panel.
- **Marketplace tab** (`MarketplaceTab.tsx`): Added "Panduan" button in the 2-tab sub-navigation to open the tutorial at the FB Marketplace section.
- **App test** (`App.test.tsx`): Updated to include new tutorial-related assertions.
- **Marketplace test** (`MarketplaceTab.test.tsx`): Added tests for the new tutorial button.

### Fixed
- Adjusted button styling and layout for better dark/light theme consistency.
- Fixed test assertions to match new component structure.

---

## [0.1.0] — 2026-11-15

### Initial Release
- Scaffold Chrome MV3 extension foundation.
- Implemented `.iim` parser, RFC-4180 CSV support, and MacroRunner engine.
- Added content script, background service worker, selector engine, and DOM executor.
- Built 5-tab Side Panel UI: Play, Record, Edit, Data, Settings.
- Added Local Folder Sync via File System Access API.
- Implemented Chrome MV3 limitations handling (restricted pages, downloads, cross-origin iframes, CSP).
- Added comprehensive test suite (unit, component, and E2E).