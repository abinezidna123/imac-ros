export const OVERLAY_ATTR = 'data-imacros-overlay';
export const RECORDING_INDICATOR_ID = 'imacros-recording-indicator';

export function isOverlayElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const maybeNode = target as { nodeType?: number; parentElement?: Element | null; closest?: (selector: string) => Element | null };
  let element: Element | null = null;
  if (maybeNode.nodeType === 1) {
    element = maybeNode as unknown as Element;
  } else if (maybeNode.parentElement) {
    element = maybeNode.parentElement;
  }
  if (!element || typeof element.closest !== 'function') {
    return false;
  }
  return element.closest(`[${OVERLAY_ATTR}="true"]`) !== null;
}

export function highlightElement(
  el: Element,
  mode: 'replay' | 'record',
  durationMs = 600,
): void {
  const doc = el.ownerDocument ?? document;
  const host = doc.documentElement ?? doc.body;
  if (!host || typeof el.getBoundingClientRect !== 'function') {
    return;
  }

  const rect = el.getBoundingClientRect();
  const overlay = doc.createElement('div');
  overlay.setAttribute(OVERLAY_ATTR, 'true');
  overlay.setAttribute('data-imacros-highlight-mode', mode);

  const borderColor = mode === 'replay' ? '#2563eb' : '#e11d48';
  const fillColor =
    mode === 'replay' ? 'rgba(37, 99, 235, 0.16)' : 'rgba(225, 29, 72, 0.16)';

  overlay.style.position = 'fixed';
  overlay.style.left = `${Math.max(0, rect.left - 2)}px`;
  overlay.style.top = `${Math.max(0, rect.top - 2)}px`;
  overlay.style.width = `${Math.max(8, rect.width + 4)}px`;
  overlay.style.height = `${Math.max(8, rect.height + 4)}px`;
  overlay.style.border = `2px solid ${borderColor}`;
  overlay.style.backgroundColor = fillColor;
  overlay.style.borderRadius = '4px';
  overlay.style.boxSizing = 'border-box';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '2147483647';
  overlay.style.transition = 'opacity 180ms ease-out';

  host.appendChild(overlay);

  const win = doc.defaultView ?? globalThis;
  win.setTimeout(() => {
    try {
      overlay.remove();
    } catch {
      // Ignore if document/node already detached.
    }
  }, durationMs);
}

export function showRecordingIndicator(
  mode: 'TAG' | 'EVENT',
  doc: Document = document,
): void {
  const win = doc.defaultView;
  if (win && win !== win.top) {
    return;
  }

  const host = doc.documentElement ?? doc.body;
  if (!host) {
    return;
  }

  let pill = doc.getElementById(RECORDING_INDICATOR_ID);
  if (!pill) {
    pill = doc.createElement('div');
    pill.id = RECORDING_INDICATOR_ID;
    pill.setAttribute(OVERLAY_ATTR, 'true');
    pill.style.position = 'fixed';
    pill.style.top = '12px';
    pill.style.right = '12px';
    pill.style.display = 'inline-flex';
    pill.style.alignItems = 'center';
    pill.style.gap = '8px';
    pill.style.padding = '6px 12px';
    pill.style.borderRadius = '9999px';
    pill.style.backgroundColor = 'rgba(15, 23, 42, 0.92)';
    pill.style.color = '#f8fafc';
    pill.style.fontFamily =
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    pill.style.fontSize = '12px';
    pill.style.fontWeight = '600';
    pill.style.boxShadow = '0 4px 14px rgba(0, 0, 0, 0.25)';
    pill.style.border = '1px solid rgba(244, 63, 94, 0.65)';
    pill.style.pointerEvents = 'none';
    pill.style.zIndex = '2147483647';

    const dot = doc.createElement('span');
    dot.style.width = '8px';
    dot.style.height = '8px';
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = '#f43f5e';
    dot.style.display = 'inline-block';

    const label = doc.createElement('span');
    label.setAttribute('data-imacros-indicator-label', 'true');

    pill.appendChild(dot);
    pill.appendChild(label);
    host.appendChild(pill);
  }

  const labelEl = pill.querySelector('[data-imacros-indicator-label="true"]');
  if (labelEl) {
    labelEl.textContent = `iMacRos Recording (${mode})`;
  }
}

export function hideRecordingIndicator(doc: Document = document): void {
  const pill = doc.getElementById(RECORDING_INDICATOR_ID);
  if (pill) {
    pill.remove();
  }
}
