import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR = '/Users/abinezidna/.local/share/ghostex/i';

const SCREENSHOTS = {
  play: path.join(SCREENSHOT_DIR, 'imacros-sidepanel-play.png'),
  edit: path.join(SCREENSHOT_DIR, 'imacros-sidepanel-edit.png'),
  data: path.join(SCREENSHOT_DIR, 'imacros-sidepanel-data.png'),
};

const FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>iMacRos Live Test Fixture</title>
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        max-width: 720px;
        margin: 32px auto;
        padding: 0 20px;
        color: #0f172a;
        background: #f8fafc;
      }
      h1 { font-size: 24px; margin-bottom: 8px; }
      p.lead { color: #475569; margin-bottom: 20px; }
      form {
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        padding: 20px;
        display: grid;
        gap: 12px;
      }
      label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
      input[type="text"], input[type="email"], select, textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 8px 10px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 14px;
      }
      .row { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
      .row label { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; margin: 0; }
      button {
        padding: 9px 16px;
        border-radius: 6px;
        border: none;
        background: #4f46e5;
        color: #fff;
        font-weight: 600;
        cursor: pointer;
      }
      button.secondary { background: #0f766e; }
      #result-banner {
        margin-top: 16px;
        padding: 12px 14px;
        border-radius: 8px;
        border: 1px solid #10b981;
        background: #ecfdf5;
        color: #065f46;
        font-weight: 600;
        display: none;
      }
      #result-banner.visible { display: block; }
    </style>
  </head>
  <body>
    <h1>iMacRos Live Test Fixture</h1>
    <p id="intro-copy" class="lead">Local Chrome MV3 E2E fixture for form fill, CSV looping, extraction, and live recording.</p>

    <form id="order-form" action="/submit">
      <div>
        <label for="custname">Customer Name</label>
        <input id="custname" name="custname" type="text" placeholder="Full name" />
      </div>

      <div>
        <label for="custemail">Customer Email</label>
        <input id="custemail" name="custemail" type="email" placeholder="name@example.org" />
      </div>

      <div>
        <label for="plan">Plan Tier</label>
        <select id="plan" name="plan">
          <option value="starter">Starter</option>
          <option value="pro">Pro Plan</option>
          <option value="enterprise">Enterprise</option>
        </select>
      </div>

      <div class="row">
        <strong>Size:</strong>
        <label><input type="radio" name="size" value="small" /> Small</label>
        <label><input type="radio" name="size" value="medium" /> Medium</label>
        <label><input type="radio" name="size" value="large" /> Large</label>
      </div>

      <div class="row">
        <label><input id="agree" type="checkbox" name="agree" value="yes" /> Accept terms</label>
      </div>

      <div>
        <label for="comments">Comments</label>
        <textarea id="comments" name="comments" rows="2"></textarea>
      </div>

      <div class="row">
        <button id="submit-btn" type="submit">Submit Order</button>
        <button id="ping-btn" type="button" class="secondary">Ping Action</button>
        <span id="ping-status">Idle</span>
      </div>
    </form>

    <div id="result-banner" role="status"></div>
    <ul id="submissions-log"></ul>

    <script>
      let submitCount = 0;
      let pingCount = 0;

      document.getElementById('order-form').addEventListener('submit', (event) => {
        event.preventDefault();
        submitCount += 1;
        const name = document.getElementById('custname').value;
        const email = document.getElementById('custemail').value;
        const plan = document.getElementById('plan').value;
        const selectedSize = document.querySelector('input[name="size"]:checked')?.value || 'none';
        const agreed = document.getElementById('agree').checked ? 'yes' : 'no';
        const comments = document.getElementById('comments').value;

        const summary =
          'Confirmed #' + submitCount + ': ' + name + ' | ' + email +
          ' | plan=' + plan + ' | size=' + selectedSize +
          ' | agree=' + agreed + ' | ' + comments;

        const banner = document.getElementById('result-banner');
        banner.textContent = summary;
        banner.className = 'visible';

        const li = document.createElement('li');
        li.textContent = summary;
        document.getElementById('submissions-log').appendChild(li);
      });

      document.getElementById('ping-btn').addEventListener('click', () => {
        pingCount += 1;
        document.getElementById('ping-status').textContent = 'Clicked ' + pingCount;
      });
    </script>
  </body>
</html>
`;

function startFixtureServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url && req.url.startsWith('/favicon.ico')) {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FIXTURE_HTML);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Could not bind fixture HTTP server.'));
        return;
      }
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}/fixture`,
      });
    });
  });
}

function seedChromePreferences(userDataDir, downloadsDir) {
  const defaultDir = path.join(userDataDir, 'Default');
  fs.mkdirSync(defaultDir, { recursive: true });
  const prefsPath = path.join(defaultDir, 'Preferences');
  fs.writeFileSync(
    prefsPath,
    JSON.stringify({
      download: {
        default_directory: downloadsDir,
        prompt_for_download: false,
      },
      savefile: {
        default_directory: downloadsDir,
      },
    }),
    'utf8',
  );
}

async function launchChromeWithExtension(userDataDir, downloadsDir) {
  const commonArgs = [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-default-apps',
    '--window-size=1650,962',
  ];

  // Branded Google Chrome 137+ removed --load-extension and blocks unpacked extensions
  // if --disable-extensions-except is passed alongside CDP Extensions.loadUnpacked.
  // Try modern Chrome CDP loadUnpacked in headless=new first, then fall back to
  // classic --load-extension and headed Chrome cleanly.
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
        headless: false, // Controlled explicitly via --headless=new in args so MV3 extensions load
        ignoreDefaultArgs: ['--disable-extensions'],
        acceptDownloads: true,
        downloadsPath: downloadsDir,
        viewport: null,
        args: mode.args,
      });

      const swPromise = waitForExtensionServiceWorker(context, 12000);
      if (mode.useCdpLoad) {
        const browser = context.browser();
        if (!browser) {
          throw new Error('Browser handle unavailable for CDP Extensions.loadUnpacked.');
        }
        const browserCdp = await browser.newBrowserCDPSession();
        try {
          await browserCdp.send('Extensions.loadUnpacked', { path: DIST_DIR });
        } finally {
          await browserCdp.detach().catch(() => undefined);
        }
      }

      const serviceWorker = await swPromise;
      return { context, serviceWorker, launchMode: mode.label };
    } catch (error) {
      lastError = error;
      if (context) {
        await context.close().catch(() => undefined);
      }
    }
  }

  throw lastError ?? new Error('Failed to launch Chrome with MV3 extension.');
}

async function waitForExtensionServiceWorker(context, timeoutMs) {
  const existing = context
    .serviceWorkers()
    .find((worker) => worker.url().startsWith('chrome-extension://'));
  if (existing) {
    return existing;
  }

  return context.waitForEvent('serviceworker', {
    timeout: timeoutMs,
    predicate: (worker) => worker.url().startsWith('chrome-extension://'),
  });
}

async function runE2E() {
  assert.ok(fs.existsSync(DIST_DIR), `Missing built extension directory: ${DIST_DIR}`);
  assert.ok(
    fs.existsSync(path.join(DIST_DIR, 'manifest.json')),
    `Missing dist/manifest.json in ${DIST_DIR}`,
  );
  assert.ok(fs.existsSync(CHROME_PATH), `Google Chrome binary not found at ${CHROME_PATH}`);

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'imacros-mv3-e2e-'));
  const downloadsDir = path.join(tempRoot, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });

  const { server, url: fixtureUrl } = await startFixtureServer();
  let context;

  const uncaughtErrors = [];

  try {
    console.log(`[E2E] Fixture server listening at ${fixtureUrl}`);

    const launched = await launchChromeWithExtension(tempRoot, downloadsDir);
    context = launched.context;
    const { serviceWorker, launchMode } = launched;

    const extensionId = new URL(serviceWorker.url()).hostname;
    assert.ok(extensionId && extensionId.length >= 16, `Invalid extensionId: ${extensionId}`);
    console.log(`[E2E] PASS Service Worker active (${launchMode}): extensionId=${extensionId}`);

    serviceWorker.on('pageerror', (err) => {
      uncaughtErrors.push(`SW pageerror: ${err.message}`);
    });

    // Open local fixture page in Tab 1
    const fixturePage = context.pages()[0] ?? (await context.newPage());
    fixturePage.on('pageerror', (err) => {
      uncaughtErrors.push(`Fixture pageerror: ${err.message}`);
    });
    await fixturePage.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
    await fixturePage.waitForSelector('#order-form');
    const fixtureTitle = await fixturePage.locator('h1').textContent();
    assert.equal(fixtureTitle?.trim(), 'iMacRos Live Test Fixture');
    console.log('[E2E] PASS Fixture tab loaded cleanly');

    // Open extension Side Panel UI in Tab 2 at 420x820 viewport
    const sidepanelPage = await context.newPage();
    sidepanelPage.on('pageerror', (err) => {
      uncaughtErrors.push(`Sidepanel pageerror: ${err.message}`);
    });
    sidepanelPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        uncaughtErrors.push(`Sidepanel console.error: ${msg.text()}`);
      }
    });
    await sidepanelPage.setViewportSize({ width: 420, height: 820 });
    await sidepanelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
      waitUntil: 'domcontentloaded',
    });

    // 1. Verify seeded Demos macros & contacts.csv
    await sidepanelPage.getByText('Demos', { exact: true }).waitFor({ timeout: 10000 });
    await sidepanelPage.getByText('My Macros', { exact: true }).waitFor();
    await sidepanelPage.getByRole('button', { name: 'FillFormDemo.iim', exact: true }).waitFor();
    await sidepanelPage.getByRole('button', { name: 'ExtractDemo.iim', exact: true }).waitFor();
    await sidepanelPage.getByRole('button', { name: 'LoopCsvDemo.iim', exact: true }).waitFor();
    console.log('[E2E] PASS Seeded Demos folder and 3 demo macros rendered');

    await sidepanelPage.getByRole('tab', { name: 'Data', exact: true }).click();
    await sidepanelPage.getByText('contacts.csv', { exact: true }).waitFor();
    await sidepanelPage.getByText('{{!COL1}}', { exact: true }).waitFor();
    await sidepanelPage.getByText('Ada Lovelace', { exact: true }).waitFor();
    await sidepanelPage.getByText('Margaret Hamilton', { exact: true }).waitFor();
    console.log('[E2E] PASS Seeded contacts.csv datasource rendered in DataTab');

    // Switch Replay Speed to FAST in Settings so multi-loop E2E runs briskly
    await sidepanelPage.getByRole('tab', { name: 'Settings', exact: true }).click();
    await sidepanelPage.getByLabel('Replay Speed').selectOption('FAST');

    // 2. Create live E2E macro using contacts.csv + TAG + EXTRACT + SAVEAS TYPE=EXTRACT
    await sidepanelPage.getByRole('tab', { name: 'Play', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'New Macro', exact: true }).click();
    await sidepanelPage.getByLabel('New Macro Name').fill('LiveLoopExtract.iim');
    await sidepanelPage.getByRole('button', { name: 'Create', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'LiveLoopExtract.iim', exact: true }).waitFor();

    const liveMacroScript = [
      'VERSION BUILD=1011 RECORDER=CR',
      "' Live E2E test — loops contacts.csv, submits form, extracts confirmation, saves CSV",
      'SET !DATASOURCE contacts.csv',
      'SET !DATASOURCE_LINE {{!LOOP}}',
      'TAB T=1',
      `URL GOTO=${fixtureUrl}`,
      'TAG POS=1 TYPE=INPUT:TEXT FORM=ID:order-form ATTR=NAME:custname CONTENT={{!COL1}}',
      'TAG POS=1 TYPE=INPUT:EMAIL FORM=ID:order-form ATTR=NAME:custemail CONTENT={{!COL2}}',
      'TAG POS=1 TYPE=SELECT FORM=ID:order-form ATTR=NAME:plan CONTENT=%pro',
      'TAG POS=1 TYPE=INPUT:RADIO FORM=ID:order-form ATTR=NAME:size&&VALUE:medium CONTENT=YES',
      'TAG POS=1 TYPE=INPUT:CHECKBOX FORM=ID:order-form ATTR=NAME:agree CONTENT=YES',
      'TAG POS=1 TYPE=TEXTAREA FORM=ID:order-form ATTR=NAME:comments CONTENT={{!COL3}}<SP>-<SP>{{!COL4}}',
      'TAG POS=1 TYPE=BUTTON FORM=ID:order-form ATTR=ID:submit-btn',
      'TAG POS=1 TYPE=H1 ATTR=* EXTRACT=TXT',
      'TAG POS=1 TYPE=DIV ATTR=ID:result-banner EXTRACT=TXT',
      'SAVEAS TYPE=EXTRACT FOLDER=* FILE=e2e_extract_{{!LOOP}}.csv',
    ].join('\n');

    await sidepanelPage.getByRole('tab', { name: 'Edit', exact: true }).click();
    const editor = sidepanelPage.getByLabel('Macro code editor');
    await editor.fill(liveMacroScript);
    await sidepanelPage.getByText('Syntax OK').waitFor();
    await sidepanelPage.getByRole('button', { name: 'Save', exact: true }).click();
    await sidepanelPage.getByText('Saved.', { exact: true }).waitFor();

    // Reset editor scroll to origin and settle CSS transitions before capturing Edit screenshot
    await editor.evaluate((el) => {
      el.setSelectionRange(0, 0);
      el.scrollLeft = 0;
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scroll'));
    });
    await sidepanelPage.waitForTimeout(220);
    await sidepanelPage.screenshot({ path: SCREENSHOTS.edit });
    console.log(`[E2E] Captured ${SCREENSHOTS.edit}`);

    // Run Play (Loop) across all 4 contacts.csv rows
    await sidepanelPage.getByRole('tab', { name: 'Play', exact: true }).click();
    const maxLoopsInput = sidepanelPage.getByLabel('Max loops');
    await maxLoopsInput.fill('4');
    await sidepanelPage.getByRole('button', { name: 'Play (Loop)', exact: true }).click();

    await sidepanelPage
      .getByText('Macro "LiveLoopExtract.iim" completed', { exact: false })
      .waitFor({ timeout: 30000 });

    // Confirm no error alert appeared during playback
    const errorAlerts = await sidepanelPage.locator('section [role="alert"]').count();
    assert.equal(errorAlerts, 0, 'Unexpected playback error alert displayed');

    // Bring sidepanel back to front after TAB T=1 activated the fixture tab, then capture Play screenshot
    await sidepanelPage.bringToFront();
    await sidepanelPage.waitForTimeout(220);
    await sidepanelPage.screenshot({ path: SCREENSHOTS.play });
    console.log(`[E2E] Captured ${SCREENSHOTS.play}`);

    // Verify actual fixture page DOM reflects loop #4 (Margaret Hamilton)
    const fixtureDomState = await fixturePage.evaluate(() => ({
      custname: document.getElementById('custname')?.value ?? '',
      custemail: document.getElementById('custemail')?.value ?? '',
      plan: document.getElementById('plan')?.value ?? '',
      mediumChecked: Boolean(
        document.querySelector('input[name="size"][value="medium"]')?.checked,
      ),
      agreeChecked: Boolean(document.getElementById('agree')?.checked),
      comments: document.getElementById('comments')?.value ?? '',
      banner: document.getElementById('result-banner')?.textContent ?? '',
    }));

    assert.equal(fixtureDomState.custname, 'Margaret Hamilton');
    assert.equal(fixtureDomState.custemail, 'margaret@apollo.dev');
    assert.equal(fixtureDomState.plan, 'pro');
    assert.equal(fixtureDomState.mediumChecked, true);
    assert.equal(fixtureDomState.agreeChecked, true);
    assert.equal(fixtureDomState.comments, 'Systems Engineer - Cambridge');
    assert.ok(
      fixtureDomState.banner.includes('Margaret Hamilton') &&
        fixtureDomState.banner.includes('plan=pro') &&
        fixtureDomState.banner.includes('size=medium') &&
        fixtureDomState.banner.includes('agree=yes'),
      `Unexpected fixture confirmation banner: ${fixtureDomState.banner}`,
    );
    console.log('[E2E] PASS Live macro playback + 4-loop CSV form fill verified on fixture DOM');

    // Verify extracted records in DataTab UI AND chrome.storage.local
    await sidepanelPage.getByRole('tab', { name: 'Data', exact: true }).click();
    await sidepanelPage.getByText('Confirmed #1: Ada Lovelace', { exact: false }).waitFor({
      timeout: 10000,
    });
    await sidepanelPage.getByText('Confirmed #1: Grace Hopper', { exact: false }).waitFor();
    await sidepanelPage.getByText('Confirmed #1: Alan Turing', { exact: false }).waitFor();
    await sidepanelPage.getByText('Confirmed #1: Margaret Hamilton', { exact: false }).waitFor();

    const storedExtracts = await sidepanelPage.evaluate(async () => {
      const result = await chrome.storage.local.get('imacros_v1_extracts');
      return result.imacros_v1_extracts ?? [];
    });
    assert.equal(
      storedExtracts.length,
      4,
      `Expected 4 extract records in chrome.storage.local, got ${storedExtracts.length}`,
    );
    assert.equal(storedExtracts[0].values[0], 'iMacRos Live Test Fixture');
    assert.ok(storedExtracts[0].values[1].includes('Ada Lovelace'));
    assert.ok(storedExtracts[3].values[1].includes('Margaret Hamilton'));

    // Capture Data tab screenshot at 420x820 showing contacts.csv + Extracted Data table
    await sidepanelPage.waitForTimeout(220);
    await sidepanelPage.screenshot({ path: SCREENSHOTS.data });
    console.log(`[E2E] Captured ${SCREENSHOTS.data}`);
    console.log(
      '[E2E] PASS SAVEAS TYPE=EXTRACT populated all 4 rows in DataTab and chrome.storage.local',
    );

    // 3. Live Recording: start recording, interact with fixture tab, verify live TAG steps, stop & save
    await sidepanelPage.getByRole('tab', { name: 'Record', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'Start Recording', exact: true }).click();
    await sidepanelPage
      .getByRole('button', { name: 'Stop Recording', exact: true })
      .waitFor({ timeout: 10000 });

    // Interact with live fixture tab
    await fixturePage.bringToFront();
    await fixturePage.waitForSelector('#imacros-recording-indicator', { timeout: 5000 });
    await fixturePage.locator('#custname').click();
    await fixturePage.locator('#custname').fill('Nikola Tesla');
    await fixturePage.locator('#ping-btn').click();
    const pingText = await fixturePage.locator('#ping-status').textContent();
    assert.equal(pingText?.trim(), 'Clicked 1');

    // Return to Side Panel and assert recorded .iim TAG commands arrived live
    await sidepanelPage.bringToFront();
    await sidepanelPage
      .locator('ol code', { hasText: 'CONTENT=Nikola<SP>Tesla' })
      .waitFor({ timeout: 10000 });
    await sidepanelPage
      .locator('ol code', { hasText: 'ATTR=ID:ping-btn' })
      .waitFor({ timeout: 10000 });
    await sidepanelPage.getByText('Captured Steps (2)', { exact: true }).waitFor();

    // Stop recording and save new macro
    await sidepanelPage.getByRole('button', { name: 'Stop Recording', exact: true }).click();
    await sidepanelPage
      .getByRole('button', { name: 'Start Recording', exact: true })
      .waitFor({ timeout: 5000 });

    await sidepanelPage.getByLabel('Macro Name').fill('LiveRecorded.iim');
    await sidepanelPage.getByRole('button', { name: 'Save Recorded Macro', exact: true }).click();
    await sidepanelPage.getByText('Saved LiveRecorded.iim', { exact: true }).waitFor({
      timeout: 5000,
    });

    const savedRecordedMacro = await sidepanelPage.evaluate(async () => {
      const res = await chrome.storage.local.get('imacros_v1_macros');
      const list = res.imacros_v1_macros ?? [];
      return list.find((item) => item.name === 'LiveRecorded.iim') ?? null;
    });
    assert.ok(savedRecordedMacro, 'LiveRecorded.iim was not saved to chrome.storage.local');
    assert.ok(
      savedRecordedMacro.content.includes('TAG POS=1 TYPE=INPUT:TEXT') &&
        savedRecordedMacro.content.includes('CONTENT=Nikola<SP>Tesla'),
      `Recorded macro missing input TAG command:\n${savedRecordedMacro.content}`,
    );
    assert.ok(
      savedRecordedMacro.content.includes('TAG POS=1 TYPE=BUTTON') &&
        savedRecordedMacro.content.includes('ATTR=ID:ping-btn'),
      `Recorded macro missing click TAG command:\n${savedRecordedMacro.content}`,
    );
    console.log(
      '[E2E] PASS Live recording captured input + click TAG commands and saved LiveRecorded.iim',
    );

    // Verify all 3 screenshots exist and are non-empty PNGs
    for (const [label, shotPath] of Object.entries(SCREENSHOTS)) {
      const stat = fs.statSync(shotPath);
      assert.ok(stat.size > 1000, `Screenshot ${label} is unexpectedly small (${stat.size} bytes)`);
    }
    console.log('[E2E] PASS All 3 Side Panel UI screenshots captured and verified');

    assert.equal(
      uncaughtErrors.length,
      0,
      `Uncaught runtime/console errors detected:\n${uncaughtErrors.join('\n')}`,
    );
    console.log('[E2E] PASS Zero uncaught page/worker errors');
  } finally {
    if (context) {
      await context.close().catch(() => undefined);
    }
    await new Promise((resolve) => server.close(() => resolve(undefined)));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runE2E().catch((error) => {
  console.error('[E2E] FAILED:', error);
  process.exitCode = 1;
});
