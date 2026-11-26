import type { ExtractRecord } from '../shared/types';

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  delimiter: string;
}

const CANDIDATE_DELIMITERS = [',', ';', '\t'] as const;

interface ParsedRecord {
  fields: string[];
  hadQuotes: boolean;
}

function parseRecords(raw: string, delimiter: string, maxRecords?: number): ParsedRecord[] {
  const records: ParsedRecord[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let hadQuotes = false;
  let i = 0;

  const pushRowIfMeaningful = (): boolean => {
    row.push(field);
    const isBlankLine = row.length === 1 && row[0] === '' && !hadQuotes;
    if (!isBlankLine) {
      records.push({ fields: row, hadQuotes });
      if (maxRecords !== undefined && records.length >= maxRecords) {
        row = [];
        field = '';
        hadQuotes = false;
        return true;
      }
    }
    row = [];
    field = '';
    hadQuotes = false;
    return false;
  };

  while (i < raw.length) {
    const ch = raw[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < raw.length && raw[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      hadQuotes = true;
      i += 1;
      continue;
    }

    if (ch === delimiter) {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < raw.length && raw[i + 1] === '\n') {
        i += 2;
      } else {
        i += 1;
      }
      if (pushRowIfMeaningful()) {
        return records;
      }
      continue;
    }

    field += ch;
    i += 1;
  }

  if (field.length > 0 || row.length > 0 || hadQuotes) {
    pushRowIfMeaningful();
  }

  return records;
}

function detectDelimiter(raw: string): string {
  let bestDelimiter = ',';
  let bestScore = 0;

  for (const candidate of CANDIDATE_DELIMITERS) {
    const sample = parseRecords(raw, candidate, 20);
    if (sample.length === 0) {
      continue;
    }
    const headerCols = sample[0].fields.length;
    if (headerCols <= 1) {
      continue;
    }

    let matchCount = 0;
    let mismatchCount = 0;
    for (let i = 1; i < sample.length; i += 1) {
      if (sample[i].fields.length === headerCols) {
        matchCount += 1;
      } else {
        mismatchCount += 1;
      }
    }

    const score = headerCols * 10 + matchCount * 100 - mismatchCount * 50;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = candidate;
    }
  }

  return bestDelimiter;
}

/**
 * Parses an RFC-4180 CSV document, stripping UTF-8 BOM and auto-detecting
 * comma, semicolon, or tab delimiters when delimiter is omitted.
 */
export function parseCsv(rawCsv: string, delimiter?: string): ParsedCsv {
  const cleaned = rawCsv.startsWith('\uFEFF') ? rawCsv.slice(1) : rawCsv;
  const resolvedDelimiter =
    delimiter !== undefined && delimiter.length > 0
      ? delimiter
      : detectDelimiter(cleaned);

  if (cleaned.trim().length === 0) {
    return { headers: [], rows: [], delimiter: resolvedDelimiter };
  }

  const records = parseRecords(cleaned, resolvedDelimiter);
  if (records.length === 0) {
    return { headers: [], rows: [], delimiter: resolvedDelimiter };
  }

  const [headerRecord, ...rowRecords] = records;
  return {
    headers: headerRecord.fields,
    rows: rowRecords.map((record) => record.fields),
    delimiter: resolvedDelimiter,
  };
}

/**
 * Serializes a single CSV row according to RFC-4180 escaping rules.
 */
export function serializeCsvRow(values: string[], delimiter = ','): string {
  return values
    .map((value) => {
      const str = value ?? '';
      const mustQuote =
        str.includes(delimiter) ||
        str.includes('"') ||
        str.includes('\n') ||
        str.includes('\r');
      if (!mustQuote) {
        return str;
      }
      return `"${str.replace(/"/g, '""')}"`;
    })
    .join(delimiter);
}

/**
 * Serializes collected ExtractRecord entries into a full RFC-4180 CSV document.
 */
export function serializeExtractCsv(records: ExtractRecord[]): string {
  if (records.length === 0) {
    return '';
  }

  const maxCols = Math.max(0, ...records.map((record) => record.values.length));
  const headers = [
    'timestamp',
    'macroName',
    'loop',
    ...Array.from({ length: maxCols }, (_, idx) => `col${idx + 1}`),
  ];

  const lines = [serializeCsvRow(headers, ',')];
  for (const record of records) {
    const padded = Array.from(
      { length: maxCols },
      (_, idx) => record.values[idx] ?? '',
    );
    lines.push(
      serializeCsvRow(
        [
          new Date(record.timestamp).toISOString(),
          record.macroName,
          String(record.loop),
          ...padded,
        ],
        ',',
      ),
    );
  }

  return lines.join('\n');
}
