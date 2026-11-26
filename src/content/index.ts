import type { DomCommandResponse, RuntimeMessage } from '../shared/types';

// Tahap 2B stub — full DOM command executor and TAG/EVENT recorder will replace this file.

const globalScope = globalThis as { __imacrosContentLoaded?: boolean };

if (!globalScope.__imacrosContentLoaded) {
  globalScope.__imacrosContentLoaded = true;

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: DomCommandResponse) => void,
    ): boolean => {
      if (message.type === 'EXEC_DOM_COMMAND') {
        sendResponse({
          ok: false,
          error: `DOM command ${message.command.kind} not implemented (Tahap 2B stub)`,
        });
        return false;
      }

      return false;
    },
  );
}
