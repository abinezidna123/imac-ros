import type { FbMarketplaceContentResponse } from '../shared/fb-marketplace';
import type {
  DomCommandResponse,
  RecordedCommandPayload,
  RuntimeMessage,
  RuntimeResponse,
} from '../shared/types';
import {
  buildDownloadUrl,
  clearActiveTabSiteData,
  createTabAndWait,
  ensureContentScript,
  getActiveTab,
  isExtensionUiUrl,
  isInjectableUrl,
  isSameDocumentHashChange,
  normalizeNavigationUrl,
  sanitizeDownloadFilename,
  toActiveTabInfo,
  waitForNavigation,
} from './tab-utils';

export interface RecordingState {
  isRecording: boolean;
  mode: 'TAG' | 'EVENT';
  tabId?: number;
  lastRecordedUrl?: string;
}

export interface BackgroundController {
  handleMessage: (
    message: RuntimeMessage,
    sender?: chrome.runtime.MessageSender,
  ) => Promise<RuntimeResponse>;
  getRecordingState: () => RecordingState;
  dispose: () => void;
}

function configureSidePanel(): void {
  chrome.sidePanel
    ?.setPanelBehavior?.({ openPanelOnActionClick: true })
    .catch(() => undefined);
}

function broadcastMessage(message: RuntimeMessage): void {
  try {
    const maybePromise = chrome.runtime?.sendMessage?.(message);
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => undefined);
    }
  } catch {
    // Ignore when no extension views are open to receive broadcasts.
  }
}

async function resolveTargetTab(preferredTabId?: number): Promise<chrome.tabs.Tab> {
  const tab = await getActiveTab(preferredTabId);
  if (!tab || typeof tab.id !== 'number') {
    throw new Error('No active browser tab found.');
  }
  return tab;
}

async function queryCurrentWindowTabs(): Promise<chrome.tabs.Tab[]> {
  const current = await chrome.tabs.query({ currentWindow: true });
  const tabs =
    current.length > 0 ? current : await chrome.tabs.query({ lastFocusedWindow: true });
  const sorted = [...tabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const webTabs = sorted.filter((tab) => !isExtensionUiUrl(tab.url));
  return webTabs.length > 0 ? webTabs : sorted;
}

export function createBackgroundController(): BackgroundController {
  let recordingState: RecordingState = {
    isRecording: false,
    mode: 'TAG',
  };

  const syncRecordingToTab = async (
    tabId: number,
    mode: 'TAG' | 'EVENT',
    existingTab?: chrome.tabs.Tab,
  ): Promise<void> => {
    await ensureContentScript(tabId, existingTab);
    await chrome.tabs.sendMessage(tabId, {
      type: 'START_RECORDING',
      mode,
      tabId,
    });
  };

  const handleTabUpdatedForRecording: Parameters<
    typeof chrome.tabs.onUpdated.addListener
  >[0] = (tabId, changeInfo, tab) => {
    if (
      !recordingState.isRecording ||
      recordingState.tabId !== tabId ||
      changeInfo.status !== 'complete'
    ) {
      return;
    }

    void (async () => {
      try {
        const resolvedTab = tab?.url ? tab : await chrome.tabs.get(tabId);
        const url = resolvedTab?.url;
        if (!url || !isInjectableUrl(url)) {
          return;
        }

        if (url !== recordingState.lastRecordedUrl) {
          recordingState.lastRecordedUrl = url;
          const payload: RecordedCommandPayload = {
            command: `URL GOTO=${url}`,
            description: `Navigate to ${url}`,
            url,
            timestamp: Date.now(),
          };
          broadcastMessage({ type: 'RECORDED_COMMAND', payload });
        }

        await syncRecordingToTab(tabId, recordingState.mode, resolvedTab);
      } catch {
        // Best-effort re-attachment if the tab closed or became restricted mid-load.
      }
    })();
  };

  const handleTabRemovedForRecording: Parameters<
    typeof chrome.tabs.onRemoved.addListener
  >[0] = (removedTabId) => {
    if (!recordingState.isRecording || recordingState.tabId !== removedTabId) {
      return;
    }
    recordingState = {
      isRecording: false,
      mode: recordingState.mode,
    };
    broadcastMessage({
      type: 'RECORDING_STATE',
      isRecording: false,
      mode: recordingState.mode,
    });
  };

  chrome.tabs?.onUpdated?.addListener?.(handleTabUpdatedForRecording);
  chrome.tabs?.onRemoved?.addListener?.(handleTabRemovedForRecording);

  const handleMessage = async (
    message: RuntimeMessage,
    sender?: chrome.runtime.MessageSender,
  ): Promise<RuntimeResponse> => {
    try {
      switch (message.type) {
        case 'GET_ACTIVE_TAB': {
          const tab = await getActiveTab();
          return {
            ok: true,
            data: tab && typeof tab.id === 'number' ? toActiveTabInfo(tab) : null,
          };
        }

        case 'ENSURE_CONTENT_SCRIPT': {
          const tab = await resolveTargetTab(message.tabId);
          await ensureContentScript(tab.id!, tab);
          return { ok: true, data: { tabId: tab.id! } };
        }

        case 'URL_GOTO': {
          const tab = await resolveTargetTab(message.tabId);
          const tabId = tab.id!;
          const targetUrl = normalizeNavigationUrl(message.url);
          if (!targetUrl) {
            return { ok: false, error: 'URL GOTO requires a non-empty URL.' };
          }

          let finalTab: chrome.tabs.Tab | null = null;
          if (isSameDocumentHashChange(tab.url, targetUrl)) {
            finalTab = (await chrome.tabs.update(tabId, { url: targetUrl })) ?? tab;
          } else {
            finalTab = await waitForNavigation(
              tabId,
              async () => {
                await chrome.tabs.update(tabId, { url: targetUrl });
              },
              message.timeoutPageSec,
            );
          }

          const finalUrl = finalTab?.url ?? targetUrl;
          if (isInjectableUrl(finalUrl)) {
            await ensureContentScript(tabId);
          }
          return { ok: true, data: { tabId, url: finalUrl } };
        }

        case 'NAV_REFRESH': {
          const tab = await resolveTargetTab(message.tabId);
          const tabId = tab.id!;
          const updatedTab = await waitForNavigation(
            tabId,
            async () => {
              await chrome.tabs.reload(tabId);
            },
            message.timeoutPageSec,
          );
          const finalUrl = updatedTab?.url ?? tab.url;
          if (isInjectableUrl(finalUrl)) {
            await ensureContentScript(tabId);
          }
          return { ok: true, data: { tabId, url: finalUrl } };
        }

        case 'NAV_BACK': {
          const tab = await resolveTargetTab(message.tabId);
          const tabId = tab.id!;
          const updatedTab = await waitForNavigation(
            tabId,
            async () => {
              await chrome.tabs.goBack(tabId);
            },
            message.timeoutPageSec,
          );
          const finalUrl = updatedTab?.url ?? tab.url;
          if (isInjectableUrl(finalUrl)) {
            await ensureContentScript(tabId);
          }
          return { ok: true, data: { tabId, url: finalUrl } };
        }

        case 'TAB_ACTION': {
          const { action } = message;
          switch (action.action) {
            case 'SELECT': {
              if (!Number.isInteger(action.index) || action.index < 1) {
                return {
                  ok: false,
                  error: `Invalid tab index ${action.index}. Expected a 1-based positive integer.`,
                };
              }
              const tabs = await queryCurrentWindowTabs();
              const target = tabs[action.index - 1];
              if (!target || typeof target.id !== 'number') {
                return {
                  ok: false,
                  error: `Tab T=${action.index} does not exist in the current window (${tabs.length} open).`,
                };
              }
              await chrome.tabs.update(target.id, { active: true });
              return { ok: true, data: toActiveTabInfo(target) };
            }

            case 'OPEN': {
              const createdTab = await createTabAndWait(action.url);
              if (
                action.url &&
                typeof createdTab.id === 'number' &&
                isInjectableUrl(createdTab.url ?? normalizeNavigationUrl(action.url))
              ) {
                await ensureContentScript(createdTab.id);
              }
              return { ok: true, data: toActiveTabInfo(createdTab) };
            }

            case 'CLOSE': {
              const activeTab = await resolveTargetTab();
              await chrome.tabs.remove(activeTab.id!);
              return { ok: true, data: { closedTabId: activeTab.id! } };
            }

            case 'CLOSEALLOTHERS': {
              const activeTab = await resolveTargetTab();
              const windowTabs = await chrome.tabs.query({ windowId: activeTab.windowId });
              const otherIds = windowTabs
                .filter((tab) => !isExtensionUiUrl(tab.url))
                .map((tab) => tab.id)
                .filter((id): id is number => typeof id === 'number' && id !== activeTab.id);
              if (otherIds.length > 0) {
                await chrome.tabs.remove(otherIds);
              }
              return { ok: true, data: { closedTabIds: otherIds } };
            }
          }
          break;
        }

        case 'EXEC_DOM_COMMAND': {
          const tab = await resolveTargetTab(message.tabId);
          const tabId = tab.id!;
          await ensureContentScript(tabId, tab);
          const response = (await chrome.tabs.sendMessage(
            tabId,
            {
              type: 'EXEC_DOM_COMMAND',
              command: message.command,
            },
            { frameId: message.frameId ?? 0 },
          )) as DomCommandResponse | undefined;

          if (!response) {
            return {
              ok: false,
              error: 'Content script did not return a DOM command response.',
            };
          }
          return { ok: true, data: response };
        }

        case 'EXEC_FB_MARKETPLACE': {
          const tab = await resolveTargetTab(message.tabId);
          const tabId = tab.id!;
          await ensureContentScript(tabId, tab);
          const response = (await chrome.tabs.sendMessage(
            tabId,
            {
              type: 'EXEC_FB_MARKETPLACE',
              action: message.action,
            },
            { frameId: 0 },
          )) as FbMarketplaceContentResponse | undefined;

          if (!response) {
            return {
              ok: false,
              error: 'Content script did not return a Facebook Marketplace response.',
            };
          }
          return { ok: true, data: response };
        }

        case 'CAPTURE_SCREENSHOT': {
          const activeTab = await resolveTargetTab();
          const dataUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId, {
            format: message.format ?? 'png',
          });
          return { ok: true, data: dataUrl };
        }

        case 'SAVE_DOWNLOAD': {
          const url = buildDownloadUrl({
            content: message.content,
            dataUrl: message.dataUrl,
            mimeType: message.mimeType,
          });
          const filename = sanitizeDownloadFilename(message.filename);
          const downloadId = await chrome.downloads.download({
            url,
            filename,
            conflictAction: message.conflictAction ?? 'uniquify',
            saveAs: false,
          });
          return { ok: true, data: { downloadId, filename } };
        }

        case 'CLEAR_COOKIES': {
          const activeTab = await resolveTargetTab();
          await clearActiveTabSiteData(activeTab.id!);
          return { ok: true };
        }

        case 'START_RECORDING': {
          const previousTabId = recordingState.tabId;
          const targetTab = await resolveTargetTab(message.tabId);
          const tabId = targetTab.id!;

          if (
            recordingState.isRecording &&
            previousTabId !== undefined &&
            previousTabId !== tabId
          ) {
            try {
              await chrome.tabs.sendMessage(previousTabId, {
                type: 'STOP_RECORDING',
                tabId: previousTabId,
              });
            } catch {
              // Ignore if previous tab is closed or unreachable.
            }
          }

          await syncRecordingToTab(tabId, message.mode, targetTab);
          recordingState = {
            isRecording: true,
            mode: message.mode,
            tabId,
            lastRecordedUrl: targetTab.url,
          };

          broadcastMessage({
            type: 'RECORDING_STATE',
            isRecording: true,
            mode: message.mode,
            tabId,
          });

          return {
            ok: true,
            data: { isRecording: true, mode: message.mode, tabId },
          };
        }

        case 'STOP_RECORDING': {
          const targetTabId = message.tabId ?? recordingState.tabId;
          const mode = recordingState.mode;
          recordingState = {
            isRecording: false,
            mode,
            tabId: targetTabId,
          };

          if (targetTabId !== undefined) {
            try {
              await chrome.tabs.sendMessage(targetTabId, {
                type: 'STOP_RECORDING',
                tabId: targetTabId,
              });
            } catch {
              // Ignore if tab closed or content script was unloaded.
            }
          }

          broadcastMessage({
            type: 'RECORDING_STATE',
            isRecording: false,
            mode,
            tabId: targetTabId,
          });

          return {
            ok: true,
            data: { isRecording: false, mode, tabId: targetTabId },
          };
        }

        case 'RECORDED_COMMAND': {
          if (message.payload?.url) {
            recordingState.lastRecordedUrl = message.payload.url;
          }
          if (!sender?.tab) {
            broadcastMessage(message);
          }
          return { ok: true, data: message.payload };
        }

        case 'RECORDING_STATE': {
          return {
            ok: true,
            data: {
              isRecording: recordingState.isRecording,
              mode: recordingState.mode,
              tabId: recordingState.tabId,
            },
          };
        }
      }
    } catch (error: unknown) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };

  const dispose = (): void => {
    chrome.tabs?.onUpdated?.removeListener?.(handleTabUpdatedForRecording);
    chrome.tabs?.onRemoved?.removeListener?.(handleTabRemovedForRecording);
  };

  return {
    handleMessage,
    getRecordingState: () => ({ ...recordingState }),
    dispose,
  };
}

export function initializeBackgroundServiceWorker(): BackgroundController {
  configureSidePanel();

  chrome.runtime?.onInstalled?.addListener?.(() => {
    configureSidePanel();
  });

  const controller = createBackgroundController();

  chrome.runtime?.onMessage?.addListener?.(
    (
      message: RuntimeMessage,
      sender: chrome.runtime.MessageSender,
      sendResponse: (response: RuntimeResponse) => void,
    ): boolean => {
      void controller
        .handleMessage(message, sender)
        .then((response) => {
          sendResponse(response);
        })
        .catch((error: unknown) => {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      return true;
    },
  );

  return controller;
}

if (typeof chrome !== 'undefined' && chrome.runtime?.id && chrome.runtime?.onMessage) {
  initializeBackgroundServiceWorker();
}
