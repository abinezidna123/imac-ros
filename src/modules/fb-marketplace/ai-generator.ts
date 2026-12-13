export interface AiVariationConfig {
  /** OpenAI-compatible base URL, e.g. https://api.openai.com/v1 (trailing /chat/completions allowed). */
  baseUrl: string;
  /** API key; may be empty for local servers (Ollama/LM Studio) that do not require one. */
  apiKey?: string;
  /** Model name, e.g. gpt-4o-mini, deepseek-chat, llama3.1. */
  model: string;
  /** Product/topic brief the AI should turn into titles & descriptions. */
  topic: string;
  /** How many title ideas (and description templates) to request. Clamped 1..10. */
  count?: number;
  price?: string;
  category?: string;
  locations?: string[];
}

export interface AiVariationResult {
  titles: string[];
  descriptions: string[];
}

export interface AiFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type AiFetchFn = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<AiFetchResponse>;

const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * Normalizes a user-supplied base URL to a full chat-completions endpoint.
 * Accepts `https://api.openai.com/v1`, with/without trailing slash, or a full
 * `https://host/v1/chat/completions` URL.
 */
export function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Base URL AI kosong.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Base URL AI tidak valid: "${baseUrl}". Contoh: https://api.openai.com/v1`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Base URL AI harus http:// atau https://.');
  }
  if (parsed.pathname.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function validateAiConfig(config: AiVariationConfig): string | null {
  if (!config.topic.trim()) return 'Topik iklan kosong.';
  if (!config.model.trim()) return 'Model AI kosong, misal gpt-4o-mini.';
  try {
    resolveChatCompletionsUrl(config.baseUrl);
  } catch (error) {
    return error instanceof Error ? error.message : 'Base URL AI tidak valid.';
  }
  return null;
}

function clampCount(count?: number): number {
  const n = Math.floor(count ?? 5);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, 10);
}

/**
 * Parses an OpenAI-compatible chat response into trimmed, de-duplicated title
 * and description lists. Accepts fenced JSON and prose around the JSON.
 */
export function parseAiVariationResponse(payload: unknown): AiVariationResult {
  const content = extractMessageContent(payload);
  if (!content) {
    throw new Error('Respons AI tidak berisi konten chat.');
  }

  const jsonText = extractJsonObject(content);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Respons AI bukan JSON yang valid; coba lagi atau naikkan kreativitas model.');
  }

  const record = parsed as Record<string, unknown>;
  return {
    titles: cleanList(record.titles),
    descriptions: cleanList(record.descriptions),
  };
}

function extractMessageContent(payload: unknown): string {
  const root = payload as Record<string, unknown> | null;
  const choices = root?.choices as Array<Record<string, unknown>> | undefined;
  const first = choices?.[0];
  const message = first?.message as Record<string, unknown> | undefined;
  if (typeof message?.content === 'string') return message.content;
  if (typeof first?.text === 'string') return first.text;
  if (typeof root?.content === 'string') return root.content;
  return '';
}

function extractJsonObject(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('Respons AI tidak berisi objek JSON {titles, descriptions}.');
  }
  return text.slice(start, end + 1);
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

/**
 * Asks an OpenAI-compatible model for fresh title patterns and description
 * templates for the Generator. Fully optional: the manual/token generator
 * remains the default and works offline without any key.
 *
 * The API key is only sent as a Bearer header to the configured base URL and
 * is never logged.
 */
export async function generateVariationsWithAi(
  config: AiVariationConfig,
  fetchFn: AiFetchFn = (url, init) => fetch(url, init),
): Promise<AiVariationResult> {
  const validationError = validateAiConfig(config);
  if (validationError) throw new Error(validationError);

  const count = clampCount(config.count);
  const url = resolveChatCompletionsUrl(config.baseUrl);

  const locationHint =
    config.locations && config.locations.length > 0
      ? `Lokasi target: ${config.locations.join(', ')}. Sebagian besar judul wajib memakai token {kota} (atau {lokasi}).`
      : 'Tidak ada lokasi tetap; sebagian judul boleh memakai token {kota}.';
  const priceHint = config.price?.trim()
    ? `Harga: ${config.price.replace(/[^\d]/g, '') || config.price}.`
    : '';
  const categoryHint = config.category?.trim() ? `Kategori marketplace: ${config.category.trim()}.` : '';

  const system = [
    'Kamu copywriter iklan Facebook Marketplace berbahasa Indonesia.',
    'Balas HANYA JSON valid berbentuk {"titles": string[], "descriptions": string[]} tanpa penjelasan.',
    `Buat tepat ${count} judul unik dan ${count} template deskripsi yang berbeda sudut pandang (manfaat, urgensi, garansi, COD, dll).`,
    'Judul maksimal 90 karakter, tanpa emoji berlebihan, tanpa tanda kutip.',
    'Deskripsi 2-4 kalimat, boleh memakai token {judul}, {lokasi}, {kota}, {harga}, {n}.',
    locationHint,
    priceHint,
    categoryHint,
  ]
    .filter(Boolean)
    .join('\n');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = config.apiKey?.trim();
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
    : null;

  let response: AiFetchResponse;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model.trim(),
        temperature: 0.8,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `Topik iklan:\n${config.topic.trim()}` },
        ],
      }),
      signal: controller?.signal,
    });
  } catch (error) {
    const aborted =
      error instanceof Error && (error.name === 'AbortError' || /aborted/i.test(error.message));
    throw new Error(
      aborted
        ? 'Permintaan AI timeout (60 detik). Coba lagi atau periksa base URL/model.'
        : `Gagal menghubungi AI di ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const body = (await response.json()) as Record<string, unknown>;
      const err = body?.error as Record<string, unknown> | undefined;
      detail = typeof err?.message === 'string' ? err.message : '';
    } catch {
      detail = '';
    }
    throw new Error(
      `AI menolak permintaan (HTTP ${response.status})${detail ? `: ${detail}` : '. Periksa base URL, key, dan model.'}`,
    );
  }

  const result = parseAiVariationResponse(await response.json());
  if (result.titles.length === 0 && result.descriptions.length === 0) {
    throw new Error('AI tidak mengembalikan judul/deskripsi. Coba topik yang lebih spesifik.');
  }
  return {
    titles: result.titles.slice(0, count),
    descriptions: result.descriptions.slice(0, count),
  };
}
