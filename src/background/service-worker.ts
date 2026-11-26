import type { RuntimeMessage, RuntimeResponse } from '../shared/types';

// Tahap 2B stub — full tab orchestration, downloads, cookies, and recording bridge will replace this file.

function configureSidePanel(): void {
  chrome.sidePanel
    ?.setPanelBehavior?.({ openPanelOnActionClick: true })
    .catch(() => undefined);
}

configureSidePanel();

chrome.runtime.onInstalled.addListener(() => {
  configureSidePanel();
});

chrome.runtime.onMessage.addListener(
  (
    message: RuntimeMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: RuntimeResponse) => void,
  ): boolean => {
    if (message.type === 'GET_ACTIVE_TAB') {
      chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          sendResponse({ ok: true, data: tab ?? null });
        })
        .catch((error: unknown) => {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      return true;
    }

    sendResponse({
      ok: false,
      error: `Handler for ${message.type} not implemented (Tahap 2B stub)`,
    });
    return false;
  },
);
