import { describe, expect, test } from 'bun:test';
import { listOllamaCloudModels, listOllamaModels, showOllamaCloudModel } from './ollama.ts';

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function captureFetch(responseBody: unknown): {
  calls: Captured[];
  fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
} {
  const calls: Captured[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        headers: Object.fromEntries(
          Object.entries((init?.headers ?? {}) as Record<string, string>).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        ),
        body: String(init?.body ?? ''),
      });
      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
}

describe('Ollama Cloud discovery auth', () => {
  test('list calls https://ollama.com/api/tags with Bearer auth', async () => {
    const mock = captureFetch({ models: [] });
    await listOllamaCloudModels({ driver: 'ollama-cloud', apiKey: 'oc-key', fetch: mock.fetch });
    expect(mock.calls[0]?.url).toBe('https://ollama.com/api/tags');
    expect(mock.calls[0]?.headers.Authorization).toBe('Bearer oc-key');
  });

  test('show posts to https://ollama.com/api/show with Bearer auth and lower-cased custom headers', async () => {
    const mock = captureFetch({ capabilities: ['tools'] });
    await showOllamaCloudModel(
      {
        driver: 'ollama-cloud',
        apiKey: 'oc-key',
        headers: { 'X-Tenant': 'acme' },
        fetch: mock.fetch,
      },
      'gpt-oss:120b',
    );
    expect(mock.calls[0]).toMatchObject({
      url: 'https://ollama.com/api/show',
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-oss:120b' }),
    });
    expect(mock.calls[0]?.headers.authorization).toBe('Bearer oc-key');
    expect(mock.calls[0]?.headers['x-tenant']).toBe('acme');
  });

  test('local Ollama sends no Authorization header without a key', async () => {
    const mock = captureFetch({ models: [] });
    await listOllamaModels({ driver: 'ollama', fetch: mock.fetch });
    expect(mock.calls[0]?.url).toBe('http://localhost:11434/api/tags');
    expect(mock.calls[0]?.headers.Authorization).toBeUndefined();
  });
});
