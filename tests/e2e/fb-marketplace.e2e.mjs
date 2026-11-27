import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR = '/Users/abinezidna/.local/share/ghostex/i';

const SCREENSHOTS = {
  posterSidepanel: path.join(SCREENSHOT_DIR, 'imacros-sidepanel-market-poster.png'),
  updaterSidepanel: path.join(SCREENSHOT_DIR, 'imacros-sidepanel-market-updater.png'),
  mockCreateDryRun: path.join(SCREENSHOT_DIR, 'imacros-fb-mock-create-dryrun.png'),
  mockCreatePublished: path.join(SCREENSHOT_DIR, 'imacros-fb-mock-create-published.png'),
  mockCheckpoint: path.join(SCREENSHOT_DIR, 'imacros-fb-mock-checkpoint.png'),
  mockSellingUpdated: path.join(SCREENSHOT_DIR, 'imacros-fb-mock-selling-updated.png'),
};

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function generateSolidPngBuffer(width = 64, height = 64) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      raw[px] = 37;
      raw[px + 1] = 99;
      raw[px + 2] = 235;
    }
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCreateItemHtml() {
  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Marketplace - Buat Tawaran Baru | Create New Listing</title>
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f0f2f5;
        color: #1c1e21;
        margin: 0;
        padding: 28px;
      }
      .shell {
        max-width: 780px;
        margin: 0 auto;
        background: #fff;
        border: 1px solid #dadde1;
        border-radius: 12px;
        padding: 24px;
        box-shadow: 0 2px 10px rgba(0,0,0,0.05);
      }
      h1 { margin: 0 0 4px; font-size: 22px; }
      .subtitle { color: #606770; font-size: 13px; margin: 0 0 20px; }
      .grid { display: grid; gap: 14px; }
      .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; }
      input[type="text"], textarea {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        padding: 9px 12px;
        font-size: 14px;
        background: #fff;
      }
      .combobox {
        position: relative;
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        padding: 9px 12px;
        background: #fff;
        cursor: pointer;
        font-size: 14px;
      }
      .listbox {
        margin-top: 4px;
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        background: #fff;
        box-shadow: 0 4px 12px rgba(0,0,0,0.12);
        overflow: hidden;
      }
      .option {
        padding: 8px 12px;
        cursor: pointer;
        font-size: 13px;
      }
      .option:hover { background: #e7f3ff; }
      .upload-box {
        border: 2px dashed #bcc0c4;
        border-radius: 8px;
        padding: 14px;
        background: #f7f8fa;
      }
      .btn-row { display: flex; gap: 10px; align-items: center; margin-top: 8px; }
      button {
        border: none;
        border-radius: 8px;
        padding: 10px 18px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        background: #1877f2;
        color: #fff;
      }
      button.publish { background: #16a34a; }
      #publish-result {
        margin-top: 18px;
        padding: 14px;
        border-radius: 8px;
        border: 1px solid #16a34a;
        background: #ecfdf5;
        color: #065f46;
        font-size: 13px;
        display: none;
      }
      #publish-result.visible { display: block; }
    </style>
  </head>
  <body>
    <main class="shell">
      <h1>Barang Dijual · Item for Sale</h1>
      <p class="subtitle">Mock Facebook Marketplace /marketplace/create/item (Bilingual ID + EN)</p>

      <form id="create-listing-form" class="grid">
        <div class="upload-box">
          <label for="fb-photo-upload">Tambahkan Foto / Add Photos</label>
          <input id="fb-photo-upload" type="file" accept="image/*" multiple />
          <div id="photo-upload-status" style="margin-top:6px;font-size:12px;color:#4b5563;">0 foto terunggah</div>
        </div>

        <div>
          <label for="create-title">Judul</label>
          <input id="create-title" type="text" aria-label="Judul" placeholder="Title / Judul barang" />
        </div>

        <div class="two-col">
          <div>
            <label for="create-price">Harga</label>
            <input id="create-price" type="text" aria-label="Harga" placeholder="Price / Harga" />
          </div>
          <div>
            <label for="create-location">Lokasi</label>
            <input id="create-location" type="text" aria-label="Lokasi" aria-controls="loc-listbox" placeholder="Location / Lokasi" />
            <div id="loc-listbox" class="listbox" role="listbox" hidden>
              <div class="option" role="option">Jakarta Selatan, Indonesia</div>
              <div class="option" role="option">Bandung, Indonesia</div>
              <div class="option" role="option">Surabaya, Indonesia</div>
            </div>
          </div>
        </div>

        <div class="two-col">
          <div>
            <label id="lbl-category">Kategori</label>
            <div id="cat-combo" class="combobox" role="combobox" aria-label="Kategori" aria-labelledby="lbl-category" aria-haspopup="listbox" aria-controls="cat-listbox" tabindex="0">Pilih kategori / Select category</div>
            <div id="cat-listbox" class="listbox" role="listbox" hidden>
              <div class="option" role="option">Elektronik & Komputer</div>
              <div class="option" role="option">Electronics & Computers</div>
              <div class="option" role="option">Perabotan</div>
              <div class="option" role="option">Furniture</div>
              <div class="option" role="option">Handphone & Aksesoris</div>
              <div class="option" role="option">Lainnya</div>
            </div>
          </div>
          <div>
            <label id="lbl-condition">Kondisi</label>
            <div id="cond-combo" class="combobox" role="combobox" aria-label="Kondisi" aria-labelledby="lbl-condition" aria-haspopup="listbox" aria-controls="cond-listbox" tabindex="0">Pilih kondisi / Select condition</div>
            <div id="cond-listbox" class="listbox" role="listbox" hidden>
              <div class="option" role="option">Baru</div>
              <div class="option" role="option">Bekas - Seperti Baru</div>
              <div class="option" role="option">Bekas - Baik</div>
              <div class="option" role="option">Bekas - Cukup</div>
              <div class="option" role="option">New</div>
              <div class="option" role="option">Used - Like New</div>
            </div>
          </div>
        </div>

        <div class="two-col">
          <div>
            <label id="lbl-avail">Ketersediaan</label>
            <div id="avail-combo" class="combobox" role="combobox" aria-label="Ketersediaan" aria-labelledby="lbl-avail" aria-haspopup="listbox" aria-controls="avail-listbox" tabindex="0">Tawarkan sebagai satu item</div>
            <div id="avail-listbox" class="listbox" role="listbox" hidden>
              <div class="option" role="option">Tawarkan sebagai satu item</div>
              <div class="option" role="option">Tawarkan sebagai tersedia</div>
            </div>
          </div>
          <div>
            <label for="create-sku">SKU</label>
            <input id="create-sku" type="text" aria-label="SKU" placeholder="SKU opsional" />
          </div>
        </div>

        <div>
          <label for="create-desc">Keterangan</label>
          <textarea id="create-desc" rows="3" aria-label="Keterangan" placeholder="Description / Keterangan produk"></textarea>
        </div>

        <div>
          <label for="create-tags">Tag produk</label>
          <input id="create-tags" type="text" aria-label="Tag produk" placeholder="Tambahkan tag lalu tekan Enter" />
          <div id="tags-list" style="margin-top:4px;font-size:12px;color:#4b5563;"></div>
        </div>

        <div class="btn-row" id="step-1-bar">
          <button id="btn-next" type="button">Selanjutnya</button>
          <span id="step-indicator" style="font-size:12px;color:#606770;">Langkah 1 / Step 1</span>
        </div>

        <div class="btn-row" id="step-2-bar" hidden>
          <button id="btn-publish" type="button" class="publish">Terbitkan</button>
          <span style="font-size:12px;color:#606770;">Langkah 2 / Review & Publish</span>
        </div>
      </form>

      <div id="publish-result" role="status" data-published="false"></div>
    </main>

    <script>
      window.__createState = {
        category: '',
        condition: '',
        availability: 'Tawarkan sebagai satu item',
        location: '',
        tags: [],
        nextClicks: 0,
        publishClicks: 0,
      };

      const photoInput = document.getElementById('fb-photo-upload');
      const photoStatus = document.getElementById('photo-upload-status');
      const syncPhotoUi = () => {
        const files = Array.from(photoInput.files || []);
        photoStatus.textContent = files.length + ' foto terunggah' + (files.length ? ': ' + files.map(f => f.name).join(', ') : '');
      };
      photoInput.addEventListener('input', syncPhotoUi);
      photoInput.addEventListener('change', syncPhotoUi);

      function wireCombo(triggerId, listId, key) {
        const trigger = document.getElementById(triggerId);
        const list = document.getElementById(listId);
        trigger.addEventListener('click', () => {
          list.hidden = !list.hidden;
        });
        list.querySelectorAll('[role="option"]').forEach((opt) => {
          opt.addEventListener('click', () => {
            const val = opt.textContent.trim();
            window.__createState[key] = val;
            trigger.textContent = val;
            list.hidden = true;
          });
        });
      }
      wireCombo('cat-combo', 'cat-listbox', 'category');
      wireCombo('cond-combo', 'cond-listbox', 'condition');
      wireCombo('avail-combo', 'avail-listbox', 'availability');

      const locInput = document.getElementById('create-location');
      const locList = document.getElementById('loc-listbox');
      locInput.addEventListener('input', () => {
        locList.hidden = false;
        window.__createState.location = locInput.value;
      });
      locList.querySelectorAll('[role="option"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          const val = opt.textContent.trim();
          window.__createState.location = val;
          locInput.value = val;
          locList.hidden = true;
        });
      });

      const tagsInput = document.getElementById('create-tags');
      const tagsList = document.getElementById('tags-list');
      tagsInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && tagsInput.value.trim()) {
          e.preventDefault();
          window.__createState.tags.push(tagsInput.value.trim());
          tagsInput.value = '';
          tagsList.textContent = 'Tags: ' + window.__createState.tags.join(', ');
        }
      });

      const nextBtn = document.getElementById('btn-next');
      const step1 = document.getElementById('step-1-bar');
      const step2 = document.getElementById('step-2-bar');
      const publishBtn = document.getElementById('btn-publish');
      const resultEl = document.getElementById('publish-result');

      nextBtn.addEventListener('click', () => {
        window.__createState.nextClicks += 1;
        step1.hidden = true;
        step2.hidden = false;
      });

      publishBtn.addEventListener('click', () => {
        window.__createState.publishClicks += 1;
        const payload = {
          title: document.getElementById('create-title').value,
          price: document.getElementById('create-price').value,
          category: window.__createState.category,
          condition: window.__createState.condition,
          description: document.getElementById('create-desc').value,
          location: document.getElementById('create-location').value,
          fileCount: (photoInput.files || []).length,
          fileNames: Array.from(photoInput.files || []).map((f) => f.name),
          publishClicks: window.__createState.publishClicks,
        };
        resultEl.dataset.published = 'true';
        resultEl.className = 'visible';
        resultEl.textContent = 'Published #' + payload.publishClicks + ': ' + JSON.stringify(payload);
      });
    </script>
  </body>
</html>`;
}

function renderSellingHtml(listingsState) {
  const cardsHtml = listingsState
    .map((item) => {
      const id = escapeHtml(item.id);
      const isSold = item.status === 'Terjual';
      return `
      <article class="card" data-testid="listing-card-${id}" data-listing-id="${id}">
        <div class="card-head">
          <div>
            <h3><a href="/marketplace/item/${id}" data-testid="listing-title">${escapeHtml(item.title)}</a></h3>
            <div class="meta">
              <span data-testid="listing-price">${escapeHtml(item.priceText)}</span>
              <span>·</span>
              <span data-testid="listing-status" class="badge ${isSold ? 'sold' : 'active'}">${escapeHtml(item.status)}</span>
              ${item.renewCount > 0 ? `<span class="badge renewed">Diperbarui (${item.renewCount}x)</span>` : ''}
            </div>
            <p class="desc" data-testid="listing-desc">${escapeHtml(item.description)}</p>
          </div>
          <div class="card-actions">
            ${
              item.canRenew
                ? `<button type="button" class="btn-renew" data-action="renew" data-id="${id}">${escapeHtml(item.renewLabel)}</button>`
                : ''
            }
            <button type="button" class="btn-more" aria-label="${escapeHtml(item.moreLabel)}" aria-controls="menu-${id}" data-id="${id}">•••</button>
          </div>
        </div>
        <div id="menu-${id}" class="menu" role="menu" hidden>
          <div role="menuitem" tabindex="0" data-action="relist" data-id="${id}">${escapeHtml(item.relistLabel)}</div>
          <div role="menuitem" tabindex="0" data-action="edit" data-id="${id}">${escapeHtml(item.editLabel)}</div>
          <div role="menuitem" tabindex="0" data-action="${isSold ? 'available' : 'sold'}" data-id="${id}">${escapeHtml(isSold ? item.availLabel : item.soldLabel)}</div>
        </div>
      </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Marketplace - Listing Anda | Your Listings</title>
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f0f2f5;
        color: #1c1e21;
        margin: 0;
        padding: 28px;
      }
      .shell { max-width: 860px; margin: 0 auto; display: grid; gap: 16px; }
      header {
        background: #fff;
        border: 1px solid #dadde1;
        border-radius: 12px;
        padding: 18px 22px;
      }
      h1 { margin: 0 0 4px; font-size: 22px; }
      .sub { margin: 0; font-size: 13px; color: #606770; }
      .card {
        background: #fff;
        border: 1px solid #dadde1;
        border-radius: 12px;
        padding: 16px 20px;
        position: relative;
      }
      .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
      h3 { margin: 0 0 6px; font-size: 16px; }
      h3 a { color: #050505; text-decoration: none; }
      .meta { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
      .desc { margin: 6px 0 0; font-size: 13px; color: #606770; }
      .badge {
        font-size: 12px;
        padding: 2px 8px;
        border-radius: 999px;
        background: #e7f3ff;
        color: #1877f2;
      }
      .badge.sold { background: #fee2e2; color: #b91c1c; }
      .badge.renewed { background: #dcfce7; color: #15803d; }
      .card-actions { display: flex; gap: 8px; shrink: 0; }
      button {
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        padding: 7px 14px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        background: #e4e6eb;
        color: #050505;
      }
      .btn-renew { background: #1877f2; border-color: #1877f2; color: #fff; }
      .menu {
        margin-top: 10px;
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        background: #fff;
        box-shadow: 0 4px 12px rgba(0,0,0,0.12);
        width: 240px;
      }
      [role="menuitem"] { padding: 9px 12px; cursor: pointer; font-size: 13px; }
      [role="menuitem"]:hover { background: #f2f3f5; }
      .panel {
        background: #fff;
        border: 2px solid #1877f2;
        border-radius: 12px;
        padding: 18px 20px;
      }
      .panel label { display: block; font-size: 13px; font-weight: 600; margin: 10px 0 4px; }
      .panel input, .panel textarea {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid #ccd0d5;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 14px;
      }
      #selling-log {
        background: #fff;
        border: 1px solid #dadde1;
        border-radius: 12px;
        padding: 14px 18px;
        font-size: 12px;
        color: #374151;
      }
    </style>
  </head>
  <body>
    <main class="shell">
      <header>
        <h1>Listing Anda · Your Selling Listings</h1>
        <p class="sub">Mock Facebook Marketplace /marketplace/you/selling</p>
      </header>

      <section id="listings-container" class="shell">
        ${cardsHtml}
      </section>

      <div id="confirm-dialog" class="panel" role="dialog" aria-label="Konfirmasi Aksi" hidden>
        <p id="confirm-text" style="margin:0 0 10px;font-weight:600;">Konfirmasi penghapusan dan tawarkan ulang?</p>
        <button type="button" id="confirm-yes" class="btn-renew">Konfirmasi</button>
        <button type="button" id="confirm-no">Batal</button>
      </div>

      <form id="inline-edit-form" class="panel" data-testid="edit-listing-form" hidden>
        <h2 style="margin:0 0 8px;font-size:16px;">Edit Tawaran / Edit Listing</h2>
        <input type="hidden" id="edit-listing-id" value="" />
        <label for="edit-title">Judul</label>
        <input id="edit-title" type="text" aria-label="Judul" />
        <label for="edit-price">Harga</label>
        <input id="edit-price" type="text" aria-label="Harga" />
        <label for="edit-desc">Keterangan</label>
        <textarea id="edit-desc" rows="2" aria-label="Keterangan"></textarea>
        <div style="margin-top:12px;display:flex;gap:8px;">
          <button type="button" id="edit-save-btn" class="btn-renew">Simpan</button>
          <button type="button" id="edit-cancel-btn">Batal</button>
        </div>
      </form>

      <section id="selling-log">
        <strong>Log Aktivitas Halaman:</strong>
        <ul id="activity-list" style="margin:6px 0 0;padding-left:18px;"></ul>
      </section>
    </main>

    <script>
      const activityList = document.getElementById('activity-list');
      const confirmDialog = document.getElementById('confirm-dialog');
      const editForm = document.getElementById('inline-edit-form');
      let pendingRelistId = null;

      function logEvent(msg) {
        const li = document.createElement('li');
        li.textContent = msg;
        activityList.appendChild(li);
      }

      async function persistAction(payload) {
        await fetch('/api/selling/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      function formatRp(digits) {
        const clean = String(digits || '').replace(/[^\\d]/g, '');
        if (!clean) return 'Rp 0';
        return 'Rp ' + Number(clean).toLocaleString('id-ID');
      }

      document.querySelectorAll('.btn-more').forEach((btn) => {
        btn.addEventListener('click', () => {
          const menuId = btn.getAttribute('aria-controls');
          document.querySelectorAll('[role="menu"]').forEach((m) => {
            if (m.id !== menuId) m.hidden = true;
          });
          const targetMenu = document.getElementById(menuId);
          targetMenu.hidden = !targetMenu.hidden;
        });
      });

      document.querySelectorAll('.btn-renew').forEach((btn) => {
        const id = btn.dataset.id;
        if (!id) return;
        btn.addEventListener('click', async () => {
          const card = document.querySelector('[data-listing-id="' + id + '"]');
          const meta = card.querySelector('.meta');
          let badge = card.querySelector('.badge.renewed');
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'badge renewed';
            meta.appendChild(badge);
          }
          const nextCount = Number(badge.dataset.count || '0') + 1;
          badge.dataset.count = String(nextCount);
          badge.textContent = 'Diperbarui (' + nextCount + 'x)';
          logEvent('renew:' + id);
          await persistAction({ type: 'renew', id });
        });
      });

      document.querySelectorAll('[role="menuitem"]').forEach((item) => {
        item.addEventListener('click', async () => {
          const action = item.dataset.action;
          const id = item.dataset.id;
          const menu = item.closest('[role="menu"]');
          if (menu) menu.hidden = true;
          const card = document.querySelector('[data-listing-id="' + id + '"]');

          if (action === 'relist') {
            pendingRelistId = id;
            confirmDialog.hidden = false;
            return;
          }

          if (action === 'edit') {
            document.getElementById('edit-listing-id').value = id;
            document.getElementById('edit-title').value = card.querySelector('[data-testid="listing-title"]').textContent.trim();
            document.getElementById('edit-price').value = card.querySelector('[data-testid="listing-price"]').textContent.replace(/[^\\d]/g, '');
            document.getElementById('edit-desc').value = card.querySelector('[data-testid="listing-desc"]').textContent.trim();
            editForm.hidden = false;
            return;
          }

          if (action === 'sold' || action === 'available') {
            const statusEl = card.querySelector('[data-testid="listing-status"]');
            statusEl.textContent = action === 'sold' ? 'Terjual' : 'Aktif';
            statusEl.className = 'badge ' + (action === 'sold' ? 'sold' : 'active');
            logEvent(action + ':' + id);
            await persistAction({ type: action, id });
          }
        });
      });

      document.getElementById('confirm-yes').addEventListener('click', async () => {
        if (!pendingRelistId) return;
        const id = pendingRelistId;
        pendingRelistId = null;
        confirmDialog.hidden = true;
        logEvent('relist:' + id);
        await persistAction({ type: 'relist', id });
      });
      document.getElementById('confirm-no').addEventListener('click', () => {
        pendingRelistId = null;
        confirmDialog.hidden = true;
      });

      document.getElementById('edit-save-btn').addEventListener('click', async () => {
        const id = document.getElementById('edit-listing-id').value;
        const nextTitle = document.getElementById('edit-title').value.trim();
        const nextPrice = document.getElementById('edit-price').value.trim();
        const nextDesc = document.getElementById('edit-desc').value.trim();
        const card = document.querySelector('[data-listing-id="' + id + '"]');
        if (card) {
          if (nextTitle) card.querySelector('[data-testid="listing-title"]').textContent = nextTitle;
          if (nextPrice) card.querySelector('[data-testid="listing-price"]').textContent = formatRp(nextPrice);
          if (nextDesc) card.querySelector('[data-testid="listing-desc"]').textContent = nextDesc;
        }
        editForm.hidden = true;
        logEvent('edit:' + id + ':' + nextTitle + ':' + nextPrice);
        await persistAction({ type: 'edit', id, newTitle: nextTitle, newPrice: nextPrice, newDescription: nextDesc });
      });
      document.getElementById('edit-cancel-btn').addEventListener('click', () => {
        editForm.hidden = true;
      });
    </script>
  </body>
</html>`;
}

function renderCheckpointHtml() {
  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Checkpoint Keamanan | Security Check Required</title>
    <style>
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #fffbeb;
        color: #78350f;
        margin: 0;
        padding: 40px 24px;
      }
      .card {
        max-width: 560px;
        margin: 0 auto;
        background: #fff;
        border: 2px solid #f59e0b;
        border-radius: 12px;
        padding: 24px;
      }
      h1 { margin: 0 0 8px; font-size: 20px; }
      button {
        margin-top: 14px;
        background: #d97706;
        color: #fff;
        border: none;
        border-radius: 8px;
        padding: 10px 16px;
        font-weight: 600;
        cursor: pointer;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>Pemeriksaan Keamanan · Security Check Required</h1>
      <p>Autentikasi dua faktor diperlukan sebelum melanjutkan aktivitas Marketplace.</p>
      <button id="checkpoint-decoy-btn" type="button">Lanjutkan Verifikasi</button>
      <p id="checkpoint-click-count" data-clicks="0" style="font-size:12px;margin-top:12px;">Decoy clicks: 0</p>
    </main>
    <script>
      let clicks = 0;
      document.getElementById('checkpoint-decoy-btn').addEventListener('click', () => {
        clicks += 1;
        const el = document.getElementById('checkpoint-click-count');
        el.dataset.clicks = String(clicks);
        el.textContent = 'Decoy clicks: ' + clicks;
      });
    </script>
  </body>
</html>`;
}

function startMockMarketplaceServer() {
  const sellingListings = [
    {
      id: '1001',
      title: 'Lenovo ThinkPad X1 Carbon Gen 9',
      priceText: 'Rp 9.850.000',
      status: 'Aktif',
      description: 'Core i7 Gen 11, RAM 16GB, SSD 512GB mulus.',
      canRenew: true,
      renewCount: 0,
      renewLabel: 'Perbarui',
      moreLabel: 'Opsi lainnya',
      relistLabel: 'Hapus & tawarkan ulang',
      editLabel: 'Edit tawaran',
      soldLabel: 'Tandai sebagai terjual',
      availLabel: 'Tandai sebagai tersedia',
    },
    {
      id: '1002',
      title: 'Kursi Kerja Ergonomis Mesh',
      priceText: 'Rp 1.250.000',
      status: 'Active',
      description: 'Sandaran mesh adem, kondisi baru dalam dus.',
      canRenew: true,
      renewCount: 0,
      renewLabel: 'Renew',
      moreLabel: 'More options',
      relistLabel: 'Delete and relist',
      editLabel: 'Edit listing',
      soldLabel: 'Mark as sold',
      availLabel: 'Mark as available',
    },
    {
      id: '1003',
      title: 'Meja Belajar Kayu Minimalis',
      priceText: 'Rp 750.000',
      status: 'Aktif',
      description: 'Ukuran 120x60cm kokoh area Bandung.',
      canRenew: false,
      renewCount: 0,
      renewLabel: 'Perbarui',
      moreLabel: 'Opsi lainnya',
      relistLabel: 'Hapus & tawarkan ulang',
      editLabel: 'Edit tawaran',
      soldLabel: 'Tandai sebagai terjual',
      availLabel: 'Tandai sebagai tersedia',
    },
  ];

  const serverActions = [];

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      if (reqPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'POST' && reqPath === '/api/selling/action') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body || '{}');
            serverActions.push(payload);
            const target = sellingListings.find((item) => item.id === payload.id);
            if (target) {
              if (payload.type === 'renew') {
                target.renewCount += 1;
              } else if (payload.type === 'sold') {
                target.status = 'Terjual';
              } else if (payload.type === 'available') {
                target.status = 'Aktif';
              } else if (payload.type === 'edit') {
                if (payload.newTitle) target.title = payload.newTitle;
                if (payload.newPrice) {
                  const digits = String(payload.newPrice).replace(/[^\d]/g, '');
                  if (digits) {
                    target.priceText = `Rp ${Number(digits).toLocaleString('id-ID')}`;
                  }
                }
                if (payload.newDescription) target.description = payload.newDescription;
              }
            }
          } catch {
            // Ignore malformed body in mock handler.
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (reqPath.startsWith('/marketplace/create')) {
        res.end(renderCreateItemHtml());
        return;
      }
      if (reqPath.startsWith('/marketplace/you/selling')) {
        res.end(renderSellingHtml(sellingListings));
        return;
      }
      if (reqPath.startsWith('/marketplace/item/')) {
        const itemId = reqPath.split('/').pop();
        const match = sellingListings.filter((item) => item.id === itemId);
        res.end(renderSellingHtml(match.length > 0 ? match : sellingListings));
        return;
      }
      if (reqPath.startsWith('/checkpoint')) {
        res.end(renderCheckpointHtml());
        return;
      }
      res.end('<html><body><h1>Mock Root</h1></body></html>');
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind mock Marketplace server.'));
        return;
      }
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
        getSellingListings: () => sellingListings,
        getServerActions: () => serverActions,
      });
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
  if (existing) {
    return existing;
  }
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

async function runFbMarketplaceE2E() {
  assert.ok(fs.existsSync(DIST_DIR), `Missing built extension directory: ${DIST_DIR}`);
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'manifest.json')), 'Missing dist/manifest.json');
  assert.ok(fs.existsSync(CHROME_PATH), `Chrome not found at ${CHROME_PATH}`);

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'imacros-fb-e2e-'));
  const downloadsDir = path.join(tempRoot, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });

  const pngPath = path.join(tempRoot, 'sample-listing.png');
  fs.writeFileSync(pngPath, generateSolidPngBuffer(64, 64));

  const mockServer = await startMockMarketplaceServer();
  let context;
  const uncaughtErrors = [];

  try {
    console.log(`[FB-E2E] Mock Marketplace server listening at ${mockServer.baseUrl}`);

    const launched = await launchChromeWithExtension(tempRoot, downloadsDir);
    context = launched.context;
    const { serviceWorker, launchMode } = launched;
    const extensionId = new URL(serviceWorker.url()).hostname;
    console.log(`[FB-E2E] PASS Extension loaded (${launchMode}): extensionId=${extensionId}`);

    serviceWorker.on('pageerror', (err) => {
      uncaughtErrors.push(`SW pageerror: ${err.message}`);
    });

    // 1. Open mock /marketplace/create/item in Tab 1 (1650x962)
    const mockPage = context.pages()[0] ?? (await context.newPage());
    mockPage.on('pageerror', (err) => {
      uncaughtErrors.push(`Mock pageerror: ${err.message}`);
    });
    await mockPage.setViewportSize({ width: 1650, height: 962 });
    await mockPage.goto(`${mockServer.baseUrl}/marketplace/create/item`, {
      waitUntil: 'domcontentloaded',
    });
    await mockPage.waitForSelector('#create-listing-form');

    // 2. Open Side Panel at 320px width and switch to Market tab
    const sidepanelPage = await context.newPage();
    sidepanelPage.on('pageerror', (err) => {
      uncaughtErrors.push(`Sidepanel pageerror: ${err.message}`);
    });
    sidepanelPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        uncaughtErrors.push(`Sidepanel console.error: ${msg.text()}`);
      }
    });
    await sidepanelPage.setViewportSize({ width: 320, height: 820 });
    await sidepanelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
      waitUntil: 'domcontentloaded',
    });

    await sidepanelPage.getByRole('tab', { name: 'Market', exact: true }).click();
    await sidepanelPage.getByText(/Lenovo ThinkPad X1 Carbon Gen 9/i).waitFor({ timeout: 10000 });
    await assertNoHorizontalOverflow(sidepanelPage, 'Market Poster initial');
    console.log('[FB-E2E] PASS Market tab rendered at 320px with zero horizontal overflow');

    // Configure fast pacing & 1 item per run via Pengaturan Keamanan & Jeda
    await sidepanelPage.getByRole('button', { name: /Pengaturan Keamanan & Jeda/i }).click();
    await sidepanelPage.locator('#fb-setting-min-delay').fill('100');
    await sidepanelPage.locator('#fb-setting-max-delay').fill('150');
    await sidepanelPage.locator('#fb-setting-between-sec').fill('0');
    await sidepanelPage.locator('#fb-setting-max-actions').fill('1');
    await sidepanelPage.getByRole('button', { name: /Pengaturan Keamanan & Jeda/i }).click();

    // 3. Attach generated PNG photo via IndexedDB in Edit form of seeded ThinkPad draft
    const firstTitle = 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB/512GB Mulus';
    await sidepanelPage.getByRole('button', { name: `Edit ${firstTitle}` }).click();
    await sidepanelPage.locator('#fb-draft-photos').setInputFiles(pngPath);
    await sidepanelPage.getByAltText('sample-listing.png').waitFor({ timeout: 5000 });
    await sidepanelPage.getByRole('button', { name: 'Simpan Perubahan', exact: true }).click();
    await sidepanelPage.getByText('1 foto', { exact: true }).first().waitFor({ timeout: 5000 });

    const photoStored = await sidepanelPage.evaluate(async () => {
      const res = await chrome.storage.local.get('imacros_fb_v1_listings');
      const list = res.imacros_fb_v1_listings ?? [];
      const draft = list[0];
      if (!draft || !draft.photoIds?.length) return null;
      return new Promise((resolve) => {
        const req = indexedDB.open('imacros_media_v1', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('photos', 'readonly');
          const getReq = tx.objectStore('photos').get(draft.photoIds[0]);
          getReq.onsuccess = () => resolve(getReq.result ?? null);
          getReq.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
      });
    });
    assert.ok(photoStored && photoStored.name === 'sample-listing.png', 'PNG photo not stored in IndexedDB');
    console.log('[FB-E2E] PASS Generated PNG attached to draft and persisted in IndexedDB');

    // 4. Dry-Run Posting against /marketplace/create/item
    await sidepanelPage.getByRole('button', { name: 'Mulai Posting', exact: true }).click();
    await sidepanelPage.getByText('Siap Review', { exact: true }).waitFor({ timeout: 20000 });

    const dryRunDom = await mockPage.evaluate(() => ({
      title: document.getElementById('create-title')?.value ?? '',
      price: document.getElementById('create-price')?.value ?? '',
      desc: document.getElementById('create-desc')?.value ?? '',
      location: document.getElementById('create-location')?.value ?? '',
      fileCount: document.getElementById('fb-photo-upload')?.files?.length ?? 0,
      fileName: document.getElementById('fb-photo-upload')?.files?.[0]?.name ?? '',
      state: window.__createState,
      publishedFlag: document.getElementById('publish-result')?.dataset?.published ?? '',
    }));

    assert.equal(dryRunDom.title, firstTitle);
    assert.equal(dryRunDom.price, '9850000');
    assert.ok(dryRunDom.desc.includes('Intel Core i7 Gen 11'));
    assert.equal(dryRunDom.location, 'Jakarta Selatan, Indonesia');
    assert.equal(dryRunDom.state.category, 'Elektronik & Komputer');
    assert.ok(
      ['Bekas - Seperti Baru', 'Used - Like New'].includes(dryRunDom.state.condition),
      `Unexpected condition selected: ${dryRunDom.state.condition}`,
    );
    assert.equal(dryRunDom.fileCount, 1);
    assert.equal(dryRunDom.fileName, 'sample-listing.png');
    assert.equal(dryRunDom.state.nextClicks, 1);
    assert.equal(dryRunDom.state.publishClicks, 0);
    assert.equal(dryRunDom.publishedFlag, 'false');
    await mockPage.screenshot({ path: SCREENSHOTS.mockCreateDryRun });
    console.log('[FB-E2E] PASS Dry-Run Posting populated fields + file input, left Terbitkan unclicked, status=review_ready');

    // 5. Live Posting (reset draft, disable Dry-Run, run Poster Agent)
    await sidepanelPage.bringToFront();
    await sidepanelPage.getByRole('button', { name: `Reset ke Pending ${firstTitle}` }).click();
    const dryRunToggle = sidepanelPage.getByRole('switch', { name: 'Mode Dry-Run (Review dulu)' });
    await dryRunToggle.click();
    await sidepanelPage.getByText('Auto-Publish', { exact: true }).first().waitFor();

    await sidepanelPage.getByRole('button', { name: 'Mulai Posting', exact: true }).click();
    await sidepanelPage.getByText('Terbit', { exact: true }).waitFor({ timeout: 20000 });

    const liveDom = await mockPage.evaluate(() => ({
      publishClicks: window.__createState?.publishClicks ?? 0,
      publishedFlag: document.getElementById('publish-result')?.dataset?.published ?? '',
      resultText: document.getElementById('publish-result')?.textContent ?? '',
    }));
    assert.equal(liveDom.publishClicks, 1);
    assert.equal(liveDom.publishedFlag, 'true');
    assert.ok(liveDom.resultText.includes(firstTitle));
    assert.ok(liveDom.resultText.includes('"fileCount":1'));
    await mockPage.screenshot({ path: SCREENSHOTS.mockCreatePublished });

    // Capture 320px Poster Side Panel screenshot showing Terbit status + logs
    await sidepanelPage.bringToFront();
    await sidepanelPage.waitForTimeout(200);
    await assertNoHorizontalOverflow(sidepanelPage, 'Market Poster after live publish');
    await sidepanelPage.screenshot({ path: SCREENSHOTS.posterSidepanel });
    console.log('[FB-E2E] PASS Live Posting clicked Terbitkan, populated #publish-result, status=published');

    // 6. Safety Guard test against /checkpoint
    await mockPage.goto(`${mockServer.baseUrl}/checkpoint`, {
      waitUntil: 'domcontentloaded',
    });
    await mockPage.waitForSelector('#checkpoint-decoy-btn');
    await sidepanelPage.bringToFront();

    // Draft 2 ("Kursi Kerja Ergonomis...") is still pending; start Poster on /checkpoint
    await sidepanelPage.getByRole('button', { name: 'Mulai Posting', exact: true }).click();
    const guardAlert = sidepanelPage.locator('section[role="alert"]');
    await guardAlert.waitFor({ timeout: 10000 });
    const guardText = await guardAlert.textContent();
    assert.ok(
      guardText && guardText.includes('Checkpoint Keamanan'),
      `Expected Checkpoint Keamanan guard banner, got: ${guardText}`,
    );
    await assertNoHorizontalOverflow(sidepanelPage, 'Guard Pause Banner');

    const checkpointClicks = await mockPage.evaluate(
      () => Number(document.getElementById('checkpoint-click-count')?.dataset?.clicks ?? '-1'),
    );
    assert.equal(checkpointClicks, 0, 'Safety guard must not click checkpoint decoy buttons');
    await mockPage.screenshot({ path: SCREENSHOTS.mockCheckpoint });

    await guardAlert.getByRole('button', { name: 'Stop', exact: true }).click();
    await guardAlert.waitFor({ state: 'detached', timeout: 5000 });
    console.log('[FB-E2E] PASS Safety Guard paused cleanly in guard_paused (Checkpoint Keamanan) with 0 clicks');

    // 7. Updater Agent test against /marketplace/you/selling
    await mockPage.goto(`${mockServer.baseUrl}/marketplace/you/selling`, {
      waitUntil: 'domcontentloaded',
    });
    await mockPage.waitForSelector('[data-testid="listing-card-1001"]');

    await sidepanelPage.bringToFront();
    await sidepanelPage.getByRole('tab', { name: 'Perbarui Listing', exact: true }).click();
    await assertNoHorizontalOverflow(sidepanelPage, 'Market Updater initial');

    // Increase maxActionsPerRun to 5 so Renew Massal processes all renewable cards
    await sidepanelPage.getByRole('button', { name: /Pengaturan Keamanan & Jeda/i }).click();
    await sidepanelPage.locator('#fb-setting-max-actions').fill('5');
    await sidepanelPage.getByRole('button', { name: /Pengaturan Keamanan & Jeda/i }).click();

    // Scan selling listings
    await sidepanelPage.getByRole('button', { name: 'Pindai Listing', exact: true }).click();
    await sidepanelPage.getByText('Listing Terdeteksi (3)', { exact: true }).waitFor({
      timeout: 10000,
    });
    await sidepanelPage.getByText('Meja Belajar Kayu Minimalis').waitFor();
    await assertNoHorizontalOverflow(sidepanelPage, 'Market Updater after scan');

    // Run Renew Massal (dryRun is currently false)
    await sidepanelPage.getByRole('button', { name: /Renew Massal/i }).click();
    await sidepanelPage
      .getByText('[RENEW] Processed: Kursi Kerja Ergonomis Mesh', { exact: false })
      .waitFor({ timeout: 15000 });

    const renewedBadgesCount = await mockPage.locator('.badge.renewed').count();
    assert.equal(renewedBadgesCount, 2, `Expected 2 renewed listing cards, got ${renewedBadgesCount}`);

    // Queue a single-listing EDIT task from detected listing (on /marketplace/you/selling) and run Mulai Update
    await sidepanelPage.getByRole('button', { name: '+ Antrekan Edit' }).first().click();
    await sidepanelPage.locator('#fb-task-url').fill('');
    await sidepanelPage.locator('#fb-task-new-title').fill('Lenovo ThinkPad X1 Carbon Gen 9 Promo');
    await sidepanelPage.locator('#fb-task-new-price').fill('9150000');
    await sidepanelPage.getByRole('button', { name: 'Tambah Tugas', exact: true }).click();
    await sidepanelPage.getByText(/Harga: Rp 9150000/).waitFor();

    await sidepanelPage.getByRole('button', { name: 'Mulai Update', exact: true }).click();
    await sidepanelPage.getByText('Selesai', { exact: true }).waitFor({ timeout: 15000 });

    // Also run a DELETE_AND_RELIST task to verify overflow menu + confirmation modal dialog end-to-end
    await sidepanelPage.locator('#fb-task-action').selectOption('DELETE_AND_RELIST');
    await sidepanelPage.locator('#fb-task-match').fill('Kursi Kerja Ergonomis Mesh');
    await sidepanelPage.getByRole('button', { name: 'Tambah Tugas', exact: true }).click();
    await sidepanelPage.getByRole('button', { name: 'Mulai Update', exact: true }).click();
    await sidepanelPage.getByText('Selesai', { exact: true }).nth(1).waitFor({ timeout: 15000 });

    const editedDom = await mockPage.evaluate(() => {
      const card = document.querySelector('[data-listing-id="1001"]');
      return {
        title: card?.querySelector('[data-testid="listing-title"]')?.textContent?.trim() ?? '',
        price: card?.querySelector('[data-testid="listing-price"]')?.textContent?.trim() ?? '',
        logItems: Array.from(document.querySelectorAll('#activity-list li')).map((li) =>
          li.textContent?.trim(),
        ),
      };
    });
    assert.equal(editedDom.title, 'Lenovo ThinkPad X1 Carbon Gen 9 Promo');
    assert.ok(
      editedDom.price.includes('9.150.000') || editedDom.price.includes('9,150,000'),
      `Unexpected updated price text: ${editedDom.price}`,
    );
    assert.ok(
      editedDom.logItems.includes('relist:1002'),
      `Expected relist:1002 in activity log, got: ${JSON.stringify(editedDom.logItems)}`,
    );
    await mockPage.screenshot({ path: SCREENSHOTS.mockSellingUpdated });

    // Capture 320px Updater Side Panel screenshot
    await sidepanelPage.bringToFront();
    await sidepanelPage.waitForTimeout(200);
    await assertNoHorizontalOverflow(sidepanelPage, 'Market Updater final');
    await sidepanelPage.screenshot({ path: SCREENSHOTS.updaterSidepanel });
    console.log('[FB-E2E] PASS Updater Agent scanned 3 listings, ran Renew Massal + single EDIT, updated mock DOM');

    for (const [key, shotPath] of Object.entries(SCREENSHOTS)) {
      const stat = fs.statSync(shotPath);
      assert.ok(stat.size > 1000, `Screenshot ${key} is unexpectedly small (${stat.size} bytes)`);
    }
    console.log('[FB-E2E] PASS All screenshots saved and verified');

    assert.equal(
      uncaughtErrors.length,
      0,
      `Uncaught runtime/console errors detected:\n${uncaughtErrors.join('\n')}`,
    );
    console.log('[FB-E2E] PASS Zero uncaught page/worker errors');
  } finally {
    if (context) {
      await context.close().catch(() => undefined);
    }
    await new Promise((resolve) => mockServer.server.close(() => resolve(undefined)));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runFbMarketplaceE2E().catch((error) => {
  console.error('[FB-E2E] FAILED:', error);
  process.exitCode = 1;
});
