import type { AiVariationConfig } from '../../modules/fb-marketplace/ai-generator';

export const AI_SETTINGS_KEY = 'imacros_ai_variation_v1';

export interface AiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
};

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

function sanitize(raw: Partial<AiSettings> | null | undefined): AiSettings {
  return {
    baseUrl: typeof raw?.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl : DEFAULT_AI_SETTINGS.baseUrl,
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw?.model === 'string' && raw.model.trim() ? raw.model : DEFAULT_AI_SETTINGS.model,
  };
}

/**
 * Loads the optional AI settings (base URL/key/model) from local storage.
 * The key never leaves this browser except as a Bearer token to the user's
 * own configured endpoint.
 */
export async function loadAiSettings(): Promise<AiSettings> {
  try {
    if (hasChromeStorage()) {
      const result = await chrome.storage.local.get(AI_SETTINGS_KEY);
      return sanitize(result[AI_SETTINGS_KEY] as Partial<AiSettings> | undefined);
    }
    if (hasLocalStorage()) {
      const raw = globalThis.localStorage.getItem(AI_SETTINGS_KEY);
      return sanitize(raw ? (JSON.parse(raw) as Partial<AiSettings>) : null);
    }
  } catch {
    // Fall through to defaults.
  }
  return { ...DEFAULT_AI_SETTINGS };
}

export async function saveAiSettings(settings: AiSettings): Promise<void> {
  const clean = sanitize(settings);
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [AI_SETTINGS_KEY]: clean });
      return;
    }
    if (hasLocalStorage()) {
      globalThis.localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(clean));
    }
  } catch {
    // Storage unavailable (e.g. tests); settings simply do not persist.
  }
}

export function toAiConfig(
  settings: AiSettings,
  extras: Pick<AiVariationConfig, 'topic' | 'count' | 'price' | 'category' | 'locations'>,
): AiVariationConfig {
  return {
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    ...extras,
  };
}
