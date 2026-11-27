import type {
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
} from '../shared/fb-marketplace';
import type {
  DomCommandRequest,
  DomCommandResponse,
  RuntimeResponse,
} from '../shared/types';
import { DomExecutor } from './dom-executor';
import { executeFbMarketplaceAction } from './fb-marketplace';
import { DomRecorder } from './recorder';

export type ContentInboundMessage =
  | { type: 'PING' }
  | { type: 'EXEC_DOM_COMMAND'; command: DomCommandRequest }
  | { type: 'EXEC_FB_MARKETPLACE'; action: FbMarketplaceContentAction }
  | { type: 'START_RECORDING'; mode: 'TAG' | 'EVENT'; tabId?: number }
  | { type: 'STOP_RECORDING'; tabId?: number };

export function createContentMessageHandler(
  executor = new DomExecutor(),
  recorder = new DomRecorder(),
) {
  return (
    message: ContentInboundMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (
      response: DomCommandResponse | FbMarketplaceContentResponse | RuntimeResponse,
    ) => void,
  ): boolean => {
    if (!message || typeof message !== 'object') {
      return false;
    }

    switch (message.type) {
      case 'PING': {
        sendResponse({ ok: true, data: { ready: true } });
        return false;
      }

      case 'EXEC_DOM_COMMAND': {
        void executor
          .execute(message.command)
          .then((result) => {
            sendResponse(result);
          })
          .catch((error: unknown) => {
            sendResponse({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        return true;
      }

      case 'EXEC_FB_MARKETPLACE': {
        void executeFbMarketplaceAction(message.action)
          .then((result) => {
            sendResponse(result);
          })
          .catch((error: unknown) => {
            sendResponse({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        return true;
      }

      case 'START_RECORDING': {
        recorder.start(message.mode);
        sendResponse({ ok: true, data: { isRecording: true, mode: message.mode } });
        return false;
      }

      case 'STOP_RECORDING': {
        recorder.stop();
        sendResponse({ ok: true, data: { isRecording: false } });
        return false;
      }

      default:
        return false;
    }
  };
}

export function registerContentRuntime(): void {
  const globalScope = globalThis as { __imacrosContentLoaded?: boolean };
  if (globalScope.__imacrosContentLoaded) {
    return;
  }
  globalScope.__imacrosContentLoaded = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    const handler = createContentMessageHandler();
    chrome.runtime.onMessage.addListener(handler);
  }
}

registerContentRuntime();
