# Changelog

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