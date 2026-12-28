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

  test('distinguishes initial open from reconnect via onOpen info and onReconnect', async () => {
    let calls = 0;
    const controllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];
    globalThis.fetch = Object.assign(
      async () => {
        calls += 1;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controllers.push(controller);
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      },
      { preconnect: originalFetch.preconnect },
    );

    const openFlags: boolean[] = [];
    let reconnects = 0;
    const first = watchEventSource('/api/sse-open-test', 'ping', () => {}, {
      orgId: 'org-2',
      onOpen: (info) => openFlags.push(info.isReconnect),
      onReconnect: () => {
        reconnects += 1;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toBe(1);
    expect(openFlags).toEqual([false]);
    expect(reconnects).toBe(0);

    const lateFlags: boolean[] = [];
    let lateReconnects = 0;
    const second = watchEventSource('/api/sse-open-test', 'ping', () => {}, {
      orgId: 'org-2',
      onOpen: (info) => lateFlags.push(info.isReconnect),
      onReconnect: () => {
        lateReconnects += 1;
      },
    });
    expect(lateFlags).toEqual([false]);
    expect(lateReconnects).toBe(0);

    first();
    second();
    for (const controller of controllers) {
      try {
        controller.close();
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
