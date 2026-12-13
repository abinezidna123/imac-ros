import type {
  FbLocationSuggestion,
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
  FbPhotoPayload,
} from '../../shared/fb-marketplace';
import { getWindowForDoc, performMouseClick } from '../dom-actions';
import { highlightElement, isOverlayElement } from '../highlight';
import {
  ACTION_LABELS,
  AVAILABILITY_LABELS,
  CONDITION_LABELS,
  FIELD_LABELS,
  findButtonOrMenuItemByLabels,
  findComboboxByLabels,
  findFieldByLabels,
  getControlLabelCandidates,
  isElementEnabled,
  isElementVisible,
  normalizeLabel,
  prioritizeLabels,
  scoreLabelMatch,
  selectSemanticOption,
  setReactTextValue,
  sleepJitter,
} from './locators';

export type FillCreateFormAction = Extract<
  FbMarketplaceContentAction,
  { kind: 'FILL_CREATE_FORM' }
>;
export type SearchLocationsAction = Extract<
  FbMarketplaceContentAction,
  { kind: 'SEARCH_LOCATIONS' }
>;

function createFallbackFileList(files: File[]): FileList {
  const list: Record<string | number | symbol, unknown> = {
    length: files.length,
    item(index: number): File | null {
      return files[index] ?? null;
    },
    [Symbol.iterator](): IterableIterator<File> {
      return files[Symbol.iterator]();
    },
  };
  files.forEach((file, index) => {
    list[index] = file;
  });
  return list as unknown as FileList;
}

export function dataUrlToFile(payload: FbPhotoPayload): File {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(
    payload.dataUrl.trim(),
  );
  if (!match) {
    throw new Error(`Invalid photo dataUrl for "${payload.name}".`);
  }

  const parsedMime = match[1]?.trim() || '';
  const isBase64 = Boolean(match[2]);
  const rawBody = match[3] ?? '';
  const mimeType =
    payload.mimeType?.trim() || parsedMime || 'application/octet-stream';

  let bytes: Uint8Array<ArrayBuffer>;
  if (isBase64) {
    const cleaned = rawBody.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const buffer = new ArrayBuffer(binary.length);
    bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    const decoded = decodeURIComponent(rawBody);
    const encoded = new TextEncoder().encode(decoded);
    const buffer = new ArrayBuffer(encoded.byteLength);
    bytes = new Uint8Array(buffer);
    bytes.set(encoded);
  }

  return new File([bytes], payload.name, { type: mimeType });
}

function findPhotoFileInput(doc: Document): HTMLInputElement | null {
  const allFileInputs = Array.from(
    doc.querySelectorAll<HTMLInputElement>('input[type="file"]'),
  ).filter((input) => !isOverlayElement(input) && !input.disabled);

  const imageInput = allFileInputs.find((input) =>
    (input.getAttribute('accept') || '').toLowerCase().includes('image'),
  );
  return imageInput ?? allFileInputs[0] ?? null;
}

export async function uploadMarketplacePhotos(
  photos: FbPhotoPayload[],
  doc: Document = document,
): Promise<FbMarketplaceContentResponse> {
  if (photos.length === 0) {
    return { ok: true, uploadedCount: 0 };
  }

  const fileInput = findPhotoFileInput(doc);
  if (!fileInput) {
    return {
      ok: false,
      error: 'Input unggah foto (input[type="file"]) tidak ditemukan di halaman.',
    };
  }

  const files = photos.map((photo) => dataUrlToFile(photo));
  const win = getWindowForDoc(doc);
  const WinDataTransfer = win.DataTransfer ?? globalThis.DataTransfer;

  let attached = false;
  if (typeof WinDataTransfer === 'function') {
    try {
      const dt = new WinDataTransfer();
      for (const file of files) {
        dt.items.add(file);
      }
      try {
        fileInput.files = dt.files;
      } catch {
        Object.defineProperty(fileInput, 'files', {
          configurable: true,
          value: dt.files,
        });
      }
      attached = true;
    } catch {
      attached = false;
    }
  }

  if (!attached) {
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: createFallbackFileList(files),
    });
  }

  const WinEvent = win.Event ?? Event;
  fileInput.dispatchEvent(new WinEvent('input', { bubbles: true, cancelable: true }));
  fileInput.dispatchEvent(new WinEvent('change', { bubbles: true, cancelable: true }));
  highlightElement(fileInput, 'replay', 500);

  return {
    ok: true,
    uploadedCount: files.length,
  };
}

function dispatchEnterKey(el: HTMLElement): void {
  const doc = el.ownerDocument ?? document;
  const win = getWindowForDoc(doc);
  const WinKeyboardEvent = win.KeyboardEvent ?? KeyboardEvent;

  if (typeof el.focus === 'function') {
    try {
      el.focus();
    } catch {
      // Ignore focus errors.
    }
  }

  const keyInit: KeyboardEventInit = {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  el.dispatchEvent(new WinKeyboardEvent('keydown', keyInit));
  el.dispatchEvent(new WinKeyboardEvent('keypress', keyInit));
  el.dispatchEvent(new WinKeyboardEvent('keyup', keyInit));
}

function findAutocompleteOptions(
  doc: Document,
  inputEl: HTMLElement,
): HTMLElement[] {
  const controlledId =
    inputEl.getAttribute('aria-controls') || inputEl.getAttribute('aria-owns');
  const root: Document | Element =
    (controlledId ? doc.getElementById(controlledId) : null) ?? doc;

  const optionSelector =
    '[role="option"], [role="listbox"] [role="menuitem"], [role="listbox"] li';
  return Array.from(root.querySelectorAll<HTMLElement>(optionSelector)).filter(
    (node) => isElementVisible(node) && isElementEnabled(node),
  );
}

async function selectLocationAutocomplete(
  doc: Document,
  locationEl: HTMLElement,
  locationValue: string,
  previouslyVisible: Set<Element>,
  delayMs: number,
): Promise<void> {
  const deadline = delayMs > 0 ? Date.now() + Math.min(delayMs, 350) : 0;

  const pickCandidate = (): HTMLElement | null => {
    const allOptions = findAutocompleteOptions(doc, locationEl);
    const controlledId =
      locationEl.getAttribute('aria-controls') ||
      locationEl.getAttribute('aria-owns');

    const freshOptions = controlledId
      ? allOptions
      : allOptions.filter((opt) => !previouslyVisible.has(opt));

    const candidates = freshOptions.length > 0 ? freshOptions : [];
    if (candidates.length === 0) {
      const matchingExisting = allOptions.find(
        (opt) =>
          scoreLabelMatch(
            [opt.getAttribute('aria-label') ?? '', opt.textContent ?? ''],
            [locationValue],
          ) > 0,
      );
      return matchingExisting ?? null;
    }

    const bestMatch = candidates.find(
      (opt) =>
        scoreLabelMatch(
          [opt.getAttribute('aria-label') ?? '', opt.textContent ?? ''],
          [locationValue],
        ) > 0,
    );
    return bestMatch ?? candidates[0] ?? null;
  };

  let option = pickCandidate();
  if (!option) {
    await Promise.resolve();
    option = pickCandidate();
  }
  while (!option && delayMs > 0 && Date.now() < deadline) {
    await sleepJitter(30, 50);
    option = pickCandidate();
  }

  if (option) {
    highlightElement(option, 'replay', 400);
    performMouseClick(option);
  }
}

const SUB_LABEL_SUFFIXES = [
  'Kota Administrasi',
  'Kota',
  'Kabupaten',
  'Kecamatan',
  'Kelurahan',
  'Desa',
  'Provinsi',
  'City',
  'Town',
  'Village',
  'District',
  'Province',
];

/**
 * FB often renders the option's type ("Kota", "Kabupaten") glued to the end
 * of the label without a line break, e.g. "Ajibarang, Jawa Tengah, IndonesiaKota".
 */
function splitTrailingSubLabel(text: string): { main: string; sub?: string } {
  for (const suffix of SUB_LABEL_SUFFIXES) {
    if (text.length <= suffix.length) continue;
    if (!text.toLowerCase().endsWith(suffix.toLowerCase())) continue;
    const main = text.slice(0, text.length - suffix.length).trimEnd();
    const lastChar = main.slice(-1);
    if (/[a-zA-Z0-9.,)]/.test(lastChar)) {
      return {
        main: main.replace(/\s+/g, ' ').trim(),
        sub: text.slice(text.length - suffix.length),
      };
    }
  }
  return { main: text };
}

function splitLocationSource(source: string): { label: string; subParts: string[] } {
  const lines = source
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const rawParts =
    lines.length > 1
      ? lines
      : source
          .split(/\s*[·•]\s*/)
          .map((line) => line.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
  // Drop trailing distance snippets ("6.354 orang pern...", "3 km").
  const withoutDistance = rawParts.filter(
    (part) => !/^[\d.,]+\s*(orang|km|mi|m)\b/i.test(part),
  );
  const parts = withoutDistance.length > 0 ? withoutDistance : rawParts;
  const commaPart = parts.find((part) => part.includes(','));
  const candidate = commaPart ?? parts[0] ?? source;
  const { main, sub } = splitTrailingSubLabel(candidate);
  const subParts = parts.filter((part) => part !== candidate && part !== main);
  if (sub) subParts.push(sub);
  return { label: main || candidate, subParts };
}

/**
 * Normalizes one autocomplete option element into a location suggestion.
 * FB options may use two lines (label + region), " · " separators, or a glued
 * type suffix; the raw text is kept so nothing is lost in the recap CSV.
 */
export function parseLocationOption(el: HTMLElement): FbLocationSuggestion | null {
  const aria = (el.getAttribute('aria-label') ?? '').trim();
  const text = (el.textContent ?? '').trim();
  const source = aria || text;
  if (!source) return null;

  const { label, subParts } = splitLocationSource(source);
  return {
    label,
    subLabel: subParts.length > 0 ? subParts.join(' · ') : undefined,
    rawText: source.replace(/\s+/g, ' ').trim(),
  };
}

function getLocationPopupRoot(
  doc: Document,
  locationEl: HTMLElement,
): ParentNode {
  const controlledId =
    locationEl.getAttribute('aria-controls') || locationEl.getAttribute('aria-owns');
  const controlled = controlledId ? doc.getElementById(controlledId) : null;
  if (controlled && isElementVisible(controlled)) return controlled;

  const visibleListbox = Array.from(
    doc.querySelectorAll<HTMLElement>('[role="listbox"]'),
  ).find((node) => isElementVisible(node));
  if (visibleListbox) return visibleListbox;

  return doc.body ?? doc.documentElement;
}

/**
 * Fallback for FB menus that do not expose role="option": scans the popup (or
 * page) for leaf-ish nodes that look like location suggestions.
 */
function findFallbackLocationOptions(
  doc: Document,
  locationEl: HTMLElement,
  tokens: string[],
): HTMLElement[] {
  const scope = getLocationPopupRoot(doc, locationEl);
  const candidates: HTMLElement[] = [];

  for (const node of Array.from(
    scope.querySelectorAll<HTMLElement>('div, li, span'),
  )) {
    if (!isElementVisible(node) || !isElementEnabled(node)) continue;
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 240) continue;
    if (tokens.length > 0) {
      const haystack = text.toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) continue;
    }
    const looksLikeSuggestion =
      /[·•]/.test(text) ||
      /(kota|kabupaten|kecamatan|kelurahan|desa|city|town|village|district|provinsi|province|jawa|java|sumatra|kalimantan|sulawesi|bali)/i.test(
        text,
      );
    if (!looksLikeSuggestion) continue;
    if (
      Array.from(node.children).some(
        (child) =>
          (child.textContent ?? '').replace(/\s+/g, ' ').trim() === text,
      )
    ) {
      continue;
    }
    candidates.push(node);
    if (candidates.length >= 40) break;
  }

  // Keep the deepest nodes only: wrappers containing a real suggestion would
  // otherwise appear as a bogus duplicate entry.
  return candidates
    .filter(
      (node) =>
        !candidates.some(
          (other) => other !== node && node.contains(other),
        ),
    )
    .slice(0, 20);
}

function collectLocationOptions(
  doc: Document,
  locationEl: HTMLElement,
  query: string,
): FbLocationSuggestion[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const results: FbLocationSuggestion[] = [];

  const pushOption = (node: HTMLElement): void => {
    const parsed = parseLocationOption(node);
    if (!parsed) return;
    const haystack = `${parsed.label} ${parsed.subLabel ?? ''}`.toLowerCase();
    if (tokens.length > 0 && !tokens.every((token) => haystack.includes(token))) {
      return;
    }
    const key = parsed.label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push(parsed);
  };

  for (const opt of findAutocompleteOptions(doc, locationEl)) {
    pushOption(opt);
  }
  if (results.length === 0) {
    // Role-less menus: FB's own divs only, filtered by the query tokens.
    for (const opt of findFallbackLocationOptions(doc, locationEl, tokens)) {
      pushOption(opt);
    }
  }
  return results;
}

interface FilledPrerequisite {
  el: HTMLElement;
  previousValue: string;
  /** Div-based controls (category) are React-managed; never rewrite their text. */
  restore: boolean;
}

function readControlValue(el: HTMLElement): string {
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    return (el as HTMLInputElement | HTMLTextAreaElement).value ?? '';
  }
  return (el.textContent ?? '').trim();
}

const GLOBAL_SEARCH_HINTS =
  /cari di facebook|search facebook|cari marketplace|search marketplace|telusuri/i;

function visibleTextInputs(doc: Document): HTMLInputElement[] {
  return Array.from(doc.querySelectorAll<HTMLInputElement>('input')).filter(
    (input) => {
      const type = (input.getAttribute('type') || 'text').toLowerCase();
      if (!['text', 'tel', 'number', 'search'].includes(type)) return false;
      const role = (input.getAttribute('role') || '').toLowerCase();
      const hints = [
        input.getAttribute('aria-label') ?? '',
        input.getAttribute('placeholder') ?? '',
        input.getAttribute('title') ?? '',
        input.getAttribute('name') ?? '',
      ].join(' ');
      if (
        type === 'search' ||
        role === 'searchbox' ||
        GLOBAL_SEARCH_HINTS.test(hints)
      ) {
        return false;
      }
      return isElementVisible(input) && isElementEnabled(input);
    },
  );
}

/** Prefer inputs inside the create dialog/form over global page chrome. */
function scopedTextInputs(doc: Document): HTMLInputElement[] {
  const inputs = visibleTextInputs(doc);
  const scoped = inputs.filter(
    (input) => input.closest('form, [role="dialog"], [aria-modal="true"]') !== null,
  );
  return scoped.length > 0 ? scoped : inputs;
}

function findTitleInput(
  doc: Document,
  labels: readonly string[],
): HTMLInputElement | null {
  const byLabel = findFieldByLabels(doc, labels);
  if (byLabel) return byLabel as HTMLInputElement;
  return scopedTextInputs(doc)[0] ?? null;
}

function findPriceInput(
  doc: Document,
  labels: readonly string[],
  titleEl: HTMLElement | null,
): HTMLInputElement | null {
  const byLabel = findFieldByLabels(doc, labels);
  if (byLabel) return byLabel as HTMLInputElement;

  const candidates = scopedTextInputs(doc).filter((el) => el !== titleEl);
  const numeric = candidates.find((el) => {
    const mode = (el.getAttribute('inputmode') || '').toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const hints = getControlLabelCandidates(el, doc).join(' ').toLowerCase();
    return mode === 'numeric' || type === 'number' || /\brp\b|harga|price/.test(hints);
  });
  return numeric ?? candidates[0] ?? null;
}

const CLICKABLE_SELECTOR =
  '[role="combobox"], [role="button"], button, [tabindex="0"], [tabindex="-1"]';

function isClickableCandidate(el: Element | null): el is HTMLElement {
  if (!el) return false;
  if (!isElementVisible(el) || !isElementEnabled(el)) return false;
  return (el as HTMLElement).matches(CLICKABLE_SELECTOR);
}

function findCategoryControl(
  doc: Document,
  labels: readonly string[],
): HTMLElement | null {
  const combo = findComboboxByLabels(doc, labels);
  if (combo) return combo;

  const field = findFieldByLabels(doc, labels);
  if (field) return field;

  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const node of Array.from(
    doc.querySelectorAll<HTMLElement>(CLICKABLE_SELECTOR),
  )) {
    if (!isElementVisible(node) || !isElementEnabled(node)) continue;
    const score = scoreLabelMatch(getControlLabelCandidates(node, doc), labels);
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
  }
  if (bestScore > 0) return best;

  // Last resort: an unlabeled clickable sitting next to a visible "Kategori".
  const normalizedLabels = labels.map((label) => normalizeLabel(label));
  for (const node of Array.from(
    doc.querySelectorAll<HTMLElement>('div, span, label, p'),
  )) {
    if (!isElementVisible(node)) continue;
    const ownText = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!ownText || !normalizedLabels.includes(normalizeLabel(ownText))) continue;

    let sibling = node.nextElementSibling;
    while (sibling) {
      if (isClickableCandidate(sibling)) return sibling;
      sibling = sibling.nextElementSibling;
    }
    let scope = node.parentElement;
    for (let depth = 0; scope && depth < 3; depth += 1, scope = scope.parentElement) {
      const control = scope.querySelector<HTMLElement>(CLICKABLE_SELECTOR);
      if (control && control !== node && isElementVisible(control)) return control;
    }
  }
  return null;
}

const OPTION_SELECTOR =
  '[role="option"], [role="menuitem"], [role="button"], button, li, [tabindex="0"], [tabindex="-1"]';

async function clickMatchingOption(
  doc: Document,
  control: HTMLElement,
  targets: readonly string[],
  delayMs: number,
): Promise<boolean> {
  const findBest = (): HTMLElement | null => {
    let best: HTMLElement | null = null;
    let bestScore = 0;
    for (const node of Array.from(
      doc.querySelectorAll<HTMLElement>(OPTION_SELECTOR),
    )) {
      if (node === control || control.contains(node) || node.contains(control)) {
        continue;
      }
      if (!isElementVisible(node) || !isElementEnabled(node)) continue;
      const label = (node.getAttribute('aria-label') ?? '').trim();
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!label && !text) continue;
      // Skip wrappers that merely contain the option (same text as a child).
      if (
        text &&
        Array.from(node.children).some(
          (child) =>
            (child.textContent ?? '').replace(/\s+/g, ' ').trim() === text,
        )
      ) {
        continue;
      }
      const score = scoreLabelMatch([label, text], targets);
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return bestScore > 0 ? best : null;
  };

  if (typeof control.focus === 'function') {
    try {
      control.focus();
    } catch {
      // Ignore focus errors.
    }
  }
  highlightElement(control, 'replay', 400);
  performMouseClick(control);
  await sleepJitter(120, 260);

  const deadline = Date.now() + (delayMs > 0 ? Math.min(delayMs, 500) : 900);
  let option = findBest();
  while (!option && Date.now() < deadline) {
    await sleepJitter(60, 130);
    option = findBest();
  }
  if (!option) return false;

  highlightElement(option, 'replay', 400);
  performMouseClick(option);
  await sleepJitter(100, 200);
  return true;
}

function blurActiveElement(doc: Document): void {
  const active = doc.activeElement as HTMLElement | null;
  if (active && typeof active.blur === 'function') {
    try {
      active.blur();
    } catch {
      // Ignore focus errors.
    }
  }
}

function normalizeProbePrice(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Rp 900';
  if (/(rp|idr)/i.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/[^\d]/g, '');
  return digits ? `Rp ${digits}` : trimmed;
}

interface PrerequisiteFillResult {
  filled: FilledPrerequisite[];
  /** Inputs that existed before filling, so the new Location input is detectable. */
  knownInputs: Set<HTMLElement>;
}

/**
 * Facebook only renders the Location field after Title, Price, and Category
 * are set. This mirrors the recorded macro: type a short title, type the price
 * as "Rp 900", pick "Lain-lain", then click elsewhere to commit the choice.
 * Filled inputs are restored afterwards; the category choice is left as-is.
 */
async function fillLocationPrerequisites(
  doc: Document,
  action: SearchLocationsAction,
  languageHint: 'auto' | 'id' | 'en',
): Promise<PrerequisiteFillResult> {
  const filled: FilledPrerequisite[] = [];
  const knownInputs = new Set<HTMLElement>(visibleTextInputs(doc));
  const optionDelay = Math.min(Math.max(action.maxDelayMs ?? 0, 0), 400);

  const titleValue = action.title?.trim() || 'judul tes';
  const priceValue = normalizeProbePrice(action.price);

  const titleEl = findTitleInput(
    doc,
    prioritizeLabels(FIELD_LABELS.title, languageHint),
  );
  if (titleEl) knownInputs.add(titleEl);
  if (titleEl && !readControlValue(titleEl).trim()) {
    filled.push({
      el: titleEl,
      previousValue: readControlValue(titleEl),
      restore: true,
    });
    highlightElement(titleEl, 'replay', 450);
    setReactTextValue(titleEl, titleValue);
    await sleepJitter(80, 180);
  }

  const priceEl = findPriceInput(
    doc,
    prioritizeLabels(FIELD_LABELS.price, languageHint),
    titleEl,
  );
  if (priceEl) knownInputs.add(priceEl);
  if (priceEl && !readControlValue(priceEl).trim()) {
    filled.push({
      el: priceEl,
      previousValue: readControlValue(priceEl),
      restore: true,
    });
    highlightElement(priceEl, 'replay', 450);
    setReactTextValue(priceEl, priceValue);
    await sleepJitter(80, 180);
  }

  const categoryLabels = prioritizeLabels(FIELD_LABELS.category, languageHint);
  const categoryTargets = [
    action.category?.trim(),
    'Lain-Lain',
    'Lain-lain',
    'Lainnya',
    'Other',
    'Miscellaneous',
  ].filter((value): value is string => Boolean(value));
  const categoryControl = findCategoryControl(doc, categoryLabels);
  if (categoryControl) {
    const current = readControlValue(categoryControl);
    const alreadyChosen = /lain|other|misc/i.test(current);
    if (!alreadyChosen) {
      const isTextControl =
        categoryControl.tagName.toUpperCase() === 'INPUT' ||
        categoryControl.tagName.toUpperCase() === 'TEXTAREA';
      filled.push({
        el: categoryControl,
        previousValue: current,
        restore: isTextControl,
      });

      let selected = await clickMatchingOption(
        doc,
        categoryControl,
        categoryTargets,
        optionDelay,
      );
      if (!selected) {
        // Alternative menu implementations (role=listbox/option).
        selected = await selectSemanticOption(
          doc,
          categoryControl,
          categoryTargets,
          optionDelay,
        );
      }
      if (!selected && isTextControl) {
        setReactTextValue(categoryControl, categoryTargets[0]);
        selected = true;
      }
      // Close the menu and let FB commit the selection before the Location
      // field is rendered.
      blurActiveElement(doc);
      performMouseClick(doc.body ?? doc.documentElement);
      await sleepJitter(120, 260);
    }
  }

  return { filled, knownInputs };
}

function findFreshLocationInput(
  doc: Document,
  knownInputs: Set<HTMLElement>,
): HTMLElement | null {
  const fresh = visibleTextInputs(doc).filter((input) => !knownInputs.has(input));
  if (fresh.length === 0) return null;

  const hinted = fresh.find((input) => {
    const hints = [
      input.getAttribute('aria-label') ?? '',
      input.getAttribute('placeholder') ?? '',
      input.getAttribute('title') ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return /lokasi|location|\bkota\b|\bcity\b/.test(hints);
  });
  if (hinted) return hinted;

  const autocomplete = fresh.find(
    (input) =>
      input.getAttribute('aria-controls') || input.getAttribute('aria-owns'),
  );
  return autocomplete ?? fresh[0] ?? null;
}

async function waitForLocationField(
  doc: Document,
  labels: readonly string[],
  knownInputs: Set<HTMLElement>,
  deadline: number,
): Promise<HTMLElement | null> {
  const find = (): HTMLElement | null => {
    const byLabel = findFieldByLabels(doc, labels);
    if (byLabel) return byLabel;
    return findFreshLocationInput(doc, knownInputs);
  };

  let locationEl = find();
  while (!locationEl && Date.now() < deadline) {
    await sleepJitter(120, 250);
    locationEl = find();
  }
  return locationEl;
}

/**
 * Scrapes the Facebook location autocomplete for a keyword (e.g. "bogor"):
 * types the keyword into the Location field of the create-item form, waits for
 * suggestions, and returns every option that contains the keyword. These are
 * the locations actually registered on FB — safe to use as posting targets,
 * unlike hand-typed cities FB does not know.
 *
 * FB only shows the Location field once Title, Price, and Category are filled,
 * so missing prerequisites are temporarily filled and restored afterwards.
 *
 * Must run on the Marketplace create-item page (the handler navigates there).
 */
export async function searchMarketplaceLocations(
  action: SearchLocationsAction,
  doc: Document = document,
): Promise<FbMarketplaceContentResponse & { locations?: FbLocationSuggestion[] }> {
  const query = action.query.trim();
  if (!query) {
    return { ok: false, error: 'Kata kunci lokasi kosong.' };
  }

  const languageHint = action.languageHint ?? 'auto';
  const locationLabels = prioritizeLabels(FIELD_LABELS.location, languageHint);

  const paceMs = Math.min(Math.max(action.maxDelayMs ?? 0, 0), 4000);
  // With no configured delay (tests / instant mode) don't sit for seconds.
  const waitBudget = paceMs > 0 ? Math.max(paceMs, 6000) : 900;

  let locationEl = findFieldByLabels(doc, locationLabels);
  let filledPrerequisites: FilledPrerequisite[] = [];
  let knownInputs = new Set<HTMLElement>();
  if (!locationEl) {
    const result = await fillLocationPrerequisites(doc, action, languageHint);
    filledPrerequisites = result.filled;
    knownInputs = result.knownInputs;
    locationEl = await waitForLocationField(
      doc,
      locationLabels,
      knownInputs,
      Date.now() + waitBudget,
    );
  }

  const restorePrerequisites = (): void => {
    for (const field of [...filledPrerequisites].reverse()) {
      if (!field.restore) continue;
      try {
        setReactTextValue(field.el, field.previousValue);
      } catch {
        // Field may have been unmounted while scraping.
      }
    }
    filledPrerequisites = [];
  };

  try {
    return await runLocationSearch(doc, locationEl, query, waitBudget);
  } finally {
    restorePrerequisites();
  }
}

async function runLocationSearch(
  doc: Document,
  locationEl: HTMLElement | null,
  query: string,
  waitBudget: number,
): Promise<FbMarketplaceContentResponse & { locations?: FbLocationSuggestion[] }> {
  if (!locationEl) {
    return {
      ok: false,
      error:
        'Kolom Lokasi belum muncul. Isi Judul, Harga, dan Kategori di halaman Buat Listing (atau biarkan ekstensi mengisinya) lalu coba lagi.',
    };
  }

  highlightElement(locationEl, 'replay', 450);
  setReactTextValue(locationEl, query);
  // setReactTextValue blurs the field, which can close the dropdown; refocus
  // and re-dispatch input so FB fetches suggestions for the typed keyword.
  try {
    locationEl.focus();
  } catch {
    // Ignore focus errors.
  }

  const deadline = Date.now() + waitBudget;
  let locations = collectLocationOptions(doc, locationEl, query);
  while (locations.length === 0 && Date.now() < deadline) {
    await sleepJitter(120, 250);
    locations = collectLocationOptions(doc, locationEl, query);
  }
  // One extra settle pass: late-arriving options for the same query.
  if (locations.length > 0) {
    await sleepJitter(30, 80);
    const again = collectLocationOptions(doc, locationEl, query);
    if (again.length > locations.length) locations = again;
  }

  // Leave the form clean: clear the probe keyword so it is not mistaken for
  // the city of a listing being drafted manually.
  try {
    if ((locationEl as HTMLInputElement).value === query) {
      setReactTextValue(locationEl, '');
    }
  } catch {
    // Ignore cleanup errors.
  }

  if (locations.length === 0) {
    return {
      ok: true,
      locations: [],
      processedCount: 0,
      error: `Tidak ada lokasi terdaftar di Facebook yang mengandung "${query}".`,
    };
  }

  return { ok: true, locations, processedCount: locations.length };
}

export async function fillMarketplaceCreateForm(
  action: FillCreateFormAction,
  doc: Document = document,
): Promise<FbMarketplaceContentResponse> {
  const { draft, dryRun, minDelayMs, maxDelayMs, languageHint } = action;
  const pace = (): Promise<void> => sleepJitter(minDelayMs, maxDelayMs);
  const optionDelay = maxDelayMs > 0 ? Math.min(maxDelayMs, 400) : 0;

  const titleEl = findFieldByLabels(
    doc,
    prioritizeLabels(FIELD_LABELS.title, languageHint),
  );
  if (!titleEl) {
    return {
      ok: false,
      error: 'Kolom Judul/Title tidak ditemukan di form Marketplace.',
    };
  }
  highlightElement(titleEl, 'replay', 450);
  setReactTextValue(titleEl, draft.title);
  await pace();

  const priceEl = findFieldByLabels(
    doc,
    prioritizeLabels(FIELD_LABELS.price, languageHint),
  );
  if (!priceEl) {
    return {
      ok: false,
      error: 'Kolom Harga/Price tidak ditemukan di form Marketplace.',
    };
  }
  const cleanPrice = draft.price.replace(/[^\d]/g, '') || draft.price.trim();
  highlightElement(priceEl, 'replay', 450);
  setReactTextValue(priceEl, cleanPrice);
  await pace();

  if (draft.category.trim()) {
    const categoryLabels = prioritizeLabels(FIELD_LABELS.category, languageHint);
    const categoryCombo = findComboboxByLabels(doc, categoryLabels);
    if (categoryCombo) {
      const selected = await selectSemanticOption(
        doc,
        categoryCombo,
        [draft.category],
        optionDelay,
      );
      if (
        !selected &&
        (categoryCombo.tagName.toUpperCase() === 'INPUT' ||
          categoryCombo.getAttribute('role') === 'textbox')
      ) {
        setReactTextValue(categoryCombo, draft.category);
      }
      await pace();
    } else {
      const categoryField = findFieldByLabels(doc, categoryLabels);
      if (categoryField) {
        highlightElement(categoryField, 'replay', 450);
        setReactTextValue(categoryField, draft.category);
        await pace();
      }
    }
  }

  const conditionLabels = prioritizeLabels(FIELD_LABELS.condition, languageHint);
  const conditionTargetLabels = prioritizeLabels(
    CONDITION_LABELS[draft.condition],
    languageHint,
  );
  const conditionCombo = findComboboxByLabels(doc, conditionLabels);
  if (conditionCombo) {
    await selectSemanticOption(
      doc,
      conditionCombo,
      conditionTargetLabels,
      optionDelay,
    );
    await pace();
  } else {
    const conditionField = findFieldByLabels(doc, conditionLabels);
    if (conditionField) {
      highlightElement(conditionField, 'replay', 450);
      setReactTextValue(conditionField, conditionTargetLabels[0] ?? draft.condition);
      await pace();
    }
  }

  if (draft.description.trim()) {
    const descriptionEl = findFieldByLabels(
      doc,
      prioritizeLabels(FIELD_LABELS.description, languageHint),
    );
    if (descriptionEl) {
      highlightElement(descriptionEl, 'replay', 450);
      setReactTextValue(descriptionEl, draft.description);
      await pace();
    }
  }

  const availabilityEl = findComboboxByLabels(
    doc,
    prioritizeLabels(FIELD_LABELS.availability, languageHint),
  );
  if (availabilityEl) {
    const availTargets = prioritizeLabels(
      AVAILABILITY_LABELS[draft.availability],
      languageHint,
    );
    await selectSemanticOption(doc, availabilityEl, availTargets, optionDelay);
    await pace();
  }

  if (draft.tags.length > 0) {
    const tagsEl = findFieldByLabels(
      doc,
      prioritizeLabels(FIELD_LABELS.tags, languageHint),
    );
    if (tagsEl) {
      for (const rawTag of draft.tags) {
        const tag = rawTag.trim();
        if (!tag) {
          continue;
        }
        highlightElement(tagsEl, 'replay', 350);
        setReactTextValue(tagsEl, tag);
        dispatchEnterKey(tagsEl);
        await pace();
      }
    }
  }

  if (draft.sku && draft.sku.trim()) {
    const skuEl = findFieldByLabels(doc, FIELD_LABELS.sku);
    if (skuEl) {
      highlightElement(skuEl, 'replay', 400);
      setReactTextValue(skuEl, draft.sku.trim());
      await pace();
    }
  }

  if (draft.location.trim()) {
    const locationEl = findFieldByLabels(
      doc,
      prioritizeLabels(FIELD_LABELS.location, languageHint),
    );
    if (locationEl) {
      const previouslyVisible = new Set<Element>(
        findAutocompleteOptions(doc, locationEl),
      );
      highlightElement(locationEl, 'replay', 450);
      setReactTextValue(locationEl, draft.location.trim());
      await selectLocationAutocomplete(
        doc,
        locationEl,
        draft.location.trim(),
        previouslyVisible,
        optionDelay,
      );
      await pace();
    }
  }

  const nextLabels = prioritizeLabels(ACTION_LABELS.next, languageHint);
  const publishLabels = prioritizeLabels(ACTION_LABELS.publish, languageHint);

  for (let step = 0; step < 2; step += 1) {
    const publishReady = findButtonOrMenuItemByLabels(doc, publishLabels, {
      onlyEnabled: true,
    });
    if (publishReady) {
      break;
    }

    const nextBtn = findButtonOrMenuItemByLabels(doc, nextLabels, {
      onlyEnabled: true,
    });
    if (!nextBtn) {
      break;
    }

    const nextLabelNorm = normalizeLabel(
      nextBtn.getAttribute('aria-label') || nextBtn.textContent,
    );
    if (!nextLabelNorm) {
      break;
    }

    highlightElement(nextBtn, 'replay', 500);
    performMouseClick(nextBtn);
    await Promise.resolve();
    await pace();
  }

  const publishBtn = findButtonOrMenuItemByLabels(doc, publishLabels, {
    onlyEnabled: true,
  });

  if (dryRun) {
    if (publishBtn) {
      highlightElement(publishBtn, 'replay', 600);
    }
    return {
      ok: true,
      outcome: 'review_ready',
    };
  }

  if (!publishBtn) {
    return {
      ok: false,
      error: 'Tombol Publish/Terbitkan tidak ditemukan atau masih nonaktif.',
    };
  }

  highlightElement(publishBtn, 'replay', 600);
  performMouseClick(publishBtn);
  await pace();

  return {
    ok: true,
    outcome: 'published',
  };
}
