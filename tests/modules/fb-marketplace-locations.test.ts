import { describe, expect, it } from 'vitest';
import {
  filterLocationsByQuery,
  formatLocationsToCsv,
  mergeLocationSuggestions,
  parseLocationsCsv,
  validateManualLocations,
} from '../../src/modules/fb-marketplace';
import type { FbLocationSuggestion } from '../../src/modules/fb-marketplace';

const BOGOR: FbLocationSuggestion[] = [
  { label: 'Kabupaten Bogor, Jawa Barat', rawText: 'Kabupaten Bogor, Jawa Barat' },
  { label: 'Bogor, Jawa Barat', subLabel: 'Kota', rawText: 'Bogor, Jawa Barat' },
  { label: 'Kota Bogor', rawText: 'Kota Bogor' },
  { label: 'Bogor Utara', rawText: 'Bogor Utara' },
  { label: 'Depok, Jawa Barat', rawText: 'Depok, Jawa Barat' },
];

describe('location recap helpers', () => {
  it('filters by keyword (all tokens), dedupes, and ranks exact-start matches first', () => {
    const result = filterLocationsByQuery(
      [...BOGOR, { label: 'bogor, jawa barat', rawText: 'dup' }],
      'bogor',
    );
    // Both "Bogor..." labels start with the keyword, so they rank above the
    // substring-only matches ("Kabupaten Bogor", "Kota Bogor").
    expect(result.slice(0, 2).map((loc) => loc.label)).toEqual(
      expect.arrayContaining(['Bogor, Jawa Barat', 'Bogor Utara']),
    );
    expect(result.slice(2).map((loc) => loc.label)).toEqual([
      'Kabupaten Bogor, Jawa Barat',
      'Kota Bogor',
    ]);
  });

  it('requires every query token to match (label or sub-label)', () => {
    const result = filterLocationsByQuery(BOGOR, 'kota bogor');
    // "Kota Bogor" matches in the label; "Bogor, Jawa Barat" matches via its
    // "Kota" sub-label. Exact-start match ranks first.
    expect(result.map((loc) => loc.label)).toEqual([
      'Kota Bogor',
      'Bogor, Jawa Barat',
    ]);
  });

  it('merges suggestion lists without duplicates', () => {
    const merged = mergeLocationSuggestions(BOGOR.slice(0, 2), BOGOR.slice(1, 3));
    expect(merged.map((loc) => loc.label)).toEqual([
      'Kabupaten Bogor, Jawa Barat',
      'Bogor, Jawa Barat',
      'Kota Bogor',
    ]);
  });

  it('flags hand-typed locations that are not registered on FB', () => {
    const result = validateManualLocations(
      ['Kota Bogor', 'Bogor Raya Fiktif', 'bogor, jawa barat', 'Kota Bogor'],
      BOGOR,
    );
    expect(result.registered).toEqual(['Kota Bogor', 'bogor, jawa barat']);
    expect(result.unknown).toEqual(['Bogor Raya Fiktif']);
  });

  it('round-trips the locations recap CSV', () => {
    const csv = formatLocationsToCsv(BOGOR.slice(0, 2), 'bogor');
    expect(csv.split('\n')[0]).toBe('query,location,sub_label,registered_in_facebook');
    expect(csv).toContain('bogor,"Kabupaten Bogor, Jawa Barat",,yes');

    const parsed = parseLocationsCsv(csv);
    expect(parsed.query).toBe('bogor');
    expect(parsed.items.map((loc) => loc.label)).toEqual([
      'Kabupaten Bogor, Jawa Barat',
      'Bogor, Jawa Barat',
    ]);
  });

  it('exports an empty locations list as an empty string', () => {
    expect(formatLocationsToCsv([])).toBe('');
    expect(parseLocationsCsv('')).toEqual({ items: [], query: '' });
  });
});
