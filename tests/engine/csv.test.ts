import { describe, expect, it } from 'vitest';
import { DEFAULT_DATASOURCES } from '../../src/shared/constants';
import { parseCsv, serializeCsvRow, serializeExtractCsv } from '../../src/engine';

describe('parseCsv', () => {
  it('handles empty inputs cleanly', () => {
    expect(parseCsv('')).toEqual({ headers: [], rows: [], delimiter: ',' });
    expect(parseCsv('\uFEFF   \n\n')).toEqual({
      headers: [],
      rows: [],
      delimiter: ',',
    });
  });

  it('strips UTF-8 BOM and parses RFC-4180 quotes, doubled quotes, embedded commas, and embedded newlines', () => {
    const raw =
      '\uFEFFname,notes,city\r\n' +
      '"Lovelace, Ada","She said ""Hello""\nNext line",London\r\n' +
      '"Hopper, Grace","Line A, Line B","New York"\r\n';

    const parsed = parseCsv(raw);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['name', 'notes', 'city']);
    expect(parsed.rows).toEqual([
      ['Lovelace, Ada', 'She said "Hello"\nNext line', 'London'],
      ['Hopper, Grace', 'Line A, Line B', 'New York'],
    ]);
  });

  it('auto-detects semicolon and tab delimiters and allows explicit delimiter override', () => {
    const semiCsv = 'col1;col2;col3\na;b;c\n1;2;3';
    const parsedSemi = parseCsv(semiCsv);
    expect(parsedSemi.delimiter).toBe(';');
    expect(parsedSemi.headers).toEqual(['col1', 'col2', 'col3']);
    expect(parsedSemi.rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);

    const tabCsv = 'name\temail\trole\nAlan\talan@bletchley.ac.uk\tScientist';
    const parsedTab = parseCsv(tabCsv);
    expect(parsedTab.delimiter).toBe('\t');
    expect(parsedTab.rows).toEqual([
      ['Alan', 'alan@bletchley.ac.uk', 'Scientist'],
    ]);

    const forced = parseCsv('a;b,c\n1;2,3', ';');
    expect(forced.delimiter).toBe(';');
    expect(forced.headers).toEqual(['a', 'b,c']);
    expect(forced.rows).toEqual([['1', '2,3']]);
  });

  it('parses DEFAULT_DATASOURCES contacts.csv accurately', () => {
    const contacts = DEFAULT_DATASOURCES[0];
    const parsed = parseCsv(contacts.rawCsv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(contacts.headers);
    expect(parsed.rows).toEqual(contacts.rows);
  });
});

describe('serializeCsvRow & serializeExtractCsv', () => {
  it('escapes cells containing delimiters, quotes, or line breaks', () => {
    expect(
      serializeCsvRow(['plain', 'with, comma', 'say "hi"', 'line1\nline2']),
    ).toBe('plain,"with, comma","say ""hi""","line1\nline2"');

    expect(serializeCsvRow(['a;b', 'c'], ';')).toBe('"a;b";c');
  });

  it('serializes ExtractRecord arrays with padded columns and returns empty string for no records', () => {
    expect(serializeExtractCsv([])).toBe('');

    const ts1 = Date.UTC(2026, 0, 15, 8, 30, 0);
    const ts2 = Date.UTC(2026, 0, 15, 8, 31, 0);

    const csv = serializeExtractCsv([
      {
        id: 'ex-1',
        timestamp: ts1,
        macroName: 'ExtractDemo.iim',
        loop: 1,
        values: ['Example Domain'],
      },
      {
        id: 'ex-2',
        timestamp: ts2,
        macroName: 'ExtractDemo.iim',
        loop: 2,
        values: ['Second, "Quoted"', 'Paragraph'],
      },
    ]);

    const reparsed = parseCsv(csv);
    expect(reparsed.headers).toEqual([
      'timestamp',
      'macroName',
      'loop',
      'col1',
      'col2',
    ]);
    expect(reparsed.rows).toEqual([
      ['2026-01-15T08:30:00.000Z', 'ExtractDemo.iim', '1', 'Example Domain', ''],
      [
        '2026-01-15T08:31:00.000Z',
        'ExtractDemo.iim',
        '2',
        'Second, "Quoted"',
        'Paragraph',
      ],
    ]);
  });
});
