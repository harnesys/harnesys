import { describe, expect, test } from 'bun:test';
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
});
