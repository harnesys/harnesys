import { afterEach, describe, expect, test } from 'bun:test';
import { resetExternalTimeouts } from 'harnesys';
import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../provider/llm-provider.port.ts';
import { StudioEmbeddings } from './embeddings.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetExternalTimeouts();
});

function stubPort<T extends object>(ctor: { prototype: T }, impl: Partial<T>): T {
  return Object.assign(Object.create(ctor.prototype) as T, impl);
}

function createEmbeddings(timeoutMs?: number): StudioEmbeddings {
  const now = new Date().toISOString();
  const provider: LlmProvider = {
    id: 'prov-1',
    orgId: 'org-1',
    name: 'openai',
    driver: 'openai',
    apiUrl: 'https://embeddings.example.test/v1',
    apiKey: 'sk-test',
    enabled: true,
    headers: {},
    maxConcurrent: null,
    rateLimits: null,
    createdAt: now,
    updatedAt: now,
  };
  const model: LlmModel = {
    id: 'mod-1',
    providerId: 'prov-1',
    name: 'text-embedding-3-small',
    kind: 'embed',
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
  const providers = stubPort(LlmProviderPort, {
    findByName: async () => provider,
    list: async () => [provider],
  });
  const models = stubPort(LlmModelPort, {
    findByProviderAndName: async () => model,
    listByProvider: async () => [model],
  });

  return new StudioEmbeddings({
    providers,
    models,
    orgId: 'org-1',
    record: () => Promise.resolve(),
    purpose: 'knowledge.embed',
    timeoutMs,
  });
}

describe('StudioEmbeddings timeout and AbortSignal wiring', () => {
  test('aborts hung embedding request after configured timeoutMs', async () => {
    let seenSignal: AbortSignal | undefined;
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        if (init?.signal?.aborted) {
          throw init.signal.reason ?? new Error('aborted');
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    const embeddings = createEmbeddings(30);
    await expect(embeddings.embed(['hello world'])).rejects.toThrow('embeddings request failed');
    expect(seenSignal?.aborted).toBe(true);
  });

  test('propagates caller AbortSignal cancellation', async () => {
    let seenSignal: AbortSignal | undefined;
    const caller = new AbortController();
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        if (init?.signal?.aborted) {
          throw init.signal.reason ?? new Error('aborted');
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    const embeddings = createEmbeddings(10_000);
    const pending = embeddings.embed(['hello world'], { signal: caller.signal });
    caller.abort(new Error('indexer-stopped'));
    await expect(pending).rejects.toThrow('embeddings request failed');
    expect(seenSignal?.aborted).toBe(true);
  });
});
