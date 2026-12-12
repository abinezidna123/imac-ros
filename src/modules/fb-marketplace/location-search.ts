import { serializeCsvRow } from '../../engine/csv';
import type { FbLocationSuggestion } from '../../shared/fb-marketplace';

/** Lowercases, collapses whitespace, and strips trailing commas/periods. */
export function normalizeLocationText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[,\s]+$/g, '');
}

function dedupeKey(suggestion: FbLocationSuggestion): string {
  return normalizeLocationText(suggestion.label);
}

/**
 * Keeps only suggestions whose label/sub-label contain every token of the
 * query (case-insensitive), de-duplicated by label. Exact-start matches are
 * sorted before loose substring matches so "Bogor" ranks above
 * "Kabupaten Bogor".
 */
export function filterLocationsByQuery(
  suggestions: FbLocationSuggestion[],
  query: string,
): FbLocationSuggestion[] {
  const tokens = normalizeLocationText(query).split(' ').filter(Boolean);
  const seen = new Set<string>();
  const matched: FbLocationSuggestion[] = [];

  for (const suggestion of suggestions) {
    const label = suggestion.label.trim();
    if (!label) continue;
    const haystack = normalizeLocationText(
      `${suggestion.label} ${suggestion.subLabel ?? ''}`,
    );
    if (tokens.length > 0 && !tokens.every((token) => haystack.includes(token))) {
      continue;
    }
    const key = dedupeKey(suggestion);
    if (seen.has(key)) continue;
    seen.add(key);
    matched.push(suggestion);
  }

  const queryNorm = normalizeLocationText(query);
  return matched.sort((a, b) => {
    const aStart = normalizeLocationText(a.label).startsWith(queryNorm) ? 0 : 1;
    const bStart = normalizeLocationText(b.label).startsWith(queryNorm) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    return a.label.localeCompare(b.label, 'id');
  });
}

/** Merges two suggestion lists, de-duplicated by normalized label. */
export function mergeLocationSuggestions(
  ...lists: FbLocationSuggestion[][]
): FbLocationSuggestion[] {
  const seen = new Set<string>();
  const merged: FbLocationSuggestion[] = [];
  for (const list of lists) {
    for (const suggestion of list) {
      const label = suggestion.label.trim();
      if (!label) continue;
      const key = dedupeKey(suggestion);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(suggestion);
    }
  }
  return merged;
}

export interface LocationValidationResult {
  /** Manual locations found verbatim (normalized) in the scraped list. */
  registered: string[];
  /** Manual locations NOT present in the scraped list — likely unregistered on FB. */
  unknown: string[];
}

/**
 * Checks hand-typed target locations against the list of locations actually
 * registered on Facebook (from a scrape). Anything in `unknown` should not be
 * used as a posting target until FB accepts it — the poster would type it,
 * fail to pick an autocomplete option, and publish with a wrong/empty city.
 */
export function validateManualLocations(
  manualLocations: string[],
  registered: FbLocationSuggestion[] | string[],
): LocationValidationResult {
  const known = new Set<string>();
  for (const item of registered) {
    const label = typeof item === 'string' ? item : item.label;
    known.add(normalizeLocationText(label));
    if (typeof item !== 'string' && item.subLabel) {
      known.add(normalizeLocationText(`${item.label} ${item.subLabel}`));
    }
  }

  const result: LocationValidationResult = { registered: [], unknown: [] };
  const seen = new Set<string>();
  for (const raw of manualLocations) {
    const location = raw.trim();
    if (!location) continue;
    const key = normalizeLocationText(location);
    if (seen.has(key)) continue;
    seen.add(key);
    if (known.has(key)) {
      result.registered.push(location);
    } else {
      result.unknown.push(location);
    }
  }
  return result;
}

/**
 * Serializes scraped, FB-registered locations to CSV so they can be kept as a
 * recap and re-imported anywhere. Columns: `query`, `location`, `sub_label`.
 */
export function formatLocationsToCsv(
  locations: FbLocationSuggestion[],
  query = '',
): string {
  if (locations.length === 0) return '';
  const lines = [serializeCsvRow(['query', 'location', 'sub_label', 'registered_in_facebook'], ',')];
  for (const loc of locations) {
    lines.push(
      serializeCsvRow([query, loc.label, loc.subLabel ?? '', 'yes'], ','),
    );
  }
  return lines.join('\n');
}

/**
 * Parses a locations CSV (as produced by {@link formatLocationsToCsv}, or any
 * `location`-column CSV) back into suggestions. Header aliases:
 * `location|lokasi|label`, `sub_label|sublabel|wilayah`, `query|keyword`.
 */
export function parseLocationsCsv(rawCsv: string): {
  items: FbLocationSuggestion[];
  query: string;
} {
  const lines = rawCsv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { items: [], query: '' };

  // Minimal RFC-4180 row split reusing the same rules as serializeCsvRow output.
  const splitRow = (line: string): string[] => {
    const cells: string[] = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { field += '"'; i += 1; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === ',') {
        cells.push(field); field = '';
      } else field += ch;
    }
    cells.push(field);
    return cells;
  };

  const headers = splitRow(lines[0]).map((h) => h.trim().toLowerCase());
  const locIdx = headers.findIndex((h) => ['location', 'lokasi', 'label'].includes(h));
  const subIdx = headers.findIndex((h) => ['sub_label', 'sublabel', 'wilayah'].includes(h));
  const queryIdx = headers.findIndex((h) => ['query', 'keyword', 'kata_kunci'].includes(h));

  const items: FbLocationSuggestion[] = [];
  let query = '';
  const start = locIdx === -1 ? 0 : 1;
  for (let i = start; i < lines.length; i += 1) {
    const cells = splitRow(lines[i]);
    const label = (locIdx === -1 ? cells[0] : cells[locIdx] ?? '').trim();
    if (!label) continue;
    if (queryIdx !== -1 && !query) query = (cells[queryIdx] ?? '').trim();
    items.push({
      label,
      subLabel: subIdx === -1 ? undefined : (cells[subIdx] ?? '').trim() || undefined,
      rawText: label,
    });
  }
  return { items: mergeLocationSuggestions(items), query };
}
