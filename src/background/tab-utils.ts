import type { RuntimeResponse } from '../shared/types';

export interface ActiveTabInfo {
  id: number;
  url: string;
  title: string;
  windowId: number;
}

const RESTRICTED_URL_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'devtools://',
  'chrome-search://',
  'view-source:',
] as const;

const RESTRICTED_WEBSTORE_PREFIXES = [
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
] as const;

const EXTENSION_UI_PREFIXES = ['chrome-extension://', 'devtools://'] as const;

const DEFAULT_PAGE_TIMEOUT_SEC = 60;
const PING_RETRY_ATTEMPTS = 3;
const PING_RETRY_DELAY_MS = 40;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isInjectableUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  const normalized = url.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  for (const prefix of RESTRICTED_URL_PREFIXES) {
    if (normalized.startsWith(prefix)) {
      return false;
    }
  }
  for (const storePrefix of RESTRICTED_WEBSTORE_PREFIXES) {
    if (normalized.startsWith(storePrefix)) {
      return false;
    }
  }
  return true;
}

export function getRestrictedUrlError(url?: string): string {
  if (!url) {
    return 'Cannot run macro or recorder on this tab because its URL is unavailable or restricted by Chrome.';
  }
  return `Cannot inject iMacRos into restricted URL "${url}". Chrome blocks extensions on internal browser pages and the Chrome Web Store.`;
}

export function normalizeNavigationUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return trimmed;
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function isSameDocumentHashChange(fromUrl: string | undefined, toUrl: string): boolean {
  if (!fromUrl) {
    return false;
  }
  try {
    const current = new URL(fromUrl);
    const target = new URL(toUrl);
    return (
      current.origin === target.origin &&
      current.pathname === target.pathname &&
      current.search === target.search &&
      (current.hash !== target.hash || target.hash.length > 0)
    );
  } catch {
    return false;
  }
}

export function isExtensionUiUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  const lower = url.toLowerCase();
  return EXTENSION_UI_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function pickPreferredTab(tabs: chrome.tabs.Tab[]): chrome.tabs.Tab | null {
  const validTabs = tabs.filter((tab) => typeof tab.id === 'number');
  if (validTabs.length === 0) {
    return null;
  }
  const nonExtension = validTabs.find((tab) => !isExtensionUiUrl(tab.url));
  return nonExtension ?? validTabs[0];
}

function pickMostRecentWebTab(tabs: chrome.tabs.Tab[]): chrome.tabs.Tab | null {
  const nonExtension = tabs.filter(
    (tab) => typeof tab.id === 'number' && !isExtensionUiUrl(tab.url),
  );
  if (nonExtension.length === 0) {
    return null;
  }
  const injectable = nonExtension.filter((tab) => isInjectableUrl(tab.url));
  const pool = injectable.length > 0 ? injectable : nonExtension;
  return [...pool].sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0] ?? null;
}

export async function getActiveTab(preferredTabId?: number): Promise<chrome.tabs.Tab | null> {
  if (preferredTabId !== undefined) {
    try {
      const tab = await chrome.tabs.get(preferredTabId);
      return tab ?? null;
    } catch {
      return null;
    }
  }

  const lastFocused = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const fromLastFocused = pickPreferredTab(lastFocused);
  if (fromLastFocused && !isExtensionUiUrl(fromLastFocused.url)) {
    return fromLastFocused;
  }

  const currentWindow = await chrome.tabs.query({ active: true, currentWindow: true });
  const fromCurrent = pickPreferredTab(currentWindow);
  if (fromCurrent && !isExtensionUiUrl(fromCurrent.url)) {
    return fromCurrent;
  }

  const allActive = await chrome.tabs.query({ active: true });
  const fromAll = pickPreferredTab(allActive);
  if (fromAll && !isExtensionUiUrl(fromAll.url)) {
    return fromAll;
  }

  // Fallback when sidepanel.html (or another extension page) is open as the active tab:
  // pick the most recently used non-extension tab in the focused window or across windows.
  const focusedWindowTabs = await chrome.tabs.query({ lastFocusedWindow: true });
  const fromFocusedWindow = pickMostRecentWebTab(focusedWindowTabs);
  if (fromFocusedWindow) {
    return fromFocusedWindow;
  }

  const allTabs = await chrome.tabs.query({});
  const fromAnyWindow = pickMostRecentWebTab(allTabs);
  if (fromAnyWindow) {
    return fromAnyWindow;
  }

  return fromAll ?? fromLastFocused ?? fromCurrent ?? null;
}

export function toActiveTabInfo(tab: chrome.tabs.Tab): ActiveTabInfo {
  return {
    id: tab.id ?? -1,
    url: tab.url ?? '',
    title: tab.title ?? '',
    windowId: tab.windowId,
  };
}

export async function waitForNavigation(
  tabId: number,
  trigger: () => Promise<void>,
  timeoutPageSec = DEFAULT_PAGE_TIMEOUT_SEC,
): Promise<chrome.tabs.Tab | null> {
  const timeoutSec = Math.max(1, timeoutPageSec);
  const timeoutMs = timeoutSec * 1000;

  return new Promise<chrome.tabs.Tab | null>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };

    const finishResolve = (tab: chrome.tabs.Tab | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tab);
    };

    const finishReject = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const onUpdated: Parameters<typeof chrome.tabs.onUpdated.addListener>[0] = (
      updatedTabId,
      changeInfo,
      tab,
    ) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        finishResolve(tab ?? null);
      }
    };

    const onRemoved: Parameters<typeof chrome.tabs.onRemoved.addListener>[0] = (removedTabId) => {
      if (removedTabId === tabId) {
        finishReject(new Error(`Tab ${tabId} was closed while loading`));
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    timer = setTimeout(() => {
      finishReject(new Error(`Page load timed out after ${timeoutSec}s`));
    }, timeoutMs);

    Promise.resolve()
      .then(() => trigger())
      .catch((error: unknown) => {
        finishReject(error instanceof Error ? error : new Error(String(error)));
      });
  });
}

export async function createTabAndWait(
  url: string | undefined,
  timeoutPageSec = DEFAULT_PAGE_TIMEOUT_SEC,
): Promise<chrome.tabs.Tab> {
  if (!url) {
    return chrome.tabs.create({ active: true });
  }

  const normalizedUrl = normalizeNavigationUrl(url);
  const timeoutSec = Math.max(1, timeoutPageSec);
  const timeoutMs = timeoutSec * 1000;

  return new Promise<chrome.tabs.Tab>((resolve, reject) => {
    let settled = false;
    let targetTabId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const completedBeforeCreate = new Map<number, chrome.tabs.Tab>();

    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };

    const finishResolve = (tab: chrome.tabs.Tab): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tab);
    };

    const finishReject = (error: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const onUpdated: Parameters<typeof chrome.tabs.onUpdated.addListener>[0] = (
      updatedTabId,
      changeInfo,
      tab,
    ) => {
      if (changeInfo.status !== 'complete') {
        return;
      }
      if (targetTabId === undefined) {
        if (tab) {
          completedBeforeCreate.set(updatedTabId, tab);
        }
        return;
      }
      if (updatedTabId === targetTabId) {
        finishResolve(tab);
      }
    };

    const onRemoved: Parameters<typeof chrome.tabs.onRemoved.addListener>[0] = (removedTabId) => {
      if (targetTabId !== undefined && removedTabId === targetTabId) {
        finishReject(new Error(`Tab ${targetTabId} was closed while loading`));
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    timer = setTimeout(() => {
      finishReject(new Error(`New tab load timed out after ${timeoutSec}s`));
    }, timeoutMs);

    chrome.tabs
      .create({ url: normalizedUrl, active: true })
      .then((createdTab) => {
        if (settled) return;
        if (typeof createdTab.id !== 'number') {
          finishResolve(createdTab);
          return;
        }
        targetTabId = createdTab.id;
        const earlyTab = completedBeforeCreate.get(createdTab.id);
        if (earlyTab || createdTab.status === 'complete') {
          finishResolve(earlyTab ?? createdTab);
        }
      })
      .catch((error: unknown) => {
        finishReject(error instanceof Error ? error : new Error(String(error)));
      });
  });
}

async function pingContentScript(tabId: number): Promise<boolean> {
  try {
    const response = (await chrome.tabs.sendMessage(
      tabId,
      { type: 'PING' },
      { frameId: 0 },
    )) as RuntimeResponse | undefined;
    return response?.ok === true;
  } catch {
    return false;
  }
}

export async function ensureContentScript(
  tabId: number,
  existingTab?: chrome.tabs.Tab,
): Promise<chrome.tabs.Tab> {
  const tab = existingTab ?? (await chrome.tabs.get(tabId));
  if (!isInjectableUrl(tab.url)) {
    throw new Error(getRestrictedUrlError(tab.url));
  }

  if (await pingContentScript(tabId)) {
    return tab;
  }

  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['content.js'],
  });

  for (let attempt = 0; attempt < PING_RETRY_ATTEMPTS; attempt += 1) {
    if (await pingContentScript(tabId)) {
      return tab;
    }
    if (attempt < PING_RETRY_ATTEMPTS - 1) {
      await sleep(PING_RETRY_DELAY_MS);
    }
  }

  return tab;
}

export function buildDownloadUrl(options: {
  content?: string;
  dataUrl?: string;
  mimeType?: string;
}): string {
  if (options.dataUrl) {
    return options.dataUrl;
  }
  const content = options.content ?? '';
  const mime = (options.mimeType ?? 'text/plain').trim() || 'text/plain';
  const hasCharset = /;\s*charset=/i.test(mime);
  const mediaType = hasCharset ? mime : `${mime};charset=utf-8`;
  return `data:${mediaType},${encodeURIComponent(content)}`;
}

export function sanitizeDownloadFilename(filename: string): string {
  const normalized = filename
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .join('/');

  return normalized || 'download.txt';
}

export async function clearActiveTabSiteData(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (!isInjectableUrl(tab.url)) {
    throw new Error(getRestrictedUrlError(tab.url));
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      try {
        window.localStorage.clear();
      } catch {
        // Ignore cross-origin or disabled storage errors.
      }
      try {
        window.sessionStorage.clear();
      } catch {
        // Ignore cross-origin or disabled storage errors.
      }
      try {
        const rawCookies = document.cookie ? document.cookie.split(';') : [];
        const pathParts = window.location.pathname.split('/').filter(Boolean);
        const paths = ['/'];
        let builtPath = '';
        for (const segment of pathParts) {
          builtPath += `/${segment}`;
          paths.push(builtPath);
        }

        const hostParts = window.location.hostname.split('.').filter(Boolean);
        const domains: Array<string | undefined> = [undefined];
        for (let i = 0; i < hostParts.length; i += 1) {
          const candidate = hostParts.slice(i).join('.');
          if (candidate.includes('.')) {
            domains.push(candidate, `.${candidate}`);
          }
        }

        for (const entry of rawCookies) {
          const eqIdx = entry.indexOf('=');
          const name = (eqIdx >= 0 ? entry.slice(0, eqIdx) : entry).trim();
          if (!name) continue;
          for (const path of paths) {
            for (const domain of domains) {
              const domainPart = domain ? `; domain=${domain}` : '';
              document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}${domainPart}`;
            }
          }
        }
      } catch {
        // Ignore restricted cookie access.
      }
    },
  });
}
