import type { MacroItem } from './types';

export interface LocalWritableStream {
  write(data: string | Blob | ArrayBuffer): Promise<void>;
  close(): Promise<void>;
}

export interface LocalFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<LocalWritableStream>;
}

export interface LocalDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<LocalFileHandle | LocalDirectoryHandle>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<LocalFileHandle>;
}

export interface ImportedMacroFile {
  name: string;
  relativePath: string;
  content: string;
  lastModified: number;
}

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<LocalDirectoryHandle>;
};

function ensureIimFilename(name: string): string {
  const sanitized = name.trim().replace(/[\\/:*?"<>|]/g, '_');
  const base = sanitized || 'Macro';
  return base.toLowerCase().endsWith('.iim') ? base : `${base}.iim`;
}

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

export async function pickLocalMacroDirectory(): Promise<LocalDirectoryHandle | null> {
  if (!isFileSystemAccessSupported()) {
    return null;
  }

  try {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) {
      return null;
    }
    return await picker({ mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}

export async function importIimFilesFromDirectory(
  dirHandle: LocalDirectoryHandle,
  prefix = '',
): Promise<ImportedMacroFile[]> {
  const results: ImportedMacroFile[] = [];

  for await (const entry of dirHandle.values()) {
    if (entry.name.startsWith('.')) {
      continue;
    }

    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      const nested = await importIimFilesFromDirectory(entry, relativePath);
      results.push(...nested);
      continue;
    }

    if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.iim')) {
      const file = await entry.getFile();
      const content = await file.text();
      results.push({
        name: entry.name,
        relativePath,
        content,
        lastModified: file.lastModified,
      });
    }
  }

  return results;
}

export async function exportMacroToFile(
  macro: Pick<MacroItem, 'name' | 'content'>,
  dirHandle?: LocalDirectoryHandle | null,
): Promise<{ filename: string; method: 'fs-access' | 'download' }> {
  const filename = ensureIimFilename(macro.name);

  if (dirHandle) {
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(macro.content);
    await writable.close();
    return { filename, method: 'fs-access' };
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('File export requires either a directory handle or a browser DOM.');
  }

  const blob = new Blob([macro.content], { type: 'text/plain;charset=utf-8' });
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

  return { filename, method: 'download' };
}

export async function importIimFilesFromInput(
  files: FileList | File[] | null,
): Promise<ImportedMacroFile[]> {
  if (!files || files.length === 0) {
    return [];
  }

  const list = Array.from(files);
  const results: ImportedMacroFile[] = [];

  for (const file of list) {
    if (!file.name.toLowerCase().endsWith('.iim')) {
      continue;
    }
    const content = await file.text();
    results.push({
      name: file.name,
      relativePath: file.webkitRelativePath || file.name,
      content,
      lastModified: file.lastModified,
    });
  }

  return results;
}
