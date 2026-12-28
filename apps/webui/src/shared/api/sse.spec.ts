import { afterEach, describe, expect, test } from 'bun:test';
import { watchEventSource } from './sse';

describe('watchEventSource', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('drops a connection after a permanent open failure so a new subscribe reconnects', async () => {
    let calls = 0;
    globalThis.fetch = Object.assign(
      async () => {
        calls += 1;
        return new Response('nope', { status: 404 });
      },
      { preconnect: originalFetch.preconnect },
    );

    const first = watchEventSource('/api/sse-test', 'event', () => {}, { orgId: 'org-1' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(1);

    const second = watchEventSource('/api/sse-test', 'event', () => {}, { orgId: 'org-1' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(2);

    first();
    second();
  });
});
