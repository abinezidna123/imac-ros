import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR = '/Users/abinezidna/.local/share/ghostex/i';
const TUTORIAL_SCREENSHOT = path.join(SCREENSHOT_DIR, 'imacros-tutorial-html.png');
const TUTORIAL_DARK_SCREENSHOT = path.join(SCREENSHOT_DIR, 'imacros-tutorial-html-dark.png');

function startDummyTargetServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body><h1>Target Page</h1></body></html>');
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Could not bind target server.'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function seedChromePreferences(userDataDir, downloadsDir) {
  const defaultDir = path.join(userDataDir, 'Default');
  fs.mkdirSync(defaultDir, { recursive: true });
  fs.writeFileSync(
    path.join(defaultDir, 'Preferences'),
    JSON.stringify({
      download: { default_directory: downloadsDir, prompt_for_download: false },
      savefile: { default_directory: downloadsDir },
    }),
    'utf8',
  );
}

async function waitForExtensionServiceWorker(context, timeoutMs) {
  const existing = context
    .serviceWorkers()
    .find((worker) => worker.url().startsWith('chrome-extension://'));
  if (existing) return existing;
  return context.waitForEvent('serviceworker', {
    timeout: timeoutMs,
    predicate: (worker) => worker.url().startsWith('chrome-extension://'),
  });
}

async function launchChromeWithExtension(userDataDir, downloadsDir) {
  const commonArgs = [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-default-apps',
    '--window-size=1650,962',
  ];

  const launchModes = [
    {
      label: 'headless=new+cdp',
      useCdpLoad: true,
      args: ['--headless=new', '--enable-unsafe-extension-debugging', ...commonArgs],
    },
    {
      label: 'headless=new+flag',
      useCdpLoad: false,
      args: [
        '--headless=new',
        `--disable-extensions-except=${DIST_DIR}`,
        `--load-extension=${DIST_DIR}`,
        ...commonArgs,
      ],
    },
    {
      label: 'headed+cdp',
      useCdpLoad: true,
      args: ['--enable-unsafe-extension-debugging', ...commonArgs],
    },
  ];

  let lastError;
  for (const mode of launchModes) {
    const modeProfileDir = path.join(userDataDir, `profile-${mode.label.replace(/\W+/g, '-')}`);
    seedChromePreferences(modeProfileDir, downloadsDir);

    let context;
    try {
      context = await chromium.launchPersistentContext(modeProfileDir, {
        executablePath: CHROME_PATH,
        headless: false,
        ignoreDefaultArgs: ['--disable-extensions'],
        acceptDownloads: true,
        downloadsPath: downloadsDir,
        viewport: null,
        args: mode.args,
      });

      const swPromise = waitForExtensionServiceWorker(context, 12000);
      if (mode.useCdpLoad) {
        const browser = context.browser();
        if (!browser) throw new Error('Browser handle unavailable.');
        const cdp = await browser.newBrowserCDPSession();
        try {
          await cdp.send('Extensions.loadUnpacked', { path: DIST_DIR });
        } finally {
          await cdp.detach().catch(() => undefined);
        }
      }

      const serviceWorker = await swPromise;
      return { context, serviceWorker, launchMode: mode.label };
    } catch (error) {
      lastError = error;
      if (context) await context.close().catch(() => undefined);
    }
  }
  throw lastError ?? new Error('Failed to launch Chrome with MV3 extension.');
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow detected (${label}): scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
}

function attachPageErrorListeners(page, label, errors) {
  page.on('pageerror', (err) => {
    errors.push(`${label} pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`${label} console.error: ${msg.text()}`);
    }
  });
}

async function installCspWatcher(page) {
  await page.evaluate(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
      });
    });
  });
}

async function runTutorialE2E() {
  assert.ok(fs.existsSync(DIST_DIR), `Missing built dist/: ${DIST_DIR}`);
  const distHtmlPath = path.join(DIST_DIR, 'tutorial.html');
  const distCssPath = path.join(DIST_DIR, 'tutorial.css');
  const distJsPath = path.join(DIST_DIR, 'tutorial.js');
  assert.ok(fs.existsSync(distHtmlPath), 'Missing dist/tutorial.html');
  assert.ok(fs.existsSync(distCssPath), 'Missing dist/tutorial.css');
  assert.ok(fs.existsSync(distJsPath), 'Missing dist/tutorial.js');

  const distHtml = fs.readFileSync(distHtmlPath, 'utf8');
  const distJs = fs.readFileSync(distJsPath, 'utf8');
  const scriptTags = distHtml.match(/<script\b[^>]*>/gi) ?? [];
  assert.ok(scriptTags.length >= 1, 'Expected external tutorial.js script tag');
  for (const tag of scriptTags) {
    assert.match(tag, /\bsrc=["']\.\/tutorial\.js["']/i, `Inline or unexpected script tag: ${tag}`);
  }
  assert.equal(/\son[a-z]+\s*=/i.test(distHtml), false, 'Found forbidden inline event handler in dist/tutorial.html');
  assert.equal(/\beval\s*\(/.test(distJs), false, 'Found eval() in dist/tutorial.js');
  assert.equal(/\bnew\s+Function\s*\(/.test(distJs), false, 'Found new Function() in dist/tutorial.js');
  assert.ok(fs.existsSync(CHROME_PATH), `Chrome not found at ${CHROME_PATH}`);

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'imacros-tutorial-e2e-'));
  const downloadsDir = path.join(tempRoot, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });

  const targetServer = await startDummyTargetServer();
  let context;
  const uncaughtErrors = [];

  try {
    const launched = await launchChromeWithExtension(tempRoot, downloadsDir);
    context = launched.context;
    const { serviceWorker, launchMode } = launched;
    const extensionId = new URL(serviceWorker.url()).hostname;
    console.log(`[TUTORIAL-E2E] PASS Extension loaded (${launchMode}): extensionId=${extensionId}`);

    const targetPage = context.pages()[0] ?? (await context.newPage());
    await targetPage.goto(targetServer.url, { waitUntil: 'domcontentloaded' });

    // 1. Open Side Panel at 320px width and verify overflow across Play, Record (with Quick Stop), Market, Settings
    const sidepanelPage = await context.newPage();
    attachPageErrorListeners(sidepanelPage, 'Sidepanel', uncaughtErrors);
    await sidepanelPage.setViewportSize({ width: 320, height: 820 });
    await sidepanelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
      waitUntil: 'domcontentloaded',
    });

    await sidepanelPage.getByText('Demos', { exact: true }).waitFor({ timeout: 10000 });
    await assertNoHorizontalOverflow(sidepanelPage, 'Sidepanel Header Play 320px');

    // Verify Header when Status + Quick Stop + Tutorial + Theme are all visible at 320px
    await sidepanelPage.getByRole('tab', { name: 'Record', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'Start Recording', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'Stop recording', exact: true }).waitFor({
      timeout: 5000,
    });
    await assertNoHorizontalOverflow(sidepanelPage, 'Sidepanel Header with Quick Stop 320px');
    await sidepanelPage.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'Start Recording', exact: true }).waitFor({
      timeout: 5000,
    });
    console.log('[TUTORIAL-E2E] PASS Header fits at 320px even with Status + Quick Stop + Tutorial + Theme');

    // Verify Header Tutorial button opens chrome-extension://<id>/tutorial.html in a new tab
    const headerTabPromise = context.waitForEvent('page');
    await sidepanelPage.getByRole('button', { name: 'Buka Tutorial & Panduan' }).click();
    const tutorialPage = await headerTabPromise;
    await tutorialPage.waitForLoadState('domcontentloaded');
    attachPageErrorListeners(tutorialPage, 'Tutorial', uncaughtErrors);
    await installCspWatcher(tutorialPage);

    assert.equal(
      tutorialPage.url(),
      `chrome-extension://${extensionId}/tutorial.html`,
      `Unexpected tutorial URL from Header: ${tutorialPage.url()}`,
    );
    console.log('[TUTORIAL-E2E] PASS Header Tutorial button opened tutorial.html in new Chrome tab');

    // Verify Market tab Panduan button at 320px opens tutorial.html#fb-marketplace
    await sidepanelPage.bringToFront();
    await sidepanelPage.getByRole('tab', { name: 'Market', exact: true }).click();
    await sidepanelPage.getByText(/Lenovo ThinkPad X1 Carbon Gen 9/i).waitFor({ timeout: 10000 });
    await assertNoHorizontalOverflow(sidepanelPage, 'Sidepanel Market + Panduan 320px');

    const marketTabPromise = context.waitForEvent('page');
    await sidepanelPage.getByRole('button', { name: /Panduan FB Marketplace/i }).click();
    const marketTutorialPage = await marketTabPromise;
    await marketTutorialPage.waitForLoadState('domcontentloaded');
    assert.equal(
      marketTutorialPage.url(),
      `chrome-extension://${extensionId}/tutorial.html#fb-marketplace`,
    );
    await marketTutorialPage.close();
    console.log('[TUTORIAL-E2E] PASS Market Panduan button opened tutorial.html#fb-marketplace');

    // Verify Settings tab Quick Help button opens tutorial.html
    await sidepanelPage.getByRole('tab', { name: 'Settings', exact: true }).click();
    await assertNoHorizontalOverflow(sidepanelPage, 'Sidepanel Settings 320px');
    const settingsTabPromise = context.waitForEvent('page');
    await sidepanelPage
      .getByRole('button', { name: /Buka Tutorial & Panduan Lengkap \(HTML\)/i })
      .click();
    const settingsTutorialPage = await settingsTabPromise;
    await settingsTutorialPage.waitForLoadState('domcontentloaded');
    assert.equal(
      settingsTutorialPage.url(),
      `chrome-extension://${extensionId}/tutorial.html`,
    );
    await settingsTutorialPage.close();
    console.log('[TUTORIAL-E2E] PASS Settings tutorial button opened tutorial.html');

    // 2. Test interactive tutorial page at 1650x962 desktop viewport
    await tutorialPage.bringToFront();
    await tutorialPage.setViewportSize({ width: 1650, height: 962 });
    await tutorialPage.locator('h1').waitFor();
    await assertNoHorizontalOverflow(tutorialPage, 'Tutorial desktop 1650px');

    // Verify all 7 required anchor sections exist
    const requiredSections = [
      'mulai-cepat',
      'fb-marketplace',
      'fb-poster',
      'fb-updater',
      'safety-guard',
      'makro-iim',
      'faq',
    ];
    for (const id of requiredSections) {
      const count = await tutorialPage.locator(`section#${id}`).count();
      assert.equal(count, 1, `Missing section #${id}`);
    }

    // Verify interactive checklist persists in localStorage
    await tutorialPage.locator('#chk-load-dist').check();
    await tutorialPage.getByText('1 dari 4 selesai', { exact: true }).waitFor();
    const checklistRaw = await tutorialPage.evaluate(() =>
      localStorage.getItem('imacros-tutorial-checklist'),
    );
    assert.ok(checklistRaw && JSON.parse(checklistRaw)['load-dist'] === true);

    // Verify copy button feedback ("Tersalin!")
    await tutorialPage
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'])
      .catch(() => undefined);
    const copyBtn = tutorialPage.locator('[data-copy-target="csv-listing-sample"]');
    await copyBtn.click();
    await tutorialPage.waitForFunction(() => {
      const el = document.querySelector('[data-copy-target="csv-listing-sample"]');
      return el && el.textContent?.trim() === 'Tersalin!';
    });
    console.log('[TUTORIAL-E2E] PASS Copy button displayed "Tersalin!" feedback');

    // Verify real CSV downloads for both sample buttons
    const dl1Promise = tutorialPage.waitForEvent('download');
    await tutorialPage.locator('[data-download-csv="contoh-listing-fb.csv"]').click();
    const dl1 = await dl1Promise;
    assert.equal(dl1.suggestedFilename(), 'contoh-listing-fb.csv');
    const dl1Path = path.join(downloadsDir, 'contoh-listing-fb.csv');
    await dl1.saveAs(dl1Path);
    const dl1Text = fs.readFileSync(dl1Path, 'utf8');
    assert.ok(dl1Text.startsWith('title,price,category,condition,description,location,tags,sku,availability'));
    assert.ok(dl1Text.includes('Lenovo ThinkPad X1 Carbon'));

    const dl2Promise = tutorialPage.waitForEvent('download');
    await tutorialPage.locator('[data-download-csv="contoh-update-fb.csv"]').click();
    const dl2 = await dl2Promise;
    assert.equal(dl2.suggestedFilename(), 'contoh-update-fb.csv');
    const dl2Path = path.join(downloadsDir, 'contoh-update-fb.csv');
    await dl2.saveAs(dl2Path);
    const dl2Text = fs.readFileSync(dl2Path, 'utf8');
    assert.ok(dl2Text.startsWith('action,match_query,listing_url,new_title,new_price,new_description'));
    assert.ok(dl2Text.includes('DELETE_AND_RELIST'));
    console.log('[TUTORIAL-E2E] PASS Downloaded valid UTF-8 CSVs (contoh-listing-fb.csv & contoh-update-fb.csv)');

    // Verify FAQ accordion opens and search filter works
    const firstFaq = tutorialPage.locator('.faq-item').first();
    await firstFaq.locator('summary').click();
    assert.equal(await firstFaq.getAttribute('open'), '');

    const searchInput = tutorialPage.locator('#tutorial-search');
    await searchInput.fill('guard_paused');
    await tutorialPage.getByText(/Menampilkan .* bagian/i).waitFor();
    await searchInput.fill('zzz-tidak-ada-topik-ini');
    await tutorialPage.locator('#search-empty').waitFor({ state: 'visible' });
    await tutorialPage.locator('#search-reset-empty').click();
    await tutorialPage.locator('#search-empty').waitFor({ state: 'hidden' });
    console.log('[TUTORIAL-E2E] PASS FAQ accordion and live search filter + empty state verified');

    // Capture Light Mode desktop screenshot
    await tutorialPage.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await tutorialPage.waitForTimeout(180);
    await tutorialPage.screenshot({ path: TUTORIAL_SCREENSHOT });
    console.log(`[TUTORIAL-E2E] Captured ${TUTORIAL_SCREENSHOT}`);

    // Toggle theme to Dark Mode, persist in localStorage, and capture verification screenshot
    await tutorialPage.locator('#theme-toggle').click();
    const savedTheme = await tutorialPage.evaluate(() => ({
      stored: localStorage.getItem('imacros-tutorial-theme'),
      attr: document.documentElement.dataset.theme,
    }));
    assert.equal(savedTheme.stored, 'dark');
    assert.equal(savedTheme.attr, 'dark');
    await tutorialPage.waitForTimeout(180);
    await tutorialPage.screenshot({ path: TUTORIAL_DARK_SCREENSHOT });
    console.log(`[TUTORIAL-E2E] PASS Theme toggle persisted dark mode and captured ${TUTORIAL_DARK_SCREENSHOT}`);

    // Verify mobile viewport (375x812) responsiveness + drawer toggle
    await tutorialPage.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(tutorialPage, 'Tutorial mobile 375px');
    await tutorialPage.locator('#toc-toggle').click();
    assert.equal(await tutorialPage.locator('#toc-toggle').getAttribute('aria-expanded'), 'true');
    await tutorialPage.locator('#toc-close').click();
    assert.equal(await tutorialPage.locator('#toc-toggle').getAttribute('aria-expanded'), 'false');
    console.log('[TUTORIAL-E2E] PASS Mobile 375px layout and TOC drawer verified with zero overflow');

    // Verify zero CSP violations on extension page
    const extCspViolations = await tutorialPage.evaluate(() => window.__cspViolations ?? []);
    assert.equal(
      extCspViolations.length,
      0,
      `CSP violations on extension tutorial.html: ${JSON.stringify(extCspViolations)}`,
    );

    // 3. Also test direct file:///.../dist/tutorial.html opening
    const filePage = await context.newPage();
    attachPageErrorListeners(filePage, 'FileTutorial', uncaughtErrors);
    const fileUrl = pathToFileURL(path.join(DIST_DIR, 'tutorial.html')).href;
    await filePage.goto(fileUrl, { waitUntil: 'domcontentloaded' });
    await installCspWatcher(filePage);
    await filePage.locator('h1').waitFor();
    await filePage.locator('#theme-toggle').click();
    const fileCopyBtn = filePage.locator('[data-copy-target="iim-sample"]');
    await fileCopyBtn.click();
    await filePage.waitForFunction(() => {
      const el = document.querySelector('[data-copy-target="iim-sample"]');
      return el && el.textContent?.trim() === 'Tersalin!';
    });
    const fileCspViolations = await filePage.evaluate(() => window.__cspViolations ?? []);
    assert.equal(fileCspViolations.length, 0);
    console.log('[TUTORIAL-E2E] PASS Direct file:///.../dist/tutorial.html verified cleanly');

    for (const shot of [TUTORIAL_SCREENSHOT, TUTORIAL_DARK_SCREENSHOT]) {
      const stat = fs.statSync(shot);
      assert.ok(stat.size > 1000, `Screenshot unexpectedly small: ${shot}`);
    }

    assert.equal(
      uncaughtErrors.length,
      0,
      `Uncaught runtime/console errors detected:\n${uncaughtErrors.join('\n')}`,
    );
    console.log('[TUTORIAL-E2E] PASS Zero console errors and zero CSP violations');
  } finally {
    if (context) await context.close().catch(() => undefined);
    await new Promise((resolve) => targetServer.server.close(() => resolve(undefined)));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runTutorialE2E().catch((error) => {
  console.error('[TUTORIAL-E2E] FAILED:', error);
  process.exitCode = 1;
});
