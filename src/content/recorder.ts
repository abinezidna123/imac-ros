import type { RecordedCommandPayload } from '../shared/types';
import {
  hideRecordingIndicator,
  highlightElement,
  isOverlayElement,
  showRecordingIndicator,
} from './highlight';
import {
  encodeImacrosString,
  generateCssSelector,
  generateTagCommand,
} from './selector';

export type RecordingEmitFn = (payload: RecordedCommandPayload) => void;

export interface DomRecorderOptions {
  doc?: Document;
  emit?: RecordingEmitFn;
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'email',
  'password',
  'search',
  'tel',
  'url',
  'number',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
]);

function defaultEmit(payload: RecordedCommandPayload): void {
  try {
    const maybePromise = chrome.runtime?.sendMessage?.({
      type: 'RECORDED_COMMAND',
      payload,
    });
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => undefined);
    }
  } catch {
    // Ignore when background page is unavailable.
  }
}

function isTextInputElement(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') {
    return true;
  }
  if (tag !== 'INPUT') {
    return false;
  }
  const type = (el.getAttribute('type') || 'text').toLowerCase();
  return TEXT_INPUT_TYPES.has(type);
}

function isChangeControlledElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'SELECT' || tag === 'TEXTAREA') {
    return true;
  }
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type) || type === 'checkbox' || type === 'radio';
  }
  return false;
}

function normalizeInteractiveTarget(target: EventTarget | null): Element | null {
  if (!target || typeof target !== 'object') {
    return null;
  }
  const node = target as { nodeType?: number; parentElement?: Element | null };
  const rawEl =
    node.nodeType === 1 ? (target as unknown as Element) : node.parentElement ?? null;
  if (!rawEl) {
    return null;
  }
  const interactive = rawEl.closest(
    'button, a, input, select, textarea, [role="button"], [role="link"]',
  );
  return interactive ?? rawEl;
}

function quoteEventString(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export class DomRecorder {
  private readonly doc: Document;
  private readonly emit: RecordingEmitFn;
  private active = false;
  private mode: 'TAG' | 'EVENT' = 'TAG';
  private lastRecordedValues = new WeakMap<Element, string>();

  private readonly onClickBound: (event: MouseEvent) => void;
  private readonly onChangeBound: (event: Event) => void;
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor(options: DomRecorderOptions = {}) {
    this.doc = options.doc ?? document;
    this.emit = options.emit ?? defaultEmit;
    this.onClickBound = (event) => this.handleClick(event);
    this.onChangeBound = (event) => this.handleChange(event);
    this.onKeyDownBound = (event) => this.handleKeyDown(event);
  }

  isRecording(): boolean {
    return this.active;
  }

  getMode(): 'TAG' | 'EVENT' {
    return this.mode;
  }

  start(mode: 'TAG' | 'EVENT'): void {
    this.mode = mode;
    showRecordingIndicator(mode, this.doc);
    if (this.active) {
      return;
    }
    this.active = true;
    this.doc.addEventListener('click', this.onClickBound, true);
    this.doc.addEventListener('change', this.onChangeBound, true);
    this.doc.addEventListener('keydown', this.onKeyDownBound, true);
  }

  stop(): void {
    if (this.active) {
      this.active = false;
      this.doc.removeEventListener('click', this.onClickBound, true);
      this.doc.removeEventListener('change', this.onChangeBound, true);
      this.doc.removeEventListener('keydown', this.onKeyDownBound, true);
    }
    this.lastRecordedValues = new WeakMap<Element, string>();
    hideRecordingIndicator(this.doc);
  }

  private emitRecorded(el: Element, command: string, description: string): void {
    highlightElement(el, 'record');
    this.emit({
      command,
      description,
      url: this.doc.location?.href ?? '',
      timestamp: Date.now(),
    });
  }

  private emitTextInputValue(
    el: HTMLInputElement | HTMLTextAreaElement,
  ): void {
    const value = el.value;
    if (this.lastRecordedValues.get(el) === value) {
      return;
    }
    this.lastRecordedValues.set(el, value);

    if (this.mode === 'EVENT') {
      const selector = generateCssSelector(el);
      const command = `EVENT TYPE=KEYPRESS SELECTOR=${quoteEventString(
        selector,
      )} CHARS=${quoteEventString(value)}`;
      this.emitRecorded(el, command, `Type into ${el.tagName.toLowerCase()}`);
      return;
    }

    const encoded = encodeImacrosString(value);
    const generated = generateTagCommand(el, encoded);
    this.emitRecorded(el, generated.command, `Fill ${generated.type}`);
  }

  private handleClick(event: MouseEvent): void {
    if (!this.active || isOverlayElement(event.target)) {
      return;
    }

    const rawEl =
      (event.target as { nodeType?: number } | null)?.nodeType === 1
        ? (event.target as Element)
        : (event.target as { parentElement?: Element | null } | null)?.parentElement ?? null;

    if (!rawEl || rawEl === this.doc.documentElement || rawEl === this.doc.body) {
      return;
    }

    // Labels wired to a control delegate clicks directly to that control.
    const labelEl = rawEl.closest('label') as HTMLLabelElement | null;
    if (labelEl && labelEl.control) {
      return;
    }

    const targetEl = normalizeInteractiveTarget(event.target);
    if (!targetEl || isOverlayElement(targetEl)) {
      return;
    }

    // Form value controls are recorded on `change` to prevent noisy click+change pairs.
    if (isChangeControlledElement(targetEl)) {
      return;
    }

    if (this.mode === 'EVENT') {
      const selector = generateCssSelector(targetEl);
      const command = `EVENT TYPE=CLICK SELECTOR=${quoteEventString(selector)} BUTTON=${
        event.button ?? 0
      }`;
      this.emitRecorded(targetEl, command, `Click ${targetEl.tagName.toLowerCase()}`);
      return;
    }

    const generated = generateTagCommand(targetEl);
    this.emitRecorded(targetEl, generated.command, `Click ${generated.type}`);
  }

  private handleChange(event: Event): void {
    if (!this.active || isOverlayElement(event.target)) {
      return;
    }

    const target = event.target;
    if (!target || (target as { nodeType?: number }).nodeType !== 1) {
      return;
    }
    const el = target as Element;
    const tag = el.tagName.toUpperCase();

    if (isTextInputElement(el)) {
      this.emitTextInputValue(el);
      return;
    }

    if (tag === 'SELECT') {
      const select = el as HTMLSelectElement;
      const selected = select.options?.[select.selectedIndex];
      const value = selected ? selected.value : select.value;

      if (this.mode === 'EVENT') {
        const selector = generateCssSelector(select);
        const command = `EVENT TYPE=CLICK SELECTOR=${quoteEventString(selector)}`;
        this.emitRecorded(select, command, `Select option "${value}"`);
        return;
      }

      const content = `%${encodeImacrosString(value)}`;
      const generated = generateTagCommand(select, content);
      this.emitRecorded(select, generated.command, `Select "${value}"`);
      return;
    }

    if (tag === 'INPUT') {
      const input = el as HTMLInputElement;
      const inputType = (input.getAttribute('type') || 'text').toLowerCase();
      if (inputType === 'checkbox' || inputType === 'radio') {
        if (this.mode === 'EVENT') {
          const selector = generateCssSelector(input);
          const command = `EVENT TYPE=CLICK SELECTOR=${quoteEventString(selector)} BUTTON=0`;
          this.emitRecorded(input, command, `Toggle ${inputType}`);
          return;
        }

        const content = input.checked ? 'YES' : 'NO';
        const generated = generateTagCommand(input, content);
        this.emitRecorded(input, generated.command, `Set ${inputType} ${content}`);
      }
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.active || event.key !== 'Enter' || isOverlayElement(event.target)) {
      return;
    }

    const target = event.target;
    if (!target || (target as { nodeType?: number }).nodeType !== 1) {
      return;
    }
    const el = target as Element;

    if (el.tagName.toUpperCase() === 'TEXTAREA') {
      return;
    }

    if (isTextInputElement(el)) {
      this.emitTextInputValue(el);
    }

    if (this.mode === 'EVENT') {
      const selector = generateCssSelector(el);
      const command = `EVENT TYPE=KEYPRESS SELECTOR=${quoteEventString(selector)} KEY=13`;
      this.emitRecorded(el, command, 'Press Enter');
    }
  }
}
