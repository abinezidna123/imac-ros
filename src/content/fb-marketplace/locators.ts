import {
  getWindowForDoc,
  performMouseClick,
  setNativeInputValue,
} from '../dom-actions';
import { highlightElement, isOverlayElement } from '../highlight';
import { scoreLabelMatch } from './labels';

export * from './labels';

const NON_TEXT_INPUT_TYPES = new Set([
  'hidden',
  'file',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'image',
]);

export function isElementVisible(el: Element | null): boolean {
  if (!el || !el.isConnected) {
    return false;
  }
  if (isOverlayElement(el)) {
    return false;
  }
  if (
    el.tagName.toUpperCase() === 'INPUT' &&
    (el.getAttribute('type') || '').toLowerCase() === 'hidden'
  ) {
    return false;
  }

  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);

  let current: Element | null = el;
  while (current) {
    if (current.hasAttribute('hidden')) {
      return false;
    }
    if ((current.getAttribute('aria-hidden') || '').toLowerCase() === 'true') {
      return false;
    }

    const htmlEl = current as HTMLElement;
    if (htmlEl.style) {
      if (htmlEl.style.display === 'none' || htmlEl.style.visibility === 'hidden') {
        return false;
      }
      if (htmlEl.style.opacity === '0') {
        return false;
      }
    }

    if (typeof win.getComputedStyle === 'function') {
      try {
        const computed = win.getComputedStyle(current);
        if (
          computed.display === 'none' ||
          computed.visibility === 'hidden' ||
          computed.visibility === 'collapse' ||
          computed.opacity === '0'
        ) {
          return false;
        }
      } catch {
        // Ignore computed style failures on detached or exotic nodes.
      }
    }

    current = current.parentElement;
  }

  return true;
}

export function isElementEnabled(el: Element | null): boolean {
  if (!el) {
    return false;
  }
  if (el.hasAttribute('disabled')) {
    return false;
  }
  if ((el as HTMLButtonElement).disabled === true) {
    return false;
  }
  if ((el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') {
    return false;
  }
  return true;
}

function extractLabelTextExcludingControls(labelEl: Element): string {
  const parts: string[] = [];
  const skipTags = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'BUTTON']);

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? '').trim();
      if (text) {
        parts.push(text);
      }
      return;
    }
    if (node.nodeType !== 1) {
      return;
    }
    const element = node as Element;
    const tag = element.tagName.toUpperCase();
    const role = (element.getAttribute('role') || '').toLowerCase();
    if (
      skipTags.has(tag) ||
      role === 'listbox' ||
      role === 'option' ||
      role === 'menu' ||
      role === 'menuitem' ||
      role === 'combobox' ||
      element.getAttribute('contenteditable') === 'true'
    ) {
      return;
    }
    for (const child of Array.from(element.childNodes)) {
      walk(child);
    }
  };

  walk(labelEl);
  return parts.join(' ').trim();
}

export function getControlLabelCandidates(
  el: Element,
  doc: Document,
): string[] {
  const candidates: string[] = [];

  const pushIfPresent = (value: string | null | undefined): void => {
    if (value && value.trim()) {
      candidates.push(value.trim());
    }
  };

  pushIfPresent(el.getAttribute('aria-label'));
  pushIfPresent(el.getAttribute('placeholder'));
  pushIfPresent(el.getAttribute('title'));

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/).filter(Boolean)) {
      const labelNode = doc.getElementById(id);
      if (labelNode) {
        pushIfPresent(labelNode.textContent);
      }
    }
  }

  if (el.id) {
    for (const label of Array.from(doc.querySelectorAll('label[for]'))) {
      if (label.getAttribute('for') === el.id) {
        pushIfPresent(extractLabelTextExcludingControls(label));
      }
    }
  }

  const enclosingLabel = el.closest('label');
  if (enclosingLabel) {
    pushIfPresent(enclosingLabel.getAttribute('aria-label'));
    pushIfPresent(extractLabelTextExcludingControls(enclosingLabel));
  }

  return candidates;
}

export function findFieldByLabels(
  root: Document | Element,
  labels: readonly string[],
): HTMLElement | null {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument ?? document;
  const selector = 'input, textarea, [contenteditable="true"], [role="textbox"]';
  const nodes = Array.from(root.querySelectorAll(selector));

  let bestEl: HTMLElement | null = null;
  let bestScore = 0;

  for (const node of nodes) {
    if (!isElementVisible(node) || !isElementEnabled(node)) {
      continue;
    }
    const tag = node.tagName.toUpperCase();
    if (tag === 'INPUT') {
      const inputType = (node.getAttribute('type') || 'text').toLowerCase();
      if (NON_TEXT_INPUT_TYPES.has(inputType)) {
        continue;
      }
    }

    const candidates = getControlLabelCandidates(node, doc);
    const score = scoreLabelMatch(candidates, labels);
    if (score > bestScore) {
      bestScore = score;
      bestEl = node as HTMLElement;
    }
  }

  return bestEl;
}

export function findComboboxByLabels(
  root: Document | Element,
  labels: readonly string[],
): HTMLElement | null {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument ?? document;
  const directSelector =
    'select, [role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="menu"]';

  let bestEl: HTMLElement | null = null;
  let bestScore = 0;

  for (const node of Array.from(root.querySelectorAll(directSelector))) {
    if (!isElementVisible(node) || !isElementEnabled(node)) {
      continue;
    }
    const candidates = getControlLabelCandidates(node, doc);
    const score = scoreLabelMatch(candidates, labels);
    if (score > bestScore) {
      bestScore = score;
      bestEl = node as HTMLElement;
    }
  }

  if (bestEl) {
    return bestEl;
  }

  for (const label of Array.from(root.querySelectorAll('label'))) {
    if (!isElementVisible(label)) {
      continue;
    }
    const labelText = extractLabelTextExcludingControls(label);
    const labelCandidates = [label.getAttribute('aria-label') ?? '', labelText].filter(
      Boolean,
    );
    const score = scoreLabelMatch(labelCandidates, labels);
    if (score <= bestScore) {
      continue;
    }

    const trigger = label.querySelector<HTMLElement>(
      'select, [role="combobox"], [aria-haspopup], button, [role="button"], [tabindex="0"]',
    );
    if (trigger && isElementVisible(trigger) && isElementEnabled(trigger)) {
      bestScore = score;
      bestEl = trigger;
    }
  }

  return bestEl;
}

export function findButtonOrMenuItemByLabels(
  root: Document | Element,
  labels: readonly string[],
  options: { onlyEnabled?: boolean } = {},
): HTMLElement | null {
  const selector =
    'button, [role="button"], [role="menuitem"], [role="menuitemradio"], a[role="button"]';
  const nodes = Array.from(root.querySelectorAll(selector));

  let bestEl: HTMLElement | null = null;
  let bestScore = 0;

  for (const node of nodes) {
    if (!isElementVisible(node)) {
      continue;
    }
    const enabled = isElementEnabled(node);
    if (options.onlyEnabled && !enabled) {
      continue;
    }

    const candidates: string[] = [];
    const ariaLabel = node.getAttribute('aria-label');
    const titleAttr = node.getAttribute('title');
    const text = (node.textContent ?? '').trim();
    if (ariaLabel) candidates.push(ariaLabel);
    if (titleAttr) candidates.push(titleAttr);
    if (text) candidates.push(text);

    const rawScore = scoreLabelMatch(candidates, labels);
    if (rawScore <= 0) {
      continue;
    }

    const effectiveScore = rawScore + (enabled ? 20 : 0);
    if (effectiveScore > bestScore) {
      bestScore = effectiveScore;
      bestEl = node as HTMLElement;
    }
  }

  return bestEl;
}

export function setReactTextValue(el: HTMLElement, value: string): void {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const WinEvent = win.Event ?? Event;
  const WinFocusEvent = win.FocusEvent ?? FocusEvent;
  const WinInputEvent = win.InputEvent ?? globalThis.InputEvent;

  const wasFocused = doc.activeElement === el;
  if (typeof el.focus === 'function') {
    try {
      el.focus();
    } catch {
      // Ignore focus errors on non-focusable nodes.
    }
  }
  if (wasFocused || doc.activeElement !== el) {
    el.dispatchEvent(new WinFocusEvent('focus', { bubbles: false }));
  }

  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    setNativeInputValue(el as HTMLInputElement | HTMLTextAreaElement, value);
  } else {
    el.textContent = value;
  }

  let inputEvent: Event;
  if (typeof WinInputEvent === 'function') {
    try {
      inputEvent = new WinInputEvent('input', {
        bubbles: true,
        cancelable: true,
        data: value,
        inputType: 'insertText',
      });
    } catch {
      inputEvent = new WinEvent('input', { bubbles: true, cancelable: true });
    }
  } else {
    inputEvent = new WinEvent('input', { bubbles: true, cancelable: true });
  }
  el.dispatchEvent(inputEvent);
  el.dispatchEvent(new WinEvent('change', { bubbles: true, cancelable: true }));

  const stillFocused = doc.activeElement === el;
  if (stillFocused && typeof el.blur === 'function') {
    try {
      el.blur();
    } catch {
      // Ignore blur errors.
    }
  }
  if (!stillFocused || doc.activeElement === el) {
    el.dispatchEvent(new WinFocusEvent('blur', { bubbles: false }));
  }
}

export function sleepJitter(minMs: number, maxMs: number): Promise<void> {
  if (!Number.isFinite(maxMs) || maxMs <= 0) {
    return Promise.resolve();
  }
  const safeMin = Number.isFinite(minMs) ? Math.max(0, minMs) : 0;
  const lo = Math.min(safeMin, maxMs);
  const hi = Math.max(lo, maxMs);
  const delay = lo + Math.floor(Math.random() * (hi - lo + 1));
  if (delay <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, delay);
  });
}

function findMatchingPopupOption(
  doc: Document,
  triggerEl: HTMLElement,
  targetLabels: readonly string[],
): HTMLElement | null {
  const roots: Array<Document | Element> = [];
  const controlledId =
    triggerEl.getAttribute('aria-controls') || triggerEl.getAttribute('aria-owns');
  if (controlledId) {
    const controlledEl = doc.getElementById(controlledId);
    if (controlledEl && isElementVisible(controlledEl)) {
      roots.push(controlledEl);
    }
  }
  roots.push(doc);

  const optionSelector =
    '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="listbox"] li, [role="listbox"] [role="button"]';

  for (const root of roots) {
    let bestEl: HTMLElement | null = null;
    let bestScore = 0;

    for (const node of Array.from(root.querySelectorAll(optionSelector))) {
      if (!isElementVisible(node) || !isElementEnabled(node)) {
        continue;
      }
      const candidates = [
        node.getAttribute('aria-label') ?? '',
        node.getAttribute('data-value') ?? '',
        (node.textContent ?? '').trim(),
      ].filter(Boolean);

      const score = scoreLabelMatch(candidates, targetLabels);
      if (score > bestScore) {
        bestScore = score;
        bestEl = node as HTMLElement;
      }
    }

    if (bestEl) {
      return bestEl;
    }
  }

  return null;
}

export async function selectSemanticOption(
  doc: Document,
  triggerEl: HTMLElement,
  targetLabels: readonly string[],
  delayMs = 0,
): Promise<boolean> {
  if (triggerEl.tagName.toUpperCase() === 'SELECT') {
    const select = triggerEl as HTMLSelectElement;
    const options = Array.from(select.options);

    let bestOption: HTMLOptionElement | null = null;
    let bestScore = 0;

    for (const option of options) {
      if (option.disabled) {
        continue;
      }
      const candidates = [
        (option.textContent ?? '').trim(),
        (option.label ?? '').trim(),
        (option.value ?? '').trim(),
      ].filter(Boolean);
      const score = scoreLabelMatch(candidates, targetLabels);
      if (score > bestScore) {
        bestScore = score;
        bestOption = option;
      }
    }

    if (!bestOption) {
      return false;
    }

    const win = getWindowForDoc(doc);
    const selectProto = (win.HTMLSelectElement ?? HTMLSelectElement).prototype;
    const descriptor = Object.getOwnPropertyDescriptor(selectProto, 'value');

    for (const option of options) {
      option.selected = option === bestOption;
    }
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(select, bestOption.value);
    } else {
      select.value = bestOption.value;
    }

    const WinEvent = win.Event ?? Event;
    select.dispatchEvent(new WinEvent('input', { bubbles: true, cancelable: true }));
    select.dispatchEvent(new WinEvent('change', { bubbles: true, cancelable: true }));
    highlightElement(select, 'replay', 450);
    return true;
  }

  highlightElement(triggerEl, 'replay', 450);
  performMouseClick(triggerEl);

  const deadline = delayMs > 0 ? Date.now() + Math.max(delayMs, 250) : 0;
  let option = findMatchingPopupOption(doc, triggerEl, targetLabels);

  if (!option) {
    await Promise.resolve();
    option = findMatchingPopupOption(doc, triggerEl, targetLabels);
  }

  while (!option && delayMs > 0 && Date.now() < deadline) {
    await sleepJitter(30, 50);
    option = findMatchingPopupOption(doc, triggerEl, targetLabels);
  }

  if (!option) {
    return false;
  }

  highlightElement(option, 'replay', 450);
  performMouseClick(option);
  return true;
}
