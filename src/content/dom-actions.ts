import type {
  DomCommandResponse,
  EventDomCommand,
} from '../shared/types';
import { decodeImacrosString, wildcardMatch } from './selector';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'image',
  'checkbox',
  'radio',
  'file',
  'hidden',
]);

export function getWindowForDoc(doc: Document): Window & typeof globalThis {
  return (doc.defaultView ?? globalThis) as unknown as Window & typeof globalThis;
}

export function dispatchElementEvents(
  el: Element,
  events: Array<'focus' | 'input' | 'change' | 'blur'>,
): void {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const WinEvent = win.Event ?? Event;
  const WinFocusEvent = win.FocusEvent ?? FocusEvent;

  for (const eventName of events) {
    if (eventName === 'focus') {
      const wasActive = doc.activeElement === el;
      if (typeof (el as HTMLElement).focus === 'function') {
        try {
          (el as HTMLElement).focus();
        } catch {
          // Ignore focus errors on non-focusable nodes.
        }
      }
      if (wasActive || doc.activeElement !== el) {
        el.dispatchEvent(new WinFocusEvent('focus', { bubbles: false }));
      }
      continue;
    }

    if (eventName === 'blur') {
      const wasActive = doc.activeElement === el;
      if (wasActive && typeof (el as HTMLElement).blur === 'function') {
        try {
          (el as HTMLElement).blur();
        } catch {
          // Ignore blur errors.
        }
      }
      if (!wasActive || doc.activeElement === el) {
        el.dispatchEvent(new WinFocusEvent('blur', { bubbles: false }));
      }
      continue;
    }

    el.dispatchEvent(new WinEvent(eventName, { bubbles: true, cancelable: true }));
  }
}

export function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const proto =
    el.tagName.toUpperCase() === 'TEXTAREA'
      ? (win.HTMLTextAreaElement ?? HTMLTextAreaElement).prototype
      : (win.HTMLInputElement ?? HTMLInputElement).prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && typeof descriptor.set === 'function') {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
}

export function performMouseClick(el: Element): void {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const WinMouseEvent = win.MouseEvent ?? MouseEvent;

  if (typeof (el as HTMLElement).focus === 'function') {
    try {
      (el as HTMLElement).focus();
    } catch {
      // Ignore focus failures.
    }
  }

  el.dispatchEvent(
    new WinMouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
  );
  el.dispatchEvent(
    new WinMouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }),
  );

  if (typeof (el as HTMLElement).click === 'function') {
    (el as HTMLElement).click();
  } else {
    el.dispatchEvent(
      new WinMouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
    );
  }
}

export function extractFromElement(el: Element, extractSpec: string): string {
  const mode = extractSpec.trim().toUpperCase();
  const tag = el.tagName.toUpperCase();

  switch (mode) {
    case 'TXT': {
      if (tag === 'SELECT') {
        const select = el as HTMLSelectElement;
        const selected = select.options?.[select.selectedIndex];
        return (selected?.textContent ?? '').trim();
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        return (el as HTMLInputElement | HTMLTextAreaElement).value ?? '';
      }
      return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    }
    case 'TXTALL': {
      if (tag === 'SELECT') {
        const select = el as HTMLSelectElement;
        return Array.from(select.options)
          .map((opt) => (opt.textContent ?? '').trim())
          .join('[OPTION]');
      }
      return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    }
    case 'HTM':
      return el.outerHTML;
    case 'HREF': {
      const propHref = (el as { href?: unknown }).href;
      if (typeof propHref === 'string' && propHref.length > 0) {
        return propHref;
      }
      return el.getAttribute('href') ?? '';
    }
    case 'ALT':
      return el.getAttribute('alt') ?? '';
    case 'TITLE':
      return el.getAttribute('title') ?? '';
    case 'CHECKED':
      return 'checked' in el && (el as { checked?: boolean }).checked ? 'YES' : 'NO';
    default:
      return el.getAttribute(mode.toLowerCase()) ?? '';
  }
}

export function selectDropdownOption(
  select: HTMLSelectElement,
  rawContent: string,
): string | null {
  const decoded = decodeImacrosString(rawContent);
  const options = Array.from(select.options);
  let chosen: HTMLOptionElement | undefined;

  if (decoded.startsWith('%')) {
    const pattern = decoded.slice(1);
    chosen =
      options.find((opt) => opt.value === pattern) ??
      options.find((opt) => wildcardMatch(opt.value, pattern));
  } else if (decoded.startsWith('$')) {
    const pattern = decoded.slice(1);
    chosen = options.find((opt) => {
      const text = (opt.textContent ?? '').trim();
      const label = (opt.label ?? '').trim();
      return (
        wildcardMatch(text, pattern) ||
        (label.length > 0 && wildcardMatch(label, pattern))
      );
    });
  } else if (decoded.startsWith('#')) {
    const idx = Number.parseInt(decoded.slice(1), 10);
    if (Number.isInteger(idx) && idx >= 1 && idx <= options.length) {
      chosen = options[idx - 1];
    }
  } else {
    chosen =
      options.find((opt) => opt.value === decoded) ??
      options.find((opt) => (opt.textContent ?? '').trim() === decoded) ??
      options.find((opt) => wildcardMatch((opt.textContent ?? '').trim(), decoded));
  }

  if (!chosen) {
    return `Option matching "${rawContent}" not found in <select>.`;
  }

  if (!select.multiple) {
    for (const opt of options) {
      opt.selected = opt === chosen;
    }
  } else {
    chosen.selected = true;
  }
  select.value = chosen.value;
  dispatchElementEvents(select, ['focus', 'input', 'change', 'blur']);
  return null;
}

export function applyTagContent(
  el: Element,
  rawContent: string,
): DomCommandResponse {
  const matchedTag = el.tagName.toUpperCase();

  if (matchedTag === 'SELECT') {
    const err = selectDropdownOption(el as HTMLSelectElement, rawContent);
    if (err) {
      return { ok: false, error: err, matchedTag };
    }
    return { ok: true, matchedTag };
  }

  if (matchedTag === 'INPUT') {
    const input = el as HTMLInputElement;
    const inputType = (input.getAttribute('type') || 'text').toLowerCase();

    if (inputType === 'checkbox' || inputType === 'radio') {
      const decoded = decodeImacrosString(rawContent).trim().toUpperCase();
      const wantChecked =
        decoded === 'YES' || decoded === 'TRUE' || decoded === '1' || decoded === 'ON';
      const wantUnchecked =
        decoded === 'NO' || decoded === 'FALSE' || decoded === '0' || decoded === 'OFF';

      if (wantChecked) {
        if (!input.checked) {
          performMouseClick(input);
          if (!input.checked) {
            input.checked = true;
            dispatchElementEvents(input, ['input', 'change']);
          }
        }
      } else if (wantUnchecked) {
        if (input.checked) {
          if (inputType === 'checkbox') {
            performMouseClick(input);
          }
          if (input.checked) {
            input.checked = false;
            dispatchElementEvents(input, ['input', 'change']);
          }
        }
      } else {
        performMouseClick(input);
      }
      return { ok: true, matchedTag };
    }

    if (NON_TEXT_INPUT_TYPES.has(inputType)) {
      performMouseClick(input);
      return { ok: true, matchedTag };
    }

    const decoded = decodeImacrosString(rawContent);
    setNativeInputValue(input, decoded);
    dispatchElementEvents(input, ['focus', 'input', 'change', 'blur']);
    return { ok: true, matchedTag };
  }

  if (matchedTag === 'TEXTAREA') {
    const textarea = el as HTMLTextAreaElement;
    const decoded = decodeImacrosString(rawContent);
    setNativeInputValue(textarea, decoded);
    dispatchElementEvents(textarea, ['focus', 'input', 'change', 'blur']);
    return { ok: true, matchedTag };
  }

  if (
    (el as HTMLElement).isContentEditable ||
    el.getAttribute('contenteditable') === 'true'
  ) {
    el.textContent = decodeImacrosString(rawContent);
    dispatchElementEvents(el, ['focus', 'input', 'change', 'blur']);
    return { ok: true, matchedTag };
  }

  performMouseClick(el);
  return { ok: true, matchedTag };
}

function parseModifiers(modifiers?: string): {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
} {
  const tokens = (modifiers ?? '')
    .toLowerCase()
    .split(/[+,\s]+/)
    .filter(Boolean);
  return {
    ctrlKey: tokens.includes('ctrl') || tokens.includes('control'),
    shiftKey: tokens.includes('shift'),
    altKey: tokens.includes('alt') || tokens.includes('option'),
    metaKey:
      tokens.includes('meta') || tokens.includes('cmd') || tokens.includes('command'),
  };
}

function resolveKeyCode(key: string | number | undefined): {
  key: string;
  keyCode: number;
} {
  if (typeof key === 'number') {
    if (key === 13) return { key: 'Enter', keyCode: 13 };
    if (key === 9) return { key: 'Tab', keyCode: 9 };
    if (key === 27) return { key: 'Escape', keyCode: 27 };
    if (key === 8) return { key: 'Backspace', keyCode: 8 };
    return { key: String.fromCharCode(key), keyCode: key };
  }
  if (typeof key === 'string' && key.length > 0) {
    const lower = key.toLowerCase();
    if (lower === 'enter') return { key: 'Enter', keyCode: 13 };
    if (lower === 'tab') return { key: 'Tab', keyCode: 9 };
    if (lower === 'escape' || lower === 'esc') return { key: 'Escape', keyCode: 27 };
    return { key, keyCode: key.charCodeAt(0) };
  }
  return { key: '', keyCode: 0 };
}

export function dispatchDomEventCommand(
  el: Element,
  command: EventDomCommand,
): DomCommandResponse {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const WinMouseEvent = win.MouseEvent ?? MouseEvent;
  const WinKeyboardEvent = win.KeyboardEvent ?? KeyboardEvent;
  const WinEvent = win.Event ?? Event;

  const evType = command.eventType.trim().toLowerCase();
  const mods = parseModifiers(command.modifiers);
  const button = command.button ?? 0;
  const clientX = command.point?.x ?? 0;
  const clientY = command.point?.y ?? 0;
  const matchedTag = el.tagName.toUpperCase();

  if (evType === 'click') {
    if (typeof (el as HTMLElement).focus === 'function') {
      try {
        (el as HTMLElement).focus();
      } catch {
        // Ignore focus failures.
      }
    }
    const mouseOpts = {
      bubbles: true,
      cancelable: true,
      button,
      clientX,
      clientY,
      ...mods,
    };
    el.dispatchEvent(new WinMouseEvent('mousedown', mouseOpts));
    el.dispatchEvent(new WinMouseEvent('mouseup', mouseOpts));

    const hasModifiers =
      mods.ctrlKey || mods.shiftKey || mods.altKey || mods.metaKey;
    if (
      button === 0 &&
      !hasModifiers &&
      typeof (el as HTMLElement).click === 'function'
    ) {
      (el as HTMLElement).click();
    } else {
      el.dispatchEvent(new WinMouseEvent('click', mouseOpts));
    }
    if (button === 2) {
      el.dispatchEvent(new WinMouseEvent('contextmenu', mouseOpts));
    }
    return { ok: true, matchedTag };
  }

  if (
    evType === 'dblclick' ||
    evType === 'mouseover' ||
    evType === 'mouseenter' ||
    evType === 'mouseleave' ||
    evType === 'mouseout' ||
    evType === 'mousemove' ||
    evType === 'mousedown' ||
    evType === 'mouseup' ||
    evType === 'contextmenu'
  ) {
    el.dispatchEvent(
      new WinMouseEvent(evType, {
        bubbles: evType !== 'mouseenter' && evType !== 'mouseleave',
        cancelable: true,
        button,
        clientX,
        clientY,
        ...mods,
      }),
    );
    return { ok: true, matchedTag };
  }

  if (evType === 'focus' || evType === 'blur') {
    dispatchElementEvents(el, [evType]);
    return { ok: true, matchedTag };
  }

  if (evType === 'input' || evType === 'change') {
    el.dispatchEvent(new WinEvent(evType, { bubbles: true, cancelable: true }));
    return { ok: true, matchedTag };
  }

  if (evType === 'keypress' || evType === 'keydown' || evType === 'keyup') {
    const textToType = command.chars ?? command.char;
    const isTextControl =
      (matchedTag === 'INPUT' &&
        !NON_TEXT_INPUT_TYPES.has((el.getAttribute('type') || 'text').toLowerCase())) ||
      matchedTag === 'TEXTAREA';

    if (textToType !== undefined && textToType.length > 0) {
      const decodedText = decodeImacrosString(textToType);
      if (typeof (el as HTMLElement).focus === 'function') {
        try {
          (el as HTMLElement).focus();
        } catch {
          // Ignore focus failures.
        }
      }
      for (const ch of decodedText) {
        const charCode = ch.charCodeAt(0);
        const keyOpts = {
          bubbles: true,
          cancelable: true,
          key: ch,
          keyCode: charCode,
          ...mods,
        };
        el.dispatchEvent(new WinKeyboardEvent('keydown', keyOpts));
        el.dispatchEvent(
          new WinKeyboardEvent('keypress', { ...keyOpts, charCode }),
        );
        if (isTextControl) {
          const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
          setNativeInputValue(inputEl, `${inputEl.value}${ch}`);
          el.dispatchEvent(new WinEvent('input', { bubbles: true, cancelable: true }));
        }
        el.dispatchEvent(new WinKeyboardEvent('keyup', keyOpts));
      }
      if (isTextControl) {
        el.dispatchEvent(new WinEvent('change', { bubbles: true, cancelable: true }));
      }
      return { ok: true, matchedTag };
    }

    const resolved = resolveKeyCode(command.key);
    el.dispatchEvent(
      new WinKeyboardEvent(evType, {
        bubbles: true,
        cancelable: true,
        key: resolved.key,
        keyCode: resolved.keyCode,
        ...mods,
      }),
    );
    return { ok: true, matchedTag };
  }

  el.dispatchEvent(new WinEvent(evType, { bubbles: true, cancelable: true }));
  return { ok: true, matchedTag };
}
