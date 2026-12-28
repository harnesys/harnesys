import { describe, expect, test } from 'bun:test';
import { brotliDecompressSync } from 'node:zlib';
import { createApp } from './app.ts';
import type { WebConfig } from './config.ts';
import {
  type ProxyErrorLogEntry,
  type ProxyFetch,
  type ProxyLogger,
  proxyPreviewRequest,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from './proxy.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function testConfig(upstreamOrigin = 'http://127.0.0.1:47474'): WebConfig {
  return {
    port: 8080,
    staticDir: '/tmp/nonexistent-webui-dist',
    upstreamOrigin,
    previewDomain: 'preview.localhost',
  };
}

class MemoryProxyLogger implements ProxyLogger {
  readonly lines: string[] = [];

  write(line: string): void {
    this.lines.push(line);
  }

  entries(): ProxyErrorLogEntry[] {
    return this.lines.map((line) => JSON.parse(line) as ProxyErrorLogEntry);
  }
}

describe('resolveRequestId', () => {
  test('accepts valid request IDs', () => {
    expect(resolveRequestId('t-1')).toBe('t-1');
    expect(resolveRequestId('req_123.abc-XYZ')).toBe('req_123.abc-XYZ');
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(resolveRequestId(uuid)).toBe(uuid);
  });

  test('replaces missing, invalid, or overlong IDs with a fresh UUID', () => {
    for (const bad of [
      undefined,
      null,
      '',
      'bad\ninjected',
      'bad\rid',
      'has space',
      'a'.repeat(129),
    ]) {
      const resolved = resolveRequestId(bad);
      expect(resolved).toMatch(UUID_RE);
      expect(resolved).not.toBe(bad);
    }
  });
});

describe('webui proxy request ID propagation and 502 logging', () => {
  test('forwards valid x-request-id upstream and echoes it on the response', async () => {
    const logger = new MemoryProxyLogger();
    let forwardedRequestId: string | null = null;
    const mockFetch: ProxyFetch = async (req) => {
      forwardedRequestId = req.headers.get(REQUEST_ID_HEADER);
      return Response.json({ ok: true });
    };

    const app = createApp(testConfig(), { proxy: { logger, fetch: mockFetch } });
    const res = await app.fetch(
      new Request('http://localhost:8080/api/ping', {
        headers: { [REQUEST_ID_HEADER]: 'trace-abc.1' },
      }),
    );

    expect(res.status).toBe(200);
    expect(forwardedRequestId === 'trace-abc.1').toBe(true);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe('trace-abc.1');
    expect(logger.lines).toEqual([]);
  });

  test('replaces invalid x-request-id with a UUID before forwarding upstream', async () => {
    const logger = new MemoryProxyLogger();
    let forwardedRequestId: string | null = null;
    const mockFetch: ProxyFetch = async (req) => {
      forwardedRequestId = req.headers.get(REQUEST_ID_HEADER);
      return Response.json({ ok: true });
    };

    const app = createApp(testConfig(), { proxy: { logger, fetch: mockFetch } });
    const res = await app.fetch(
      new Request('http://localhost:8080/api/ping', {
        headers: { [REQUEST_ID_HEADER]: 'invalid value with spaces' },
      }),
    );

    expect(res.status).toBe(200);
    expect(forwardedRequestId).toMatch(UUID_RE);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe(forwardedRequestId);
  });

  test('emits structured JSON error log and returns 502 when upstream API fails', async () => {
    const logger = new MemoryProxyLogger();
    const failingFetch: ProxyFetch = async () => {
      throw new Error('ECONNREFUSED: upstream down');
    };

    const app = createApp(testConfig(), { proxy: { logger, fetch: failingFetch } });
    const res = await app.fetch(
      new Request('http://localhost:8080/api/orgs/o-1/threads', {
        method: 'POST',
        headers: { [REQUEST_ID_HEADER]: 'req-502' },
      }),
    );

    expect(res.status).toBe(502);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe('req-502');
    expect(await res.json()).toEqual({
      statusCode: 502,
      errorCode: 'BAD_GATEWAY',
      message: 'Upstream host unavailable',
      path: '/api/orgs/o-1/threads',
      traceId: 'req-502',
    });

    const entries = logger.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      service: 'webui-proxy',
      msg: 'Upstream API proxy failed',
      traceId: 'req-502',
      method: 'POST',
      path: '/api/orgs/o-1/threads',
      statusCode: 502,
      err: {
        name: 'Error',
        message: 'ECONNREFUSED: upstream down',
      },
    });
    expect(typeof entries[0]?.time).toBe('string');
  });

  test('proxyPreviewRequest forwards x-request-id and logs structured JSON on 502', async () => {
    const logger = new MemoryProxyLogger();
    const failingFetch: ProxyFetch = async () => {
      throw new Error('upstream preview unreachable');
    };

    const res = await proxyPreviewRequest(
      new Request('http://demo.preview.localhost/index.html', {
        headers: { [REQUEST_ID_HEADER]: 'prev-99' },
      }),
      testConfig(),
      'demo.preview.localhost',
      { logger, fetch: failingFetch },
    );

    expect(res.status).toBe(502);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe('prev-99');
    const entries = logger.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      service: 'webui-proxy',
      traceId: 'prev-99',
      method: 'GET',
      path: '/index.html',
      statusCode: 502,
      err: { message: 'upstream preview unreachable' },
    });
  });

  test('forwards Cookie header upstream and preserves multiple Set-Cookie headers', async () => {
    const logger = new MemoryProxyLogger();
    let receivedCookie: string | null = null;
    const mockFetch: ProxyFetch = async (req) => {
      receivedCookie = req.headers.get('cookie');
      const headers = new Headers({ 'content-type': 'application/json' });
      headers.append(
        'set-cookie',
        'harnesys.refresh=ref-1; Max-Age=3600; Path=/api/session; HttpOnly; SameSite=Strict',
      );
      headers.append('set-cookie', 'harnesys.csrf=csrf-1; Max-Age=3600; Path=/; SameSite=Strict');
      return new Response(JSON.stringify({ accessToken: 'acc-1' }), { status: 200, headers });
    };

    const app = createApp(testConfig(), { proxy: { logger, fetch: mockFetch } });
    const res = await app.fetch(
      new Request('http://localhost:8080/api/session/web/refresh', {
        method: 'POST',
        headers: {
          cookie: 'harnesys.refresh=ref-0; harnesys.csrf=csrf-0',
          'x-csrf-token': 'csrf-0',
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(receivedCookie === 'harnesys.refresh=ref-0; harnesys.csrf=csrf-0').toBe(true);
    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(2);
    expect(setCookies.some((c) => c.startsWith('harnesys.refresh=ref-1;'))).toBe(true);
    expect(setCookies.some((c) => c.startsWith('harnesys.csrf=csrf-1;'))).toBe(true);
  });

  test('preserves multiple Set-Cookie headers across a live HTTP upstream hop', async () => {
    const upstream = Bun.serve({
      port: 0,
      fetch(req) {
        const headers = new Headers({ 'content-type': 'application/json' });
        headers.append(
          'set-cookie',
          'harnesys.refresh=live-ref; Max-Age=3600; Path=/api/session; HttpOnly; SameSite=Strict',
        );
        headers.append(
          'set-cookie',
          'harnesys.csrf=live-csrf; Max-Age=3600; Path=/; SameSite=Strict',
        );
        return new Response(JSON.stringify({ cookie: req.headers.get('cookie') }), {
          status: 200,
          headers,
        });
      },
    });
    const app = createApp(testConfig(`http://127.0.0.1:${upstream.port}`));
    const web = Bun.serve({ port: 0, fetch: app.fetch });
    try {
      const res = await fetch(`http://127.0.0.1:${web.port}/api/session/web/login`, {
        method: 'POST',
        headers: { cookie: 'harnesys.csrf=prev' },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ cookie: 'harnesys.csrf=prev' });
      const setCookies = res.headers.getSetCookie();
      expect(setCookies).toHaveLength(2);
      expect(setCookies.some((c) => c.startsWith('harnesys.refresh=live-ref;'))).toBe(true);
      expect(setCookies.some((c) => c.startsWith('harnesys.csrf=live-csrf;'))).toBe(true);
    } finally {
      await web.stop(true);
      await upstream.stop(true);
    }
  });
});

describe('webui proxy response compression', () => {
  function largeJsonPayload(): { rows: Array<{ id: number; label: string }> } {
    return {
      rows: Array.from({ length: 40 }, (_, id) => ({
        id,
        label: `proxy-compressible-item-${id}-payload-value`,
      })),
    };
  }

  test('compresses >=1KB JSON /api/* responses for br and gzip while preserving headers', async () => {
    const payload = largeJsonPayload();
    const rawJson = JSON.stringify(payload);
    const mockFetch: ProxyFetch = async () =>
      new Response(rawJson, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-length': String(Buffer.byteLength(rawJson)),
        },
      });

    const app = createApp(testConfig(), { proxy: { fetch: mockFetch } });

    const brRes = await app.fetch(
      new Request('http://localhost:8080/api/items', {
        headers: { 'accept-encoding': 'gzip, br', [REQUEST_ID_HEADER]: 'req-br' },
      }),
    );
    expect(brRes.status).toBe(200);
    expect(brRes.headers.get('content-encoding')).toBe('br');
    expect(brRes.headers.get('vary')).toBe('Accept-Encoding');
    expect(brRes.headers.get(REQUEST_ID_HEADER)).toBe('req-br');
    expect(brRes.headers.get('x-upstream-content-length')).toBe(String(Buffer.byteLength(rawJson)));
    const brBytes = new Uint8Array(await brRes.arrayBuffer());
    expect(brRes.headers.get('content-length')).toBe(String(brBytes.byteLength));
    expect(JSON.parse(brotliDecompressSync(brBytes).toString('utf8'))).toEqual(payload);

    const gzRes = await app.fetch(
      new Request('http://localhost:8080/api/items', {
        headers: { 'accept-encoding': 'gzip', [REQUEST_ID_HEADER]: 'req-gz' },
      }),
    );
    expect(gzRes.status).toBe(200);
    expect(gzRes.headers.get('content-encoding')).toBe('gzip');
    expect(gzRes.headers.get('vary')).toBe('Accept-Encoding');
    expect(gzRes.headers.get(REQUEST_ID_HEADER)).toBe('req-gz');
    const gzBytes = new Uint8Array(await gzRes.arrayBuffer());
    expect(JSON.parse(new TextDecoder().decode(Bun.gunzipSync(gzBytes)))).toEqual(payload);
  });

  test('passes text/event-stream SSE through uncompressed without buffering', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const encoder = new TextEncoder();
    const firstEvent = `data: ${'e'.repeat(1500)}\n\n`;
    const secondEvent = 'data: final\n\n';
    const mockFetch: ProxyFetch = async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(encoder.encode(firstEvent));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      });
    };

    const app = createApp(testConfig(), { proxy: { fetch: mockFetch } });
    const res = await app.fetch(
      new Request('http://localhost:8080/api/events', {
        headers: { 'accept-encoding': 'br, gzip' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    const reader = res.body?.getReader();
    expect(reader).toBeDefined();
    if (!reader) {
      return;
    }
    const chunk1 = await reader.read();
    expect(chunk1.done).toBe(false);
    expect(new TextDecoder().decode(chunk1.value)).toBe(firstEvent);

    streamController?.enqueue(encoder.encode(secondEvent));
    streamController?.close();
    const chunk2 = await reader.read();
    expect(new TextDecoder().decode(chunk2.value)).toBe(secondEvent);
    expect((await reader.read()).done).toBe(true);
  });
});
