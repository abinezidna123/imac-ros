import type { FbPhotoPayload, FbPhotoRef } from './fb-marketplace';

const DB_NAME = 'imacros_media_v1';
const DB_VERSION = 1;
const PHOTOS_STORE = 'photos';

const memoryPhotos = new Map<string, FbPhotoPayload>();

let cachedFactory: IDBFactory | null = null;
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function clonePayload(payload: FbPhotoPayload): FbPhotoPayload {
  return {
    id: payload.id,
    name: payload.name,
    mimeType: payload.mimeType,
    dataUrl: payload.dataUrl,
  };
}

function createPhotoId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `photo-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `photo-${Date.now()}-${rand}`;
}

function estimateDataUrlByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    return new TextEncoder().encode(dataUrl).byteLength;
  }

  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);

  if (/;base64$/i.test(header)) {
    const cleaned = body.replace(/\s+/g, '');
    if (cleaned.length === 0) {
      return 0;
    }
    let padding = 0;
    if (cleaned.endsWith('==')) {
      padding = 2;
    } else if (cleaned.endsWith('=')) {
      padding = 1;
    }
    return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
  }

  try {
    return new TextEncoder().encode(decodeURIComponent(body)).byteLength;
  } catch {
    return new TextEncoder().encode(body).byteLength;
  }
}

function toPhotoRef(payload: FbPhotoPayload): FbPhotoRef {
  return {
    id: payload.id,
    name: payload.name,
    mimeType: payload.mimeType,
    size: estimateDataUrlByteSize(payload.dataUrl),
  };
}

function getIndexedDbFactory(): IDBFactory | null {
  try {
    if (
      typeof globalThis.indexedDB !== 'undefined' &&
      globalThis.indexedDB !== null &&
      typeof globalThis.indexedDB.open === 'function'
    ) {
      return globalThis.indexedDB;
    }
  } catch {
    // Restricted storage environment; fall back to in-memory map.
  }
  return null;
}

async function openMediaDb(): Promise<IDBDatabase | null> {
  const factory = getIndexedDbFactory();
  if (!factory) {
    return null;
  }

  if (cachedDbPromise && cachedFactory === factory) {
    try {
      return await cachedDbPromise;
    } catch {
      cachedDbPromise = null;
      cachedFactory = null;
      return null;
    }
  }

  cachedFactory = factory;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
          db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (cachedFactory === factory) {
            cachedDbPromise = null;
            cachedFactory = null;
          }
        };
        resolve(db);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('Failed to open IndexedDB media store.'));
      };
    } catch (error) {
      reject(error);
    }
  });

  try {
    return await cachedDbPromise;
  } catch {
    cachedDbPromise = null;
    cachedFactory = null;
    return null;
  }
}

function runIdbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB operation failed.'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction error.'));
  });
}

export async function savePhotoPayload(payload: FbPhotoPayload): Promise<FbPhotoRef> {
  const id = payload.id.trim();
  if (!id) {
    throw new Error('Photo payload id cannot be empty.');
  }
  const normalized: FbPhotoPayload = {
    id,
    name: payload.name,
    mimeType: payload.mimeType || 'application/octet-stream',
    dataUrl: payload.dataUrl,
  };

  const db = await openMediaDb();
  if (db) {
    try {
      const tx = db.transaction(PHOTOS_STORE, 'readwrite');
      tx.objectStore(PHOTOS_STORE).put(normalized);
      await waitForTransaction(tx);
      return toPhotoRef(normalized);
    } catch {
      // Fall through to in-memory map if IndexedDB write fails.
    }
  }

  memoryPhotos.set(normalized.id, clonePayload(normalized));
  return toPhotoRef(normalized);
}

export async function getPhotoPayload(id: string): Promise<FbPhotoPayload | null> {
  const db = await openMediaDb();
  if (db) {
    try {
      const tx = db.transaction(PHOTOS_STORE, 'readonly');
      const result = (await runIdbRequest(
        tx.objectStore(PHOTOS_STORE).get(id),
      )) as FbPhotoPayload | undefined;
      if (result) {
        return clonePayload(result);
      }
      return null;
    } catch {
      // Fall through to in-memory map if IndexedDB read fails.
    }
  }

  const stored = memoryPhotos.get(id);
  return stored ? clonePayload(stored) : null;
}

export async function getPhotoPayloads(ids: string[]): Promise<FbPhotoPayload[]> {
  if (ids.length === 0) {
    return [];
  }
  const loaded = await Promise.all(ids.map((id) => getPhotoPayload(id)));
  return loaded.filter((item): item is FbPhotoPayload => item !== null);
}

export async function deletePhotoPayload(id: string): Promise<void> {
  const db = await openMediaDb();
  if (db) {
    try {
      const tx = db.transaction(PHOTOS_STORE, 'readwrite');
      tx.objectStore(PHOTOS_STORE).delete(id);
      await waitForTransaction(tx);
      return;
    } catch {
      // Fall through to in-memory delete if IndexedDB delete fails.
    }
  }

  memoryPhotos.delete(id);
}

export async function clearAllPhotos(): Promise<void> {
  memoryPhotos.clear();
  const db = await openMediaDb();
  if (db) {
    try {
      const tx = db.transaction(PHOTOS_STORE, 'readwrite');
      tx.objectStore(PHOTOS_STORE).clear();
      await waitForTransaction(tx);
    } catch {
      // Ignore clear errors when falling back to in-memory storage.
    }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function readFileAsDataUrl(file: File): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to encode file as data URL.'));
        }
      };
      reader.onerror = () => {
        reject(reader.error ?? new Error('Failed to read photo file.'));
      };
      reader.readAsDataURL(file);
    });
  }

  return file.arrayBuffer().then((buffer) => {
    const mimeType = file.type || 'application/octet-stream';
    const encoded = bytesToBase64(new Uint8Array(buffer));
    return `data:${mimeType};base64,${encoded}`;
  });
}

export async function fileToPhotoPayload(file: File): Promise<FbPhotoPayload> {
  const dataUrl = await readFileAsDataUrl(file);
  return {
    id: createPhotoId(),
    name: file.name || 'photo.jpg',
    mimeType: file.type || 'application/octet-stream',
    dataUrl,
  };
}
