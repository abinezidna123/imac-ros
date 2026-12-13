import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  generateVariationsWithAi,
  parseAiVariationResponse,
  resolveChatCompletionsUrl,
  validateAiConfig,
  type AiFetchFn,
} from '../../src/modules/fb-marketplace';
import {
  loadAiSettings,
  saveAiSettings,
  DEFAULT_AI_SETTINGS,
} from '../../src/sidepanel/utils/ai-settings';

describe('optional AI variation generator', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    try {
      globalThis.localStorage.clear();
    } catch {
      // ignore
    }
  });

  it('normalizes base URLs to a chat-completions endpoint', () => {
    expect(resolveChatCompletionsUrl('https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(resolveChatCompletionsUrl('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(resolveChatCompletionsUrl('https://host.example/v1/chat/completions')).toBe(
      'https://host.example/v1/chat/completions',
    );
    expect(() => resolveChatCompletionsUrl('')).toThrow(/kosong/);
    expect(() => resolveChatCompletionsUrl('bukan-url')).toThrow(/tidak valid/);
    expect(() => resolveChatCompletionsUrl('ftp://host')).toThrow(/http/);
  });

  it('validates topic/model/baseUrl but allows an empty key for local servers', () => {
    expect(
      validateAiConfig({ baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', topic: 'Rumah' }),
    ).toBeNull();
    expect(
      validateAiConfig({ baseUrl: '', model: 'x', topic: 'Rumah' }),
    ).toMatch(/kosong/);
    expect(
      validateAiConfig({ baseUrl: 'https://h/v1', model: ' ', topic: 'Rumah' }),
    ).toMatch(/Model/);
    expect(
      validateAiConfig({ baseUrl: 'https://h/v1', model: 'x', topic: '  ' }),
    ).toMatch(/Topik/);
  });

  it('parses fenced/prose-wrapped JSON and de-duplicates lists', () => {
    const payload = {
      choices: [
        {
          message: {
            content:
              'Berikut hasilnya:\n```json\n{"titles":["Rumah di {kota}","Rumah di {kota}","  Rumah Strategis  "],"descriptions":["Dekat kampus. Harga {harga}."]}\n```\nSemoga membantu.',
          },
        },
      ],
    };
    const result = parseAiVariationResponse(payload);
    expect(result.titles).toEqual(['Rumah di {kota}', 'Rumah Strategis']);
    expect(result.descriptions).toEqual(['Dekat kampus. Harga {harga}.']);
  });

  it('calls the configured endpoint with bearer auth only when a key exists', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const fetchFn: AiFetchFn = async (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  titles: ['Judul 1 {kota}', 'Judul 2 {kota}', 'Judul 3 di luar batas'],
                  descriptions: ['Deskripsi 1'],
                }),
              },
            },
          ],
        }),
      };
    };

    const result = await generateVariationsWithAi(
      {
        baseUrl: 'https://api.example.com/v1/',
        apiKey: 'sk-test-123',
        model: 'my-model',
        topic: 'Rumah minimalis',
        count: 2,
        price: '590000000',
        category: 'Lain-lain',
        locations: ['Bogor'],
      },
      fetchFn,
    );

    expect(result.titles).toEqual(['Judul 1 {kota}', 'Judul 2 {kota}']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer sk-test-123');
    const body = JSON.parse(calls[0].body);
    expect(body.model).toBe('my-model');
    expect(body.messages[0].content).toContain('{kota}');
    expect(body.messages[0].content).toContain('590000000');
    expect(body.messages[1].content).toContain('Rumah minimalis');

    await generateVariationsWithAi(
      { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3.1', topic: 'Rumah' },
      fetchFn,
    );
    expect(calls[1].headers.Authorization).toBeUndefined();
  });

  it('surfaces HTTP errors with the provider message', async () => {
    const fetchFn: AiFetchFn = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'Incorrect API key' } }),
    });
    await expect(
      generateVariationsWithAi(
        { baseUrl: 'https://api.openai.com/v1', apiKey: 'bad', model: 'gpt-4o-mini', topic: 'Rumah' },
        fetchFn,
      ),
    ).rejects.toThrow(/401.*Incorrect API key/);
  });

  it('persists base URL/key/model locally via ai-settings helpers', async () => {
    await saveAiSettings({ baseUrl: 'https://proxy.example/v1', apiKey: 'sk-local', model: 'deepseek-chat' });
    await expect(loadAiSettings()).resolves.toEqual({
      baseUrl: 'https://proxy.example/v1',
      apiKey: 'sk-local',
      model: 'deepseek-chat',
    });

    globalThis.localStorage.clear();
    await expect(loadAiSettings()).resolves.toEqual(DEFAULT_AI_SETTINGS);
  });
});
