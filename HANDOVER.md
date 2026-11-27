# Handover — iMacRos

This document helps another agent pick up and continue work on iMacRos, a Chrome MV3 extension for recording and replaying browser macros on macOS.

## Project Location

- **Directory**: `/Users/abinezidna/projects/imac-ros`
- **Git repo**: Initialized, on branch `main`, no remote yet
- **Last commit**: `3f0e8ad` — "test(fb-marketplace): add Real Chrome E2E suite and integration fixes"

## What Has Been Done

### Completed: Tutorial & Panduan Feature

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

All existing tests pass: **124/124**.

### Not Yet Done

- **No commit yet**: All tutorial-related changes are still uncommitted in the working tree.
- **No GitHub remote**: The repo is local-only; not pushed to GitHub.
- **README**: Simplified README created but could be expanded with the full technical reference from the original README.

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

Last updated: 2026-11-28