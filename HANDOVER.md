# Handover — iMacRos

This document helps another agent pick up and continue work on iMacRos, a Chrome MV3 extension for recording and replaying browser macros on macOS.

## Project Location

- **Directory**: `/Users/abinezidna/projects/imac-ros`
- **Git repo**: Public on GitHub, branch `main` — https://github.com/abinezidna123/imac-ros
- **Last commit**: run `git log -1 --oneline` for the current head

## Latest: Generator Variasi + Cek Lokasi FB + AI Opsional (v0.1.2 → v0.1.7)

| Item | File | Status |
|------|------|--------|
| Variation generator (pure) | `src/modules/fb-marketplace/variation-generator.ts` | Done |
| Cover variant canvas utility | `src/sidepanel/utils/cover-variants.ts` | Done |
| Generator UI (Market → Generator) | `src/sidepanel/components/marketplace/FbVariationPanel.tsx` | Done |
| CSV export (`formatListingsToCsv`) | `src/modules/fb-marketplace/csv-import.ts`, `FbPosterPanel.tsx` | Done |
| Published-link capture | `src/content/fb-marketplace/dom-updater.ts`, `index.ts` | Done |
| Cek lokasi FB (scrape `SEARCH_LOCATIONS` + rekap CSV) | `src/content/fb-marketplace/dom-poster.ts`, `src/modules/fb-marketplace/location-search.ts`, `FbVariationPanel.tsx` | Done (v0.1.3, iMacros-parity flow v0.1.7) |
| CSV `photo_ids` (export/import) | `src/modules/fb-marketplace/csv-import.ts` | Done (v0.1.3) |
| AI opsional (base URL/key/model) | `src/modules/fb-marketplace/ai-generator.ts`, `src/sidepanel/utils/ai-settings.ts`, `FbVariationPanel.tsx` | Done (v0.1.4) |
| Unit tests | `tests/modules/fb-marketplace-variation.test.ts`, `tests/modules/fb-marketplace-locations.test.ts`, `tests/modules/fb-marketplace-ai.test.ts`, `tests/content/fb-marketplace.test.ts`, `tests/sidepanel/FbVariationPanel.test.tsx` | Done |

How it works:

- Title patterns × locations produce distinct combinations, shuffled by a deterministic seed.
- `{n}`, `{kota}`/`{lokasi}`, `{judul}`, and `{harga}` tokens are expanded per variant.
- Description templates and gallery photos rotate; each variant gets its own cover from the cover pool.
- Cover variants can be generated from a single photo (zoom, flip, rotation, colour grading).
- SKUs auto-number as `PREFIX-01`, `PREFIX-02`, and so on.
- **Cek Lokasi**: keyword → `SEARCH_LOCATIONS` scrapes FB's location autocomplete; the Location field only appears after Title/Price/Category, so empty prerequisites are auto-filled with `judul tes` / `Rp 900` / `Lain-lain` following the recorded iMacros flow, then cleared; suggestions are also read from role-less FB divs; results can become targets or a recap CSV; unregistered manual cities are flagged.
- **CSV**: includes `photo_ids` (local media-store IDs, first = cover) so re-import keeps photos.
- **AI (optional)**: OpenAI-compatible Base URL/Key/Model stored in `chrome.storage.local`; AI adds title/description ideas only when clicked.

All existing tests pass: **161/161 across 19 files**.

## Earlier: Tutorial & Panduan Feature

| Item | File | Status |
|------|------|--------|
| Tutorial HTML page | `public/tutorial.html` | Done |
| Tutorial CSS | `public/tutorial.css` | Done |
| Tutorial JS | `public/tutorial.js` | Done |
| Tutorial open utility | `src/sidepanel/utils/open-tutorial.ts` | Done |
| Tutorial button in Header | `src/sidepanel/components/Header.tsx` | Done |
| Tutorial button in Settings | `src/sidepanel/components/SettingsTab.tsx` | Done |
| Tutorial button in Marketplace | `src/sidepanel/components/marketplace/MarketplaceTab.tsx` | Done |
| Unit tests for utility | `tests/sidepanel/open-tutorial.test.ts` | Done |
| E2E tests for tutorial | `tests/e2e/tutorial.e2e.mjs` | Done |

### Known Gaps

- `targetGroups` can be set through the Generator and CSV import/export but is not yet editable in the single-listing form.
- `.iim` export still treats photos, category, and condition as manual steps; the Poster Agent handles them automatically.
- README is user-facing; deeper engine notes live in this handover and `CHANGELOG.md`.

## Commands

```bash
cd /Users/abinezidna/projects/imac-ros

# Type-check all TypeScript sources and tests
npm run typecheck

# Build production MV3 bundle into dist/
npm run build

# Run all Vitest unit & component tests
npm test

# Run real Google Chrome MV3 end-to-end verification
npm run test:e2e
```

## Duplicating This Project

To copy this project to a new location (e.g. for another agent to start fresh):

```bash
# Copy the whole project directory
cp -r /Users/abinezidna/projects/imac-ros /path/to/new-location

# Remove the old git history if you want a fresh start
cd /path/to/new-location
rm -rf .git
git init

# Reinstall dependencies
npm install

# Verify tests pass
npm test
```

If you want to keep git history, copy `.git` as well and just change the remote URL.

## How to Publish to GitHub

1. Create a new public repo on GitHub (e.g. `imac-ros`).
2. In the project directory:

```bash
git remote add origin https://github.com/<your-account>/imac-ros.git
git branch -M main
git add .
git commit -m "feat: add tutorial & panduan feature"
git push -u origin main
```

## Contact

Reach out to the previous maintainer if you need clarification on the `.iim` engine, Chrome MV3 internals, or the tutorial page content.

Last updated: 2026-12-12