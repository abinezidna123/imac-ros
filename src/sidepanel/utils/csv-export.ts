import type { ExtractRecord } from '../../shared/types';

export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function formatExtractRecordsToCsv(records: ExtractRecord[]): string {
  if (records.length === 0) {
    return '';
  }

  const maxColumns = records.reduce(
    (max, record) => Math.max(max, record.values.length),
    1,
  );
  const valueHeaders = Array.from({ length: maxColumns }, (_, idx) => `col${idx + 1}`);
  const headerRow = ['timestamp', 'macro', 'loop', ...valueHeaders]
    .map(escapeCsvCell)
    .join(',');

  const bodyRows = records.map((record) => {
    const paddedValues = Array.from(
      { length: maxColumns },
      (_, idx) => record.values[idx] ?? '',
    );
    return [
      new Date(record.timestamp).toISOString(),
      record.macroName,
      String(record.loop),
      ...paddedValues,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headerRow, ...bodyRows].join('\n');
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/csv;charset=utf-8',
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
