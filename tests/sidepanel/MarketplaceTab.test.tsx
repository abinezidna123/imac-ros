import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FbMarketplacePosterAgent,
  FbMarketplaceUpdaterAgent,
  exportListingToIim,
} from '../../src/modules/fb-marketplace';
import {
  DEFAULT_FB_AGENT_SETTINGS,
  FB_MARKETPLACE_URLS,
  type FbMarketplaceContentResponse,
} from '../../src/shared/fb-marketplace';
import {
  clearAllFbStorage,
  getFbAgentSettings,
  listFbListings,
  listFbUpdateTasks,
} from '../../src/shared/fb-storage';
import { clearAllPhotos, savePhotoPayload } from '../../src/shared/media-store';
import { clearAllStorage, listMacros } from '../../src/shared/storage';
import type { RuntimeMessage } from '../../src/shared/types';
import { App } from '../../src/sidepanel/App';
import { createFbMarketplaceHostAdapter } from '../../src/sidepanel/fb-adapter';

describe('FB Marketplace Side Panel (Market Tab)', () => {
  beforeEach(async () => {
    await clearAllStorage();
    await clearAllFbStorage();
    await clearAllPhotos();
    document.documentElement.className = '';
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('switches to Market tab in App and shows seeded Indonesian starter drafts', async () => {
    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));

    expect(
      await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Kursi Kerja Ergonomis Mesh/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: 'Agen Posting' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('creates a new listing draft with photo attachment and deletes it cleanly', async () => {
    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));

    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('button', { name: 'Tambah Listing' }));

    fireEvent.change(screen.getByLabelText('Judul'), {
      target: { value: 'Kamera Sony A6400 Kit 16-50mm' },
    });
    fireEvent.change(screen.getByLabelText('Harga (Rp)'), {
      target: { value: '10500000' },
    });
    fireEvent.change(screen.getByLabelText('Lokasi'), {
      target: { value: 'Surabaya' },
    });
    fireEvent.change(screen.getByLabelText('Tag (dipisah koma)'), {
      target: { value: 'kamera, sony, mirrorless' },
    });
    fireEvent.change(screen.getByLabelText('Deskripsi'), {
      target: { value: 'Shutter count rendah, mulus lengkap dus.' },
    });

    const photoInput = screen.getByLabelText(/Lampirkan Foto/i);
    const fakePhoto = new File(['fake-jpg'], 'sony-a6400.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(photoInput, { target: { files: [fakePhoto] } });

    expect(await screen.findByAltText('sony-a6400.jpg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Listing' }));

    expect(
      await screen.findByText('Kamera Sony A6400 Kit 16-50mm'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 foto')).toBeInTheDocument();

    await waitFor(async () => {
      const saved = await listFbListings();
      expect(saved.some((d) => d.title === 'Kamera Sony A6400 Kit 16-50mm')).toBe(
        true,
      );
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Hapus Kamera Sony A6400 Kit 16-50mm',
      }),
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Kamera Sony A6400 Kit 16-50mm'),
      ).not.toBeInTheDocument();
    });
  });

  it('exports a draft to .iim macro, saves it to My Macros, and displays it in Play tab', async () => {
    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));

    const draftTitle = 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB/512GB Mulus';
    await screen.findByText(draftTitle);

    fireEvent.click(
      screen.getByRole('button', { name: `Ekspor ke .iim ${draftTitle}` }),
    );

    expect(
      await screen.findByText(/disimpan ke My Macros/i),
    ).toBeInTheDocument();

    const listings = await listFbListings();
    const expectedContent = exportListingToIim(listings[0]);

    let exportedName = '';
    await waitFor(async () => {
      const macros = await listMacros();
      const exported = macros.find((m) => m.name.startsWith('FB_Lenovo_'));
      expect(exported).toBeDefined();
      expect(exported?.folderId).toBe('folder-my-macros');
      expect(exported?.content).toBe(expectedContent);
      exportedName = exported!.name;
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Play' }));
    expect(screen.getAllByText(exportedName).length).toBeGreaterThanOrEqual(1);
  });

  it('switches to Perbarui Listing, adds an EDIT price update task, and persists it in the queue', async () => {
    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('tab', { name: 'Perbarui Listing' }));

    expect(screen.getByText('Aksi Cepat Listing Saya')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Jenis Aksi'), {
      target: { value: 'EDIT' },
    });
    fireEvent.change(screen.getByLabelText('Kata Kunci Target'), {
      target: { value: 'ThinkPad X1' },
    });
    fireEvent.change(screen.getByLabelText('Harga Baru'), {
      target: { value: '9300000' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tambah Tugas' }));

    expect(await screen.findByText('ThinkPad X1')).toBeInTheDocument();
    expect(screen.getByText(/Harga: Rp 9300000/)).toBeInTheDocument();

    await waitFor(async () => {
      const tasks = await listFbUpdateTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].action).toBe('EDIT');
      expect(tasks[0].matchQuery).toBe('ThinkPad X1');
      expect(tasks[0].newPrice).toBe('9300000');
    });
  });

  it('toggles Dry-Run and persists FbAgentSettings across both inline and footer switches', async () => {
    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    const inlineToggle = screen.getByRole('switch', {
      name: 'Mode Dry-Run (Review dulu)',
    });
    expect(inlineToggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(inlineToggle);

    await waitFor(async () => {
      expect(inlineToggle).toHaveAttribute('aria-checked', 'false');
      const stored = await getFbAgentSettings();
      expect(stored.dryRun).toBe(false);
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Pengaturan Keamanan & Jeda/i }),
    );

    const footerDryRun = screen.getByRole('switch', {
      name: /Dry-Run \(Review sebelum Publish\/Update\)/i,
    });
    expect(footerDryRun).toHaveAttribute('aria-checked', 'false');

    fireEvent.change(screen.getByLabelText('Bahasa UI FB'), {
      target: { value: 'id' },
    });
    fireEvent.click(footerDryRun);

    await waitFor(async () => {
      const stored = await getFbAgentSettings();
      expect(stored.dryRun).toBe(true);
      expect(stored.languageHint).toBe('id');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset Default' }));

    await waitFor(async () => {
      expect(await getFbAgentSettings()).toEqual(DEFAULT_FB_AGENT_SETTINGS);
    });
  });

  it('displays Guard Pause Banner on guard_paused and invokes resume/stop on active agent', async () => {
    const resumeSpy = vi
      .spyOn(FbMarketplacePosterAgent.prototype, 'resume')
      .mockImplementation(function (this: FbMarketplacePosterAgent) {
        // Trigger progress update through adapter captured in instance
        const adapter = (this as unknown as {
          adapter: { onProgress: (p: unknown) => void };
        }).adapter;
        adapter.onProgress({
          mode: 'posting',
          status: 'running',
          currentIndex: 1,
          totalItems: 2,
          currentLabel: 'Lenovo ThinkPad',
          succeeded: 0,
          failed: 0,
          skipped: 0,
        });
      });

    vi.spyOn(FbMarketplacePosterAgent.prototype, 'run').mockImplementation(
      async function (this: FbMarketplacePosterAgent) {
        const adapter = (this as unknown as {
          adapter: { onProgress: (p: unknown) => void };
        }).adapter;
        const guardProgress = {
          mode: 'posting' as const,
          status: 'guard_paused' as const,
          currentIndex: 1,
          totalItems: 2,
          currentLabel: 'Lenovo ThinkPad',
          succeeded: 0,
          failed: 0,
          skipped: 0,
          guardReason: 'captcha' as const,
        };
        adapter.onProgress(guardProgress);
        return guardProgress;
      },
    );

    const stopSpy = vi.spyOn(FbMarketplacePosterAgent.prototype, 'stop');

    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('button', { name: 'Mulai Posting' }));

    const guardBanner = await screen.findByRole('alert');
    expect(guardBanner).toHaveTextContent(/Agen Dijeda: CAPTCHA/i);

    fireEvent.click(within(guardBanner).getByRole('button', { name: 'Lanjutkan' }));
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.queryByText(/Agen Dijeda: CAPTCHA/i)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('edits an existing draft, imports listings CSV with error count, and imports update CSV', async () => {
    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));

    const thinkpadTitle = 'Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB/512GB Mulus';
    await screen.findByText(thinkpadTitle);

    fireEvent.click(screen.getByRole('button', { name: `Edit ${thinkpadTitle}` }));
    fireEvent.change(screen.getByLabelText('Harga (Rp)'), {
      target: { value: '9500000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    expect(await screen.findByText('Rp 9.500.000')).toBeInTheDocument();

    const csvInput = screen.getByLabelText('Impor file CSV listing');
    const listingCsv = new File(
      [
        'title,price,category,condition,location\n' +
          'Monitor Dell 27 Inci,3200000,Elektronik,USED_GOOD,Jakarta Barat\n' +
          ',100000,Elektronik,NEW,Bandung',
      ],
      'listings.csv',
      { type: 'text/csv' },
    );
    fireEvent.change(csvInput, { target: { files: [listingCsv] } });

    expect(await screen.findByText('Monitor Dell 27 Inci')).toBeInTheDocument();
    expect(await screen.findByText(/1 baris error/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Perbarui Listing' }));
    const updateCsvInput = screen.getByLabelText('Impor CSV pembaruan listing');
    const updateCsv = new File(
      [
        'action,matchQuery,newPrice\n' +
          'RENEW,Monitor Dell,\n' +
          'EDIT,Kursi Kerja,1150000',
      ],
      'updates.csv',
      { type: 'text/csv' },
    );
    fireEvent.change(updateCsvInput, { target: { files: [updateCsv] } });

    expect(await screen.findByText('Monitor Dell')).toBeInTheDocument();
    expect(screen.getByText('Kursi Kerja')).toBeInTheDocument();
  });

  it('renders detected listings from scanSellingListings with quick queue actions', async () => {
    vi.spyOn(
      FbMarketplaceUpdaterAgent.prototype,
      'scanSellingListings',
    ).mockResolvedValue([
      {
        id: 'det-1',
        title: 'Meja Kantor Minimalis',
        priceText: 'Rp 650.000',
        statusText: 'Aktif',
        canRenew: true,
        canDeleteAndRelist: true,
        listingUrl: 'https://www.facebook.com/marketplace/item/12345',
      },
    ]);

    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('tab', { name: 'Perbarui Listing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pindai Listing' }));

    expect(await screen.findByText('Meja Kantor Minimalis')).toBeInTheDocument();
    expect(screen.getByText('Bisa Renew')).toBeInTheDocument();
    expect(screen.getByText('Bisa Relist')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Antrekan Renew' }));

    await waitFor(async () => {
      const tasks = await listFbUpdateTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].action).toBe('RENEW');
      expect(tasks[0].matchQuery).toBe('Meja Kantor Minimalis');
    });
  });

  it('opens tutorial.html#fb-marketplace when clicking Panduan button in Market tab', async () => {
    const createMock = vi.fn(async () => ({ id: 101 }));
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://ext-id-123/${path}`,
      },
      tabs: {
        create: createMock,
      },
    });

    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('button', { name: /Panduan FB Marketplace/i }));

    await waitFor(() => {
      expect(createMock).toHaveBeenCalledWith({
        url: 'chrome-extension://ext-id-123/tutorial.html#fb-marketplace',
      });
    });
  });

  it('runs Perbarui Cepat (Loop) with reload loopCount, default 20 clicksPerLoop, delay, and exports .iim macro', async () => {
    const loopSpy = vi
      .spyOn(FbMarketplaceUpdaterAgent.prototype, 'runRenewDialogLoop')
      .mockResolvedValue({
        mode: 'updating',
        status: 'completed',
        currentIndex: 200,
        totalItems: 200,
        currentLabel: 'Loop 10/10 · Klik 20/20',
        succeeded: 200,
        failed: 0,
        skipped: 0,
      });

    render(<App />);
    await screen.findByText('Demos');
    fireEvent.click(screen.getByRole('tab', { name: 'Market' }));
    await screen.findByText(/Lenovo ThinkPad X1 Carbon Gen 9/i);

    fireEvent.click(screen.getByRole('tab', { name: 'Perbarui Listing' }));

    expect(screen.getByText('Perbarui Cepat (Loop)')).toBeInTheDocument();
    expect(screen.getByLabelText('Klik / Loop')).toHaveValue(20);

    fireEvent.click(screen.getByRole('button', { name: '10x' }));
    fireEvent.change(screen.getByLabelText('Jeda (detik)'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Simulasi/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Play Loop' }));

    await waitFor(() => {
      expect(loopSpy).toHaveBeenCalledWith(
        { loopCount: 10, clicksPerLoop: 20, delaySec: 5, dryRun: true },
        expect.objectContaining({ maxActionsPerRun: 20 }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Simpan \.iim/i }));

    expect(
      await screen.findByText(/FB_Renew_Loop_10x\.iim.*disimpan ke My Macros/i),
    ).toBeInTheDocument();

    await waitFor(async () => {
      const macros = await listMacros();
      const exported = macros.find((m) => m.name === 'FB_Renew_Loop_10x.iim');
      expect(exported).toBeDefined();
      expect(exported?.content).toContain(FB_MARKETPLACE_URLS.RENEW_LISTINGS);
      expect(exported?.content).toContain('WAIT SECONDS=5');
      expect(exported?.content).toContain('Loop 10/10');
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Play' }));
    expect(screen.getAllByText('FB_Renew_Loop_10x.iim').length).toBeGreaterThanOrEqual(1);
  });
});

describe('fb-adapter', () => {
  beforeEach(async () => {
    await clearAllPhotos();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('forwards navigate, execAction, photo payloads, and callbacks cleanly', async () => {
    await savePhotoPayload({
      id: 'photo-test-1',
      name: 'depan.jpg',
      mimeType: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8=',
    });

    const sent: RuntimeMessage[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: vi.fn(async (msg: RuntimeMessage) => {
          sent.push(msg);
          if (msg.type === 'EXEC_FB_MARKETPLACE') {
            const payload: FbMarketplaceContentResponse = {
              ok: true,
              guard: {
                blocked: false,
                currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM,
              },
            };
            return { ok: true, data: payload };
          }
          return { ok: true };
        }),
      },
    });

    const onLog = vi.fn();
    const onProgress = vi.fn();
    const adapter = createFbMarketplaceHostAdapter({ onLog, onProgress });

    await adapter.navigate(FB_MARKETPLACE_URLS.CREATE_ITEM, 45);
    const res = await adapter.execAction({ kind: 'CHECK_PAGE_GUARD' });
    const photos = await adapter.loadPhotoPayloads(['photo-test-1']);

    expect(res.ok).toBe(true);
    expect(res.guard?.blocked).toBe(false);
    expect(photos).toHaveLength(1);
    expect(photos[0].name).toBe('depan.jpg');
    expect(sent.map((m) => m.type)).toEqual([
      'URL_GOTO',
      'EXEC_FB_MARKETPLACE',
    ]);
  });

  it('returns structured failure from execAction and throws from navigate when runtime fails', async () => {
    const adapter = createFbMarketplaceHostAdapter({
      onLog: vi.fn(),
      onProgress: vi.fn(),
    });

    await expect(
      adapter.navigate(FB_MARKETPLACE_URLS.SELLING),
    ).rejects.toThrow(/unavailable/i);

    const res = await adapter.execAction({ kind: 'CHECK_PAGE_GUARD' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/unavailable/i);
  });

  it('preserves active guard pages and rewrites Facebook URLs to active local mock origin when resolveLocalOrGuardNavigation is enabled', async () => {
    const sent: RuntimeMessage[] = [];
    let currentTabUrl = 'http://127.0.0.1:41234/checkpoint';
    let guardBlocked = true;

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: vi.fn(async (msg: RuntimeMessage) => {
          sent.push(msg);
          if (msg.type === 'GET_ACTIVE_TAB') {
            return { ok: true, data: { id: 1, url: currentTabUrl, title: 'Mock', windowId: 1 } };
          }
          if (msg.type === 'EXEC_FB_MARKETPLACE' && msg.action.kind === 'CHECK_PAGE_GUARD') {
            return {
              ok: true,
              data: guardBlocked
                ? {
                    ok: true,
                    guard: {
                      blocked: true,
                      reason: 'checkpoint',
                      currentUrl: currentTabUrl,
                    },
                  }
                : {
                    ok: true,
                    guard: {
                      blocked: false,
                      currentUrl: currentTabUrl,
                    },
                  },
            };
          }
          return { ok: true };
        }),
      },
    });

    const adapter = createFbMarketplaceHostAdapter({
      onLog: vi.fn(),
      onProgress: vi.fn(),
      resolveLocalOrGuardNavigation: true,
    });

    // 1. On /checkpoint, navigate() must NOT navigate away via URL_GOTO.
    await adapter.navigate(FB_MARKETPLACE_URLS.CREATE_ITEM);
    expect(sent.some((m) => m.type === 'URL_GOTO')).toBe(false);

    // 2. On local /marketplace/you/selling, navigating to CREATE_ITEM rewrites to local origin.
    sent.length = 0;
    currentTabUrl = 'http://127.0.0.1:41234/marketplace/you/selling';
    guardBlocked = false;
    await adapter.navigate(FB_MARKETPLACE_URLS.CREATE_ITEM);
    expect(sent).toContainEqual({
      type: 'URL_GOTO',
      url: 'http://127.0.0.1:41234/marketplace/create/item',
      timeoutPageSec: undefined,
    });

    // 3. On local /marketplace/selling/renew_listings, navigate with forceReload sends NAV_REFRESH;
    //    when on another page, forceReload navigates via URL_GOTO.
    sent.length = 0;
    currentTabUrl =
      'http://127.0.0.1:41234/marketplace/selling/renew_listings/?is_routable_dialog=true';
    await adapter.navigate(FB_MARKETPLACE_URLS.RENEW_LISTINGS, undefined, {
      forceReload: true,
    });
    expect(sent.some((m) => m.type === 'NAV_REFRESH')).toBe(true);
    expect(sent.some((m) => m.type === 'URL_GOTO')).toBe(false);

    sent.length = 0;
    currentTabUrl = 'http://127.0.0.1:41234/marketplace/you/selling';
    await adapter.navigate(FB_MARKETPLACE_URLS.RENEW_LISTINGS, undefined, {
      forceReload: true,
    });
    expect(sent).toContainEqual({
      type: 'URL_GOTO',
      url: 'http://127.0.0.1:41234/marketplace/selling/renew_listings/?is_routable_dialog=true',
      timeoutPageSec: undefined,
    });
  });
});
