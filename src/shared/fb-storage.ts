import {
  DEFAULT_FB_AGENT_SETTINGS,
  DEFAULT_FB_LISTING_DRAFTS,
  FB_STORAGE_KEYS,
  type FbAgentSettings,
  type FbListingAvailability,
  type FbListingCondition,
  type FbListingUpdateTask,
  type FbMarketplaceListingDraft,
  type FbPostingStatus,
  type FbUpdateActionType,
  type FbUpdateTaskStatus,
} from './fb-marketplace';

export interface FbListingCreateInput {
  id?: string;
  title: string;
  price: string;
  category: string;
  condition?: FbListingCondition;
  description?: string;
  location?: string;
  tags?: string[];
  sku?: string;
  availability?: FbListingAvailability;
  targetGroups?: string[];
  publishedUrl?: string;
  photoIds?: string[];
  status?: FbPostingStatus;
  lastError?: string;
  postedAt?: number;
}

export type FbListingUpdatePatch = Partial<
  Omit<FbMarketplaceListingDraft, 'id' | 'createdAt' | 'updatedAt'>
>;

export interface FbUpdateTaskCreateInput {
  id?: string;
  action: FbUpdateActionType;
  matchQuery: string;
  listingUrl?: string;
  newTitle?: string;
  newPrice?: string;
  newDescription?: string;
  status?: FbUpdateTaskStatus;
  lastError?: string;
  executedAt?: number;
}

export type FbUpdateTaskUpdatePatch = Partial<
  Omit<FbListingUpdateTask, 'id' | 'createdAt' | 'updatedAt'>
>;

const COMPLETED_UPDATE_STATUSES = new Set<FbUpdateTaskStatus>([
  'updated',
  'review_ready',
  'skipped',
]);

const memoryStore = new Map<string, string>();
let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => undefined);
  return next;
}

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
      // Fall through to in-memory store if localStorage throws.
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
      // Fall through to in-memory store if quota/access fails.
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
      // Ignore storage failures.
    }
  }

  for (const key of keys) {
    memoryStore.delete(key);
  }
}

function normalizeStringList(values?: string[]): string[] {
  if (!values) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function buildListingDraft(
  input: FbListingCreateInput,
  now: number,
): FbMarketplaceListingDraft {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Listing title cannot be empty.');
  }

  const draft: FbMarketplaceListingDraft = {
    id: input.id?.trim() || createId('fb-draft'),
    title,
    price: input.price.trim(),
    category: input.category.trim(),
    condition: input.condition ?? 'NEW',
    description: input.description ?? '',
    location: input.location?.trim() ?? '',
    tags: normalizeStringList(input.tags),
    availability: input.availability ?? 'SINGLE',
    photoIds: input.photoIds ? [...input.photoIds] : [],
    status: input.status ?? 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const targetGroups = normalizeStringList(input.targetGroups);
  if (targetGroups.length > 0) {
    draft.targetGroups = targetGroups;
  }
  if (input.publishedUrl !== undefined && input.publishedUrl.trim().length > 0) {
    draft.publishedUrl = input.publishedUrl.trim();
  }
  if (input.sku !== undefined && input.sku.trim().length > 0) {
    draft.sku = input.sku.trim();
  }
  if (input.lastError !== undefined) {
    draft.lastError = input.lastError;
  }
  if (input.postedAt !== undefined) {
    draft.postedAt = input.postedAt;
  }

  return draft;
}

function buildUpdateTask(
  input: FbUpdateTaskCreateInput,
  now: number,
): FbListingUpdateTask {
  const task: FbListingUpdateTask = {
    id: input.id?.trim() || createId('fb-task'),
    action: input.action,
    matchQuery: input.matchQuery.trim(),
    status: input.status ?? 'pending',
    createdAt: now,
    updatedAt: now,
  };

  if (input.listingUrl !== undefined && input.listingUrl.trim().length > 0) {
    task.listingUrl = input.listingUrl.trim();
  }
  if (input.newTitle !== undefined) {
    task.newTitle = input.newTitle.trim();
  }
  if (input.newPrice !== undefined) {
    task.newPrice = input.newPrice.trim();
  }
  if (input.newDescription !== undefined) {
    task.newDescription = input.newDescription;
  }
  if (input.lastError !== undefined) {
    task.lastError = input.lastError;
  }
  if (input.executedAt !== undefined) {
    task.executedAt = input.executedAt;
  }

  return task;
}

export async function clearAllFbStorage(): Promise<void> {
  await enqueueWrite(async () => {
    await removeKeys(Object.values(FB_STORAGE_KEYS));
  });
}

export async function seedFbMarketplaceIfEmpty(): Promise<boolean> {
  return enqueueWrite(async () => {
    const alreadySeeded = await readValue<boolean>(FB_STORAGE_KEYS.SEEDED, false);
    if (alreadySeeded) {
      return false;
    }

    const existingListings = await readValue<FbMarketplaceListingDraft[]>(
      FB_STORAGE_KEYS.LISTINGS,
      [],
    );
    const existingTasks = await readValue<FbListingUpdateTask[]>(
      FB_STORAGE_KEYS.UPDATE_TASKS,
      [],
    );

    if (existingListings.length === 0 && existingTasks.length === 0) {
      await writeValue(FB_STORAGE_KEYS.LISTINGS, DEFAULT_FB_LISTING_DRAFTS);
      await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, []);
      await writeValue(FB_STORAGE_KEYS.SETTINGS, DEFAULT_FB_AGENT_SETTINGS);
      await writeValue(FB_STORAGE_KEYS.SEEDED, true);
      return true;
    }

    await writeValue(FB_STORAGE_KEYS.SEEDED, true);
    return false;
  });
}

// --- Listings CRUD ---

export async function listFbListings(): Promise<FbMarketplaceListingDraft[]> {
  return readValue<FbMarketplaceListingDraft[]>(FB_STORAGE_KEYS.LISTINGS, []);
}

export async function getFbListing(
  id: string,
): Promise<FbMarketplaceListingDraft | null> {
  const listings = await listFbListings();
  const match = listings.find((item) => item.id === id);
  return match ? clone(match) : null;
}

export async function createFbListing(
  input: FbListingCreateInput,
): Promise<FbMarketplaceListingDraft> {
  return enqueueWrite(async () => {
    const listings = await listFbListings();
    const draft = buildListingDraft(input, Date.now());
    listings.push(draft);
    await writeValue(FB_STORAGE_KEYS.LISTINGS, listings);
    return clone(draft);
  });
}

export async function updateFbListing(
  id: string,
  patch: FbListingUpdatePatch,
): Promise<FbMarketplaceListingDraft | null> {
  return enqueueWrite(async () => {
    const listings = await listFbListings();
    const target = listings.find((item) => item.id === id);
    if (!target) {
      return null;
    }

    if (patch.title !== undefined) {
      const trimmed = patch.title.trim();
      if (!trimmed) {
        throw new Error('Listing title cannot be empty.');
      }
      target.title = trimmed;
    }
    if (patch.price !== undefined) {
      target.price = patch.price.trim();
    }
    if (patch.category !== undefined) {
      target.category = patch.category.trim();
    }
    if (patch.condition !== undefined) {
      target.condition = patch.condition;
    }
    if (patch.description !== undefined) {
      target.description = patch.description;
    }
    if (patch.location !== undefined) {
      target.location = patch.location.trim();
    }
    if (patch.tags !== undefined) {
      target.tags = normalizeStringList(patch.tags);
    }
    if ('targetGroups' in patch) {
      const normalizedGroups = normalizeStringList(patch.targetGroups);
      if (normalizedGroups.length > 0) {
        target.targetGroups = normalizedGroups;
      } else {
        delete target.targetGroups;
      }
    }
    if ('publishedUrl' in patch) {
      const trimmedUrl = patch.publishedUrl?.trim();
      if (trimmedUrl) {
        target.publishedUrl = trimmedUrl;
      } else {
        delete target.publishedUrl;
      }
    }
    if ('sku' in patch) {
      const trimmedSku = patch.sku?.trim();
      if (trimmedSku) {
        target.sku = trimmedSku;
      } else {
        delete target.sku;
      }
    }
    if (patch.availability !== undefined) {
      target.availability = patch.availability;
    }
    if (patch.photoIds !== undefined) {
      target.photoIds = [...patch.photoIds];
    }
    if (patch.status !== undefined) {
      target.status = patch.status;
    }
    if ('lastError' in patch) {
      if (patch.lastError !== undefined) {
        target.lastError = patch.lastError;
      } else {
        delete target.lastError;
      }
    }
    if ('postedAt' in patch) {
      if (patch.postedAt !== undefined) {
        target.postedAt = patch.postedAt;
      } else {
        delete target.postedAt;
      }
    }

    target.updatedAt = Date.now();
    await writeValue(FB_STORAGE_KEYS.LISTINGS, listings);
    return clone(target);
  });
}

export async function deleteFbListing(id: string): Promise<boolean> {
  return enqueueWrite(async () => {
    const listings = await listFbListings();
    const next = listings.filter((item) => item.id !== id);
    if (next.length === listings.length) {
      return false;
    }
    await writeValue(FB_STORAGE_KEYS.LISTINGS, next);
    return true;
  });
}

export async function bulkAddFbListings(
  inputs: FbListingCreateInput[],
): Promise<FbMarketplaceListingDraft[]> {
  if (inputs.length === 0) {
    return [];
  }
  return enqueueWrite(async () => {
    const listings = await listFbListings();
    const baseTime = Date.now();
    const created = inputs.map((input, idx) =>
      buildListingDraft(input, baseTime + idx),
    );
    listings.push(...created);
    await writeValue(FB_STORAGE_KEYS.LISTINGS, listings);
    return clone(created);
  });
}

// --- Update Tasks CRUD ---

export async function listFbUpdateTasks(): Promise<FbListingUpdateTask[]> {
  return readValue<FbListingUpdateTask[]>(FB_STORAGE_KEYS.UPDATE_TASKS, []);
}

export async function getFbUpdateTask(
  id: string,
): Promise<FbListingUpdateTask | null> {
  const tasks = await listFbUpdateTasks();
  const match = tasks.find((item) => item.id === id);
  return match ? clone(match) : null;
}

export async function createFbUpdateTask(
  input: FbUpdateTaskCreateInput,
): Promise<FbListingUpdateTask> {
  return enqueueWrite(async () => {
    const tasks = await listFbUpdateTasks();
    const task = buildUpdateTask(input, Date.now());
    tasks.push(task);
    await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, tasks);
    return clone(task);
  });
}

export async function updateFbUpdateTask(
  id: string,
  patch: FbUpdateTaskUpdatePatch,
): Promise<FbListingUpdateTask | null> {
  return enqueueWrite(async () => {
    const tasks = await listFbUpdateTasks();
    const target = tasks.find((item) => item.id === id);
    if (!target) {
      return null;
    }

    if (patch.action !== undefined) {
      target.action = patch.action;
    }
    if (patch.matchQuery !== undefined) {
      target.matchQuery = patch.matchQuery.trim();
    }
    if ('listingUrl' in patch) {
      const trimmedUrl = patch.listingUrl?.trim();
      if (trimmedUrl) {
        target.listingUrl = trimmedUrl;
      } else {
        delete target.listingUrl;
      }
    }
    if ('newTitle' in patch) {
      if (patch.newTitle !== undefined) {
        target.newTitle = patch.newTitle.trim();
      } else {
        delete target.newTitle;
      }
    }
    if ('newPrice' in patch) {
      if (patch.newPrice !== undefined) {
        target.newPrice = patch.newPrice.trim();
      } else {
        delete target.newPrice;
      }
    }
    if ('newDescription' in patch) {
      if (patch.newDescription !== undefined) {
        target.newDescription = patch.newDescription;
      } else {
        delete target.newDescription;
      }
    }
    if (patch.status !== undefined) {
      target.status = patch.status;
    }
    if ('lastError' in patch) {
      if (patch.lastError !== undefined) {
        target.lastError = patch.lastError;
      } else {
        delete target.lastError;
      }
    }
    if ('executedAt' in patch) {
      if (patch.executedAt !== undefined) {
        target.executedAt = patch.executedAt;
      } else {
        delete target.executedAt;
      }
    }

    target.updatedAt = Date.now();
    await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, tasks);
    return clone(target);
  });
}

export async function deleteFbUpdateTask(id: string): Promise<boolean> {
  return enqueueWrite(async () => {
    const tasks = await listFbUpdateTasks();
    const next = tasks.filter((item) => item.id !== id);
    if (next.length === tasks.length) {
      return false;
    }
    await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, next);
    return true;
  });
}

export async function bulkAddFbUpdateTasks(
  inputs: FbUpdateTaskCreateInput[],
): Promise<FbListingUpdateTask[]> {
  if (inputs.length === 0) {
    return [];
  }
  return enqueueWrite(async () => {
    const tasks = await listFbUpdateTasks();
    const baseTime = Date.now();
    const created = inputs.map((input, idx) =>
      buildUpdateTask(input, baseTime + idx),
    );
    tasks.push(...created);
    await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, tasks);
    return clone(created);
  });
}

/**
 * Removes update tasks with terminal non-error statuses (`updated`, `review_ready`, `skipped`)
 * while preserving `pending`, `running`, and `failed` tasks.
 */
export async function clearCompletedFbUpdateTasks(): Promise<number> {
  return enqueueWrite(async () => {
    const tasks = await listFbUpdateTasks();
    const remaining = tasks.filter(
      (task) => !COMPLETED_UPDATE_STATUSES.has(task.status),
    );
    const removedCount = tasks.length - remaining.length;
    if (removedCount > 0) {
      await writeValue(FB_STORAGE_KEYS.UPDATE_TASKS, remaining);
    }
    return removedCount;
  });
}

// --- Agent Settings ---

export async function getFbAgentSettings(): Promise<FbAgentSettings> {
  const stored = await readValue<Partial<FbAgentSettings>>(
    FB_STORAGE_KEYS.SETTINGS,
    {},
  );
  return {
    ...DEFAULT_FB_AGENT_SETTINGS,
    ...stored,
  };
}

export async function updateFbAgentSettings(
  patch: Partial<FbAgentSettings>,
): Promise<FbAgentSettings> {
  return enqueueWrite(async () => {
    const current = await getFbAgentSettings();
    const next: FbAgentSettings = {
      ...current,
      ...patch,
    };
    await writeValue(FB_STORAGE_KEYS.SETTINGS, next);
    return clone(next);
  });
}

export async function resetFbAgentSettings(): Promise<FbAgentSettings> {
  return enqueueWrite(async () => {
    await writeValue(FB_STORAGE_KEYS.SETTINGS, DEFAULT_FB_AGENT_SETTINGS);
    return clone(DEFAULT_FB_AGENT_SETTINGS);
  });
}
