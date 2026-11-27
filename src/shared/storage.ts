import {
  DEFAULT_DATASOURCES,
  DEFAULT_FOLDERS,
  DEFAULT_MACROS,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
} from './constants';
import type {
  CsvDatasource,
  ExtractRecord,
  MacroFolder,
  MacroItem,
  PlaybackSettings,
} from './types';

const memoryStore = new Map<string, string>();

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.storage && chrome.storage.local)
  );
}

function hasLocalStorage(): boolean {
  try {
    return typeof globalThis.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

async function readValue<T>(key: string, fallback: T): Promise<T> {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(key);
    if (Object.prototype.hasOwnProperty.call(result, key) && result[key] !== undefined) {
      return clone(result[key] as T);
    }
    return clone(fallback);
  }

  if (hasLocalStorage()) {
    try {
      const raw = globalThis.localStorage.getItem(key);
      if (raw !== null) {
        return JSON.parse(raw) as T;
      }
      return clone(fallback);
    } catch {
      // Fall through to in-memory store if localStorage throws
    }
  }

  const rawMem = memoryStore.get(key);
  if (rawMem !== undefined) {
    return JSON.parse(rawMem) as T;
  }
  return clone(fallback);
}

async function writeValue<T>(key: string, value: T): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: clone(value) });
    return;
  }

  const serialized = JSON.stringify(value);
  if (hasLocalStorage()) {
    try {
      globalThis.localStorage.setItem(key, serialized);
      return;
    } catch {
      // Fall through to in-memory store if quota/access fails
    }
  }

  memoryStore.set(key, serialized);
}

async function removeKeys(keys: string[]): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(keys);
    return;
  }

  if (hasLocalStorage()) {
    try {
      for (const key of keys) {
        globalThis.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage failures
    }
  }

  for (const key of keys) {
    memoryStore.delete(key);
  }
}

export async function clearAllStorage(): Promise<void> {
  await removeKeys(Object.values(STORAGE_KEYS));
}

export async function seedInitialDataIfEmpty(): Promise<boolean> {
  const alreadySeeded = await readValue<boolean>(STORAGE_KEYS.SEEDED, false);
  if (alreadySeeded) {
    return false;
  }

  const existingFolders = await readValue<MacroFolder[]>(STORAGE_KEYS.FOLDERS, []);
  const existingMacros = await readValue<MacroItem[]>(STORAGE_KEYS.MACROS, []);
  const existingDatasources = await readValue<CsvDatasource[]>(STORAGE_KEYS.DATASOURCES, []);

  if (
    existingFolders.length === 0 &&
    existingMacros.length === 0 &&
    existingDatasources.length === 0
  ) {
    await writeValue(STORAGE_KEYS.FOLDERS, DEFAULT_FOLDERS);
    await writeValue(STORAGE_KEYS.MACROS, DEFAULT_MACROS);
    await writeValue(STORAGE_KEYS.DATASOURCES, DEFAULT_DATASOURCES);
    await writeValue(STORAGE_KEYS.EXTRACTS, []);
    await writeValue(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
    await writeValue(STORAGE_KEYS.SEEDED, true);
    return true;
  }

  await writeValue(STORAGE_KEYS.SEEDED, true);
  return false;
}

// --- Folders CRUD ---

export async function listFolders(): Promise<MacroFolder[]> {
  return readValue<MacroFolder[]>(STORAGE_KEYS.FOLDERS, []);
}

export async function createFolder(
  name: string,
  parentId: string | null = null,
): Promise<MacroFolder> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Folder name cannot be empty.');
  }
  const folders = await listFolders();
  const folder: MacroFolder = {
    id: createId('folder'),
    name: trimmed,
    parentId,
    createdAt: Date.now(),
  };
  folders.push(folder);
  await writeValue(STORAGE_KEYS.FOLDERS, folders);
  return clone(folder);
}

export async function renameFolder(
  id: string,
  name: string,
): Promise<MacroFolder | null> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Folder name cannot be empty.');
  }
  const folders = await listFolders();
  const target = folders.find((f) => f.id === id);
  if (!target) {
    return null;
  }
  target.name = trimmed;
  await writeValue(STORAGE_KEYS.FOLDERS, folders);
  return clone(target);
}

export async function deleteFolder(id: string): Promise<boolean> {
  const folders = await listFolders();
  if (!folders.some((f) => f.id === id)) {
    return false;
  }

  const toDelete = new Set<string>([id]);
  let added = true;
  while (added) {
    added = false;
    for (const folder of folders) {
      if (folder.parentId && toDelete.has(folder.parentId) && !toDelete.has(folder.id)) {
        toDelete.add(folder.id);
        added = true;
      }
    }
  }

  const remainingFolders = folders.filter((f) => !toDelete.has(f.id));
  await writeValue(STORAGE_KEYS.FOLDERS, remainingFolders);

  const macros = await listMacros();
  const remainingMacros = macros.filter((m) => !toDelete.has(m.folderId));
  if (remainingMacros.length !== macros.length) {
    await writeValue(STORAGE_KEYS.MACROS, remainingMacros);
  }

  return true;
}

// --- Macros CRUD ---

export async function listMacros(folderId?: string): Promise<MacroItem[]> {
  const macros = await readValue<MacroItem[]>(STORAGE_KEYS.MACROS, []);
  if (folderId === undefined) {
    return macros;
  }
  return macros.filter((m) => m.folderId === folderId);
}

export async function getMacro(id: string): Promise<MacroItem | null> {
  const macros = await listMacros();
  const match = macros.find((m) => m.id === id);
  return match ? clone(match) : null;
}

export async function createMacro(input: {
  name: string;
  folderId: string;
  content: string;
}): Promise<MacroItem> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Macro name cannot be empty.');
  }
  const now = Date.now();
  const macros = await listMacros();
  const item: MacroItem = {
    id: createId('macro'),
    name: trimmedName,
    folderId: input.folderId,
    content: input.content,
    createdAt: now,
    updatedAt: now,
  };
  macros.push(item);
  await writeValue(STORAGE_KEYS.MACROS, macros);
  return clone(item);
}

export async function updateMacro(
  id: string,
  patch: Partial<Pick<MacroItem, 'name' | 'folderId' | 'content'>>,
): Promise<MacroItem | null> {
  const macros = await listMacros();
  const target = macros.find((m) => m.id === id);
  if (!target) {
    return null;
  }
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) {
      throw new Error('Macro name cannot be empty.');
    }
    target.name = trimmed;
  }
  if (patch.folderId !== undefined) {
    target.folderId = patch.folderId;
  }
  if (patch.content !== undefined) {
    target.content = patch.content;
  }
  target.updatedAt = Date.now();
  await writeValue(STORAGE_KEYS.MACROS, macros);
  return clone(target);
}

export async function deleteMacro(id: string): Promise<boolean> {
  const macros = await listMacros();
  const next = macros.filter((m) => m.id !== id);
  if (next.length === macros.length) {
    return false;
  }
  await writeValue(STORAGE_KEYS.MACROS, next);
  return true;
}

// --- CSV Datasources CRUD ---

export async function listDatasources(): Promise<CsvDatasource[]> {
  return readValue<CsvDatasource[]>(STORAGE_KEYS.DATASOURCES, []);
}

export async function getDatasource(id: string): Promise<CsvDatasource | null> {
  const datasources = await listDatasources();
  const match = datasources.find((d) => d.id === id);
  return match ? clone(match) : null;
}

export async function getDatasourceByName(
  name: string,
): Promise<CsvDatasource | null> {
  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const datasources = await listDatasources();
  const match = datasources.find(
    (d) => d.name.trim().toLowerCase() === normalized,
  );
  return match ? clone(match) : null;
}

export async function saveDatasource(
  input: Omit<CsvDatasource, 'id' | 'updatedAt'> & { id?: string },
): Promise<CsvDatasource> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Datasource name cannot be empty.');
  }

  const datasources = await listDatasources();
  const normalized = trimmedName.toLowerCase();
  const existingIndex = datasources.findIndex(
    (d) =>
      (input.id && d.id === input.id) ||
      d.name.trim().toLowerCase() === normalized,
  );

  const now = Date.now();
  const record: CsvDatasource = {
    id:
      existingIndex >= 0
        ? datasources[existingIndex].id
        : input.id ?? createId('ds'),
    name: trimmedName,
    rawCsv: input.rawCsv,
    headers: clone(input.headers),
    rows: clone(input.rows),
    delimiter: input.delimiter,
    updatedAt: now,
  };

  if (existingIndex >= 0) {
    datasources[existingIndex] = record;
  } else {
    datasources.push(record);
  }

  await writeValue(STORAGE_KEYS.DATASOURCES, datasources);
  return clone(record);
}

export async function deleteDatasource(id: string): Promise<boolean> {
  const datasources = await listDatasources();
  const next = datasources.filter((d) => d.id !== id);
  if (next.length === datasources.length) {
    return false;
  }
  await writeValue(STORAGE_KEYS.DATASOURCES, next);
  return true;
}

// --- Extract Records ---

let extractWriteQueue: Promise<unknown> = Promise.resolve();

function enqueueExtractWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = extractWriteQueue.then(task, task);
  extractWriteQueue = next.catch(() => undefined);
  return next;
}

export async function listExtractRecords(): Promise<ExtractRecord[]> {
  return readValue<ExtractRecord[]>(STORAGE_KEYS.EXTRACTS, []);
}

export async function appendExtractRecord(
  input: Omit<ExtractRecord, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: number;
  },
): Promise<ExtractRecord> {
  return enqueueExtractWrite(async () => {
    const records = await listExtractRecords();
    const record: ExtractRecord = {
      id: input.id ?? createId('extract'),
      timestamp: input.timestamp ?? Date.now(),
      macroName: input.macroName,
      loop: input.loop,
      values: clone(input.values),
    };
    records.push(record);
    await writeValue(STORAGE_KEYS.EXTRACTS, records);
    return clone(record);
  });
}

export async function clearExtractRecords(): Promise<void> {
  await enqueueExtractWrite(async () => {
    await writeValue(STORAGE_KEYS.EXTRACTS, []);
  });
}

// --- Playback Settings ---

export async function getSettings(): Promise<PlaybackSettings> {
  const stored = await readValue<Partial<PlaybackSettings>>(
    STORAGE_KEYS.SETTINGS,
    {},
  );
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
  };
}

export async function updateSettings(
  patch: Partial<PlaybackSettings>,
): Promise<PlaybackSettings> {
  const current = await getSettings();
  const next: PlaybackSettings = {
    ...current,
    ...patch,
  };
  await writeValue(STORAGE_KEYS.SETTINGS, next);
  return clone(next);
}

export async function resetSettings(): Promise<PlaybackSettings> {
  await writeValue(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
  return clone(DEFAULT_SETTINGS);
}
