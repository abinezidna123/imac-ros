import { appendExtractRecord, getDatasourceByName } from '../shared/storage';
import type {
  CsvDatasource,
  DomCommandRequest,
  DomCommandResponse,
  ExtractRecord,
  LogEntry,
  MacroHostAdapter,
  PlaybackProgress,
  RuntimeMessage,
  RuntimeResponse,
  SaveAsRequest,
  SaveAsType,
  TabAction,
} from '../shared/types';

export interface ChromeAdapterCallbacks {
  onLog(entry: LogEntry): void;
  onProgress(progress: PlaybackProgress): void;
  onExtract(record: ExtractRecord): void;
}

const SAVE_AS_MIME_TYPES: Record<SaveAsType, string> = {
  PNG: 'image/png',
  EXTRACT: 'text/csv;charset=utf-8',
  TXT: 'text/plain;charset=utf-8',
  HTM: 'text/html;charset=utf-8',
  CPL: 'text/html;charset=utf-8',
};

const SAVE_AS_EXTENSIONS: Record<SaveAsType, string[]> = {
  PNG: ['.png'],
  EXTRACT: ['.csv'],
  TXT: ['.txt'],
  HTM: ['.htm', '.html'],
  CPL: ['.htm', '.html'],
};

export function isChromeRuntimeAvailable(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime && typeof chrome.runtime.sendMessage === 'function')
  );
}

export async function sendRuntimeMessage<T = unknown>(
  msg: RuntimeMessage,
): Promise<RuntimeResponse<T>> {
  if (!isChromeRuntimeAvailable()) {
    return {
      ok: false,
      error: 'Chrome extension runtime is unavailable in this environment.',
    };
  }

  try {
    const response = (await chrome.runtime.sendMessage(msg)) as
      | RuntimeResponse<T>
      | undefined;

    if (!response || typeof response !== 'object') {
      return {
        ok: false,
        error: `No response received for ${msg.type}.`,
      };
    }

    return response;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function addRuntimeMessageListener(
  listener: (message: RuntimeMessage) => void,
): () => void {
  if (
    typeof chrome === 'undefined' ||
    !chrome.runtime?.onMessage?.addListener ||
    !chrome.runtime?.onMessage?.removeListener
  ) {
    return () => undefined;
  }

  const wrapped = (message: unknown): void => {
    if (message && typeof message === 'object' && 'type' in message) {
      listener(message as RuntimeMessage);
    }
  };

  chrome.runtime.onMessage.addListener(wrapped);
  return () => {
    chrome.runtime.onMessage.removeListener(wrapped);
  };
}

function assertRuntimeOk<T>(res: RuntimeResponse<T>, context: string): T | undefined {
  if (!res.ok) {
    throw new Error(res.error || `${context} failed.`);
  }
  return res.data;
}

function sanitizePathSegment(segment: string): string {
  return segment.replace(/[\\/:*?"<>|]/g, '_').trim();
}

function resolveSaveAsFilename(request: SaveAsRequest): string {
  const rawFile = request.file.trim() || `imacros_${Date.now()}`;
  const cleanFileBase = sanitizePathSegment(rawFile) || `imacros_${Date.now()}`;
  const allowedExts = SAVE_AS_EXTENSIONS[request.type];
  const lower = cleanFileBase.toLowerCase();
  const hasValidExt = allowedExts.some((ext) => lower.endsWith(ext));
  const finalFile = hasValidExt ? cleanFileBase : `${cleanFileBase}${allowedExts[0]}`;

  const rawFolder = request.folder?.trim();
  if (!rawFolder || rawFolder === '*') {
    return finalFile;
  }

  const folderSegments = rawFolder
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '.' && part !== '..')
    .map(sanitizePathSegment)
    .filter((part) => part.length > 0);

  return folderSegments.length > 0
    ? `${folderSegments.join('/')}/${finalFile}`
    : finalFile;
}

function extractScreenshotDataUrl(data: unknown): string | null {
  if (typeof data === 'string' && data.length > 0) {
    return data;
  }
  if (data && typeof data === 'object' && 'dataUrl' in data) {
    const value = (data as { dataUrl?: unknown }).dataUrl;
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return null;
}

export function createChromeMacroHostAdapter(
  callbacks: ChromeAdapterCallbacks,
): MacroHostAdapter {
  return {
    async urlGoto(url: string, timeoutPageSec?: number): Promise<void> {
      const res = await sendRuntimeMessage({
        type: 'URL_GOTO',
        url,
        timeoutPageSec,
      });
      assertRuntimeOk(res, `URL GOTO (${url})`);
    },

    async tabAction(action: TabAction): Promise<void> {
      const res = await sendRuntimeMessage({
        type: 'TAB_ACTION',
        action,
      });
      assertRuntimeOk(res, `TAB ${action.action}`);
    },

    async refresh(timeoutPageSec?: number): Promise<void> {
      const res = await sendRuntimeMessage({
        type: 'NAV_REFRESH',
        timeoutPageSec,
      });
      assertRuntimeOk(res, 'REFRESH');
    },

    async back(timeoutPageSec?: number): Promise<void> {
      const res = await sendRuntimeMessage({
        type: 'NAV_BACK',
        timeoutPageSec,
      });
      assertRuntimeOk(res, 'BACK');
    },

    async execDomCommand(command: DomCommandRequest): Promise<DomCommandResponse> {
      const res = await sendRuntimeMessage<DomCommandResponse>({
        type: 'EXEC_DOM_COMMAND',
        command,
      });
      const data = assertRuntimeOk(res, `${command.kind} command`);
      return data ?? { ok: true };
    },

    async saveAs(request: SaveAsRequest): Promise<void> {
      const filename = resolveSaveAsFilename(request);
      const mimeType = SAVE_AS_MIME_TYPES[request.type];

      if (request.type === 'PNG') {
        let dataUrl = request.dataUrl;
        if (!dataUrl) {
          const captureRes = await sendRuntimeMessage<{ dataUrl?: string } | string>({
            type: 'CAPTURE_SCREENSHOT',
            format: 'png',
          });
          const captureData = assertRuntimeOk(captureRes, 'CAPTURE_SCREENSHOT');
          dataUrl = extractScreenshotDataUrl(captureData) ?? undefined;
        }
        if (!dataUrl) {
          throw new Error('Screenshot capture did not return image data.');
        }

        const downloadRes = await sendRuntimeMessage({
          type: 'SAVE_DOWNLOAD',
          filename,
          dataUrl,
          mimeType,
          conflictAction: 'uniquify',
        });
        assertRuntimeOk(downloadRes, `SAVEAS PNG (${filename})`);
        return;
      }

      let content = request.content;
      if (
        content === undefined &&
        !request.dataUrl &&
        (request.type === 'HTM' || request.type === 'CPL' || request.type === 'TXT')
      ) {
        const domRes = await sendRuntimeMessage<DomCommandResponse>({
          type: 'EXEC_DOM_COMMAND',
          command: {
            kind: 'TAG',
            pos: '1',
            type: request.type === 'TXT' ? 'BODY' : 'HTML',
            attr: '*',
            extract: request.type === 'TXT' ? 'TXT' : 'HTM',
            timeoutStepSec: 2,
            highlightElement: false,
            replaySpeed: 'FAST',
          },
        });
        const captured = assertRuntimeOk(domRes, `SAVEAS ${request.type} capture`);
        content = captured?.extracted ?? '';
      }

      const downloadRes = await sendRuntimeMessage({
        type: 'SAVE_DOWNLOAD',
        filename,
        content: content ?? '',
        dataUrl: request.dataUrl,
        mimeType,
        conflictAction: 'uniquify',
      });
      assertRuntimeOk(downloadRes, `SAVEAS ${request.type} (${filename})`);
    },

    async loadDatasource(name: string): Promise<CsvDatasource | null> {
      return getDatasourceByName(name);
    },

    async clearCookies(): Promise<void> {
      const res = await sendRuntimeMessage({ type: 'CLEAR_COOKIES' });
      assertRuntimeOk(res, 'CLEAR cookies');
    },

    onLog(entry: LogEntry): void {
      callbacks.onLog(entry);
    },

    onProgress(progress: PlaybackProgress): void {
      callbacks.onProgress(progress);
    },

    onExtract(record: ExtractRecord): void {
      callbacks.onExtract(record);
      void appendExtractRecord(record).catch((error: unknown) => {
        callbacks.onLog({
          id: `log-extract-err-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          message: `Failed to save extracted record: ${error instanceof Error ? error.message : String(error)}`,
        });
      });
    },
  };
}
