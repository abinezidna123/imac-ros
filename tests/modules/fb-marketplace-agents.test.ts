import { describe, expect, it, vi } from 'vitest';
import { parseIim } from '../../src/engine/parser';
import {
  exportListingToIim,
  exportRenewLoopToIim,
  FbMarketplacePosterAgent,
  FbMarketplaceUpdaterAgent,
  parseListingsCsv,
  parseUpdateTasksCsv,
  type FbAgentLogEntry,
  type FbAgentProgress,
  type FbAgentSettings,
  type FbDetectedListing,
  type FbListingUpdateTask,
  type FbMarketplaceContentAction,
  type FbMarketplaceContentResponse,
  type FbMarketplaceHostAdapter,
  type FbMarketplaceListingDraft,
  type FbPhotoPayload,
} from '../../src/modules/fb-marketplace';
import {
  DEFAULT_FB_AGENT_SETTINGS,
  DEFAULT_FB_LISTING_DRAFTS,
  FB_MARKETPLACE_URLS,
} from '../../src/shared/fb-marketplace';
import type {
  FbListingUpdatePatch,
  FbUpdateTaskUpdatePatch,
} from '../../src/shared/fb-storage';

interface MockHostContext {
  adapter: FbMarketplaceHostAdapter;
  navigatedUrls: string[];
  actions: FbMarketplaceContentAction[];
  logs: FbAgentLogEntry[];
  progressEvents: FbAgentProgress[];
}

function createMockHost(
  actionHandler: (
    action: FbMarketplaceContentAction,
    callIndex: number,
  ) => Promise<FbMarketplaceContentResponse> | FbMarketplaceContentResponse,
  photoMap: Record<string, FbPhotoPayload> = {},
): MockHostContext {
  const navigatedUrls: string[] = [];
  const actions: FbMarketplaceContentAction[] = [];
  const logs: FbAgentLogEntry[] = [];
  const progressEvents: FbAgentProgress[] = [];

  const adapter: FbMarketplaceHostAdapter = {
    navigate: vi.fn(async (url: string) => {
      navigatedUrls.push(url);
    }),
    execAction: vi.fn(async (action: FbMarketplaceContentAction) => {
      actions.push(action);
      return actionHandler(action, actions.length);
    }),
    loadPhotoPayloads: vi.fn(async (photoIds: string[]) =>
      photoIds
        .map((id) => photoMap[id])
        .filter((p): p is FbPhotoPayload => Boolean(p)),
    ),
    onLog: vi.fn((entry: FbAgentLogEntry) => {
      logs.push(entry);
    }),
    onProgress: vi.fn((progress: FbAgentProgress) => {
      progressEvents.push(progress);
    }),
  };

  return { adapter, navigatedUrls, actions, logs, progressEvents };
}

function makeDraft(
  overrides: Partial<FbMarketplaceListingDraft> = {},
): FbMarketplaceListingDraft {
  const base = DEFAULT_FB_LISTING_DRAFTS[0];
  return {
    ...base,
    id: overrides.id ?? 'draft-1',
    title: overrides.title ?? 'Laptop Kerja Mulus',
    photoIds: overrides.photoIds ?? [],
    tags: overrides.tags ?? ['laptop'],
    status: overrides.status ?? 'pending',
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<FbListingUpdateTask> = {},
): FbListingUpdateTask {
  return {
    id: overrides.id ?? 'task-1',
    action: overrides.action ?? 'EDIT',
    matchQuery: overrides.matchQuery ?? 'Laptop Kerja',
    status: overrides.status ?? 'pending',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeSettings(
  overrides: Partial<FbAgentSettings> = {},
): FbAgentSettings {
  return {
    ...DEFAULT_FB_AGENT_SETTINGS,
    minActionDelayMs: 10,
    maxActionDelayMs: 20,
    betweenListingsDelaySec: 0,
    maxActionsPerRun: 20,
    dryRun: true,
    ...overrides,
  };
}

describe('FbMarketplacePosterAgent', () => {
  it('runs dryRun posting, uploads photos, omits photoIds in FILL_CREATE_FORM, and marks review_ready', async () => {
    const photoPayload: FbPhotoPayload = {
      id: 'ph-1',
      name: 'front.jpg',
      mimeType: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,AA==',
    };
    const host = createMockHost(
      (action) => {
        if (action.kind === 'CHECK_PAGE_GUARD') {
          return {
            ok: true,
            guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM },
          };
        }
        if (action.kind === 'UPLOAD_PHOTOS') {
          return { ok: true, uploadedCount: action.photos.length };
        }
        if (action.kind === 'FILL_CREATE_FORM') {
          return { ok: true, outcome: 'review_ready' };
        }
        return { ok: false, error: 'unexpected' };
      },
      { 'ph-1': photoPayload },
    );

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const updates: Array<{ id: string; patch: FbListingUpdatePatch }> = [];
    const drafts: FbMarketplaceListingDraft[] = [
      makeDraft({ id: 'd-pending', title: 'Item 1', photoIds: ['ph-1'], status: 'pending' }),
      makeDraft({ id: 'd-done', title: 'Already Done', status: 'published' }),
    ];

    const result = await agent.run(drafts, makeSettings({ dryRun: true }), {
      createUrl: 'http://localhost:4000/create',
      onDraftUpdated: (id, patch) => {
        updates.push({ id, patch });
      },
    });

    expect(host.navigatedUrls).toEqual(['http://localhost:4000/create']);
    expect(host.actions.map((a) => a.kind)).toEqual([
      'CHECK_PAGE_GUARD',
      'UPLOAD_PHOTOS',
      'FILL_CREATE_FORM',
    ]);
    const fillAction = host.actions[2];
    expect(fillAction.kind).toBe('FILL_CREATE_FORM');
    if (fillAction.kind === 'FILL_CREATE_FORM') {
      expect('photoIds' in fillAction.draft).toBe(false);
      expect(fillAction.dryRun).toBe(true);
    }

    expect(updates).toEqual([
      { id: 'd-pending', patch: { status: 'posting', lastError: undefined } },
      { id: 'd-pending', patch: { status: 'review_ready', lastError: undefined } },
    ]);
    expect(result).toMatchObject({
      mode: 'posting',
      status: 'completed',
      currentIndex: 1,
      totalItems: 1,
      succeeded: 1,
      failed: 0,
      skipped: 0,
    });
  });

  it('marks drafts published with postedAt when dryRun is false', async () => {
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM },
        };
      }
      if (action.kind === 'FILL_CREATE_FORM') {
        return { ok: true, outcome: 'published' };
      }
      return { ok: false };
    });

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const updates: Array<{ id: string; patch: FbListingUpdatePatch }> = [];
    const draft = makeDraft({ id: 'd-live', status: 'failed', lastError: 'old error' });

    const progress = await agent.run(
      [draft],
      makeSettings({ dryRun: false }),
      {
        onDraftUpdated: (id, patch) => {
          updates.push({ id, patch });
        },
      },
    );

    expect(host.navigatedUrls).toEqual([FB_MARKETPLACE_URLS.CREATE_ITEM]);
    expect(updates[0]).toEqual({
      id: 'd-live',
      patch: { status: 'posting', lastError: undefined },
    });
    expect(updates[1].id).toBe('d-live');
    expect(updates[1].patch.status).toBe('published');
    expect(typeof updates[1].patch.postedAt).toBe('number');
    expect(progress.status).toBe('completed');
    expect(progress.succeeded).toBe(1);
  });

  it('transitions to guard_paused on blocked guard and re-checks on resume() until unblocked', async () => {
    let guardCalls = 0;
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        guardCalls += 1;
        if (guardCalls <= 2) {
          return {
            ok: true,
            guard: {
              blocked: true,
              reason: guardCalls === 1 ? 'login' : 'captcha',
              message: 'Verify you are human',
              currentUrl: 'https://www.facebook.com/checkpoint/',
            },
          };
        }
        return {
          ok: true,
          guard: {
            blocked: false,
            currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM,
          },
        };
      }
      if (action.kind === 'FILL_CREATE_FORM') {
        return { ok: true, outcome: 'review_ready' };
      }
      return { ok: false };
    });

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const seenReasons: Array<FbAgentProgress['guardReason']> = [];
    (host.adapter.onProgress as ReturnType<typeof vi.fn>).mockImplementation(
      (p: FbAgentProgress) => {
        host.progressEvents.push(p);
        if (p.status === 'guard_paused') {
          seenReasons.push(p.guardReason);
          queueMicrotask(() => agent.resume());
        }
      },
    );

    const progress = await agent.run([makeDraft()], makeSettings());

    expect(seenReasons).toEqual(['login', 'captcha']);
    expect(guardCalls).toBe(3);
    expect(
      host.logs.some(
        (entry) => entry.level === 'warn' && entry.message.includes('Resume'),
      ),
    ).toBe(true);
    expect(progress.status).toBe('completed');
    expect(progress.guardReason).toBeUndefined();
    expect(progress.succeeded).toBe(1);
  });

  it('supports manual pause() -> resume() and stop() while guard_paused without stranding draft in posting', async () => {
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        if (host.navigatedUrls.length === 1) {
          return {
            ok: true,
            guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM },
          };
        }
        return {
          ok: true,
          guard: {
            blocked: true,
            reason: 'wrong_site',
            currentUrl: 'https://example.com',
          },
        };
      }
      return { ok: true, outcome: 'review_ready' };
    });

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const updates: Array<{ id: string; patch: FbListingUpdatePatch }> = [];

    (host.adapter.onProgress as ReturnType<typeof vi.fn>).mockImplementation(
      (p: FbAgentProgress) => {
        host.progressEvents.push(p);
        if (p.status === 'guard_paused') {
          queueMicrotask(() => agent.stop());
        }
      },
    );

    const progress = await agent.run(
      [
        makeDraft({ id: 'd-1', title: 'First' }),
        makeDraft({ id: 'd-2', title: 'Second', status: 'pending' }),
      ],
      makeSettings({ betweenListingsDelaySec: 0 }),
      {
        onDraftUpdated: (id, patch) => {
          updates.push({ id, patch });
          if (id === 'd-1' && patch.status === 'review_ready') {
            agent.pause();
            expect(agent.getProgress().status).toBe('paused');
            setTimeout(() => agent.resume(), 15);
          }
        },
      },
    );

    expect(progress.status).toBe('stopped');
    expect(progress.succeeded).toBe(1);
    expect(updates.at(-1)).toEqual({ id: 'd-2', patch: { status: 'pending' } });
  });

  it('stops cleanly mid-batch during interruptible cooldown', async () => {
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM },
        };
      }
      return { ok: true, outcome: 'review_ready' };
    });

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const updates: Array<{ id: string; patch: FbListingUpdatePatch }> = [];

    const runPromise = agent.run(
      [makeDraft({ id: 'd-1', title: 'First' }), makeDraft({ id: 'd-2', title: 'Second' })],
      makeSettings({ betweenListingsDelaySec: 5 }),
      {
        onDraftUpdated: (id, patch) => {
          updates.push({ id, patch });
          if (id === 'd-1' && patch.status === 'review_ready') {
            setTimeout(() => agent.stop(), 25);
          }
        },
      },
    );

    const progress = await runPromise;
    expect(progress.status).toBe('stopped');
    expect(progress.succeeded).toBe(1);
    expect(updates.some((u) => u.id === 'd-2')).toBe(false);
  });

  it('isolates per-draft errors and enforces maxActionsPerRun cap', async () => {
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.CREATE_ITEM },
        };
      }
      if (action.kind === 'FILL_CREATE_FORM') {
        if (action.draft.id === 'd-1') {
          return { ok: false, error: 'Title input missing' };
        }
        return { ok: true, outcome: 'review_ready' };
      }
      return { ok: false };
    });

    const agent = new FbMarketplacePosterAgent(host.adapter);
    const updates: Array<{ id: string; patch: FbListingUpdatePatch }> = [];

    const progress = await agent.run(
      [
        makeDraft({ id: 'd-1', title: 'Broken Draft' }),
        makeDraft({ id: 'd-2', title: 'Valid Draft' }),
        makeDraft({ id: 'd-3', title: 'Capped Out Draft' }),
      ],
      makeSettings({ maxActionsPerRun: 2 }),
      {
        onDraftUpdated: (id, patch) => {
          updates.push({ id, patch });
        },
      },
    );

    expect(progress).toMatchObject({
      status: 'completed',
      totalItems: 2,
      succeeded: 1,
      failed: 1,
    });
    expect(updates).toContainEqual({
      id: 'd-1',
      patch: { status: 'failed', lastError: 'Title input missing' },
    });
    expect(updates).toContainEqual({
      id: 'd-2',
      patch: { status: 'review_ready', lastError: undefined },
    });
    expect(updates.some((u) => u.id === 'd-3')).toBe(false);
  });
});

describe('FbMarketplaceUpdaterAgent', () => {
  it('scans selling listings and throws a descriptive error if page guard is blocked', async () => {
    const detected: FbDetectedListing[] = [
      {
        id: 'lst-1',
        title: 'ThinkPad X1',
        priceText: 'Rp9.850.000',
        statusText: 'Active',
        canRenew: true,
        canDeleteAndRelist: false,
        listingUrl: 'https://www.facebook.com/marketplace/item/123/',
      },
    ];

    const hostOk = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.SELLING },
        };
      }
      if (action.kind === 'SCAN_SELLING_LISTINGS') {
        return { ok: true, listings: detected };
      }
      return { ok: false };
    });

    const updaterOk = new FbMarketplaceUpdaterAgent(hostOk.adapter);
    const items = await updaterOk.scanSellingListings({
      sellingUrl: 'http://localhost:4000/selling',
      filterQuery: 'ThinkPad',
      maxScrolls: 3,
    });
    expect(hostOk.navigatedUrls).toEqual(['http://localhost:4000/selling']);
    expect(items).toEqual(detected);
    expect(
      hostOk.logs.some((log) => log.message.includes('1 selling listing')),
    ).toBe(true);

    const hostBlocked = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: {
            blocked: true,
            reason: 'login',
            message: 'Sign in required',
            currentUrl: 'https://www.facebook.com/login',
          },
        };
      }
      return { ok: false };
    });
    const updaterBlocked = new FbMarketplaceUpdaterAgent(hostBlocked.adapter);
    await expect(updaterBlocked.scanSellingListings()).rejects.toThrow(
      /blocked by login.*Sign in required/i,
    );
  });

  it('runs bulk RENEW & DELETE_AND_RELIST with guard recovery, maxActionsPerRun cap, and title logs', async () => {
    let guardCalls = 0;
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        guardCalls += 1;
        if (guardCalls === 1) {
          return {
            ok: true,
            guard: {
              blocked: true,
              reason: 'checkpoint',
              currentUrl: 'https://www.facebook.com/checkpoint/',
            },
          };
        }
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.SELLING },
        };
      }
      if (action.kind === 'RENEW_OR_RELIST_LISTINGS') {
        return {
          ok: true,
          processedCount: 2,
          processedTitles: ['Listing Alpha', 'Listing Beta'],
        };
      }
      return { ok: false };
    });

    const updater = new FbMarketplaceUpdaterAgent(host.adapter);
    (host.adapter.onProgress as ReturnType<typeof vi.fn>).mockImplementation(
      (p: FbAgentProgress) => {
        host.progressEvents.push(p);
        if (p.status === 'guard_paused') {
          queueMicrotask(() => updater.resume());
        }
      },
    );

    const renewProgress = await updater.runBulkAction(
      {
        mode: 'RENEW',
        maxCount: 15,
        filterQuery: 'Alpha',
        sellingUrl: 'http://localhost:4000/selling',
      },
      makeSettings({ maxActionsPerRun: 5, dryRun: false }),
    );

    expect(guardCalls).toBe(2);
    expect(renewProgress).toMatchObject({
      mode: 'updating',
      status: 'completed',
      succeeded: 2,
    });
    const renewAction = host.actions.find(
      (a) => a.kind === 'RENEW_OR_RELIST_LISTINGS',
    );
    expect(renewAction).toMatchObject({
      kind: 'RENEW_OR_RELIST_LISTINGS',
      mode: 'RENEW',
      maxCount: 5,
      filterQuery: 'Alpha',
    });
    expect(host.logs.some((l) => l.message.includes('Listing Alpha'))).toBe(
      true,
    );
    expect(host.logs.some((l) => l.message.includes('Listing Beta'))).toBe(
      true,
    );

    const relistProgress = await updater.runBulkAction(
      { mode: 'DELETE_AND_RELIST', maxCount: 2 },
      makeSettings({ maxActionsPerRun: 10 }),
    );
    expect(relistProgress.status).toBe('completed');
    const relistAction = host.actions
      .filter((a) => a.kind === 'RENEW_OR_RELIST_LISTINGS')
      .at(-1);
    expect(relistAction).toMatchObject({
      mode: 'DELETE_AND_RELIST',
      maxCount: 2,
    });
  });

  it('executes EDIT, MARK_SOLD, MARK_AVAILABLE tasks with guard recovery, dryRun review_ready, and error isolation', async () => {
    let guardCalls = 0;
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        guardCalls += 1;
        if (guardCalls === 1) {
          return {
            ok: true,
            guard: {
              blocked: true,
              reason: 'checkpoint',
              currentUrl: 'https://www.facebook.com/checkpoint/',
            },
          };
        }
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.SELLING },
        };
      }
      if (action.kind === 'UPDATE_SINGLE_LISTING') {
        if (action.task.id === 't-fail') {
          return { ok: false, error: 'Listing not found' };
        }
        if (action.task.action === 'MARK_AVAILABLE') {
          return { ok: true, outcome: 'skipped' };
        }
        return { ok: true, outcome: action.dryRun ? 'review_ready' : 'updated' };
      }
      return { ok: false };
    });

    const updater = new FbMarketplaceUpdaterAgent(host.adapter);
    (host.adapter.onProgress as ReturnType<typeof vi.fn>).mockImplementation(
      (p: FbAgentProgress) => {
        host.progressEvents.push(p);
        if (p.status === 'guard_paused') {
          queueMicrotask(() => updater.resume());
        }
      },
    );

    const taskUpdates: Array<{ id: string; patch: FbUpdateTaskUpdatePatch }> = [];
    const tasks: FbListingUpdateTask[] = [
      makeTask({
        id: 't-edit',
        action: 'EDIT',
        matchQuery: 'ThinkPad',
        newPrice: '9200000',
        listingUrl: 'https://www.facebook.com/marketplace/item/1',
      }),
      makeTask({ id: 't-sold', action: 'MARK_SOLD', matchQuery: 'Kursi' }),
      makeTask({
        id: 't-avail',
        action: 'MARK_AVAILABLE',
        matchQuery: 'Meja',
        status: 'failed',
      }),
      makeTask({ id: 't-fail', action: 'EDIT', matchQuery: 'Missing' }),
      makeTask({
        id: 't-already-done',
        action: 'MARK_SOLD',
        matchQuery: 'Ignored',
        status: 'updated',
      }),
    ];

    const progress = await updater.runTasks(
      tasks,
      makeSettings({ dryRun: false }),
      {
        sellingUrl: 'http://localhost:4000/selling',
        onTaskUpdated: (id, patch) => {
          taskUpdates.push({ id, patch });
        },
      },
    );

    expect(guardCalls).toBe(5);
    expect(host.navigatedUrls).toEqual([
      'https://www.facebook.com/marketplace/item/1',
      'http://localhost:4000/selling',
      'http://localhost:4000/selling',
      'http://localhost:4000/selling',
    ]);
    expect(progress).toMatchObject({
      mode: 'updating',
      status: 'completed',
      totalItems: 4,
      succeeded: 2,
      failed: 1,
      skipped: 1,
    });
    expect(taskUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 't-edit',
          patch: expect.objectContaining({ status: 'updated' }),
        }),
        expect.objectContaining({
          id: 't-sold',
          patch: expect.objectContaining({ status: 'updated' }),
        }),
        expect.objectContaining({
          id: 't-avail',
          patch: expect.objectContaining({ status: 'skipped' }),
        }),
        expect.objectContaining({
          id: 't-fail',
          patch: { status: 'failed', lastError: 'Listing not found' },
        }),
      ]),
    );
    expect(taskUpdates.some((u) => u.id === 't-already-done')).toBe(false);

    const dryRunUpdates: Array<{ id: string; patch: FbUpdateTaskUpdatePatch }> = [];
    const dryRunProgress = await updater.runTasks(
      [makeTask({ id: 't-dry', action: 'EDIT', matchQuery: 'Monitor' })],
      makeSettings({ dryRun: true }),
      {
        onTaskUpdated: (id, patch) => {
          dryRunUpdates.push({ id, patch });
        },
      },
    );
    expect(dryRunProgress.status).toBe('completed');
    expect(dryRunUpdates).toContainEqual({
      id: 't-dry',
      patch: expect.objectContaining({ status: 'review_ready' }),
    });
  });
});

describe('CSV import & IIM export helpers', () => {
  it('parseListingsCsv supports English & Indonesian headers, condition/availability normalization, and row error isolation', () => {
    const enCsv = [
      'Title,Price,Category,Condition,Description,Location,Tags,SKU,Availability',
      '"Monitor 24""",1500000,Electronics,Like New,"IPS 75Hz",Jakarta,"monitor, ips | lcd",MON-24,in stock',
      ',500000,Misc,New,Missing title,Bandung,,SKU-BAD,single',
      'Keyboard Mechanical,,Electronics,Fair,Missing price,Surabaya,,,',
    ].join('\n');

    const enResult = parseListingsCsv(enCsv);
    expect(enResult.errors).toHaveLength(2);
    expect(enResult.items).toEqual([
      {
        title: 'Monitor 24"',
        price: '1500000',
        category: 'Electronics',
        condition: 'USED_LIKE_NEW',
        description: 'IPS 75Hz',
        location: 'Jakarta',
        tags: ['monitor', 'ips', 'lcd'],
        sku: 'MON-24',
        availability: 'IN_STOCK',
      },
    ]);

    const idCsv = [
      'judul;harga;kategori;kondisi;deskripsi;lokasi;tag;ketersediaan',
      'Sepeda Lipat;2100000;Olahraga;baru;Masih mulus;Bandung;"sepeda,lipat";banyak',
      'Meja Kayu;750000;Perabotan;seperti baru;Kayu jati;Depok;meja;tunggal',
      'Mouse Gaming;150000;Elektronik;baik;Normal jaya;Bekasi;mouse;tersedia',
      'Rak Buku;100000;Perabotan;cukup;Lecet pemakaian;Bogor;rak;single',
    ].join('\n');

    const idResult = parseListingsCsv(idCsv);
    expect(idResult.errors).toEqual([]);
    expect(idResult.items.map((item) => item.condition)).toEqual([
      'NEW',
      'USED_LIKE_NEW',
      'USED_GOOD',
      'USED_FAIR',
    ]);
    expect(idResult.items.map((item) => item.availability)).toEqual([
      'IN_STOCK',
      'SINGLE',
      'IN_STOCK',
      'SINGLE',
    ]);
    expect(idResult.items[0].tags).toEqual(['sepeda', 'lipat']);
    expect(parseListingsCsv('')).toEqual({ items: [], errors: [] });
  });

  it('parseUpdateTasksCsv supports English & Indonesian action and column aliases with row-level errors', () => {
    const csv = [
      'aksi,match_query,listing_url,judul_baru,harga_baru,deskripsi_baru',
      'PERBARUI,ThinkPad X1,,,,',
      'HAPUS_TAWARKAN_ULANG,,https://www.facebook.com/marketplace/item/99,,,',
      'ubah,Kursi Kerja,,Kursi Kerja Baru,1100000,"Diskon akhir pekan"',
      'TERJUAL,Mouse Logitech,,,,',
      'MARK_AVAILABLE,Keyboard Mekanik,,,,',
      'INVALID_ACTION,Anything,,,,',
      'EDIT,,,,,',
    ].join('\n');

    const result = parseUpdateTasksCsv(csv);
    expect(result.errors).toHaveLength(2);
    expect(result.items).toEqual([
      { action: 'RENEW', matchQuery: 'ThinkPad X1' },
      {
        action: 'DELETE_AND_RELIST',
        matchQuery: '',
        listingUrl: 'https://www.facebook.com/marketplace/item/99',
      },
      {
        action: 'EDIT',
        matchQuery: 'Kursi Kerja',
        newTitle: 'Kursi Kerja Baru',
        newPrice: '1100000',
        newDescription: 'Diskon akhir pekan',
      },
      { action: 'MARK_SOLD', matchQuery: 'Mouse Logitech' },
      { action: 'MARK_AVAILABLE', matchQuery: 'Keyboard Mekanik' },
    ]);

    const enCsv = [
      'action,match,url,new_title,new_price,new_description',
      'RELIST,Desk Lamp,https://www.facebook.com/marketplace/item/55,,,',
      'MARK_SOLD,Router,,,,',
    ].join('\n');
    const enResult = parseUpdateTasksCsv(enCsv);
    expect(enResult.errors).toEqual([]);
    expect(enResult.items).toEqual([
      {
        action: 'DELETE_AND_RELIST',
        matchQuery: 'Desk Lamp',
        listingUrl: 'https://www.facebook.com/marketplace/item/55',
      },
      { action: 'MARK_SOLD', matchQuery: 'Router' },
    ]);
  });

  it('exportListingToIim generates valid .iim script with <SP>/<BR> encoding passing parseIim() with 0 errors', () => {
    const draft = makeDraft({
      ...DEFAULT_FB_LISTING_DRAFTS[0],
      title: 'Monitor 24" IPS Gaming',
      description: 'Line 1\nLine 2 with "quotes"\tTabbed',
      location: 'Jakarta Selatan',
      photoIds: ['p-1', 'p-2'],
    });

    const script = exportListingToIim(draft);
    expect(script).toContain('VERSION BUILD=');
    expect(script).toContain('TAB T=1');
    expect(script).toContain(`URL GOTO=${FB_MARKETPLACE_URLS.CREATE_ITEM}`);
    expect(script).toContain('<SP>');
    expect(script).toContain('WAIT SECONDS=');

    const parsed = parseIim(script);
    expect(parsed.errors).toEqual([]);

    const tagCommands = parsed.commands.filter((cmd) => cmd.type === 'TAG');
    expect(tagCommands.length).toBeGreaterThanOrEqual(4);
    expect(tagCommands.map((cmd) => cmd.params.CONTENT)).toEqual([
      'Monitor 24" IPS Gaming',
      draft.price,
      'Line 1\nLine 2 with "quotes"\tTabbed',
      'Jakarta Selatan',
    ]);

    const minimalDraft = makeDraft({
      title: 'Minimal Item',
      price: '50000',
      category: '',
      description: '',
      location: '',
      tags: [],
      sku: undefined,
      photoIds: [],
    });
    expect(parseIim(exportListingToIim(minimalDraft)).errors).toEqual([]);
  });

  it('exportRenewLoopToIim generates valid .iim script for reload loops x clicksPerLoop passing parseIim()', () => {
    const script = exportRenewLoopToIim(2, 3, 20);
    expect(script).toContain('SET !ERRORIGNORE YES');
    expect(script).toContain('SET !TIMEOUT_STEP 3');
    expect(script).toContain(`URL GOTO=${FB_MARKETPLACE_URLS.RENEW_LISTINGS}`);

    const parsed = parseIim(script);
    expect(parsed.errors).toEqual([]);

    const gotos = parsed.commands.filter((cmd) => cmd.type === 'URL');
    expect(gotos).toHaveLength(2);

    const renewTags = parsed.commands.filter(
      (cmd) => cmd.type === 'TAG' && cmd.params.ATTR === 'ARIA-LABEL:Perbarui',
    );
    expect(renewTags).toHaveLength(40);

    const waits = parsed.commands.filter((cmd) => cmd.type === 'WAIT');
    expect(waits.every((cmd) => cmd.params.SECONDS === '3')).toBe(true);
  });
});

describe('FbMarketplaceUpdaterAgent.runRenewDialogLoop', () => {
  it('reloads renew_listings loopCount times with forceReload, defaults clicksPerLoop to 20, and supports guard recovery', async () => {
    let guardCalls = 0;
    let renewStep = 0;
    const navigateCalls: Array<{
      url: string;
      options?: { forceReload?: boolean };
    }> = [];
    const actions: FbMarketplaceContentAction[] = [];

    const host = createMockHost((action) => {
      actions.push(action);
      if (action.kind === 'CHECK_PAGE_GUARD') {
        guardCalls += 1;
        return guardCalls === 1
          ? {
              ok: true,
              guard: {
                blocked: true,
                reason: 'checkpoint',
                currentUrl: 'https://www.facebook.com/checkpoint/',
              },
            }
          : {
              ok: true,
              guard: {
                blocked: false,
                currentUrl: FB_MARKETPLACE_URLS.RENEW_LISTINGS,
              },
            };
      }
      if (action.kind === 'RENEW_NEXT_DIALOG_LISTING') {
        renewStep += 1;
        return {
          ok: true,
          outcome: 'updated',
          processedCount: 1,
          processedTitles: [`Listing #${renewStep}`],
        };
      }
      return { ok: false, error: 'unexpected action' };
    });

    host.adapter.navigate = vi.fn(
      async (
        url: string,
        _timeoutPageSec?: number,
        options?: { forceReload?: boolean },
      ) => {
        navigateCalls.push({ url, options });
      },
    );

    const agent = new FbMarketplaceUpdaterAgent(host.adapter);
    const runPromise = agent.runRenewDialogLoop(
      { loopCount: 2, delaySec: 0, timeoutStepMs: 0, dryRun: false },
      makeSettings({ maxActionsPerRun: 5 }),
    );

    await vi.waitFor(() => {
      expect(agent.getProgress().status).toBe('guard_paused');
    });
    agent.resume();

    const finalProgress = await runPromise;
    expect(navigateCalls).toEqual([
      { url: FB_MARKETPLACE_URLS.RENEW_LISTINGS, options: { forceReload: true } },
      { url: FB_MARKETPLACE_URLS.RENEW_LISTINGS, options: { forceReload: true } },
    ]);

    const renewActions = actions.filter(
      (a): a is Extract<FbMarketplaceContentAction, { kind: 'RENEW_NEXT_DIALOG_LISTING' }> =>
        a.kind === 'RENEW_NEXT_DIALOG_LISTING',
    );
    expect(renewActions).toHaveLength(40);
    expect(new Set(renewActions.map((a) => a.runId)).size).toBe(2);

    expect(finalProgress).toMatchObject({
      mode: 'updating',
      status: 'completed',
      currentIndex: 40,
      totalItems: 40,
      succeeded: 40,
      failed: 0,
      skipped: 0,
    });
  });

  it('reloads next loop when page runs out mid-loop, and stops remaining reloads when a fresh reload has 0 buttons', async () => {
    let reloads = 0;
    let clicksInLoop = 0;
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.RENEW_LISTINGS },
        };
      }
      if (action.kind === 'RENEW_NEXT_DIALOG_LISTING') {
        clicksInLoop += 1;
        // Loop 1 has 2 buttons, Loop 2 has 0 buttons
        if (reloads === 1 && clicksInLoop <= 2) {
          return {
            ok: true,
            outcome: 'updated',
            processedCount: 1,
            processedTitles: [`Produk ${clicksInLoop}`],
          };
        }
        return {
          ok: true,
          outcome: 'skipped',
          processedCount: 0,
          processedTitles: [],
        };
      }
      return { ok: false, error: 'unexpected action' };
    });

    host.adapter.navigate = vi.fn(async (url: string) => {
      host.navigatedUrls.push(url);
      reloads += 1;
      clicksInLoop = 0;
    });

    const agent = new FbMarketplaceUpdaterAgent(host.adapter);
    const finalProgress = await agent.runRenewDialogLoop({
      loopCount: 5,
      clicksPerLoop: 20,
      delaySec: 0,
      timeoutStepMs: 0,
    });

    expect(reloads).toBe(2);
    expect(finalProgress).toMatchObject({
      status: 'completed',
      totalItems: 100,
      succeeded: 2,
      skipped: 1,
      failed: 0,
    });
  });

  it('stops promptly when stop() is called mid-loop', async () => {
    let agent!: FbMarketplaceUpdaterAgent;
    let step = 0;
    const host = createMockHost((action) => {
      if (action.kind === 'CHECK_PAGE_GUARD') {
        return {
          ok: true,
          guard: { blocked: false, currentUrl: FB_MARKETPLACE_URLS.RENEW_LISTINGS },
        };
      }
      if (action.kind === 'RENEW_NEXT_DIALOG_LISTING') {
        step += 1;
        if (step === 2) {
          agent.stop();
        }
        return {
          ok: true,
          outcome: 'updated',
          processedCount: 1,
          processedTitles: [`Produk ${step}`],
        };
      }
      return { ok: false, error: 'unexpected action' };
    });

    agent = new FbMarketplaceUpdaterAgent(host.adapter);
    const finalProgress = await agent.runRenewDialogLoop({
      loopCount: 3,
      clicksPerLoop: 20,
      delaySec: 0,
      timeoutStepMs: 0,
    });

    expect(step).toBe(2);
    expect(finalProgress.status).toBe('stopped');
  });
});
