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
}

/**
 * Creates a host adapter bridging FB Marketplace agents in the side panel
 * to the background service worker, active tab content script, and IndexedDB media store.
 */
export function createFbMarketplaceHostAdapter(
  callbacks: FbAdapterCallbacks,
): FbMarketplaceHostAdapter {
  return {
    async navigate(url: string, timeoutPageSec?: number): Promise<void> {
      const res = await sendRuntimeMessage({
        type: 'URL_GOTO',
        url,
        timeoutPageSec,
      });
      if (!res.ok) {
        throw new Error(res.error || `Gagal membuka halaman (${url}).`);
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
