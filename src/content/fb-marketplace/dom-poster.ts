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

/**
 * Normalizes one autocomplete option element into a location suggestion.
 * FB options often contain two lines (main label + region); the raw text is
 * kept so nothing is lost when the recap CSV is exported.
 */
export function parseLocationOption(el: HTMLElement): FbLocationSuggestion | null {
  const aria = (el.getAttribute('aria-label') ?? '').trim();
  const text = (el.textContent ?? '').trim();
  const source = aria || text;
  if (!source) return null;

  const lines = source
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const label = (lines[0] ?? source.replace(/\s+/g, ' ').trim()) || source;
  const subLabel = lines.length > 1 ? lines.slice(1).join(' ') : undefined;
  return {
    label,
    subLabel,
    rawText: lines.join(' — '),
  };
}

function collectLocationOptions(
  doc: Document,
  locationEl: HTMLElement,
  query: string,
): FbLocationSuggestion[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const results: FbLocationSuggestion[] = [];

  for (const opt of findAutocompleteOptions(doc, locationEl)) {
    const parsed = parseLocationOption(opt);
    if (!parsed) continue;
    const haystack = `${parsed.label} ${parsed.subLabel ?? ''}`.toLowerCase();
    if (tokens.length > 0 && !tokens.every((token) => haystack.includes(token))) {
      continue;
    }
    const key = parsed.label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }
  return results;
}

interface FilledPrerequisite {
  el: HTMLElement;
  previousValue: string;
}

function readControlValue(el: HTMLElement): string {
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    return (el as HTMLInputElement | HTMLTextAreaElement).value ?? '';
  }
  return (el.textContent ?? '').trim();
}

/**
 * Facebook only renders the Location field after Title, Price, and Category
 * are set. Fill any empty prerequisite with a throwaway value so the location
 * autocomplete becomes available; the caller restores the original values.
 */
async function fillLocationPrerequisites(
  doc: Document,
  action: SearchLocationsAction,
  languageHint: 'auto' | 'id' | 'en',
): Promise<FilledPrerequisite[]> {
  const filled: FilledPrerequisite[] = [];
  const optionDelay = Math.min(Math.max(action.maxDelayMs ?? 0, 0), 400);

  const titleValue = action.title?.trim() || 'judul tes';
  const priceValue = action.price?.replace(/[^\d]/g, '') || '900';

  const titleEl = findFieldByLabels(
    doc,
    prioritizeLabels(FIELD_LABELS.title, languageHint),
  );
  if (titleEl && !readControlValue(titleEl).trim()) {
    filled.push({ el: titleEl, previousValue: readControlValue(titleEl) });
    highlightElement(titleEl, 'replay', 450);
    setReactTextValue(titleEl, titleValue);
    await sleepJitter(80, 180);
  }

  const priceEl = findFieldByLabels(
    doc,
    prioritizeLabels(FIELD_LABELS.price, languageHint),
  );
  if (priceEl && !readControlValue(priceEl).trim()) {
    filled.push({ el: priceEl, previousValue: readControlValue(priceEl) });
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
  const categoryCombo = findComboboxByLabels(doc, categoryLabels);
  const categoryEl = categoryCombo ?? findFieldByLabels(doc, categoryLabels);
  if (categoryEl && !readControlValue(categoryEl).trim()) {
    filled.push({ el: categoryEl, previousValue: readControlValue(categoryEl) });
    let selected = false;
    if (categoryCombo) {
      selected = await selectSemanticOption(
        doc,
        categoryCombo,
        categoryTargets,
        optionDelay,
      );
      if (
        !selected &&
        (categoryCombo.tagName.toUpperCase() === 'INPUT' ||
          categoryCombo.getAttribute('role') === 'textbox')
      ) {
        setReactTextValue(categoryCombo, categoryTargets[0]);
        selected = true;
      }
    }
    if (!selected) {
      highlightElement(categoryEl, 'replay', 450);
      setReactTextValue(categoryEl, categoryTargets[0]);
    }
    await sleepJitter(80, 180);
  }

  return filled;
}

async function waitForLocationField(
  doc: Document,
  labels: readonly string[],
  deadline: number,
): Promise<HTMLElement | null> {
  let locationEl = findFieldByLabels(doc, labels);
  while (!locationEl && Date.now() < deadline) {
    await sleepJitter(120, 250);
    locationEl = findFieldByLabels(doc, labels);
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
  const waitBudget = paceMs > 0 ? Math.max(paceMs, 3000) : 800;

  let locationEl = findFieldByLabels(doc, locationLabels);
  let filledPrerequisites: FilledPrerequisite[] = [];
  if (!locationEl) {
    filledPrerequisites = await fillLocationPrerequisites(doc, action, languageHint);
    locationEl = await waitForLocationField(
      doc,
      locationLabels,
      Date.now() + waitBudget,
    );
  }

  const restorePrerequisites = (): void => {
    for (const field of [...filledPrerequisites].reverse()) {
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
