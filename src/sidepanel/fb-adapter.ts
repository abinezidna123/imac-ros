import type {
  FbAgentLogEntry,
  FbAgentProgress,
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
  FbMarketplaceHostAdapter,
  FbPhotoPayload,
} from '../shared/fb-marketplace';
import { getPhotoPayloads } from '../shared/media-store';
import { sendRuntimeMessage } from './chrome-adapter';

export interface FbAdapterCallbacks {
  onLog(entry: FbAgentLogEntry): void;
  onProgress(progress: FbAgentProgress): void;
  resolveLocalOrGuardNavigation?: boolean;
}

const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MARKETPLACE_OR_GUARD_SEGMENTS = [
  '/marketplace',
  '/checkpoint',
  '/two_step_verification',
  '/recover',
  '/login',
  '/r.php',
];

function isFacebookHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'facebook.com' || lower.endsWith('.facebook.com');
}

function isLocalMockUrl(parsed: URL): boolean {
  const lowerPath = parsed.pathname.toLowerCase();
  return (
    LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase()) &&
    MARKETPLACE_OR_GUARD_SEGMENTS.some((seg) => lowerPath.includes(seg))
  );
}

function isMarketplaceOrGuardUrl(rawUrl: string | undefined): URL | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (isFacebookHostname(parsed.hostname) || isLocalMockUrl(parsed)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveNavigationTarget(
  requestedUrl: string,
  forceReload = false,
): Promise<
  | { action: 'skip' }
  | { action: 'refresh' }
  | { action: 'goto'; url: string }
> {
  const activeRes = await sendRuntimeMessage<{ url?: string } | null>({
    type: 'GET_ACTIVE_TAB',
  });
  const activeUrl = activeRes.ok ? activeRes.data?.url : undefined;
  const activeParsed = isMarketplaceOrGuardUrl(activeUrl);

  if (activeParsed) {
    const guardRes = await sendRuntimeMessage<FbMarketplaceContentResponse>({
      type: 'EXEC_FB_MARKETPLACE',
      action: { kind: 'CHECK_PAGE_GUARD' },
    });
    if (
      guardRes.ok &&
      guardRes.data?.ok &&
      guardRes.data.guard?.blocked &&
      guardRes.data.guard.reason !== 'wrong_site'
    ) {
      return { action: 'skip' };
    }
  }

  let resolvedUrl = requestedUrl;
  try {
    const requestedParsed = new URL(requestedUrl);
    if (
      activeParsed &&
      isLocalMockUrl(activeParsed) &&
      isFacebookHostname(requestedParsed.hostname)
    ) {
      resolvedUrl = `${activeParsed.origin}${requestedParsed.pathname}${requestedParsed.search}`;
    }

    const finalParsed = new URL(resolvedUrl);
    const lowerPath = finalParsed.pathname.toLowerCase();
    if (
      forceReload &&
      activeParsed &&
      activeParsed.origin === finalParsed.origin &&
      activeParsed.pathname === finalParsed.pathname &&
      activeParsed.search === finalParsed.search
    ) {
      return { action: 'refresh' };
    }

    if (
      !forceReload &&
      activeParsed &&
      activeParsed.origin === finalParsed.origin &&
      activeParsed.pathname === finalParsed.pathname &&
      lowerPath.startsWith('/marketplace/you/selling')
    ) {
      await sendRuntimeMessage({ type: 'ENSURE_CONTENT_SCRIPT' });
      return { action: 'skip' };
    }
  } catch {
    // Fall back to requestedUrl as-is.
  }

  return { action: 'goto', url: resolvedUrl };
}

/**
 * Creates a host adapter bridging FB Marketplace agents in the side panel
 * to the background service worker, active tab content script, and IndexedDB media store.
 */
export function createFbMarketplaceHostAdapter(
  callbacks: FbAdapterCallbacks,
): FbMarketplaceHostAdapter {
  return {
    async navigate(
      url: string,
      timeoutPageSec?: number,
      options?: { forceReload?: boolean },
    ): Promise<void> {
      let targetUrl = url;
      if (callbacks.resolveLocalOrGuardNavigation) {
        const resolved = await resolveNavigationTarget(url, options?.forceReload);
        if (resolved.action === 'skip') {
          return;
        }
        if (resolved.action === 'refresh') {
          const refreshRes = await sendRuntimeMessage({
            type: 'NAV_REFRESH',
            timeoutPageSec,
          });
          if (!refreshRes.ok) {
            throw new Error(
              refreshRes.error || `Gagal memuat ulang halaman (${url}).`,
            );
          }
          return;
        }
        targetUrl = resolved.url;
      }

      const res = await sendRuntimeMessage({
        type: 'URL_GOTO',
        url: targetUrl,
        timeoutPageSec,
      });
      if (!res.ok) {
        throw new Error(res.error || `Gagal membuka halaman (${targetUrl}).`);
      }
    },

    async execAction(
      action: FbMarketplaceContentAction,
    ): Promise<FbMarketplaceContentResponse> {
      const res = await sendRuntimeMessage<FbMarketplaceContentResponse>({
        type: 'EXEC_FB_MARKETPLACE',
        action,
      });
      if (!res.ok) {
        return {
          ok: false,
          error:
            res.error ||
            `Eksekusi aksi Facebook Marketplace (${action.kind}) gagal.`,
        };
      }
      if (!res.data) {
        return {
          ok: false,
          error: `Content script tidak mengembalikan respons untuk ${action.kind}.`,
        };
      }
      return res.data;
    },

    async loadPhotoPayloads(photoIds: string[]): Promise<FbPhotoPayload[]> {
      return getPhotoPayloads(photoIds);
    },

    onLog(entry: FbAgentLogEntry): void {
      callbacks.onLog(entry);
    },

    onProgress(progress: FbAgentProgress): void {
      callbacks.onProgress(progress);
    },
  };
}
