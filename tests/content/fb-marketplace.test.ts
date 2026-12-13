import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FbListingUpdateTask,
  FbMarketplaceListingDraft,
  FbPhotoPayload,
} from '../../src/shared/fb-marketplace';
import {
  checkFbMarketplacePageGuard,
  dataUrlToFile,
  executeFbMarketplaceAction,
  findRenewDialogButtons,
  setReactTextValue,
} from '../../src/content/fb-marketplace';
import { OVERLAY_ATTR } from '../../src/content/highlight';

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${PNG_1X1_BASE64}`;

function makeDraft(
  overrides: Partial<Omit<FbMarketplaceListingDraft, 'photoIds'>> = {},
): Omit<FbMarketplaceListingDraft, 'photoIds'> {
  return {
    id: 'draft-1',
    title: 'Lenovo ThinkPad X1 Carbon Gen 9',
    price: 'Rp 9.850.000',
    category: 'Elektronik & Komputer',
    condition: 'USED_LIKE_NEW',
    description: 'Mulus terawat, baterai awet, kelengkapan charger original.',
    location: 'Jakarta Selatan',
    tags: ['laptop', 'thinkpad'],
    sku: 'TP-X1G9-01',
    availability: 'SINGLE',
    status: 'pending',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<FbListingUpdateTask> = {},
): FbListingUpdateTask {
  return {
    id: 'task-1',
    action: 'EDIT',
    matchQuery: 'ThinkPad',
    status: 'pending',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeLoc(url: string) {
  const parsed = new URL(url);
  return {
    href: parsed.href,
    hostname: parsed.hostname,
    pathname: parsed.pathname,
  };
}

describe('content/fb-marketplace', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('safety guard (CHECK_PAGE_GUARD)', () => {
    it('allows facebook.com/marketplace and local 127.0.0.1/localhost /marketplace paths', async () => {
      document.body.innerHTML = `
        <main>
          <h1>Marketplace</h1>
          <label><span>Judul</span><input type="text" /></label>
          <div id="hidden-captcha" style="display: none;">captcha placeholder</div>
        </main>
      `;

      const fbRes = await executeFbMarketplaceAction(
        { kind: 'CHECK_PAGE_GUARD' },
        document,
        makeLoc('https://www.facebook.com/marketplace/create/item'),
      );
      expect(fbRes).toEqual({
        ok: true,
        guard: {
          blocked: false,
          currentUrl: 'https://www.facebook.com/marketplace/create/item',
        },
      });

      const localRes = checkFbMarketplacePageGuard(
        document,
        makeLoc('http://127.0.0.1:4173/marketplace/you/selling'),
      );
      expect(localRes.blocked).toBe(false);

      const localhostRes = checkFbMarketplacePageGuard(
        document,
        makeLoc('http://localhost:3000/marketplace/create/item'),
      );
      expect(localhostRes.blocked).toBe(false);
    });

    it('detects wrong_site for non-facebook hosts and local hosts without /marketplace', () => {
      expect(
        checkFbMarketplacePageGuard(document, makeLoc('https://example.com/marketplace')),
      ).toMatchObject({
        blocked: true,
        reason: 'wrong_site',
      });

      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://evil-facebook.com/marketplace/create/item'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'wrong_site',
      });

      expect(
        checkFbMarketplacePageGuard(document, makeLoc('http://127.0.0.1:4173/home')),
      ).toMatchObject({
        blocked: true,
        reason: 'wrong_site',
      });

      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('http://127.0.0.1:4173/checkpoint'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'checkpoint',
      });
    });

    it('detects login via URL path and visible login DOM without mutating controls', () => {
      expect(
        checkFbMarketplacePageGuard(document, makeLoc('https://www.facebook.com/login/')),
      ).toMatchObject({
        blocked: true,
        reason: 'login',
      });

      expect(
        checkFbMarketplacePageGuard(document, makeLoc('https://www.facebook.com/r.php')),
      ).toMatchObject({
        blocked: true,
        reason: 'login',
      });

      document.body.innerHTML = `
        <form action="/login.php?next=marketplace">
          <input name="email" type="text" />
          <input name="pass" type="password" />
          <button type="submit">Log in</button>
        </form>
      `;
      const btnClickSpy = vi.fn();
      document.querySelector('button')?.addEventListener('click', btnClickSpy);

      const domLoginRes = checkFbMarketplacePageGuard(
        document,
        makeLoc('https://www.facebook.com/marketplace/create/item'),
      );
      expect(domLoginRes).toMatchObject({
        blocked: true,
        reason: 'login',
      });
      expect(btnClickSpy).not.toHaveBeenCalled();
    });

    it('detects checkpoint / 2FA via URL path and bilingual prompt headings', () => {
      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://www.facebook.com/checkpoint/1501092823525282/'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'checkpoint',
      });

      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://www.facebook.com/two_step_verification/two_factor'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'checkpoint',
      });

      document.body.innerHTML = `
        <div role="dialog">
          <h2>Autentikasi dua faktor</h2>
          <p>Masukkan kode login 6 digit dari aplikasi autentikator Anda.</p>
        </div>
      `;
      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://www.facebook.com/marketplace/you/selling'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'checkpoint',
      });
    });

    it('detects CAPTCHA via visible iframe, recaptcha/arkose widgets, or puzzle prompt', () => {
      document.body.innerHTML = `
        <iframe src="https://client-api.arkoselabs.com/fc/captcha"></iframe>
      `;
      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://www.facebook.com/marketplace/create/item'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'captcha',
      });

      document.body.innerHTML = `
        <div class="g-recaptcha" data-sitekey="abc">Please verify</div>
      `;
      expect(
        checkFbMarketplacePageGuard(
          document,
          makeLoc('https://www.facebook.com/marketplace/create/item'),
        ),
      ).toMatchObject({
        blocked: true,
        reason: 'captcha',
      });
    });
  });

  describe('photo uploads (UPLOAD_PHOTOS)', () => {
    it('decodes base64 PNG data URLs to valid File instances and fires input/change events', async () => {
      document.body.innerHTML = `
        <div class="dropzone">
          <input id="photo-input" type="file" accept="image/*,image/heif,image/heic" multiple style="display:none" />
        </div>
      `;

      const photos: FbPhotoPayload[] = [
        {
          id: 'p1',
          name: 'front.png',
          mimeType: 'image/png',
          dataUrl: SAMPLE_PNG_DATA_URL,
        },
        {
          id: 'p2',
          name: 'side.png',
          mimeType: 'image/png',
          dataUrl: SAMPLE_PNG_DATA_URL,
        },
      ];

      const decoded = dataUrlToFile(photos[0]);
      expect(decoded.name).toBe('front.png');
      expect(decoded.type).toBe('image/png');
      expect(decoded.size).toBeGreaterThan(20);

      const input = document.getElementById('photo-input') as HTMLInputElement;
      const firedEvents: string[] = [];
      input.addEventListener('input', () => firedEvents.push('input'));
      input.addEventListener('change', () => firedEvents.push('change'));

      const res = await executeFbMarketplaceAction(
        { kind: 'UPLOAD_PHOTOS', photos },
        document,
      );

      expect(res).toEqual({ ok: true, uploadedCount: 2 });
      expect(input.files?.length).toBe(2);
      expect(input.files?.[0]?.name).toBe('front.png');
      expect(input.files?.[1]?.name).toBe('side.png');
      expect(firedEvents).toEqual(['input', 'change']);
      expect(document.querySelectorAll(`[${OVERLAY_ATTR}="true"]`).length).toBeGreaterThan(0);
    });

    it('returns an error when no file input exists', async () => {
      const res = await executeFbMarketplaceAction(
        {
          kind: 'UPLOAD_PHOTOS',
          photos: [
            {
              id: 'p1',
              name: 'front.png',
              mimeType: 'image/png',
              dataUrl: SAMPLE_PNG_DATA_URL,
            },
          ],
        },
        document,
      );
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
    });
  });

  describe('create form filling (FILL_CREATE_FORM)', () => {
    function mountIndonesianCreateDom() {
      let selectedCategory = '';
      let selectedCondition = '';
      let selectedAvailability = '';
      let selectedLocation = '';
      const submittedTags: string[] = [];
      let nextClicks = 0;
      let publishClicks = 0;

      document.body.innerHTML = `
        <form id="fb-create-id">
          <label><span>Judul</span><input id="id-title" type="text" /></label>
          <label><span>Harga</span><input id="id-price" type="text" /></label>

          <label>
            <span>Kategori</span>
            <div id="id-cat-trigger" role="combobox" aria-haspopup="listbox" aria-controls="id-cat-list" tabindex="0">Pilih kategori</div>
          </label>
          <div id="id-cat-list" role="listbox" hidden>
            <div role="option">Perabotan</div>
            <div role="option">Elektronik & Komputer</div>
          </div>

          <label>
            <span>Kondisi</span>
            <div id="id-cond-trigger" role="combobox" aria-haspopup="listbox" aria-controls="id-cond-list" tabindex="0">Pilih kondisi</div>
          </label>
          <div id="id-cond-list" role="listbox" hidden>
            <div role="option">Baru</div>
            <div role="option">Bekas - Seperti Baru</div>
            <div role="option">Bekas - Baik</div>
            <div role="option">Bekas - Cukup</div>
          </div>

          <label><span>Deskripsi</span><textarea id="id-desc"></textarea></label>

          <label>
            <span>Ketersediaan</span>
            <div id="id-avail-trigger" role="combobox" aria-haspopup="listbox" aria-controls="id-avail-list" tabindex="0">Pilih</div>
          </label>
          <div id="id-avail-list" role="listbox" hidden>
            <div role="option">Tawarkan sebagai satu item</div>
            <div role="option">Tawarkan sebagai tersedia</div>
          </div>

          <label><span>Tag produk</span><input id="id-tags" type="text" /></label>
          <label><span>SKU</span><input id="id-sku" type="text" /></label>
          <label><span>Lokasi</span><input id="id-loc" type="text" aria-controls="id-loc-list" /></label>
          <div id="id-loc-list" role="listbox" hidden>
            <div role="option">Jakarta Selatan, Indonesia</div>
            <div role="option">Jakarta Pusat, Indonesia</div>
          </div>

          <div id="step-1-actions">
            <button id="btn-next" type="button">Selanjutnya</button>
          </div>
          <div id="step-2-actions" hidden>
            <button id="btn-publish" type="button">Terbitkan</button>
          </div>
        </form>
      `;

      const wireListbox = (
        triggerId: string,
        listId: string,
        onSelect: (val: string) => void,
      ) => {
        const trigger = document.getElementById(triggerId)!;
        const list = document.getElementById(listId)!;
        trigger.addEventListener('click', () => {
          list.hidden = false;
        });
        list.querySelectorAll('[role="option"]').forEach((opt) => {
          opt.addEventListener('click', () => {
            onSelect((opt.textContent ?? '').trim());
            trigger.textContent = (opt.textContent ?? '').trim();
            list.hidden = true;
          });
        });
      };

      wireListbox('id-cat-trigger', 'id-cat-list', (v) => {
        selectedCategory = v;
      });
      wireListbox('id-cond-trigger', 'id-cond-list', (v) => {
        selectedCondition = v;
      });
      wireListbox('id-avail-trigger', 'id-avail-list', (v) => {
        selectedAvailability = v;
      });

      const locInput = document.getElementById('id-loc') as HTMLInputElement;
      const locList = document.getElementById('id-loc-list')!;
      locInput.addEventListener('input', () => {
        locList.hidden = false;
      });
      locList.querySelectorAll('[role="option"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          selectedLocation = (opt.textContent ?? '').trim();
          locInput.value = selectedLocation;
          locList.hidden = true;
        });
      });

      const tagsInput = document.getElementById('id-tags') as HTMLInputElement;
      tagsInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && tagsInput.value.trim()) {
          submittedTags.push(tagsInput.value.trim());
          tagsInput.value = '';
        }
      });

      const nextBtn = document.getElementById('btn-next')!;
      const step1 = document.getElementById('step-1-actions')!;
      const step2 = document.getElementById('step-2-actions')!;
      const publishBtn = document.getElementById('btn-publish')!;

      nextBtn.addEventListener('click', () => {
        nextClicks += 1;
        step1.hidden = true;
        step2.hidden = false;
      });
      publishBtn.addEventListener('click', () => {
        publishClicks += 1;
      });

      return {
        getState: () => ({
          title: (document.getElementById('id-title') as HTMLInputElement).value,
          price: (document.getElementById('id-price') as HTMLInputElement).value,
          description: (document.getElementById('id-desc') as HTMLTextAreaElement).value,
          sku: (document.getElementById('id-sku') as HTMLInputElement).value,
          selectedCategory,
          selectedCondition,
          selectedAvailability,
          selectedLocation,
          submittedTags,
          nextClicks,
          publishClicks,
        }),
      };
    }

    it('fills Indonesian Marketplace form in dryRun mode without clicking Terbitkan', async () => {
      const mock = mountIndonesianCreateDom();
      const res = await executeFbMarketplaceAction(
        {
          kind: 'FILL_CREATE_FORM',
          draft: makeDraft(),
          dryRun: true,
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'id',
        },
        document,
      );

      expect(res).toEqual({ ok: true, outcome: 'review_ready' });
      const state = mock.getState();
      expect(state.title).toBe('Lenovo ThinkPad X1 Carbon Gen 9');
      expect(state.price).toBe('9850000');
      expect(state.selectedCategory).toBe('Elektronik & Komputer');
      expect(state.selectedCondition).toBe('Bekas - Seperti Baru');
      expect(state.selectedAvailability).toBe('Tawarkan sebagai satu item');
      expect(state.selectedLocation).toBe('Jakarta Selatan, Indonesia');
      expect(state.submittedTags).toEqual(['laptop', 'thinkpad']);
      expect(state.sku).toBe('TP-X1G9-01');
      expect(state.nextClicks).toBe(1);
      expect(state.publishClicks).toBe(0);
    });

    it('fills Indonesian Marketplace form in live mode and clicks Selanjutnya + Terbitkan', async () => {
      const mock = mountIndonesianCreateDom();
      const res = await executeFbMarketplaceAction(
        {
          kind: 'FILL_CREATE_FORM',
          draft: makeDraft(),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'id',
        },
        document,
      );

      expect(res).toEqual({ ok: true, outcome: 'published' });
      expect(mock.getState().nextClicks).toBe(1);
      expect(mock.getState().publishClicks).toBe(1);
    });

    it('fills English Marketplace form in both dryRun and live modes with native React events', async () => {
      const mountEnglishDom = () => {
        let nextClicks = 0;
        let publishClicks = 0;

        document.body.innerHTML = `
          <div>
            <label for="en-title">Title</label>
            <input id="en-title" type="text" />

            <input id="en-price" type="text" aria-label="Price" />

            <select id="en-cat" aria-label="Category">
              <option value="">Select</option>
              <option value="electronics">Electronics & Computers</option>
              <option value="furniture">Furniture</option>
            </select>

            <select id="en-cond" aria-label="Condition">
              <option value="">Select</option>
              <option value="new">New</option>
              <option value="used_like_new">Used – Like New</option>
              <option value="used_good">Used - Good</option>
            </select>

            <div id="en-desc" role="textbox" contenteditable="true" aria-label="Description"></div>
            <input id="en-loc" type="text" placeholder="Location" />

            <div role="button" id="en-next" tabindex="0">Next</div>
            <div role="button" id="en-publish" tabindex="0" hidden>Publish</div>
          </div>
        `;

        const nextBtn = document.getElementById('en-next')!;
        const publishBtn = document.getElementById('en-publish')!;
        nextBtn.addEventListener('click', () => {
          nextClicks += 1;
          nextBtn.hidden = true;
          publishBtn.hidden = false;
        });
        publishBtn.addEventListener('click', () => {
          publishClicks += 1;
        });

        return {
          getNextClicks: () => nextClicks,
          getPublishClicks: () => publishClicks,
        };
      };

      const dryMock = mountEnglishDom();
      const titleInput = document.getElementById('en-title') as HTMLInputElement;
      const titleEvents: string[] = [];
      for (const evName of ['focus', 'input', 'change', 'blur']) {
        titleInput.addEventListener(evName, () => titleEvents.push(evName));
      }

      const dryRes = await executeFbMarketplaceAction(
        {
          kind: 'FILL_CREATE_FORM',
          draft: makeDraft({
            title: 'Ergonomic Office Chair',
            price: '$149',
            category: 'Furniture',
            condition: 'USED_LIKE_NEW',
            description: 'Clean mesh back chair.',
            location: 'San Francisco',
            tags: [],
          }),
          dryRun: true,
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'en',
        },
        document,
      );

      expect(dryRes).toEqual({ ok: true, outcome: 'review_ready' });
      expect(titleInput.value).toBe('Ergonomic Office Chair');
      expect(titleEvents).toEqual(['focus', 'input', 'change', 'blur']);
      expect((document.getElementById('en-price') as HTMLInputElement).value).toBe('149');
      expect((document.getElementById('en-cat') as HTMLSelectElement).value).toBe('furniture');
      expect((document.getElementById('en-cond') as HTMLSelectElement).value).toBe(
        'used_like_new',
      );
      expect(document.getElementById('en-desc')?.textContent).toBe('Clean mesh back chair.');
      expect(dryMock.getNextClicks()).toBe(1);
      expect(dryMock.getPublishClicks()).toBe(0);

      const liveMock = mountEnglishDom();
      const liveRes = await executeFbMarketplaceAction(
        {
          kind: 'FILL_CREATE_FORM',
          draft: makeDraft({
            title: 'Ergonomic Office Chair',
            price: '149',
            category: 'Furniture',
            condition: 'USED_GOOD',
            description: 'Solid office chair.',
            location: 'San Francisco',
            tags: [],
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'en',
        },
        document,
      );

      expect(liveRes).toEqual({ ok: true, outcome: 'published' });
      expect(liveMock.getNextClicks()).toBe(1);
      expect(liveMock.getPublishClicks()).toBe(1);
    });

    it('dispatches InputEvent on setReactTextValue for contenteditable controls', () => {
      document.body.innerHTML = `<div id="ce" contenteditable="true"></div>`;
      const ce = document.getElementById('ce')!;
      const events: string[] = [];
      ce.addEventListener('focus', () => events.push('focus'));
      ce.addEventListener('input', () => events.push('input'));
      ce.addEventListener('change', () => events.push('change'));
      ce.addEventListener('blur', () => events.push('blur'));

      setReactTextValue(ce, 'Halo Marketplace');
      expect(ce.textContent).toBe('Halo Marketplace');
      expect(events).toEqual(['focus', 'input', 'change', 'blur']);
    });
  });

  describe('selling scanner, bulk renew/relist, and single updates', () => {
    function mountSellingPageDom() {
      const actionsLog: string[] = [];

      document.body.innerHTML = `
        <section data-testid="listing-list">
          <article data-testid="listing-card-1">
            <a href="/marketplace/item/1001" data-testid="listing-title">Lenovo ThinkPad X1 Carbon</a>
            <span data-testid="listing-price">Rp 9.850.000</span>
            <span data-testid="listing-status">Aktif</span>
            <button type="button" id="renew-1001">Perbarui</button>
            <button type="button" id="more-1001" aria-label="Opsi lainnya" aria-controls="menu-1001">...</button>
          </article>

          <div role="listitem" data-listing-id="1002">
            <h3><a href="/marketplace/item/1002">Kursi Kerja Ergonomis</a></h3>
            <span>Rp 1.250.000</span>
            <span>Active</span>
            <button type="button" id="renew-1002">Renew</button>
            <button type="button" id="more-1002" aria-label="More options" aria-controls="menu-1002">...</button>
          </div>

          <article data-testid="listing-card-3">
            <a href="/marketplace/item/1003">Meja Belajar Kayu</a>
            <span>Rp 750.000</span>
            <span>Terjual</span>
            <button type="button" id="more-1003" aria-label="Lainnya" aria-controls="menu-1003">...</button>
          </article>
        </section>

        <div id="menu-1001" role="menu" hidden>
          <div role="menuitem" id="relist-1001">Hapus & tawarkan ulang</div>
          <div role="menuitem" id="edit-1001">Edit tawaran</div>
          <div role="menuitem" id="sold-1001">Tandai terjual</div>
        </div>

        <div id="menu-1002" role="menu" hidden>
          <div role="menuitem" id="relist-1002">Delete & relist</div>
          <div role="menuitem" id="edit-1002">Edit listing</div>
          <div role="menuitem" id="sold-1002">Mark as sold</div>
        </div>

        <div id="menu-1003" role="menu" hidden>
          <div role="menuitem" id="avail-1003">Tandai tersedia</div>
        </div>

        <div id="confirm-dialog" role="dialog" hidden>
          <p>Yakin ingin menghapus dan menawarkan ulang?</p>
          <button type="button" id="confirm-yes">Konfirmasi</button>
        </div>

        <div id="edit-dialog" role="dialog" hidden>
          <label><span>Judul</span><input id="edit-title" type="text" value="Lenovo ThinkPad X1 Carbon" /></label>
          <label><span>Harga</span><input id="edit-price" type="text" value="9850000" /></label>
          <label><span>Deskripsi</span><textarea id="edit-desc">Original deskripsi</textarea></label>
          <button type="button" id="edit-save">Perbarui</button>
        </div>
      `;

      let pendingConfirmAction = '';

      document.getElementById('renew-1001')!.addEventListener('click', () => {
        actionsLog.push('renew:1001');
      });
      document.getElementById('renew-1002')!.addEventListener('click', () => {
        actionsLog.push('renew:1002');
      });

      const wireMenu = (moreId: string, menuId: string) => {
        const more = document.getElementById(moreId)!;
        const menu = document.getElementById(menuId)!;
        more.addEventListener('click', () => {
          document.querySelectorAll<HTMLElement>('[role="menu"]').forEach((m) => {
            m.hidden = true;
          });
          menu.hidden = false;
        });
      };
      wireMenu('more-1001', 'menu-1001');
      wireMenu('more-1002', 'menu-1002');
      wireMenu('more-1003', 'menu-1003');

      const confirmDialog = document.getElementById('confirm-dialog')!;
      document.getElementById('relist-1001')!.addEventListener('click', () => {
        pendingConfirmAction = 'relist:1001';
        document.getElementById('menu-1001')!.hidden = true;
        confirmDialog.hidden = false;
      });
      document.getElementById('relist-1002')!.addEventListener('click', () => {
        pendingConfirmAction = 'relist:1002';
        document.getElementById('menu-1002')!.hidden = true;
        confirmDialog.hidden = false;
      });
      document.getElementById('confirm-yes')!.addEventListener('click', () => {
        actionsLog.push(`confirmed:${pendingConfirmAction}`);
        confirmDialog.hidden = true;
      });

      document.getElementById('sold-1001')!.addEventListener('click', () => {
        actionsLog.push('sold:1001');
        document.getElementById('menu-1001')!.hidden = true;
      });
      document.getElementById('sold-1002')!.addEventListener('click', () => {
        actionsLog.push('sold:1002');
        document.getElementById('menu-1002')!.hidden = true;
      });
      document.getElementById('avail-1003')!.addEventListener('click', () => {
        actionsLog.push('available:1003');
        document.getElementById('menu-1003')!.hidden = true;
      });

      const editDialog = document.getElementById('edit-dialog')!;
      document.getElementById('edit-1001')!.addEventListener('click', () => {
        document.getElementById('menu-1001')!.hidden = true;
        editDialog.hidden = false;
      });
      document.getElementById('edit-save')!.addEventListener('click', () => {
        actionsLog.push('saved:1001');
        editDialog.hidden = true;
      });

      return { actionsLog };
    }

    it('scans selling listings accurately and applies case-insensitive filterQuery', async () => {
      mountSellingPageDom();

      const allRes = await executeFbMarketplaceAction(
        { kind: 'SCAN_SELLING_LISTINGS', maxScrolls: 0 },
        document,
      );
      expect(allRes.ok).toBe(true);
      expect(allRes.listings).toHaveLength(3);
      expect(allRes.listings?.[0]).toMatchObject({
        id: '1001',
        title: 'Lenovo ThinkPad X1 Carbon',
        priceText: 'Rp 9.850.000',
        statusText: 'Aktif',
        canRenew: true,
        canDeleteAndRelist: false,
      });
      expect(allRes.listings?.[1]).toMatchObject({
        id: '1002',
        title: 'Kursi Kerja Ergonomis',
        priceText: 'Rp 1.250.000',
        statusText: 'Active',
        canRenew: true,
      });

      const filteredRes = await executeFbMarketplaceAction(
        { kind: 'SCAN_SELLING_LISTINGS', filterQuery: 'kursi' },
        document,
      );
      expect(filteredRes.ok).toBe(true);
      expect(filteredRes.listings).toHaveLength(1);
      expect(filteredRes.listings?.[0]?.id).toBe('1002');
    });

    it('runs bulk RENEW up to maxCount and supports dryRun preview without clicking', async () => {
      const { actionsLog } = mountSellingPageDom();

      const dryRes = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_OR_RELIST_LISTINGS',
          mode: 'RENEW',
          maxCount: 5,
          dryRun: true,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(dryRes).toEqual({
        ok: true,
        processedCount: 2,
        processedTitles: ['Lenovo ThinkPad X1 Carbon', 'Kursi Kerja Ergonomis'],
        outcome: 'review_ready',
      });
      expect(actionsLog).toEqual([]);

      const liveRes = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_OR_RELIST_LISTINGS',
          mode: 'RENEW',
          maxCount: 1,
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(liveRes).toEqual({
        ok: true,
        processedCount: 1,
        processedTitles: ['Lenovo ThinkPad X1 Carbon'],
        outcome: 'updated',
      });
      expect(actionsLog).toEqual(['renew:1001']);
    });

    it('runs bulk DELETE_AND_RELIST via More overflow menu and confirms modal dialog', async () => {
      const { actionsLog } = mountSellingPageDom();

      const dryRes = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_OR_RELIST_LISTINGS',
          mode: 'DELETE_AND_RELIST',
          maxCount: 5,
          dryRun: true,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(dryRes).toEqual({
        ok: true,
        processedCount: 2,
        processedTitles: ['Lenovo ThinkPad X1 Carbon', 'Kursi Kerja Ergonomis'],
        outcome: 'review_ready',
      });
      expect(actionsLog).toEqual([]);

      const liveRes = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_OR_RELIST_LISTINGS',
          mode: 'DELETE_AND_RELIST',
          maxCount: 5,
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(liveRes).toEqual({
        ok: true,
        processedCount: 2,
        processedTitles: ['Lenovo ThinkPad X1 Carbon', 'Kursi Kerja Ergonomis'],
        outcome: 'updated',
      });
      expect(actionsLog).toEqual(['confirmed:relist:1001', 'confirmed:relist:1002']);
    });

    it('handles UPDATE_SINGLE_LISTING for EDIT (dryRun and live) updating only provided fields', async () => {
      const { actionsLog } = mountSellingPageDom();

      const dryEdit = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'EDIT',
            matchQuery: 'ThinkPad',
            newPrice: 'Rp 9.200.000',
            newDescription: 'Harga turun minggu ini!',
          }),
          dryRun: true,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(dryEdit).toMatchObject({
        ok: true,
        processedCount: 1,
        outcome: 'review_ready',
      });
      expect((document.getElementById('edit-title') as HTMLInputElement).value).toBe(
        'Lenovo ThinkPad X1 Carbon',
      );
      expect((document.getElementById('edit-price') as HTMLInputElement).value).toBe(
        '9200000',
      );
      expect((document.getElementById('edit-desc') as HTMLTextAreaElement).value).toBe(
        'Harga turun minggu ini!',
      );
      expect(actionsLog).toEqual([]);

      const liveEdit = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'EDIT',
            matchQuery: 'ThinkPad',
            newTitle: 'Lenovo ThinkPad X1 Carbon Promo',
            newPrice: '8990000',
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(liveEdit).toMatchObject({
        ok: true,
        processedCount: 1,
        processedTitles: ['Lenovo ThinkPad X1 Carbon Promo'],
        outcome: 'updated',
      });
      expect((document.getElementById('edit-title') as HTMLInputElement).value).toBe(
        'Lenovo ThinkPad X1 Carbon Promo',
      );
      expect((document.getElementById('edit-price') as HTMLInputElement).value).toBe(
        '8990000',
      );
      expect(actionsLog).toEqual(['saved:1001']);
    });

    it('handles UPDATE_SINGLE_LISTING for MARK_SOLD and MARK_AVAILABLE via overflow menu', async () => {
      const { actionsLog } = mountSellingPageDom();

      const soldRes = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'MARK_SOLD',
            matchQuery: 'Kursi Kerja',
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(soldRes).toMatchObject({
        ok: true,
        processedCount: 1,
        processedTitles: ['Kursi Kerja Ergonomis'],
        outcome: 'updated',
      });

      const availRes = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'MARK_AVAILABLE',
            matchQuery: 'Meja Belajar',
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );
      expect(availRes).toMatchObject({
        ok: true,
        processedCount: 1,
        processedTitles: ['Meja Belajar Kayu'],
        outcome: 'updated',
      });

      expect(actionsLog).toEqual(['sold:1002', 'available:1003']);
    });

    it('edits directly when already on an edit listing form page', async () => {
      let saved = false;
      document.body.innerHTML = `
        <form>
          <label><span>Title</span><input id="direct-title" type="text" value="Old Title" /></label>
          <label><span>Price</span><input id="direct-price" type="text" value="100" /></label>
          <button id="direct-update" type="button">Update</button>
        </form>
      `;
      document.getElementById('direct-update')!.addEventListener('click', () => {
        saved = true;
      });

      const res = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'EDIT',
            matchQuery: 'Old Title',
            newTitle: 'Updated Direct Title',
            newPrice: '250',
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );

      expect(res).toMatchObject({
        ok: true,
        processedCount: 1,
        processedTitles: ['Updated Direct Title'],
        outcome: 'updated',
      });
      expect((document.getElementById('direct-title') as HTMLInputElement).value).toBe(
        'Updated Direct Title',
      );
      expect((document.getElementById('direct-price') as HTMLInputElement).value).toBe('250');
      expect(saved).toBe(true);
    });

    it('supports Keterangan description label and scopes inline edit form separately from card Renew buttons', async () => {
      let renewClicks = 0;
      let inlineSaves = 0;
      document.body.innerHTML = `
        <section>
          <article data-testid="listing-card-1">
            <a href="/marketplace/item/2001">Kamera Mirrorless</a>
            <span>Rp 8.000.000</span>
            <span>Aktif</span>
            <button type="button" id="card-renew">Perbarui</button>
            <button type="button" id="card-edit">Edit tawaran</button>
          </article>
          <form id="inline-edit" hidden>
            <label for="inline-title">Judul</label>
            <input id="inline-title" type="text" value="Kamera Mirrorless" />
            <label for="inline-price">Harga</label>
            <input id="inline-price" type="text" value="8000000" />
            <label for="inline-desc">Keterangan</label>
            <textarea id="inline-desc"></textarea>
            <button type="button" id="inline-save">Simpan</button>
          </form>
        </section>
      `;
      document.getElementById('card-renew')!.addEventListener('click', () => {
        renewClicks += 1;
      });
      document.getElementById('card-edit')!.addEventListener('click', () => {
        document.getElementById('inline-edit')!.hidden = false;
      });
      document.getElementById('inline-save')!.addEventListener('click', () => {
        inlineSaves += 1;
      });

      const res = await executeFbMarketplaceAction(
        {
          kind: 'UPDATE_SINGLE_LISTING',
          task: makeTask({
            action: 'EDIT',
            matchQuery: 'Kamera Mirrorless',
            newPrice: '7650000',
            newDescription: 'Lensa kit 16-50mm lengkap',
          }),
          dryRun: false,
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );

      expect(res).toMatchObject({
        ok: true,
        processedCount: 1,
        outcome: 'updated',
      });
      expect((document.getElementById('inline-price') as HTMLInputElement).value).toBe(
        '7650000',
      );
      expect((document.getElementById('inline-desc') as HTMLTextAreaElement).value).toBe(
        'Lensa kit 16-50mm lengkap',
      );
      expect(renewClicks).toBe(0);
      expect(inlineSaves).toBe(1);
    });
  });

  describe('RENEW_NEXT_DIALOG_LISTING', () => {
    it('clicks Indonesian div[aria-label="Perbarui"] inside dialog, skips disabled and unchanged clicked rows, and returns skipped when exhausted', async () => {
      const clickedRows: string[] = [];
      document.body.innerHTML = `
        <div role="dialog" aria-label="Perbarui tawaran Anda">
          <div class="row">
            <span>Sepeda Gunung Polygon</span>
            <div aria-label="Perbarui" role="button" aria-disabled="true" id="btn-disabled">Perbarui</div>
          </div>
          <div class="row">
            <span>Laptop ThinkPad T480</span>
            <div aria-label="Perbarui" role="button" id="btn-1">Perbarui</div>
          </div>
          <div class="row">
            <span>Kamera Canon M50</span>
            <div aria-label="Perbarui" role="button" id="btn-2">Perbarui</div>
          </div>
        </div>
      `;

      document.getElementById('btn-disabled')!.addEventListener('click', () => {
        clickedRows.push('disabled');
      });
      document.getElementById('btn-1')!.addEventListener('click', () => {
        clickedRows.push('thinkpad');
      });
      document.getElementById('btn-2')!.addEventListener('click', () => {
        clickedRows.push('canon');
      });

      expect(findRenewDialogButtons(document).map((el) => el.id)).toEqual([
        'btn-1',
        'btn-2',
      ]);

      const first = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-a',
          dryRun: false,
        },
        document,
      );
      expect(first).toMatchObject({
        ok: true,
        outcome: 'updated',
        processedCount: 1,
        processedTitles: ['Laptop ThinkPad T480'],
      });

      // btn-1 stayed mounted and unchanged -> POS=2 fallback picks btn-2
      const second = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-a',
          dryRun: false,
        },
        document,
      );
      expect(second).toMatchObject({
        ok: true,
        outcome: 'updated',
        processedCount: 1,
        processedTitles: ['Kamera Canon M50'],
      });

      // All visible enabled buttons for this run are exhausted
      const third = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-a',
          dryRun: false,
          timeoutMs: 0,
        },
        document,
      );
      expect(third).toEqual({
        ok: true,
        outcome: 'skipped',
        processedCount: 0,
        processedTitles: [],
      });
      expect(clickedRows).toEqual(['thinkpad', 'canon']);

      // A new runId resets tracking
      const newRun = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-b',
          dryRun: false,
        },
        document,
      );
      expect(newRun).toMatchObject({
        ok: true,
        outcome: 'updated',
        processedCount: 1,
        processedTitles: ['Laptop ThinkPad T480'],
      });
    });

    it('supports English div[aria-label="Renew"] without dialog and sequential dryRun inspection without clicking', async () => {
      let clickCount = 0;
      document.body.innerHTML = `
        <main>
          <section class="card">
            <span>Monitor LG 27</span>
            <div aria-label="Renew" role="button" id="en-1">Renew</div>
          </section>
          <section class="card">
            <span>Meja Kerja Minimalis</span>
            <div aria-label="Renew" role="button" id="en-2">Renew</div>
          </section>
        </main>
      `;
      document.getElementById('en-1')!.addEventListener('click', () => {
        clickCount += 1;
      });
      document.getElementById('en-2')!.addEventListener('click', () => {
        clickCount += 1;
      });

      const dry1 = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-dry',
          dryRun: true,
          dryRunIndex: 0,
        },
        document,
      );
      const dry2 = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-dry',
          dryRun: true,
          dryRunIndex: 1,
        },
        document,
      );
      const dry3 = await executeFbMarketplaceAction(
        {
          kind: 'RENEW_NEXT_DIALOG_LISTING',
          runId: 'run-dry',
          dryRun: true,
          dryRunIndex: 2,
          timeoutMs: 0,
        },
        document,
      );

      expect(dry1).toMatchObject({
        ok: true,
        outcome: 'review_ready',
        processedCount: 1,
        processedTitles: ['Monitor LG 27'],
      });
      expect(dry2).toMatchObject({
        ok: true,
        outcome: 'review_ready',
        processedCount: 1,
        processedTitles: ['Meja Kerja Minimalis'],
      });
      expect(dry3).toEqual({
        ok: true,
        outcome: 'skipped',
        processedCount: 0,
        processedTitles: [],
      });
      expect(clickCount).toBe(0);
    });

    it('captures the published listing link by title with a first-listing fallback', async () => {
      document.body.innerHTML = `
        <section data-testid="listing-list">
          <article data-testid="listing-card-1">
            <a href="/marketplace/item/3001">Rumah Purwokerto Kota</a>
            <span>Rp 590.000.000</span>
          </article>
          <article data-testid="listing-card-2">
            <a href="/marketplace/item/3002">Rumah Banyumas</a>
            <span>Rp 450.000.000</span>
          </article>
        </section>
      `;

      const matched = await executeFbMarketplaceAction(
        {
          kind: 'CAPTURE_PUBLISHED_LINK',
          title: 'Rumah Purwokerto',
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'auto',
        },
        document,
      );
      expect(matched.ok).toBe(true);
      expect(matched.publishedUrl).toContain('/marketplace/item/3001');

      const fallback = await executeFbMarketplaceAction(
        {
          kind: 'CAPTURE_PUBLISHED_LINK',
          title: 'Judul Yang Tidak Ada',
          minDelayMs: 0,
          maxDelayMs: 0,
          languageHint: 'auto',
        },
        document,
      );
      expect(fallback.ok).toBe(true);
      expect(fallback.publishedUrl).toContain('/marketplace/item/3001');
    });

    it('scrapes FB-registered locations containing the keyword from the location autocomplete', async () => {
      document.body.innerHTML = `
        <form>
          <label><span>Lokasi</span><input id="id-loc" type="text" aria-controls="id-loc-list" /></label>
          <div id="id-loc-list" role="listbox" hidden>
            <div role="option">Bogor, Jawa Barat
Kota</div>
            <div role="option">Kabupaten Bogor, Jawa Barat</div>
            <div role="option">Kota Bogor</div>
            <div role="option">Depok, Jawa Barat</div>
          </div>
        </form>
      `;

      const locInput = document.getElementById('id-loc') as HTMLInputElement;
      const locList = document.getElementById('id-loc-list')!;
      locInput.addEventListener('input', () => {
        if (locInput.value.trim()) locList.hidden = false;
      });

      const res = await executeFbMarketplaceAction(
        { kind: 'SEARCH_LOCATIONS', query: 'bogor', minDelayMs: 0, maxDelayMs: 0 },
        document,
      );

      expect(res.ok).toBe(true);
      expect(res.locations?.map((loc) => loc.label)).toEqual([
        'Bogor, Jawa Barat',
        'Kabupaten Bogor, Jawa Barat',
        'Kota Bogor',
      ]);
      expect(res.locations?.[0].subLabel).toBe('Kota');
      // Probe keyword is cleared so the form is left clean.
      expect(locInput.value).toBe('');
    });

    it('returns an empty (but ok) result when no registered location matches the keyword', async () => {
      document.body.innerHTML = `
        <label><span>Lokasi</span><input id="id-loc2" type="text" aria-controls="id-loc-list2" /></label>
        <div id="id-loc-list2" role="listbox" hidden></div>
      `;

      const res = await executeFbMarketplaceAction(
        { kind: 'SEARCH_LOCATIONS', query: 'kotalangitfiktif', minDelayMs: 0, maxDelayMs: 0 },
        document,
      );

      expect(res.ok).toBe(true);
      expect(res.locations).toEqual([]);
      expect(res.processedCount).toBe(0);
    });

    it('reveals the location field by filling title/price/category first, then restores them', async () => {
      document.body.innerHTML = `
        <form id="form3">
          <label><span>Judul</span><input id="id-title3" type="text" /></label>
          <label><span>Harga</span><input id="id-price3" type="text" /></label>
          <label><span>Kategori</span><input id="id-cat3" type="text" /></label>
        </form>
      `;

      const probeValues: Array<{ title: string; price: string; category: string }> = [];
      // Mimics FB: the Location row only appears once the three fields are set.
      const revealLocation = () => {
        const title = document.getElementById('id-title3') as HTMLInputElement;
        const price = document.getElementById('id-price3') as HTMLInputElement;
        const category = document.getElementById('id-cat3') as HTMLInputElement;
        if (!title.value.trim() || !price.value.trim() || !category.value.trim()) return;
        if (document.getElementById('id-loc3')) return;
        probeValues.push({
          title: title.value,
          price: price.value,
          category: category.value,
        });
        const form = document.getElementById('form3')!;
        form.insertAdjacentHTML(
          'beforeend',
          `
            <label><span>Lokasi</span><input id="id-loc3" type="text" aria-controls="id-loc-list3" /></label>
            <div id="id-loc-list3" role="listbox" hidden>
              <div role="option">Bogor, Jawa Barat</div>
              <div role="option">Kota Bogor</div>
            </div>
          `,
        );
        const locInput = document.getElementById('id-loc3') as HTMLInputElement;
        const locList = document.getElementById('id-loc-list3')!;
        locInput.addEventListener('input', () => {
          if (locInput.value.trim()) locList.hidden = false;
        });
      };
      for (const id of ['id-title3', 'id-price3', 'id-cat3']) {
        document.getElementById(id)!.addEventListener('input', revealLocation);
      }

      const res = await executeFbMarketplaceAction(
        {
          kind: 'SEARCH_LOCATIONS',
          query: 'bogor',
          minDelayMs: 0,
          maxDelayMs: 0,
        },
        document,
      );

      expect(res.ok).toBe(true);
      expect(res.locations?.map((loc) => loc.label)).toEqual([
        'Bogor, Jawa Barat',
        'Kota Bogor',
      ]);
      // Short fixed probe values are used automatically.
      expect(probeValues).toEqual([
        { title: 'judul tes', price: 'Rp 900', category: 'Lain-Lain' },
      ]);
      // Throwaway prerequisites are cleared so the user's form is untouched.
      expect((document.getElementById('id-title3') as HTMLInputElement).value).toBe('');
      expect((document.getElementById('id-price3') as HTMLInputElement).value).toBe('');
      expect((document.getElementById('id-cat3') as HTMLInputElement).value).toBe('');
      expect((document.getElementById('id-loc3') as HTMLInputElement).value).toBe('');
    });

    it('mimics the recorded macro on unlabeled fields: types title/price, picks Lain-lain, then reads role-less suggestions', async () => {
      document.body.innerHTML = `
        <div id="create-root">
          <input id="rec-title" type="text" />
          <input id="rec-price" type="text" inputmode="numeric" />
          <div id="rec-cat" role="combobox" aria-label="Kategori" tabindex="0">Pilih kategori</div>
          <div id="rec-cat-menu" hidden>
            <div role="button">Lain-lain</div>
            <div role="button">Rumah</div>
          </div>
        </div>
      `;

      const catControl = document.getElementById('rec-cat')!;
      catControl.addEventListener('click', () => {
        document.getElementById('rec-cat-menu')!.hidden = false;
      });
      document
        .querySelector('#rec-cat-menu [role="button"]')!
        .addEventListener('click', () => {
          // FB only mounts the Location field after a category is chosen.
          if (document.getElementById('rec-loc')) return;
          document.getElementById('create-root')!.insertAdjacentHTML(
            'beforeend',
            `
              <input id="rec-loc" type="text" />
              <div id="rec-loc-menu" hidden>
                <div>Ajibarang Kulonadm · Ajibarang Kulon, Central Java · 6.354 orang</div>
                <div>Ajibarang, Jawa Tengah, IndonesiaKota</div>
                <div>Purwokerto, Jawa Tengah, IndonesiaKota</div>
              </div>
            `,
          );
          const loc = document.getElementById('rec-loc') as HTMLInputElement;
          const menu = document.getElementById('rec-loc-menu')!;
          loc.addEventListener('input', () => {
            if (loc.value.trim()) menu.hidden = false;
          });
        });

      const res = await executeFbMarketplaceAction(
        { kind: 'SEARCH_LOCATIONS', query: 'ajibarang', minDelayMs: 0, maxDelayMs: 0 },
        document,
      );

      expect(res.ok).toBe(true);
      expect(res.locations?.map((loc) => loc.label)).toEqual([
        'Ajibarang Kulon, Central Java',
        'Ajibarang, Jawa Tengah, Indonesia',
      ]);
      expect(res.locations?.[0].subLabel).toContain('Ajibarang Kulonadm');
      expect(res.locations?.[1].subLabel).toBe('Kota');
      // Probe values are cleared again.
      expect((document.getElementById('rec-title') as HTMLInputElement).value).toBe('');
      expect((document.getElementById('rec-price') as HTMLInputElement).value).toBe('');
      expect((document.getElementById('rec-loc') as HTMLInputElement).value).toBe('');
    });

    it('reports a helpful error when the location field never appears', async () => {
      document.body.innerHTML = `
        <label><span>Judul</span><input id="id-title4" type="text" /></label>
        <label><span>Harga</span><input id="id-price4" type="text" /></label>
      `;

      const res = await executeFbMarketplaceAction(
        { kind: 'SEARCH_LOCATIONS', query: 'bogor', minDelayMs: 0, maxDelayMs: 0 },
        document,
      );

      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Judul, Harga, dan Kategori/);
    });
  });
});
