import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundController } from '../../src/background/service-worker';
import { createContentMessageHandler } from '../../src/content/index';
import {
  DEFAULT_FB_AGENT_SETTINGS,
  DEFAULT_FB_LISTING_DRAFTS,
  FB_MARKETPLACE_URLS,
  type FbMarketplaceContentResponse,
  type FbPhotoPayload,
} from '../../src/shared/fb-marketplace';
import {
  bulkAddFbListings,
  bulkAddFbUpdateTasks,
  clearAllFbStorage,
  clearCompletedFbUpdateTasks,
  createFbListing,
  createFbUpdateTask,
  deleteFbListing,
  deleteFbUpdateTask,
  getFbAgentSettings,
  getFbListing,
  getFbUpdateTask,
  listFbListings,
  listFbUpdateTasks,
  resetFbAgentSettings,
  seedFbMarketplaceIfEmpty,
  updateFbAgentSettings,
  updateFbListing,
  updateFbUpdateTask,
} from '../../src/shared/fb-storage';
import {
  clearAllPhotos,
  deletePhotoPayload,
  fileToPhotoPayload,
  getPhotoPayload,
  getPhotoPayloads,
  savePhotoPayload,
} from '../../src/shared/media-store';

describe('shared/fb-storage', () => {
  beforeEach(async () => {
    await clearAllFbStorage();
  });

  it('seeds Indonesian starter drafts and default settings once without overwriting user data', async () => {
    const firstSeed = await seedFbMarketplaceIfEmpty();
    expect(firstSeed).toBe(true);

    const listings = await listFbListings();
    expect(listings).toHaveLength(DEFAULT_FB_LISTING_DRAFTS.length);
    expect(listings.map((item) => item.id)).toEqual(
      DEFAULT_FB_LISTING_DRAFTS.map((item) => item.id),
    );
    expect(await listFbUpdateTasks()).toEqual([]);

    const settings = await getFbAgentSettings();
    expect(settings).toEqual(DEFAULT_FB_AGENT_SETTINGS);
    expect(settings.dryRun).toBe(true);
    expect(settings.languageHint).toBe('auto');

    await createFbListing({
      title: 'Meja Belajar Kayu Jati',
      price: '750000',
      category: 'Perabotan',
    });

    const secondSeed = await seedFbMarketplaceIfEmpty();
    expect(secondSeed).toBe(false);
    expect(await listFbListings()).toHaveLength(DEFAULT_FB_LISTING_DRAFTS.length + 1);
  });

  it('does not overwrite existing user listings if seedFbMarketplaceIfEmpty runs after manual creation', async () => {
    await createFbListing({
      title: 'Sepeda Lipat 20 Inci',
      price: '1600000',
      category: 'Olahraga',
    });

    const seeded = await seedFbMarketplaceIfEmpty();
    expect(seeded).toBe(false);
    const listings = await listFbListings();
    expect(listings).toHaveLength(1);
    expect(listings[0].title).toBe('Sepeda Lipat 20 Inci');
  });

  it('supports listings CRUD, optional field clearing, validation, and clone isolation', async () => {
    await expect(
      createFbListing({ title: '   ', price: '100000', category: 'Lainnya' }),
    ).rejects.toThrow('Listing title cannot be empty.');

    const created = await createFbListing({
      title: '  iPhone 13 128GB Garansi Resmi  ',
      price: ' 8500000 ',
      category: ' Elektronik ',
      condition: 'USED_LIKE_NEW',
      description: 'Mulus terawat, baterai 92%.',
      location: ' Jakarta Pusat ',
      tags: [' iphone ', '', 'apple'],
      sku: ' IP13-128 ',
      availability: 'SINGLE',
      photoIds: ['photo-1'],
    });

    expect(created.title).toBe('iPhone 13 128GB Garansi Resmi');
    expect(created.price).toBe('8500000');
    expect(created.category).toBe('Elektronik');
    expect(created.location).toBe('Jakarta Pusat');
    expect(created.tags).toEqual(['iphone', 'apple']);
    expect(created.sku).toBe('IP13-128');
    expect(created.status).toBe('pending');

    // Mutate returned copy and ensure stored data is unaffected
    created.title = 'Mutated Outside';
    created.tags.push('hacked');
    const fetched = await getFbListing(created.id);
    expect(fetched?.title).toBe('iPhone 13 128GB Garansi Resmi');
    expect(fetched?.tags).toEqual(['iphone', 'apple']);

    const updated = await updateFbListing(created.id, {
      price: '8200000',
      status: 'failed',
      lastError: 'Network timeout',
      sku: '',
    });
    expect(updated?.price).toBe('8200000');
    expect(updated?.status).toBe('failed');
    expect(updated?.lastError).toBe('Network timeout');
    expect(updated?.sku).toBeUndefined();

    // Clear lastError explicitly on retry
    const retried = await updateFbListing(created.id, {
      status: 'published',
      lastError: undefined,
      postedAt: 1700001234567,
    });
    expect(retried?.status).toBe('published');
    expect(retried?.lastError).toBeUndefined();
    expect(retried?.postedAt).toBe(1700001234567);

    expect(await updateFbListing('missing-id', { price: '1' })).toBeNull();
    expect(await deleteFbListing(created.id)).toBe(true);
    expect(await deleteFbListing(created.id)).toBe(false);
    expect(await getFbListing(created.id)).toBeNull();
  });

  it('supports bulkAddFbListings and serializes concurrent listing writes', async () => {
    const bulk = await bulkAddFbListings([
      { title: 'Item A', price: '100000', category: 'Umum' },
      { title: 'Item B', price: '200000', category: 'Umum' },
    ]);
    expect(bulk).toHaveLength(2);
    expect(bulk.map((item) => item.title)).toEqual(['Item A', 'Item B']);
    expect(await bulkAddFbListings([])).toEqual([]);

    await Promise.all([
      createFbListing({ title: 'Concurrent 1', price: '10000', category: 'Umum' }),
      createFbListing({ title: 'Concurrent 2', price: '20000', category: 'Umum' }),
      createFbListing({ title: 'Concurrent 3', price: '30000', category: 'Umum' }),
    ]);

    const all = await listFbListings();
    expect(all).toHaveLength(5);
    expect(all.slice(2).map((item) => item.title)).toEqual([
      'Concurrent 1',
      'Concurrent 2',
      'Concurrent 3',
    ]);
  });

  it('supports update tasks CRUD, bulk add, and clearCompletedFbUpdateTasks', async () => {
    const t1 = await createFbUpdateTask({
      action: 'EDIT',
      matchQuery: 'ThinkPad X1',
      newPrice: '9500000',
      newTitle: 'Lenovo ThinkPad X1 Carbon Turun Harga',
    });
    expect(t1.status).toBe('pending');
    expect(t1.newPrice).toBe('9500000');

    const fetched = await getFbUpdateTask(t1.id);
    expect(fetched?.matchQuery).toBe('ThinkPad X1');

    const updated = await updateFbUpdateTask(t1.id, {
      status: 'updated',
      executedAt: 1700009999000,
    });
    expect(updated?.status).toBe('updated');
    expect(updated?.executedAt).toBe(1700009999000);
    expect(await updateFbUpdateTask('missing-task', { status: 'failed' })).toBeNull();

    const bulk = await bulkAddFbUpdateTasks([
      { action: 'RENEW', matchQuery: '', status: 'review_ready' },
      { action: 'DELETE_AND_RELIST', matchQuery: 'Kursi', status: 'skipped' },
      { action: 'MARK_SOLD', matchQuery: 'Mouse', status: 'pending' },
      { action: 'MARK_AVAILABLE', matchQuery: 'Keyboard', status: 'running' },
      { action: 'EDIT', matchQuery: 'Monitor', status: 'failed', lastError: 'Not found' },
    ]);
    expect(bulk).toHaveLength(5);
    expect(await bulkAddFbUpdateTasks([])).toEqual([]);

    const removed = await clearCompletedFbUpdateTasks();
    expect(removed).toBe(3);

    const remaining = await listFbUpdateTasks();
    expect(remaining.map((task) => task.status)).toEqual([
      'pending',
      'running',
      'failed',
    ]);

    expect(await deleteFbUpdateTask(remaining[0].id)).toBe(true);
    expect(await deleteFbUpdateTask('missing-task')).toBe(false);
    expect(await listFbUpdateTasks()).toHaveLength(2);
  });

  it('persists partial agent settings updates and resets back to defaults', async () => {
    expect(await getFbAgentSettings()).toEqual(DEFAULT_FB_AGENT_SETTINGS);

    const updated = await updateFbAgentSettings({
      dryRun: false,
      maxActionsPerRun: 10,
      languageHint: 'id',
    });
    expect(updated).toEqual({
      ...DEFAULT_FB_AGENT_SETTINGS,
      dryRun: false,
      maxActionsPerRun: 10,
      languageHint: 'id',
    });
    expect(await getFbAgentSettings()).toEqual(updated);

    const reset = await resetFbAgentSettings();
    expect(reset).toEqual(DEFAULT_FB_AGENT_SETTINGS);
    expect(await getFbAgentSettings()).toEqual(DEFAULT_FB_AGENT_SETTINGS);
  });
});

describe('shared/media-store', () => {
  beforeEach(async () => {
    await clearAllPhotos();
  });

  it('saves, retrieves, lists in order, deletes, and clears photo payloads', async () => {
    // "Hello!" in base64 is "SGVsbG8h" (6 bytes)
    const p1: FbPhotoPayload = {
      id: 'photo-a',
      name: 'depan.jpg',
      mimeType: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h',
    };
    // "Hi" in base64 is "SGk=" (2 bytes)
    const p2: FbPhotoPayload = {
      id: 'photo-b',
      name: 'samping.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,SGk=',
    };

    const ref1 = await savePhotoPayload(p1);
    const ref2 = await savePhotoPayload(p2);

    expect(ref1).toEqual({
      id: 'photo-a',
      name: 'depan.jpg',
      mimeType: 'image/jpeg',
      size: 6,
    });
    expect(ref2.size).toBe(2);

    const loaded1 = await getPhotoPayload('photo-a');
    expect(loaded1).toEqual(p1);
    expect(await getPhotoPayload('does-not-exist')).toBeNull();

    // Mutate returned payload and verify store keeps original
    if (loaded1) {
      loaded1.name = 'tampered.jpg';
    }
    expect((await getPhotoPayload('photo-a'))?.name).toBe('depan.jpg');

    const batch = await getPhotoPayloads(['photo-b', 'missing', 'photo-a']);
    expect(batch.map((item) => item.id)).toEqual(['photo-b', 'photo-a']);
    expect(await getPhotoPayloads([])).toEqual([]);

    await deletePhotoPayload('photo-a');
    expect(await getPhotoPayload('photo-a')).toBeNull();
    expect(await getPhotoPayload('photo-b')).not.toBeNull();

    await clearAllPhotos();
    expect(await getPhotoPayload('photo-b')).toBeNull();
  });

  it('rejects empty photo ids and converts File objects via fileToPhotoPayload', async () => {
    await expect(
      savePhotoPayload({
        id: '   ',
        name: 'bad.jpg',
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,AA==',
      }),
    ).rejects.toThrow('Photo payload id cannot be empty.');

    const file = new File(['sample-image-bytes'], 'produk.webp', {
      type: 'image/webp',
    });
    const payload = await fileToPhotoPayload(file);
    expect(payload.id).toMatch(/^photo-/);
    expect(payload.name).toBe('produk.webp');
    expect(payload.mimeType).toBe('image/webp');
    expect(payload.dataUrl.startsWith('data:image/webp;base64,')).toBe(true);

    const ref = await savePhotoPayload(payload);
    expect(ref.size).toBe('sample-image-bytes'.length);
  });
});

describe('EXEC_FB_MARKETPLACE runtime hook', () => {
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;

  afterEach(() => {
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('routes EXEC_FB_MARKETPLACE from service-worker to frameId 0 and executes content guard handler', async () => {
    const contentHandler = createContentMessageHandler();
    const sendMessage = vi.fn().mockImplementation(async (_tabId: number, msg: unknown) => {
      if (msg && typeof msg === 'object' && (msg as { type?: string }).type === 'PING') {
        return { ok: true };
      }
      return new Promise<FbMarketplaceContentResponse>((resolve) => {
        contentHandler(
          msg as Parameters<typeof contentHandler>[0],
          {} as chrome.runtime.MessageSender,
          (response) => resolve(response as FbMarketplaceContentResponse),
        );
      });
    });

    (globalThis as { chrome?: unknown }).chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([
          {
            id: 42,
            windowId: 1,
            url: FB_MARKETPLACE_URLS.CREATE_ITEM,
            title: 'Marketplace',
            active: true,
          },
        ]),
        get: vi.fn().mockResolvedValue({
          id: 42,
          windowId: 1,
          url: FB_MARKETPLACE_URLS.CREATE_ITEM,
          title: 'Marketplace',
          active: true,
        }),
        sendMessage,
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
        onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      scripting: {
        executeScript: vi.fn().mockResolvedValue([]),
      },
      runtime: {
        sendMessage: vi.fn().mockResolvedValue(undefined),
      },
    };

    const controller = createBackgroundController();
    try {
      const response = await controller.handleMessage({
        type: 'EXEC_FB_MARKETPLACE',
        action: { kind: 'CHECK_PAGE_GUARD' },
      });

      expect(response.ok).toBe(true);
      expect(response.data).toEqual({
        ok: true,
        guard: {
          blocked: true,
          reason: 'wrong_site',
          message: 'Tab aktif bukan halaman Facebook Marketplace.',
          currentUrl: window.location.href,
        },
      });
      expect(sendMessage).toHaveBeenLastCalledWith(
        42,
        {
          type: 'EXEC_FB_MARKETPLACE',
          action: { kind: 'CHECK_PAGE_GUARD' },
        },
        { frameId: 0 },
      );
    } finally {
      controller.dispose();
    }
  });
});
