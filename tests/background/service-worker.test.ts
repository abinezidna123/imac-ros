import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBackgroundController,
  initializeBackgroundServiceWorker,
  type BackgroundController,
} from '../../src/background/service-worker';
import {
  buildDownloadUrl,
  isInjectableUrl,
} from '../../src/background/tab-utils';

interface MockChromeApi {
  sidePanel: {
    setPanelBehavior: ReturnType<typeof vi.fn>;
  };
  runtime: {
    id: string;
    onInstalled: { addListener: ReturnType<typeof vi.fn> };
    onMessage: { addListener: ReturnType<typeof vi.fn> };
    sendMessage: ReturnType<typeof vi.fn>;
  };
  tabs: {
    query: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
    goBack: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    captureVisibleTab: ReturnType<typeof vi.fn>;
    onUpdated: {
      addListener: ReturnType<typeof vi.fn>;
      removeListener: ReturnType<typeof vi.fn>;
    };
    onRemoved: {
      addListener: ReturnType<typeof vi.fn>;
      removeListener: ReturnType<typeof vi.fn>;
    };
  };
  scripting: {
    executeScript: ReturnType<typeof vi.fn>;
  };
  downloads: {
    download: ReturnType<typeof vi.fn>;
  };
}

function createMockChrome() {
  const updatedListeners = new Set<
    (tabId: number, changeInfo: { status?: string }, tab: chrome.tabs.Tab) => void
  >();
  const removedListeners = new Set<(tabId: number) => void>();
  const installedListeners: Array<() => void> = [];
  const messageListeners: Array<
    (
      msg: unknown,
      sender: chrome.runtime.MessageSender,
      sendResponse: (res: unknown) => void,
    ) => boolean
  > = [];

  const mock: MockChromeApi = {
    sidePanel: {
      setPanelBehavior: vi.fn().mockResolvedValue(undefined),
    },
    runtime: {
      id: 'test-ext-id',
      onInstalled: {
        addListener: vi.fn((fn: () => void) => installedListeners.push(fn)),
      },
      onMessage: {
        addListener: vi.fn((fn) => messageListeners.push(fn)),
      },
      sendMessage: vi.fn().mockResolvedValue(undefined),
    },
    tabs: {
      query: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue({
        id: 10,
        windowId: 1,
        index: 0,
        url: 'https://example.com',
        title: 'Example',
        active: true,
      }),
      update: vi.fn().mockImplementation(async (tabId: number, props: { url?: string }) => ({
        id: tabId,
        windowId: 1,
        index: 0,
        url: props.url ?? 'https://example.com',
        title: 'Updated',
        active: true,
      })),
      create: vi.fn().mockResolvedValue({
        id: 22,
        windowId: 1,
        index: 1,
        url: 'https://new.example.com',
        title: 'New Tab',
        active: true,
      }),
      remove: vi.fn().mockResolvedValue(undefined),
      reload: vi.fn().mockResolvedValue(undefined),
      goBack: vi.fn().mockResolvedValue(undefined),
      sendMessage: vi.fn().mockResolvedValue({ ok: true }),
      captureVisibleTab: vi.fn().mockResolvedValue('data:image/png;base64,AAAA'),
      onUpdated: {
        addListener: vi.fn((fn) => updatedListeners.add(fn)),
        removeListener: vi.fn((fn) => updatedListeners.delete(fn)),
      },
      onRemoved: {
        addListener: vi.fn((fn) => removedListeners.add(fn)),
        removeListener: vi.fn((fn) => removedListeners.delete(fn)),
      },
    },
    scripting: {
      executeScript: vi.fn().mockResolvedValue([]),
    },
    downloads: {
      download: vi.fn().mockResolvedValue(99),
    },
  };

  return {
    mock,
    updatedListeners,
    removedListeners,
    installedListeners,
    messageListeners,
    fireUpdated(tabId: number, status: string, tab: Partial<chrome.tabs.Tab>) {
      for (const listener of updatedListeners) {
        listener(tabId, { status }, tab as chrome.tabs.Tab);
      }
    },
  };
}

describe('background/service-worker', () => {
  let controller: BackgroundController;
  let env: ReturnType<typeof createMockChrome>;

  beforeEach(() => {
    env = createMockChrome();
    (globalThis as unknown as { chrome: unknown }).chrome = env.mock;
    controller = createBackgroundController();
  });

  afterEach(() => {
    controller.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('configures sidePanel openPanelOnActionClick on init and onInstalled', () => {
    const swController = initializeBackgroundServiceWorker();
    expect(env.mock.sidePanel.setPanelBehavior).toHaveBeenCalledWith({
      openPanelOnActionClick: true,
    });
    expect(env.installedListeners).toHaveLength(1);
    env.installedListeners[0]();
    expect(env.mock.sidePanel.setPanelBehavior).toHaveBeenCalledTimes(2);
    swController.dispose();
  });

  it('returns active web tab while preferring non-extension tabs', async () => {
    env.mock.tabs.query.mockImplementation(
      async (queryInfo: { lastFocusedWindow?: boolean; currentWindow?: boolean }) => {
        if (queryInfo.lastFocusedWindow) {
          return [
            {
              id: 1,
              windowId: 1,
              url: 'chrome-extension://abc/sidepanel.html',
              title: 'Side Panel',
            },
          ];
        }
        return [
          {
            id: 10,
            windowId: 1,
            url: 'https://example.com/app',
            title: 'App Page',
          },
        ];
      },
    );

    const res = await controller.handleMessage({ type: 'GET_ACTIVE_TAB' });
    expect(res).toEqual({
      ok: true,
      data: {
        id: 10,
        windowId: 1,
        url: 'https://example.com/app',
        title: 'App Page',
      },
    });
  });

  it('falls back to the most recent web tab when sidepanel.html is the active tab in the same window', async () => {
    env.mock.tabs.query.mockImplementation(
      async (queryInfo: { active?: boolean; lastFocusedWindow?: boolean }) => {
        if (queryInfo.active) {
          return [
            {
              id: 2,
              windowId: 1,
              index: 1,
              url: 'chrome-extension://abc/sidepanel.html',
              title: 'iMacRos',
              active: true,
            },
          ];
        }
        return [
          {
            id: 1,
            windowId: 1,
            index: 0,
            url: 'http://127.0.0.1:41234/fixture',
            title: 'Fixture',
            active: false,
            lastAccessed: 2000,
          },
          {
            id: 2,
            windowId: 1,
            index: 1,
            url: 'chrome-extension://abc/sidepanel.html',
            title: 'iMacRos',
            active: true,
            lastAccessed: 3000,
          },
        ];
      },
    );

    const res = await controller.handleMessage({ type: 'GET_ACTIVE_TAB' });
    expect(res).toEqual({
      ok: true,
      data: {
        id: 1,
        windowId: 1,
        url: 'http://127.0.0.1:41234/fixture',
        title: 'Fixture',
      },
    });
  });

  it('rejects restricted browser URLs and injects content script on demand when PING fails', async () => {
    expect(isInjectableUrl('https://example.com')).toBe(true);
    expect(isInjectableUrl('chrome://extensions')).toBe(false);
    expect(isInjectableUrl('chrome-extension://id/sidepanel.html')).toBe(false);
    expect(isInjectableUrl('edge://settings')).toBe(false);
    expect(isInjectableUrl('about:blank')).toBe(false);

    env.mock.tabs.get.mockResolvedValueOnce({
      id: 10,
      windowId: 1,
      url: 'chrome://settings',
    });
    const restrictedRes = await controller.handleMessage({
      type: 'ENSURE_CONTENT_SCRIPT',
      tabId: 10,
    });
    expect(restrictedRes.ok).toBe(false);
    expect(restrictedRes.error).toContain('chrome://settings');

    // First ping fails -> executeScript runs -> retry ping succeeds
    env.mock.tabs.get.mockResolvedValueOnce({
      id: 10,
      windowId: 1,
      url: 'https://example.com',
    });
    env.mock.tabs.sendMessage
      .mockRejectedValueOnce(new Error('Receiving end does not exist'))
      .mockResolvedValueOnce({ ok: true });

    const okRes = await controller.handleMessage({
      type: 'ENSURE_CONTENT_SCRIPT',
      tabId: 10,
    });
    expect(okRes).toEqual({ ok: true, data: { tabId: 10 } });
    expect(env.mock.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 10, allFrames: true },
      files: ['content.js'],
    });
  });

  it('waits for URL_GOTO completion, cleans up listeners, and times out cleanly', async () => {
    env.mock.tabs.query.mockResolvedValue([
      { id: 10, windowId: 1, url: 'https://start.example.com', title: 'Start' },
    ]);
    env.mock.tabs.update.mockImplementationOnce(async (tabId: number, opts: { url: string }) => {
      queueMicrotask(() => {
        env.fireUpdated(tabId, 'complete', { id: tabId, url: opts.url, windowId: 1 });
      });
      return { id: tabId, url: opts.url, windowId: 1 };
    });

    const gotoRes = await controller.handleMessage({
      type: 'URL_GOTO',
      url: 'example.org/login',
      timeoutPageSec: 5,
    });
    expect(gotoRes).toEqual({
      ok: true,
      data: { tabId: 10, url: 'https://example.org/login' },
    });
    // Temporary navigation listener cleaned up; only recording listener remains
    expect(env.updatedListeners.size).toBe(1);

    // Timeout test
    vi.useFakeTimers();
    env.mock.tabs.update.mockResolvedValueOnce({
      id: 10,
      url: 'https://slow.example.com',
      windowId: 1,
    });
    const timeoutPromise = controller.handleMessage({
      type: 'URL_GOTO',
      url: 'https://slow.example.com',
      timeoutPageSec: 2,
    });
    await vi.advanceTimersByTimeAsync(2100);
    const timeoutRes = await timeoutPromise;
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error).toContain('timed out after 2s');
    expect(env.updatedListeners.size).toBe(1);
  });

  it('handles NAV_REFRESH, NAV_BACK, TAB_ACTION variants, and EXEC_DOM_COMMAND', async () => {
    env.mock.tabs.query.mockImplementation(async (q: { active?: boolean; windowId?: number }) => {
      if (q.windowId === 1) {
        return [
          { id: 10, windowId: 1, index: 0, url: 'https://a.com' },
          { id: 11, windowId: 1, index: 1, url: 'https://b.com' },
          { id: 12, windowId: 1, index: 2, url: 'https://c.com' },
        ];
      }
      if (q.active) {
        return [{ id: 10, windowId: 1, index: 0, url: 'https://a.com', title: 'A' }];
      }
      return [
        { id: 10, windowId: 1, index: 0, url: 'https://a.com' },
        { id: 11, windowId: 1, index: 1, url: 'https://b.com' },
      ];
    });

    env.mock.tabs.reload.mockImplementationOnce(async (tabId: number) => {
      queueMicrotask(() => {
        env.fireUpdated(tabId, 'complete', { id: tabId, url: 'https://a.com', windowId: 1 });
      });
    });
    expect((await controller.handleMessage({ type: 'NAV_REFRESH' })).ok).toBe(true);

    env.mock.tabs.goBack.mockImplementationOnce(async (tabId: number) => {
      queueMicrotask(() => {
        env.fireUpdated(tabId, 'complete', { id: tabId, url: 'https://prev.com', windowId: 1 });
      });
    });
    expect((await controller.handleMessage({ type: 'NAV_BACK' })).ok).toBe(true);

    // TAB SELECT (1-based)
    const selectRes = await controller.handleMessage({
      type: 'TAB_ACTION',
      action: { action: 'SELECT', index: 2 },
    });
    expect(selectRes.ok).toBe(true);
    expect(env.mock.tabs.update).toHaveBeenCalledWith(11, { active: true });

    // TAB OPEN
    env.mock.tabs.create.mockImplementationOnce(async (opts: { url?: string }) => {
      queueMicrotask(() => {
        env.fireUpdated(22, 'complete', {
          id: 22,
          url: opts.url,
          windowId: 1,
          title: 'Opened',
        });
      });
      return { id: 22, url: opts.url, windowId: 1, index: 2, title: 'Opened' };
    });
    const openRes = await controller.handleMessage({
      type: 'TAB_ACTION',
      action: { action: 'OPEN', url: 'https://opened.com' },
    });
    expect(openRes.ok).toBe(true);

    // TAB CLOSEALLOTHERS
    const closeOthersRes = await controller.handleMessage({
      type: 'TAB_ACTION',
      action: { action: 'CLOSEALLOTHERS' },
    });
    expect(closeOthersRes.ok).toBe(true);
    expect(env.mock.tabs.remove).toHaveBeenCalledWith([11, 12]);

    // TAB CLOSE
    await controller.handleMessage({
      type: 'TAB_ACTION',
      action: { action: 'CLOSE' },
    });
    expect(env.mock.tabs.remove).toHaveBeenCalledWith(10);

    // EXEC_DOM_COMMAND forwards with frameId: 0 by default
    env.mock.tabs.sendMessage.mockImplementation(async (_tabId, msg) => {
      if (msg.type === 'PING') return { ok: true };
      return { ok: true, extracted: 'Scraped Heading' };
    });
    const domRes = await controller.handleMessage({
      type: 'EXEC_DOM_COMMAND',
      command: {
        kind: 'TAG',
        pos: '1',
        type: 'H1',
        attr: '*',
        extract: 'TXT',
        timeoutStepSec: 1,
        highlightElement: false,
        replaySpeed: 'FAST',
      },
    });
    expect(domRes).toEqual({
      ok: true,
      data: { ok: true, extracted: 'Scraped Heading' },
    });
    expect(env.mock.tabs.sendMessage).toHaveBeenLastCalledWith(
      10,
      expect.objectContaining({ type: 'EXEC_DOM_COMMAND' }),
      { frameId: 0 },
    );
  });

  it('captures screenshots, encodes downloads via UTF-8 data URLs without createObjectURL, and clears site data', async () => {
    env.mock.tabs.query.mockResolvedValue([
      { id: 10, windowId: 5, url: 'https://app.example.com', title: 'App' },
    ]);

    const shotRes = await controller.handleMessage({
      type: 'CAPTURE_SCREENSHOT',
      format: 'png',
    });
    expect(shotRes).toEqual({ ok: true, data: 'data:image/png;base64,AAAA' });
    expect(env.mock.tabs.captureVisibleTab).toHaveBeenCalledWith(5, { format: 'png' });

    const textDataUrl = buildDownloadUrl({
      content: 'col1,col2\n"Ada, Lovelace",100%',
      mimeType: 'text/csv',
    });
    expect(textDataUrl.startsWith('data:text/csv;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(textDataUrl.split(',')[1])).toBe(
      'col1,col2\n"Ada, Lovelace",100%',
    );

    const dlTextRes = await controller.handleMessage({
      type: 'SAVE_DOWNLOAD',
      filename: '../exports/extract.csv',
      content: 'hello world',
      mimeType: 'text/csv',
    });
    expect(dlTextRes.ok).toBe(true);
    expect(env.mock.downloads.download).toHaveBeenCalledWith({
      url: 'data:text/csv;charset=utf-8,hello%20world',
      filename: 'exports/extract.csv',
      conflictAction: 'uniquify',
      saveAs: false,
    });

    const dlPngRes = await controller.handleMessage({
      type: 'SAVE_DOWNLOAD',
      filename: 'shot.png',
      dataUrl: 'data:image/png;base64,AAAA',
    });
    expect(dlPngRes.ok).toBe(true);
    expect(env.mock.downloads.download).toHaveBeenLastCalledWith({
      url: 'data:image/png;base64,AAAA',
      filename: 'shot.png',
      conflictAction: 'uniquify',
      saveAs: false,
    });

    const clearRes = await controller.handleMessage({ type: 'CLEAR_COOKIES' });
    expect(clearRes).toEqual({ ok: true });
    expect(env.mock.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 10 },
        func: expect.any(Function),
      }),
    );
  });

  it('tracks recording state, emits URL GOTO on navigation, and re-activates recording on new pages', async () => {
    env.mock.tabs.query.mockResolvedValue([
      { id: 10, windowId: 1, url: 'https://example.com/step1', title: 'Step 1' },
    ]);
    env.mock.tabs.get.mockResolvedValue({
      id: 10,
      windowId: 1,
      url: 'https://example.com/step1',
      title: 'Step 1',
    });

    const startRes = await controller.handleMessage({
      type: 'START_RECORDING',
      mode: 'TAG',
    });
    expect(startRes).toEqual({
      ok: true,
      data: { isRecording: true, mode: 'TAG', tabId: 10 },
    });
    expect(env.mock.tabs.sendMessage).toHaveBeenCalledWith(10, {
      type: 'START_RECORDING',
      mode: 'TAG',
      tabId: 10,
    });
    expect(env.mock.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'RECORDING_STATE',
      isRecording: true,
      mode: 'TAG',
      tabId: 10,
    });

    // Simulate navigating to a new page while recording
    env.mock.tabs.get.mockResolvedValueOnce({
      id: 10,
      windowId: 1,
      url: 'https://example.com/step2',
      title: 'Step 2',
    });
    env.fireUpdated(10, 'complete', {
      id: 10,
      windowId: 1,
      url: 'https://example.com/step2',
    });

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(env.mock.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'RECORDED_COMMAND',
      payload: expect.objectContaining({
        command: 'URL GOTO=https://example.com/step2',
        url: 'https://example.com/step2',
      }),
    });
    expect(env.mock.tabs.sendMessage).toHaveBeenCalledWith(10, {
      type: 'START_RECORDING',
      mode: 'TAG',
      tabId: 10,
    });

    const stopRes = await controller.handleMessage({ type: 'STOP_RECORDING' });
    expect(stopRes).toEqual({
      ok: true,
      data: { isRecording: false, mode: 'TAG', tabId: 10 },
    });
    expect(controller.getRecordingState().isRecording).toBe(false);
  });
});
