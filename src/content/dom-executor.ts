import type {
  DomCommandResponse,
  EventDomCommand,
  FrameDomCommand,
  FrameSelector,
  OnDialogDomCommand,
  PromptDomCommand,
  TagDomCommand,
} from '../shared/types';
import {
  applyTagContent,
  dispatchDomEventCommand,
  extractFromElement,
  getWindowForDoc,
  performMouseClick,
} from './dom-actions';
import { highlightElement } from './highlight';
import { findTagElement, wildcardMatch } from './selector';

export interface OnDialogPolicy {
  pos: number;
  button: 'YES' | 'NO' | 'OK' | 'CANCEL';
  content?: string;
}

export interface DomExecutorOptions {
  rootDoc?: Document;
  retryIntervalMs?: number;
}

type DomCommand =
  | TagDomCommand
  | EventDomCommand
  | FrameDomCommand
  | PromptDomCommand
  | OnDialogDomCommand;

const DEFAULT_RETRY_INTERVAL_MS = 150;
const DEFAULT_STEP_TIMEOUT_SEC = 6;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DomExecutor {
  private readonly rootDoc: Document;
  private readonly retryIntervalMs: number;
  private lastAnchor: Element | null = null;
  private activeFrameSelector?: FrameSelector;
  private dialogPolicies: OnDialogPolicy[] = [];

  constructor(options: DomExecutorOptions = {}) {
    this.rootDoc = options.rootDoc ?? document;
    this.retryIntervalMs = options.retryIntervalMs ?? DEFAULT_RETRY_INTERVAL_MS;
  }

  resetState(): void {
    this.lastAnchor = null;
    this.activeFrameSelector = undefined;
    this.dialogPolicies = [];
  }

  getDialogPolicies(): OnDialogPolicy[] {
    return [...this.dialogPolicies];
  }

  resolveTargetDocument(
    frameSelector?: FrameSelector,
    baseDoc: Document = this.rootDoc,
  ): Document {
    const selector = frameSelector ?? this.activeFrameSelector;
    if (!selector) {
      return baseDoc;
    }

    if (selector.index === 0 && !selector.name) {
      return baseDoc;
    }

    const frames = Array.from(baseDoc.querySelectorAll('iframe, frame'));
    let targetFrame: Element | undefined;

    if (selector.name) {
      targetFrame = frames.find((frame) => {
        const nameAttr = frame.getAttribute('name') ?? '';
        const idAttr = frame.getAttribute('id') ?? '';
        return (
          wildcardMatch(nameAttr, selector.name!) ||
          wildcardMatch(idAttr, selector.name!)
        );
      });
      if (!targetFrame) {
        throw new Error(`Frame named "${selector.name}" was not found.`);
      }
    } else if (typeof selector.index === 'number' && selector.index > 0) {
      targetFrame = frames[selector.index - 1];
      if (!targetFrame) {
        throw new Error(
          `Frame index F=${selector.index} was not found (${frames.length} frames present).`,
        );
      }
    } else {
      return baseDoc;
    }

    let contentDoc: Document | null = null;
    try {
      contentDoc = (targetFrame as HTMLIFrameElement).contentDocument;
    } catch (error: unknown) {
      throw new Error(
        `Cannot access frame document (possible cross-origin restriction): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!contentDoc) {
      throw new Error('Target frame document is unavailable or cross-origin.');
    }

    return contentDoc;
  }

  async execute(command: DomCommand): Promise<DomCommandResponse> {
    switch (command.kind) {
      case 'FRAME':
        return this.executeFrame(command);
      case 'PROMPT':
        return this.executePrompt(command);
      case 'ONDIALOG':
        return this.executeOnDialog(command);
      case 'TAG':
        return this.executeTag(command);
      case 'EVENT':
        return this.executeEvent(command);
    }
  }

  private executeFrame(command: FrameDomCommand): DomCommandResponse {
    const nextSelector: FrameSelector = {
      index: command.frameIndex,
      name: command.frameName,
    };

    try {
      this.resolveTargetDocument(nextSelector, this.rootDoc);
      this.activeFrameSelector =
        nextSelector.index === 0 && !nextSelector.name ? undefined : nextSelector;
      return { ok: true };
    } catch (error: unknown) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private executePrompt(command: PromptDomCommand): DomCommandResponse {
    const doc = this.resolveTargetDocument(command.frameSelector, this.rootDoc);
    const win = getWindowForDoc(doc);
    const value = win.prompt(command.message, command.defaultValue ?? '');
    if (value === null) {
      return { ok: false, error: 'Prompt cancelled by user.' };
    }
    return { ok: true, promptValue: value };
  }

  private executeOnDialog(command: OnDialogDomCommand): DomCommandResponse {
    this.dialogPolicies.push({
      pos: command.pos,
      button: command.button,
      content: command.content,
    });
    const host = this.rootDoc.documentElement;
    if (host) {
      host.setAttribute(
        'data-imacros-ondialog',
        JSON.stringify(this.dialogPolicies[this.dialogPolicies.length - 1]),
      );
    }
    return { ok: true };
  }

  private async waitForLookup<T>(
    timeoutStepSec: number,
    lookup: () => T | null,
  ): Promise<{ value: T | null; error?: Error }> {
    const timeoutMs = Math.max(0, timeoutStepSec) * 1000;
    const deadline = Date.now() + timeoutMs;
    let lastError: Error | undefined;

    while (true) {
      lastError = undefined;
      try {
        const found = lookup();
        if (found !== null) {
          return { value: found };
        }
      } catch (error: unknown) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return { value: null, error: lastError };
      }

      await sleep(Math.min(this.retryIntervalMs, remaining));
    }
  }

  private async executeTag(command: TagDomCommand): Promise<DomCommandResponse> {
    const timeoutSec = command.timeoutStepSec ?? DEFAULT_STEP_TIMEOUT_SEC;
    const lookupResult = await this.waitForLookup(timeoutSec, () => {
      const targetDoc = this.resolveTargetDocument(command.frameSelector, this.rootDoc);
      return findTagElement(
        targetDoc,
        {
          pos: command.pos,
          type: command.type,
          form: command.form,
          attr: command.attr,
        },
        this.lastAnchor,
      );
    });

    if (!lookupResult.value) {
      if (lookupResult.error) {
        return { ok: false, error: lookupResult.error.message };
      }
      if (command.extract) {
        return {
          ok: true,
          extracted: '#EANF#',
          matchedTag: command.type,
        };
      }
      return {
        ok: false,
        error: `Element not found for TAG POS=${command.pos} TYPE=${command.type}${
          command.attr ? ` ATTR=${command.attr}` : ''
        }`,
      };
    }

    const el = lookupResult.value;
    this.lastAnchor = el;

    if (typeof (el as HTMLElement).scrollIntoView === 'function') {
      try {
        (el as HTMLElement).scrollIntoView({ block: 'center', inline: 'nearest' });
      } catch {
        // Ignore scroll errors in environments without layout.
      }
    }

    if (command.highlightElement) {
      highlightElement(el, 'replay');
    }

    const matchedTag = el.tagName.toUpperCase();

    if (command.extract) {
      return {
        ok: true,
        extracted: extractFromElement(el, command.extract),
        matchedTag,
      };
    }

    if (command.content !== undefined) {
      return applyTagContent(el, command.content);
    }

    performMouseClick(el);
    return { ok: true, matchedTag };
  }

  private findEventTarget(doc: Document, command: EventDomCommand): Element | null {
    if (command.selector) {
      return doc.querySelector(command.selector);
    }

    if (command.xpath) {
      const win = getWindowForDoc(doc);
      const resultType = win.XPathResult?.FIRST_ORDERED_NODE_TYPE ?? 9;
      const evaluated = doc.evaluate(command.xpath, doc, null, resultType, null);
      const node = evaluated.singleNodeValue;
      return node && node.nodeType === 1 ? (node as Element) : null;
    }

    if (command.point && typeof doc.elementFromPoint === 'function') {
      return doc.elementFromPoint(command.point.x, command.point.y);
    }

    return doc.activeElement;
  }

  private async executeEvent(command: EventDomCommand): Promise<DomCommandResponse> {
    const timeoutSec = command.timeoutStepSec ?? DEFAULT_STEP_TIMEOUT_SEC;
    const lookupResult = await this.waitForLookup(timeoutSec, () => {
      const targetDoc = this.resolveTargetDocument(command.frameSelector, this.rootDoc);
      return this.findEventTarget(targetDoc, command);
    });

    if (!lookupResult.value) {
      if (lookupResult.error) {
        return { ok: false, error: lookupResult.error.message };
      }
      const descriptor = command.selector ?? command.xpath ?? 'activeElement';
      return {
        ok: false,
        error: `Target element not found for EVENT TYPE=${command.eventType} (${descriptor})`,
      };
    }

    const el = lookupResult.value;
    if (command.highlightElement) {
      highlightElement(el, 'replay');
    }

    return dispatchDomEventCommand(el, command);
  }
}
